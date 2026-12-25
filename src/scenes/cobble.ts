import { Matrix4, Vector3 } from 'three/webgpu';
import { abs, float, mix, smoothstep, vec3 } from 'three/tsl';
import type { Float, Vec3 } from '../surface/nodes/types';
import { hummocks, plume } from './air';
import { BEAM, HEWN, PLAIN, barrel, braid, moved, timberBetween, turned } from './carpentry';
import { addTube, curve } from './forms';
import { plantGrass, strewn, type Blade } from './grass';
import { Yard, buildHouse, lantern, layShingles, raiseYard, slopes, wattle, type House, type Stuffs } from './homestead';
import { plantConifers, raiseHills } from './horizon';
import { calmed, carved, cloud, cover, drift, ground, mixLayers, piece, raise, tinted, worldNormal, worldPosition, wrapped } from './layers';
import { Random, fractal, smoothstep as step } from './noise';
import { Sculpture, addBlock, addFlagstone, addStone, terrain } from './shapes';
import type { SceneStage } from './stage';
import { basket, handcart, pail, sack, wheel, woodpile } from './stores';
import { growTree, plantTrees } from './trees';
import { plantUndergrowth, type Plant } from './undergrowth';
import { SUBMERGED, layWater } from './water';

const WELL = [1.75, -7.4] as const;
const GATE = [0.7, -25] as const;
/** Where rain stands in the lane: [x, z, reach along x, along z, depth]. */
const HOLLOWS = [[-1.7, -1.95, 0.75, 0.6, 0.13], [1.15, -3.2, 0.65, 0.45, 0.115], [-1.95, -5.1, 0.55, 0.9, 0.11], [0.75, -6.1, 0.5, 0.55, 0.11], [-2.1, -8.6, 0.45, 0.9, 0.09]] as const;
const RAIN = -0.022;

/** The middle of the lane: in past the viewer, round the well, and up to the gate. */
function lane(z: number): number {
  return -0.25 - 0.75 * step(-3, -8, z) + 1.7 * step(-9, -24, z);
}

function reach(z: number): number {
  return 2.55 + 0.95 * step(-2.5, -6.5, z) * step(-12, -8.5, z) - 0.65 * step(-11, -20, z);
}

function lie(x: number, z: number): number {
  const climb = Math.max(-z - 9, 0) * 0.052;
  const out = Math.abs(x - lane(z));
  // Laid to a crown, so that rain runs to the sides and stands only where the bed has sunk.
  const camber = 0.075 * (1 - Math.min(out / 2.4, 1) ** 2) - 0.012 + step(reach(z), reach(z) + 0.7, out) * 0.075;
  const wheels = Math.exp(-(((out - 0.72) / 0.17) ** 2)) * 0.03 * (0.6 + 0.6 * fractal(z * 0.6, x > lane(z) ? 1 : 2, 0, 71, 2));
  let height = climb + camber - wheels + fractal(x * 0.5, 0, z * 0.5, 5, 3) * 0.05;
  for (const [cx, cz, rx, rz, deep] of HOLLOWS) {
    if (Math.abs(x - cx) > rx * 2.5 || Math.abs(z - cz) > rz * 2.5) continue;
    const ragged = 1 + fractal(x * 1.5, 7, z * 1.5, 73, 3) * 0.9;
    height -= deep * 1.35 * Math.exp(-(((((x - cx) / rx) ** 2 + ((z - cz) / rz) ** 2) * ragged) ** 1.6));
  }
  return height;
}

interface Site { x: number; z: number; radius: number }

/** Sizes stones as they came off the cart: broad slabs first, then setts between them, then what fills the gaps. They run `long` metres from `from`. */
function setOut(random: Random, from: number, long: number, share: number): Site[] {
  const cell = 0.4;
  const sites: Site[] = [];
  const grid = new Map<number, Site[]>();
  const key = (x: number, z: number): number => Math.floor(x / cell) * 4096 + Math.floor(z / cell);
  const nearby = (x: number, z: number, span = 2): Site[] => {
    const found: Site[] = [];
    for (let i = -span; i <= span; i += 1) for (let k = -span; k <= span; k += 1) found.push(...grid.get(key(x + i * cell, z + k * cell)) ?? []);
    return found;
  };
  for (const [tries, low, high] of [[110, 0.25, 0.33], [900, 0.17, 0.25], [14000, 0.105, 0.17], [36000, 0.062, 0.105], [44000, 0.036, 0.06]] as const) {
    for (let index = 0; index < tries * share; index += 1) {
      const z = from + long * random.next();
      const across = random.around(1) * (reach(z) + 0.35);
      const x = lane(z) + across;
      const radius = random.between(low, high);
      // Slabs keep to the walked middle and to the well; the edges have lost half their stones.
      if (low > 0.2 && fractal(x * 0.5, 3, z * 0.4, 81, 2) + step(2.6, 1.2, Math.hypot(x - WELL[0], z - WELL[1])) * 0.5 < 0.02) continue;
      if (Math.abs(across) > reach(z) - 0.35 && fractal(x * 1.1, 0, z * 1.1, 83, 3) < 0.02 + (Math.abs(across) - reach(z)) * 0.5) continue;
      if (fractal(x * 0.8, 5, z * 0.8, 87, 3) < -0.46) continue;
      if (nearby(x, z).some((site) => Math.hypot(site.x - x, site.z - z) < (site.radius + radius) * 0.84)) continue;
      const site = { x, z, radius };
      sites.push(site);
      const bucket = grid.get(key(x, z));
      if (bucket === undefined) grid.set(key(x, z), [site]);
      else bucket.push(site);
    }
  }
  return sites;
}

/** Cuts each stone to fit between its neighbours and lays it. */
function pave(into: (site: Site) => Sculpture, sites: readonly Site[], random: Random, detail: number): void {
  const buckets = new Map<string, Site[]>();
  for (const site of sites) {
    const id = `${Math.floor(site.x)},${Math.floor(site.z)}`;
    buckets.set(id, [...buckets.get(id) ?? [], site]);
  }
  for (const [index, site] of sites.entries()) {
    const sides: Array<[number, number]> = [];
    for (let i = -1; i <= 1; i += 1) {
      for (let k = -1; k <= 1; k += 1) {
        for (const other of buckets.get(`${Math.floor(site.x) + i},${Math.floor(site.z) + k}`) ?? []) {
          if (other === site) continue;
          const [dx, dz] = [other.x - site.x, other.z - site.z];
          const span = Math.hypot(dx, dz);
          if (span > site.radius + other.radius + 0.42) continue;
          sides.push([Math.atan2(dz, dx), Math.max((span * span + site.radius ** 2 - other.radius ** 2) / (2 * span) - random.between(0.002, 0.011), 0.035)]);
        }
      }
    }
    // A stone with a gap beside it still ends somewhere.
    const isEdge = Math.abs(site.x - lane(site.z)) > reach(site.z) - 0.5;
    for (let side = 0; side < 6; side += 1) sides.push([side / 6 * 6.28 + random.around(0.5), site.radius * (isEdge ? random.between(1.0, 1.4) : random.between(1.4, 2.1))]);
    const away = Math.hypot(site.x + 0.35, site.z - 1.7);
    const fine = detail * Math.min(Math.max(3.6 / away, 0.3), 1.1) * Math.min(Math.max(site.radius / 0.17, 0.65), 1.4);
    // Some have heaved, some have sunk to their crowns; small ones stand like knuckles, broad ones lie nearly flat.
    const [heaved, knuckle] = [random.around(1), step(0.16, 0.06, site.radius)];
    const slope = Math.min(0.011 / site.radius, 0.17);
    addFlagstone(into(site), [site.x, lie(site.x, site.z) + 0.027 + heaved * Math.abs(heaved) * 0.019 - knuckle * 0.005, site.z], sides, {
      tilt: [random.around(slope), random.around(slope)], dome: site.radius * random.between(0.05, 0.15) + knuckle * random.between(0.002, 0.012),
      squareness: random.between(7, 24), bevel: Math.min(random.between(0.02, 0.055), site.radius * 0.6), thickness: 0.075, lumps: random.between(0.008, 0.024), lumpMetres: random.between(0.12, 0.34), chips: random.between(0.01, 0.075), around: Math.max(14, Math.round(40 * fine)), rings: Math.max(4, Math.round(9 * fine))
    }, index + 7);
  }
}

const HOUSES: readonly House[] = [
  {
    at: [-5.35, 0, -7.1], yaw: 0.98, width: 4.9, depth: 6.2, wall: 2.25, rise: 2.7, plinth: 0.42, walls: 'daub', roof: 'thatch', over: [0.55, 0.5], coarse: 1, seed: 11,
    openings: [
      { face: 'front', x: 0.62, y: 0.36, width: 0.95, height: 1.72, isDoor: true }, { face: 'front', x: -1.15, y: 0.98, width: 0.72, height: 0.78, light: 1, shutters: true },
      { face: 'front', x: 0.05, y: 2.88, width: 0.5, height: 0.55, light: 1 }, { face: 'right', x: -0.9, y: 1.05, width: 0.6, height: 0.66, light: 1, shutters: true }
    ]
  },
  {
    at: [6.35, 0.18, -12.9], yaw: -0.82, width: 5.3, depth: 7.4, wall: 2.55, rise: 3.35, plinth: 0.62, walls: 'planks', roof: 'shingle', over: [0.6, 0.5], coarse: 1.25, carved: true, seed: 23,
    openings: [
      { face: 'front', x: -0.55, y: 0.6, width: 1.05, height: 1.85, isDoor: true }, { face: 'front', x: 1.35, y: 1.25, width: 0.8, height: 0.9, light: 1, shutters: true },
      { face: 'front', x: 0, y: 3.35, width: 0.62, height: 0.7, light: 1 }, { face: 'left', x: 0.9, y: 1.25, width: 0.7, height: 0.8, light: 1 }, { face: 'left', x: -1.6, y: 1.25, width: 0.7, height: 0.8 }
    ]
  },
  {
    at: [-4.7, 0.45, -18.2], yaw: 0.36, width: 4.3, depth: 5.5, wall: 2.3, rise: 2.35, plinth: 0.35, walls: 'logs', roof: 'shingle', over: [0.45, 0.45], coarse: 1.8, seed: 37,
    openings: [{ face: 'front', x: 0.85, y: 1.05, width: 0.6, height: 0.62, light: 1 }, { face: 'front', x: -0.6, y: 0.33, width: 0.9, height: 1.7, isDoor: true }, { face: 'right', x: -0.6, y: 1.05, width: 0.6, height: 0.62, light: 1 }]
  },
  {
    at: [6.9, 0.85, -23.5], yaw: -1.15, width: 4.6, depth: 6, wall: 2.1, rise: 2.8, plinth: 0.3, walls: 'daub', roof: 'thatch', coarse: 2.2, seed: 43,
    openings: [{ face: 'front', x: -0.8, y: 0.95, width: 0.62, height: 0.7, light: 1 }, { face: 'left', x: 1, y: 0.95, width: 0.62, height: 0.7, light: 1 }]
  }
];

/** A village lane at dusk after rain: a roofed well where it widens, lit windows either side, and the gate beyond. */
export async function cobble(stage: SceneStage): Promise<void> {
  const [stone, loam, turf, timber, hewn] = [
    await stage.bake('norse-flagstone', 2048), await stage.bake('norse-loam', 1024), await stage.bake('norse-turf', 512), await stage.bake('norse-timber', 2048), await stage.bake('norse-hewn', 1024)
  ];
  stage.view({ position: [-0.35, 1.55, 1.7], yaw: -1.5, pitch: 2.2, fov: 58, orbit: { ahead: 3, far: 1.15 } });
  const random = new Random(41);

  const paving = new Sculpture();
  const [onward, beyond] = [new Sculpture(), new Sculpture()];
  const sites = setOut(random, 1, -26.5, 1);
  pave(() => paving, sites, random, 1);
  // Behind the viewer the lane goes on out of the village.
  const hind = new Random(43);
  pave((site) => site.z < 4.5 ? onward : beyond, setOut(hind, 0.95, 21, 0.72), hind, 0.72);

  const damp = cloud(0.42, 19).add(cloud(1.9, 23).mul(0.3)).toVar();
  const wayward = abs(worldPosition.x.add(0.4)).toVar();
  const edge = smoothstep(float(1.3), float(3), wayward).toVar();
  const mossy = ground(turf, 1);
  const green = mix(vec3(0.045, 0.075, 0.018), vec3(0.17, 0.22, 0.05), smoothstep(float(-0.3), float(0.4), cloud(7, 29))) as unknown as Vec3;
  mossy.colour = mix(mossy.colour, green, 0.7) as unknown as Vec3;
  const soaked = smoothstep(float(0.03), float(-0.006), worldPosition.y.sub(RAIN).add(cloud(4, 61).mul(0.02))).toVar() as unknown as Float;

  let flag = mixLayers(wrapped(stone, 1.3), carved(stone, 1.6), smoothstep(float(0.55), float(0.85), worldNormal.y) as unknown as Float);
  const [own, other] = [piece.x, piece.y];
  const third = own.mul(6.1).add(other.mul(3.7)).fract().toVar();
  const crown = smoothstep(float(0.012), float(0.06), piece.z.add(flag.height.sub(0.5).mul(0.06))).toVar();
  flag = calmed(flag, mix(float(1), other.mul(0.9).add(0.25), crown) as unknown as Float);
  // Basalt, granite, sandstone: carted from more than one place.
  const kind = mix(mix(vec3(0.62, 0.72, 0.84), vec3(1.02, 1.02, 1), smoothstep(float(0.25), float(0.4), third)), vec3(1.28, 1.06, 0.8), smoothstep(float(0.78), float(0.86), third)) as unknown as Vec3;
  flag = tinted(tinted(flag, own.mul(0.75).add(0.45) as unknown as Float), kind);
  flag = tinted(flag, smoothstep(float(-0.45), float(0.4), cloud(3.1, 15)).mul(0.45).add(0.68) as unknown as Float);
  const ruts = smoothstep(float(0.3), float(0.1), abs(wayward.sub(0.72)).add(cloud(2, 37).mul(0.1))).toVar();
  flag = { ...flag, roughness: mix(flag.roughness, float(0.8), other.mul(0.55).add(0.1)).sub(ruts.mul(crown).mul(own.mul(0.2).add(0.08))) as unknown as Float };
  const grit = drift(85, 41).mul(0.6).add(drift(190, 43).mul(0.5)).mul(smoothstep(float(-0.2), float(0.4), cloud(2.2, 51)));
  flag = raise(tinted(flag, grit.mul(0.16).add(1) as unknown as Float), grit.mul(0.0009) as unknown as Float);
  const earth = tinted(ground(loam, 1.4), vec3(0.85, 0.8, 0.75) as unknown as Vec3);
  const joint = smoothstep(float(0.03), float(0.004), piece.z.add(cloud(3.1).mul(0.03)));
  let laid = cover(flag, earth, joint.mul(1.35).add(edge.mul(0.32)).add(cloud(1.3, 9).mul(0.4)).add(cloud(5, 63).mul(0.25)).sub(0.36) as unknown as Float, 0.16);
  const cushion = smoothstep(float(0.04), float(0.4), damp.add(edge.mul(0.5)).sub(0.12).sub(smoothstep(float(0.01), float(0.06), piece.z).mul(0.55)).add(drift(9, 31).mul(0.16))).toVar() as unknown as Float;
  laid = raise(mixLayers(laid, mossy, cushion), hummocks(12, 33, cushion).mul(0.012) as unknown as Float);
  laid = { ...tinted(laid, soaked.mul(-0.45).add(1) as unknown as Float), roughness: mix(laid.roughness, float(0.14), soaked.mul(0.9)) as unknown as Float };
  // Rain has drained off the crowns. It is left in the hollows, and as a film in the dips of a stone here and there.
  const sunken = smoothstep(float(0.085), float(0.015), worldPosition.y.sub(RAIN).add(cloud(1.7, 57).mul(0.11)).add(flag.height.sub(0.5).mul(0.02)));
  const film = sunken.mul(0.75).toVar();
  laid = { ...tinted(laid, film.mul(-0.38).add(1) as unknown as Float), roughness: mix(laid.roughness, float(0.22), film) as unknown as Float };
  const stones = stage.add(paving.geometry(), laid);
  stones.layers.set(SUBMERGED);
  for (const part of [onward, beyond]) stage.add(part.geometry(), laid, false).layers.set(SUBMERGED);

  let bed = tinted(ground(loam, 1.6), drift(0.8, 5).mul(0.3).add(0.72) as unknown as Float);
  const grown = smoothstep(float(-0.05), float(0.35), damp.add(edge.mul(0.55)).sub(0.1).add(drift(9, 31).mul(0.16))).toVar() as unknown as Float;
  bed = raise(mixLayers(bed, mossy, grown), hummocks(12, 33, grown).mul(0.014) as unknown as Float);
  bed = { ...tinted(bed, soaked.mul(-0.4).add(1) as unknown as Float), roughness: mix(bed.roughness, float(0.2), soaked.mul(0.8)) as unknown as Float };
  // Earth and grit are trodden in between the stones, almost to their shoulders.
  const rough = (x: number, z: number): number => lie(x, z) + 0.023 * step(reach(z) + 0.4, reach(z) - 0.3, Math.abs(x - lane(z))) + fractal(x * 6, 2, z * 6, 9, 3) * 0.012;
  stage.add(terrain({ x: [-90, 90], z: [-90, 2.4] }, 640, 460, rough, 3, undefined, 1.3), bed).layers.set(SUBMERGED);
  stage.add(terrain({ x: [-90, 90], z: [90, 2.3] }, 360, 250, rough, 2.8, undefined, 2.2), bed).layers.set(SUBMERGED);

  const gravel = new Sculpture();
  for (let index = 0; index < 5200; index += 1) {
    const z = 0.9 - 9.5 * random.next() ** 1.4;
    const x = lane(z) + random.around(1) * (reach(z) + 0.5);
    if (random.next() > 0.45 + fractal(x * 1.4, 3, z * 1.4, 89, 2) * 1.6) continue;
    const radius = 0.006 + 0.016 * random.next() ** 2;
    addStone(gravel, [x, rough(x, z) + radius * 0.3, z], radius, 2, index + 9000, 0.7);
  }
  stage.add(gravel.geometry(), tinted(wrapped(stone, 1), piece.x.mul(0.8).add(0.5) as unknown as Float), false).layers.set(SUBMERGED);

  const yard = new Yard();
  for (const house of HOUSES) buildHouse(yard, house);
  well(stage, yard);
  gate(stage, yard);
  wattle(yard, [[4.75, -2.2], [5.6, -3.7], [8.2, -5], [12, -5.6]], lie, 1.05, 1, 6800);
  await onwards(stage, { timber, stone: hewn, loam });
  plume(stage, [-6.9, 5.1, -8.1], 5.5, 2.6, [0.24, 0.26, 0.31], 0.34, 5);
  plume(stage, [8.3, 6.2, -14.8], 6, 2.4, [0.24, 0.26, 0.31], 0.3, 9);
  clutter(stage, yard, random);
  await raiseYard(stage, yard, { timber, stone: hewn, loam }, {
    wood: [{ layer: 'dirt', amount: 0.3 }, { layer: 'damp', amount: 0.35, riseMetres: 0.6 }, { layer: 'moss', amount: smoothstep(float(1.2), float(0), worldPosition.y).mul(0.22) as never }],
    stone: [{ layer: 'dirt', amount: 0.4 }, { layer: 'moss', amount: 0.42 }], roof: [{ layer: 'moss', amount: smoothstep(float(-0.2), float(0.5), cloud(0.5, 91)).mul(0.5).add(0.1) as never }], woodTint: [0.86, 0.84, 0.86]
  });
  verge(stage, random);
  tufts(stage, sites);

  layWater(stage, { level: RAIN, centre: [-0.2, -5], size: [7, 12], sharpness: 0.5, ripples: 2.3, bend: 0.02, body: [0.012, 0.013, 0.014], murk: 0.5, least: 0.2,
    // The strip of bright sky between the roofs would lie in a puddle like a sheet of paper.
    finish: (image) => image.div(image.r.max(image.g).max(image.b).mul(1.1).add(1)) as unknown as Vec3 });

  stage.sky('#17386b', '#8f9aa0', '#1b1d22', 0.6, { colour: '#ffb468', direction: [-0.12, 0.05, -1], strength: 0.95, tightness: 9, veils: true }, { colour: '#d9a987', shade: '#2f4260', amount: 0.8, seed: 23 });
  raiseHills(stage, { near: 60, far: 120, foot: -0.8, rise: 14.8, hills: 0.12, from: 65, to: -65, low: '#2a3324', high: '#4c4a36', trees: 420, treeMetres: 8, leaf: '#141f1b', seed: 31 });
  raiseHills(stage, { near: 150, far: 260, foot: 4, rise: 50, hills: 0.15, from: 65, to: -65, low: '#38403a', high: '#5b5550', trees: 500, treeMetres: 11, leaf: '#18221f', seed: 37 });
  stage.sun('#ffae74', 1.3, [-0.34, 0.3, -1], [0, 0, -9], 15, 3);
  // The near window throws its light on the firewood and the stones below it.
  stage.lamp('#ffa050', 3.6, [-2.2, 1.35, -2.3], false);
  stage.fill('#6d97c8', '#3c3a36', 1.05);
  stage.haze('#5d6c80', 0.009, 0.03, 8, 0.45);
  stage.compose({
    exposure: 1.24, shadows: [0.9, 0.98, 1.08], highlights: [1.03, 0.99, 0.95], lift: [0.008, 0.013, 0.024], contrast: 1.08, saturation: 1.02, occlusion: 0.9, occlusionMetres: 0.22, bloom: 0.12, bloomThreshold: 1.2, occlusionSamples: 5, occlusionScale: 0.5, vignette: 0.3
  }, { glows: yard.glows, mist: { colour: '#6b7088', density: 0.014, height: 0.8, level: 0, banks: 0.2 } });
}

/** A ring of hewn stone under its own small roof, with a windlass, a rope and a lantern. */
function well(stage: SceneStage, yard: Yard): void {
  const [x, z] = WELL;
  const y = lie(x, z);
  const random = new Random(61);
  const frame = turned(x, y, z, 0.42);
  const radius = 0.78;
  for (let course = 0; course < 4; course += 1) {
    const isRim = course === 3;
    let angle = random.next();
    const stop = angle + Math.PI * 2;
    while (angle < stop - 0.08) {
      const turn = Math.min(random.between(0.38, 0.78), stop - angle);
      const middle = angle + turn / 2;
      const at = frame.clone().multiply(new Matrix4().makeRotationY(-middle + Math.PI / 2).setPosition(Math.cos(middle) * radius, 0.1 + course * 0.225 - (isRim ? 0.03 : 0), Math.sin(middle) * radius));
      addBlock(yard.stone, at, [turn * (radius + 0.14) - 0.012, isRim ? 0.16 : 0.215, isRim ? 0.4 : 0.31], { ...HEWN, hideBack: false, spacing: 0.03, bevel: random.between(0.025, 0.05), scars: random.between(0.01, 0.035), scarMetres: 0.2 }, 6000 + course * 31 + Math.round(angle * 40));
      angle += turn;
    }
  }
  addBlock(yard.dark, frame.clone().multiply(moved(0, 0.4, 0)), [0.9, 0.1, 0.9], PLAIN, 1);
  const spot = (a: number, b: number, c: number): readonly [number, number, number] => {
    const point = new Vector3(a, b, c).applyMatrix4(frame);
    return [point.x, point.y, point.z];
  };
  for (const side of [-1, 1]) {
    timberBetween(yard.wood, spot(side * 0.98, 0, 0), spot(side * 0.95, 2.18, 0), 0.17, 0.17, 6200 + side, { ...BEAM, spacing: 0.035 });
    for (const lean of [-1, 1]) timberBetween(yard.wood, spot(side * 0.95, 1.5, 0), spot(side * 0.95, 2.02, lean * 0.52), 0.07, 0.09, 6210 + side + lean * 3, { ...BEAM, spacing: 0.05, bevel: 0.014 });
  }
  timberBetween(yard.wood, spot(-1.3, 2.12, 0), spot(1.3, 2.12, 0), 0.15, 0.17, 6220, { ...BEAM, spacing: 0.04 });
  braid(yard.wood, frame.clone().multiply(moved(-0.85, 2.12, 0.085)), 1.7, 0.13, 6230, 40);
  // The little roof: its ridge runs from post to post.
  for (const [index, { matrix, run, long }] of slopes(frame.clone().multiply(new Matrix4().makeRotationY(Math.PI / 2)), { width: 1.7, depth: 2.3, wall: 2.02, rise: 0.92, over: [0.22, 0.24] }).entries()) {
    layShingles(yard.shingle, yard.dark, matrix, run, long, 0.4, 6240 + index);
    for (const end of [-1, 1]) {
      const [a, b] = [new Vector3(end * (long / 2 - 0.02), -0.05, 0.03).applyMatrix4(matrix), new Vector3(end * (long / 2 - 0.02 - index * 0.05), run + 0.24, 0.03).applyMatrix4(matrix)];
      timberBetween(yard.wood, [a.x, a.y, a.z], [b.x, b.y, b.z], 0.045, 0.14, 6250 + index * 2 + end, { ...BEAM, spacing: 0.05, bevel: 0.012 });
    }
  }
  addTube(yard.wood, [-1.12, -0.3, 0.3, 1.12].map((a) => new Vector3(a, 1.28, 0).applyMatrix4(frame)), () => 0.075, { around: 16, lumps: 0.006, lumpMetres: 0.15 }, 6260);
  addTube(yard.straw, Array.from({ length: 150 }, (_, turn) => new Vector3(-0.24 + turn * 0.0031, 1.28 + Math.cos(turn * 0.55) * 0.092, Math.sin(turn * 0.55) * 0.092).applyMatrix4(frame)), () => 0.016, { around: 6, tone: 0.6 }, 6261);
  addTube(yard.straw, [1.28, 1.1, 0.95].map((b) => new Vector3(0.23, b, 0.092).applyMatrix4(frame)), () => 0.015, { around: 6, tone: 0.6 }, 6262);
  addTube(yard.iron, curve([[1.1, 1.28, 0], [1.2, 1.28, 0], [1.24, 1.5, 0.05], [1.26, 1.53, 0.07], [1.44, 1.53, 0.07]], 5).map((point) => point.applyMatrix4(frame)), () => 0.016, { around: 7 }, 6263);
  pail(yard, frame.clone().multiply(new Matrix4().makeRotationY(0.5).setPosition(0.23, 0.52, 0.09)), 0.27, 6270);
  pail(yard, frame.clone().multiply(new Matrix4().makeRotationZ(1.45).setPosition(-1.35, 0.17, 0.75)), 0.3, 6280);
  const hook = spot(-0.62, 2.03, 0.12);
  lantern(stage, yard, hook, 0.17, 7, 6290, true);
}

/** The village behind the viewer: a house on either hand, and the garth whose fence shows ahead. */
async function onwards(stage: SceneStage, stuffs: Stuffs): Promise<void> {
  const yard = new Yard();
  const homes: readonly House[] = [
    {
      at: [-6.6, lie(-6.6, 9.4), 9.4], yaw: 2.2, width: 4.8, depth: 6.4, wall: 2.3, rise: 2.9, plinth: 0.42, walls: 'planks', roof: 'shingle', over: [0.55, 0.5], coarse: 1.3, carved: true, seed: 1011,
      openings: [
        { face: 'front', x: -0.6, y: 0.4, width: 0.95, height: 1.75, isDoor: true }, { face: 'front', x: 1.15, y: 1.05, width: 0.7, height: 0.78, light: 1, shutters: true },
        { face: 'front', x: 0, y: 3.05, width: 0.5, height: 0.55, light: 1 }, { face: 'right', x: 0.8, y: 1.05, width: 0.62, height: 0.7, light: 1 }, { face: 'left', x: 0.8, y: 1.05, width: 0.62, height: 0.7, light: 1 }
      ]
    },
    {
      at: [7.6, lie(7.6, 7.2), 7.2], yaw: -2.05, width: 4.6, depth: 6, wall: 2.15, rise: 2.7, plinth: 0.38, walls: 'daub', roof: 'thatch', over: [0.6, 0.5], coarse: 1.4, seed: 1023,
      openings: [
        { face: 'front', x: 0.7, y: 0.34, width: 0.95, height: 1.7, isDoor: true }, { face: 'front', x: -1.1, y: 0.95, width: 0.7, height: 0.75, light: 1, shutters: true },
        { face: 'right', x: 0.6, y: 1, width: 0.6, height: 0.66, light: 1 }, { face: 'left', x: -0.4, y: 1, width: 0.6, height: 0.66, light: 1 }
      ]
    },
    {
      at: [-3.9, lie(-3.9, 22.5), 22.5], yaw: 2.75, width: 4.4, depth: 5.6, wall: 2.2, rise: 2.5, plinth: 0.35, walls: 'logs', roof: 'shingle', over: [0.45, 0.45], coarse: 2, seed: 1037,
      openings: [{ face: 'front', x: 0.8, y: 1, width: 0.62, height: 0.66, light: 1 }, { face: 'front', x: -0.7, y: 0.33, width: 0.9, height: 1.7, isDoor: true }]
    }
  ];
  for (const home of homes) buildHouse(yard, home);
  wattle(yard, [[4.75, -2.2], [4.5, -0.4], [4.4, 1.7], [4.9, 3.6]], lie, 1.05, 1.2, 1101);
  wattle(yard, [[12, -5.6], [14.6, -4.4], [15.6, -0.6], [14.4, 3.4], [11.2, 5.4]], lie, 1.05, 1.6, 1103);
  woodpile(yard, turned(-3.35, lie(-3.35, 5.7), 5.7, 2.2), 1.6, 0.9, 0.42, 1110);
  barrel(yard, [4.1, lie(4.1, 7.9), 7.9], 0.85, 1120);
  basket(yard, moved(7.6, lie(7.6, 0.4), 0.4), 0.26, 0.26, 1130);
  await raiseYard(stage, yard, stuffs, { wood: [{ layer: 'dirt', amount: 0.3 }, { layer: 'damp', amount: 0.35, riseMetres: 0.6 }], woodTint: [0.86, 0.84, 0.86] });
}

/** Two tall posts and a carved lintel, roofed, with a palisade running out on either hand. */
function gate(stage: SceneStage, yard: Yard): void {
  const [x, z] = GATE;
  const y = lie(x, z);
  const random = new Random(67);
  const style = { ...BEAM, spacing: 0.12 };
  for (const side of [-1, 1]) {
    timberBetween(yard.wood, [x + side * 1.55, y - 0.3, z], [x + side * 1.5, y + 3.7, z], 0.42, 0.42, 6400 + side, style);
    timberBetween(yard.wood, [x + side * 1.5, y + 2.5, z + 0.05], [x + side * 0.75, y + 3.25, z + 0.05], 0.16, 0.2, 6405 + side, style);
    // One leaf stands wide open, the other only ajar.
    const swing = side < 0 ? 1.35 : 0.75;
    for (let board = 0; board < 6; board += 1) {
      const out = 0.12 + board * 0.225;
      addBlock(yard.wood, turned(x + side * (1.34 - out * Math.cos(swing)), y + 1.35 + random.around(0.03), z - out * Math.sin(swing), side * swing), [0.22, 2.7, 0.08], { ...BEAM, spacing: 0.2, bevel: 0.02 }, 6420 + board + side * 9);
    }
    let px = x + side * 1.95;
    for (let post = 0; post < 34; post += 1) {
      const tall = random.between(2.2, 2.75) + 0.25 * fractal(post * 0.3, side, 0, 63, 2);
      const pz = z - 0.004 * post ** 2 + random.around(0.05);
      const foot = lie(px, pz);
      const lean = random.around(0.05);
      addTube(yard.wood, [-0.1, 0.5, 0.92, 1].map((t) => new Vector3(px + lean * t, foot + tall * t, pz)), (t) => t > 0.9 ? 0.012 : 0.125, { around: 9, lumps: 0.02, lumpMetres: 0.3 }, 6500 + post + side * 40);
      px += side * random.between(0.21, 0.27);
    }
  }
  timberBetween(yard.wood, [x - 2.25, y + 3.55, z], [x + 2.25, y + 3.55, z], 0.36, 0.38, 6440, style);
  braid(yard.wood, moved(x - 1.9, y + 3.55, z + 0.2), 3.8, 0.28, 6442, 18);
  for (const [index, { matrix, run, long }] of slopes(new Matrix4().makeRotationY(Math.PI / 2).setPosition(x, y, z), { width: 1.7, depth: 4.2, wall: 3.72, rise: 0.95, over: [0.3, 0.3] }).entries()) layShingles(yard.shingle, yard.dark, matrix, run, long, 1.8, 6450 + index);
  lantern(stage, yard, [x - 0.95, y + 3.32, z + 0.32], 0.24, 9, 6460);
}

/** What a household leaves about, gathered where it is used. */
function clutter(stage: SceneStage, yard: Yard, random: Random): void {
  const wares = new Sculpture();
  // Right, close by: a post with a lantern, a loaded cart and stores under a lean-to roof.
  const [px, pz] = [2.72, -3.55];
  timberBetween(yard.wood, [px, -0.2, pz], [px + 0.05, 2.75, pz], 0.15, 0.15, 6600, { ...BEAM, spacing: 0.03 });
  timberBetween(yard.wood, [px + 0.25, 2.55, pz], [px - 0.62, 2.6, pz + 0.05], 0.08, 0.1, 6601, { ...BEAM, spacing: 0.04, bevel: 0.014 });
  timberBetween(yard.wood, [px + 0.02, 2.12, pz], [px - 0.4, 2.55, pz + 0.03], 0.06, 0.07, 6602, { ...BEAM, spacing: 0.04, bevel: 0.012 });
  lantern(stage, yard, [px - 0.5, 2.5, pz + 0.04], 0.16, 7, 6603, true);
  handcart(yard, turned(3.75, lie(3.75, -5.7), -5.7, 2.65), 6610);
  for (const [index, [x, y, z, size]] of ([[3.6, 0.64, -5.85, 0.46], [3.98, 0.62, -5.55, 0.42], [3.55, 0.74, -5.35, 0.36]] as const).entries()) sack(wares, turned(x, y + lie(x, z), z, index), size, 6630 + index);
  barrel(yard, [3.45, lie(3.45, -3.95), -3.95], 0.88, 6640);
  barrel(yard, [4.05, lie(4.05, -3.55), -3.55], 0.72, 6645);
  basket(yard, moved(3.1, lie(3.1, -3.15), -3.15), 0.24, 0.24, 6650);
  for (let index = 0; index < 16; index += 1) {
    const [angle, out] = [index * 2.4, 0.15 * Math.sqrt((index % 11) / 11)];
    addStone(wares, [3.1 + Math.cos(angle) * out, lie(3.1, -3.15) + 0.235 + (index > 10 ? 0.055 : 0), -3.15 + Math.sin(angle) * out], random.between(0.042, 0.055), 14, 6670 + index, 0.9);
  }
  // Left: firewood against the thatched house, a wheel waiting for its spokes, a bench by the door.
  woodpile(yard, turned(-3.2, lie(-3.2, -3.35), -3.35, 0.72), 1.7, 0.95, 0.42, 6700);
  wheel(yard, turned(-2.52, lie(-2.5, -4.55) + 0.43, -4.55, 0.98).multiply(new Matrix4().makeRotationX(-0.22)), 0.46, 6720);
  barrel(yard, [-2.05, lie(-2.05, -8.9), -8.9], 0.8, 6730);
  sack(wares, turned(-1.62, lie(-1.62, -9.1), -9.1, 1), 0.52, 6735);
  woodpile(yard, turned(4.02, lie(4.02, -8.78), -8.78, -0.82), 1.5, 0.8, 0.45, 6740);
  stage.add(wares.geometry(), (material) => {
    const weave = drift(1, 3, worldPosition.mul(vec3(130, 130, 130)) as unknown as Vec3).mul(0.18).add(1);
    material.colorNode = mix(vec3(0.24, 0.185, 0.115), vec3(0.33, 0.28, 0.2), piece.x).mul(weave).mul(cloud(3, 9).mul(0.4).add(0.9));
    material.roughness = 0.95;
  });
}

const VERGE = { root: [0.075, 0.12, 0.04], middle: [0.28, 0.42, 0.12], tip: [0.52, 0.6, 0.22], dry: [0.45, 0.35, 0.16], dryness: 0.26, glow: 0.05, through: [0.38, 0.45, 0.09] } as const;

/** Grass that has seeded in the joints, thick where nobody treads and hardly there in the ruts. */
function tufts(stage: SceneStage, sites: readonly Site[]): void {
  const random = new Random(103);
  const buckets = new Map<string, Site[]>();
  for (const site of sites) {
    const id = `${Math.floor(site.x)},${Math.floor(site.z)}`;
    buckets.set(id, [...buckets.get(id) ?? [], site]);
  }
  const blades: Blade[] = [];
  for (let index = 0; index < 5200; index += 1) {
    const z = 0.9 - 13 * random.next() ** 1.5;
    const across = random.around(1) * (reach(z) + 0.2);
    const x = lane(z) + across;
    const worn = step(0.45, 0, Math.abs(Math.abs(across) - 0.72)) * 0.3;
    if (fractal(x * 0.9, 2, z * 0.9, 105, 3) + Math.abs(across) * 0.1 - worn + random.around(0.12) < 0) continue;
    let room = 1;
    for (let i = -1; i <= 1; i += 1) for (let k = -1; k <= 1; k += 1) for (const site of buckets.get(`${Math.floor(x) + i},${Math.floor(z) + k}`) ?? []) room = Math.min(room, Math.hypot(site.x - x, site.z - z) / site.radius);
    if (room < 0.9 || lie(x, z) < RAIN) continue;
    const count = 4 + Math.floor(random.next() * 9);
    for (let blade = 0; blade < count; blade += 1) blades.push({ root: [x + random.around(0.022), lie(x, z) + 0.005, z + random.around(0.022)], height: random.between(0.025, 0.085) * (1 + Math.abs(across) * 0.25), heading: random.between(0, 6.28), lean: random.between(0.2, 0.9), width: 0.0035 + Math.max(-z, 0) * 0.0005, tone: random.next() });
  }
  plantGrass(stage, blades, VERGE, false);
}

/** Grass and weeds hold the foot of every wall; two ash trees stand behind the roofs. */
function verge(stage: SceneStage, random: Random): void {
  const blades: Blade[] = [];
  for (let index = 0; index < 70000; index += 1) {
    const z = 0.9 - 27 * random.next() ** 1.4;
    // Far blades are drawn fewer and broader.
    const isFar = z < -9;
    if (isFar && index % 2 === 0) continue;
    const side = random.next() < 0.5 ? -1 : 1;
    const out = reach(z) - 0.25 + 3.2 * random.next() ** 1.5;
    const x = lane(z) + side * out;
    if (fractal(x * 0.8, 0, z * 0.8, 61, 3) + random.around(0.25) + (out - reach(z)) * 0.12 < 0.12) continue;
    const thick = fractal(x * 0.5, 4, z * 0.5, 65, 2);
    blades.push({ root: [x, lie(x, z) - 0.01, z], height: random.between(0.07, 0.25) * (1 + thick * 1.4), heading: random.between(0, 6.28), lean: random.between(0.2, 0.85), width: 0.0055 + Math.max(-z, 0) * (isFar ? 0.0009 : 0.0005), tone: random.next() });
  }
  // Only what stands near enough to be seen throws a shadow.
  plantGrass(stage, blades.filter(({ root }) => root[2] >= -11), VERGE);
  plantGrass(stage, blades.filter(({ root }) => root[2] < -11), VERGE, false);
  // Beyond the verges the ground is all rough grass.
  const round: Blade[] = [];
  for (const [count, near, far] of [[82000, 0, 12], [66000, 9, 58]] as const) {
    for (const [x, z, away] of strewn(random, count, [-0.35, 1.7], near, far, 1.1)) {
      const out = Math.abs(x - lane(z)) - reach(z);
      const thick = fractal(x * 0.4, 4, z * 0.4, 65, 3);
      if (out < 0.1 || (out < 3 && z < 0.9 && z > -26) || random.next() > (0.65 + thick * 1.6 + out * 0.05) * step(60, 24, away)) continue;
      round.push({ root: [x, lie(x, z) - 0.01, z], height: random.between(0.1, 0.28) * (1 + thick * 1.4) * step(64, 26, away), heading: thick * 5 + random.around(1.2), lean: random.between(0.2, 0.8), width: 0.008 + away * (away > 12 ? 0.00115 : 0.00092), tone: random.next() });
    }
  }
  plantGrass(stage, round, VERGE, false, [-0.35, 1.7]);
  const herbs: Plant[] = [];
  const ferns: Plant[] = [];
  for (const [x, z, spread, count, isFern] of [[2.6, -3.1, 0.4, 9, 0], [-2.75, -2.6, 0.5, 14, 0], [3, -7.9, 0.6, 9, 1], [-2.9, -5.6, 0.5, 8, 1], [-2.9, -10.6, 0.6, 12, 0], [3.5, -10.4, 0.7, 10, 1], [2.55, -6.6, 0.35, 8, 0]] as const) {
    for (let index = 0; index < count; index += 1) {
      const [a, out] = [random.between(0, 6.28), spread * Math.sqrt(random.next())];
      const [px, pz] = [x + Math.cos(a) * out, z + Math.sin(a) * out];
      (isFern === 1 ? ferns : herbs).push({ at: [px, lie(px, pz) - 0.01, pz], size: isFern === 1 ? random.between(0.6, 1.1) : random.between(0.5, 1.25), turn: random.between(0, 6.28), tilt: [random.around(0.25), random.around(0.25)] });
    }
  }
  const leaf = { dark: [0.03, 0.08, 0.022], light: [0.1, 0.18, 0.05], through: [0.08, 0.12, 0.02] } as const;
  plantUndergrowth(stage, 'herb', herbs, leaf, 71);
  plantUndergrowth(stage, 'fern', ferns, leaf, 72);

  const ash = growTree({ trunk: 3.4, girth: 0.34, lean: [0.5, 0.2], limbs: 7, boughs: 5, twigs: 4, limbMetres: 3.4, boughMetres: 1.6, twigMetres: 0.8, gnarl: 0.9, leaves: 60, spray: 0.5, leafMetres: 0.13, around: 14, roots: 4 }, 97);
  plantTrees(stage, ash, [[-9.5, 0.3, -14, 1.25, 1], [9.8, 1, -20, 1.35, 3.1], [11.5, 0.1, -10.5, 1.05, 5.2], [-3.2, 1.2, -29.5, 1.15, 4.4]], { dark: [0.015, 0.03, 0.012], light: [0.06, 0.085, 0.022], through: [0.11, 0.085, 0.02], strength: 0.8 }, null, false);
  const [shady, dusky] = [{ dark: [0.015, 0.03, 0.012], light: [0.06, 0.085, 0.022], through: [0.11, 0.085, 0.02], strength: 0.8 } as const, '#1c2b22'];
  for (const places of [[[12.5, 0, 0.5, 1.1, 2], [17.5, 0, -6, 1.3, 4], [18.5, 0, 5.5, 1.2, 0.7]], [[-11.5, 0, 15, 1.2, 3], [5.6, 0, 17, 1.3, 1.2], [1.5, 0, 31, 1.35, 5]], [[-13.5, 0, 0.5, 1.3, 2.4], [-16, 0, -8, 1.2, 0.2]]] as const) plantTrees(stage, ash, places, shady, null, false);
  for (const [index, places] of ([[[24, 0, -12, 11], [27, 0, -3, 13], [25, 0, 9, 10], [31, 0, 3, 14]], [[-13, 0, 27, 11], [8.5, 0, 28, 10], [13, 0, 24, 12.5], [-6, 0, 36, 13], [17, 0, 17, 11]], [[-21, 0, -3, 12], [-24, 0, 6, 11], [-19, 0, 14, 10]]] as const).entries()) plantConifers(stage, places, dusky, 45 + index, false, 0, true);
  plantConifers(stage, [[4.6, 1.4, -34, 9], [7.4, 1.6, -38, 11.5], [-7.5, 1.4, -36, 10], [-11, 1.4, -33, 8], [12, 1.5, -36, 10]], '#1c2b22', 31, false, 0, true);
}
