import { DoubleSide, Matrix4, Vector3 } from 'three/webgpu';
import { float, max, mix, smoothstep, vec3 } from 'three/tsl';
import type { Float, Vec3 } from '../surface/nodes/types';
import { plume } from './air';
import { BOAT, buildBoat } from './boat';
import { BEAM, barrel, moved, timberBetween, turned } from './carpentry';
import { addCloth, addTube, curve } from '../shapes/tubes';
import { plantGrass, strewn, type Blade } from './grass';
import { Yard, buildHouse, lantern, raiseYard, weathered } from './homestead';
import { plantConifers, raiseHills } from './horizon';
import { carved, cloud, drift, ground, local, mixLayers, paint, piece, raise, tinted, worldNormal, worldPosition, wrapped } from './layers';
import { Random, fractal, smoothstep as step } from '../shapes/noise';
import { Sculpture, addBlock, addFlagstone, addStone, terrain } from '../shapes/sculpture';
import type { SceneStage } from './stage';
import { basket } from '../shapes/basket';
import { coil, pail, woodpile } from './stores';
import { growTree } from '../shapes/tree';
import { plantTrees } from './trees';
import { plantUndergrowth, type Plant } from './undergrowth';
import { layWater } from './water';

const TOP = 0.62;
/** The jetty's sides, and where it runs ashore. */
const SIDES = [-0.95, 1.35] as const;
const LANDING = -9.4;
const HOUSE = [3.3, -21.5] as const;
const SUN = [-0.62, 0.3, -0.78] as const;

/** How far inland a place lies, in metres; below 0 is lake. */
function inland(x: number, z: number): number {
  const shore = 8.3 + Math.max(-x - 2.5, 0) ** 1.25 * 1.15 - Math.max(x - 3.5, 0) * 0.62 + fractal(x * 0.22, 0, z * 0.1, 13, 3) * 2.2;
  return -z - shore;
}

function way(z: number): number {
  return 0.25 + (HOUSE[0] - 1.6) * step(-9, -17.5, z);
}

function lie(x: number, z: number): number {
  const d = inland(x, z);
  const bank = d > 0 ? 0.13 * d - 0.0032 * Math.min(d, 20) ** 2 + 0.18 * step(1.2, 2.6, d) : 0.24 * d;
  const rough = fractal(x * 0.6, 3, z * 0.6, 17, 4) * 0.16 * step(0, 3, d) + fractal(x * 0.14, 5, z * 0.14, 19, 2) * 0.7 * step(4, 16, d);
  // A holm out in the lake, where the jetty's end looks.
  const holm = z > 8 ? 4.4 * step(1.15, 0.1, Math.hypot((x + 13) / 11, (z - 36) / 7) + fractal(x * 0.18, 2, z * 0.18, 25, 3) * 0.5) : 0;
  return Math.max(bank, -2.4) + holm + rough - 0.05 * step(0.75, 0.25, Math.abs(x - way(z)));
}

/** A lakeside jetty at sunrise: worn boards lead past a moored boat to a longhouse on the bank. */
export async function deck(stage: SceneStage): Promise<void> {
  const [timber, stone, loam, turf, pebble] = [
    await stage.bake('norse-timber', 2048), await stage.bake('norse-hewn', 1024), await stage.bake('norse-loam', 1024), await stage.bake('norse-turf', 1024), await stage.bake('norse-boulder', 512)
  ];
  stage.view({ position: [0.62, 2.12, 2.5], yaw: 6.5, pitch: -3.5, fov: 57, orbit: { far: 1.3 } });
  const random = new Random(29);
  const yard = new Yard();

  // Boards across the jetty, split from different trees: no two as wide or as long, some lifted, one gone.
  const boards = new Sculpture();
  const nails = new Sculpture();
  let z = 3;
  let index = 0;
  while (z > LANDING) {
    const wide = random.between(0.13, 0.29);
    const isLost = index === 27;
    const [left, right] = [SIDES[0] - 0.08 + random.around(0.07), SIDES[1] + 0.08 + random.around(0.07)];
    if (!isLost) {
      const near = Math.min(Math.max((3 - z) / 4, 1), 3.5);
      const at = new Matrix4().makeRotationY(random.around(0.014)).multiply(new Matrix4().makeRotationZ(random.around(0.005))).setPosition((left + right) / 2, TOP - 0.028 + random.around(0.006), z - wide / 2);
      at.multiply(new Matrix4().makeRotationX(-Math.PI / 2 + random.around(0.014)));
      addBlock(boards, at, [right - left, wide - random.between(0.006, 0.016), 0.056], { bevel: 0.009, spacing: 0.018 * near, lumps: 0.006, lumpMetres: 0.35, chips: 0.007, chipMetres: 0.09, bevelSteps: 2 }, 100 + index);
      for (const x of [SIDES[0] + 0.12, SIDES[1] - 0.12]) for (const dz of wide > 0.18 ? [-0.27, 0.24] : [0.03]) addStone(nails, [x + random.around(0.02), TOP + 0.002, z - wide / 2 + dz * wide], 0.0085, 6, 700 + index, 0.4);
    }
    z -= wide;
    index += 1;
  }
  // Behind the viewer it runs on to its end in deep water.
  const outer = new Random(31);
  const [hind, lashed] = [new Sculpture(), new Yard()];
  for (let from = 3 + 0.2; from < 7.4;) {
    const wide = outer.between(0.13, 0.29);
    const [left, right] = [SIDES[0] - 0.08 + outer.around(0.07), SIDES[1] + 0.08 + outer.around(0.07)];
    const at = new Matrix4().makeRotationY(outer.around(0.014)).setPosition((left + right) / 2, TOP - 0.028 + outer.around(0.006), from + wide / 2 - 0.2).multiply(new Matrix4().makeRotationX(-Math.PI / 2 + outer.around(0.014)));
    addBlock(hind, at, [right - left, wide - outer.between(0.006, 0.016), 0.056], { bevel: 0.009, spacing: 0.03, lumps: 0.006, lumpMetres: 0.35, chips: 0.007, chipMetres: 0.09, bevelSteps: 2 }, 1100 + Math.round(from * 50));
    from += wide;
  }
  for (const x of [SIDES[0] + 0.12, SIDES[1] - 0.12]) timberBetween(lashed.wood, [x, TOP - 0.16, 7.1], [x, TOP - 0.16, 3], 0.16, 0.2, 1160, { ...BEAM, spacing: 0.1 });
  for (const [x, pz, high] of [[-1.1, 4.1, 0.4], [1.5, 3.3, 0.75], [-1.1, 7, 1.3], [1.5, 7.05, 0.9]] as const) addTube(lashed.wood, [-2.2, -0.6, 0.1, TOP + high - 0.03, TOP + high].map((y) => new Vector3(x + outer.around(0.012), y, pz)), (t) => t === 1 ? 0.095 : 0.11, { sawn: true, around: 24, lumps: 0.016, lumpMetres: 0.16, flutes: 0.03, fluteCount: 4 }, Math.round(pz * 10) + 1300);
  coil(lashed, moved(-0.45, TOP, 6.2), 0.24, 7, 1410);
  basket(lashed, moved(0.85, TOP, 6.4), 0.24, 0.3, 1430);
  await raiseYard(stage, lashed, { timber, stone, loam }, { wood: [{ layer: 'dirt', amount: 0.25 }], woodTint: [0.98, 0.95, 0.92] });
  for (const x of [SIDES[0] + 0.12, SIDES[1] - 0.12]) timberBetween(yard.wood, [x, TOP - 0.16, 3], [x, TOP - 0.16, LANDING], 0.16, 0.2, 60, { ...BEAM, spacing: 0.1 });

  // Piles in unequal pairs. Those at the mooring stand tall.
  for (const [x, pz, high, girth] of [[-1.1, 0.35, 0.95, 0.115], [-1.12, -4.1, 0.62, 0.1], [-1.08, -7.6, 0.95, 0.105], [1.5, -1.65, 0.5, 0.1], [1.52, -4.9, 1.85, 0.11], [1.47, -8.3, 0.35, 0.09]] as const) {
    const lean = random.around(0.05);
    addTube(yard.wood, [-1.9, -0.6, 0.1, TOP + high - 0.03, TOP + high].map((y) => new Vector3(x + lean * y * 0.4, y, pz + random.around(0.008))), (t) => t === 1 ? girth * 0.86 : girth, { sawn: true, around: 26, lumps: 0.016, lumpMetres: 0.16, flutes: 0.03, fluteCount: 4 }, Math.round(pz * 10) + 300);
  }
  const wrap = (x: number, y: number, pz: number, girth: number, turns: number, seed: number): void => addTube(yard.straw, Array.from({ length: turns * 60 + 1 }, (_, step) => {
    const angle = step / 60 * Math.PI * 2;
    return new Vector3(x + Math.cos(angle) * girth, y + step / 60 * 0.034 + 0.004 * Math.sin(angle * 2.3), pz + Math.sin(angle) * girth);
  }), () => 0.0175, { around: 12, flutes: 0.2, fluteCount: 3, twist: 26, tone: 0.45 }, seed);
  wrap(-1.08, TOP + 0.5, 0.35, 0.137, 5, 400);
  wrap(-1.09, TOP + 0.24, -4.1, 0.122, 4, 401);

  const planks = new Sculpture();
  const boat = new Matrix4().makeRotationY(0.13).multiply(new Matrix4().makeRotationZ(0.035)).setPosition(-2.42, -0.2, -2.6);
  buildBoat(planks, yard, boat, 500);
  // Painters, slack between stem and post.
  const prow = new Vector3(0, 1.05, BOAT.long + 0.02).applyMatrix4(boat);
  const stern = new Vector3(0, 0.85, -BOAT.long - 0.02).applyMatrix4(boat);
  addTube(yard.straw, curve([[-1.2, TOP + 0.58, 0.32], [(prow.x - 1.2) / 2, Math.min(prow.y, TOP + 0.5) - 0.24, (prow.z + 0.32) / 2], [prow.x, prow.y, prow.z]], 60), () => 0.0165, { around: 12, flutes: 0.2, fluteCount: 3, twist: 26, tone: 0.45 }, 402);
  addTube(yard.straw, curve([[-1.2, TOP + 0.3, -4.1], [(stern.x - 1.2) / 2, 0.36, (stern.z - 4.1) / 2], [stern.x, stern.y, stern.z]], 60), () => 0.0165, { around: 12, flutes: 0.2, fluteCount: 3, twist: 26, tone: 0.45 }, 403);

  // The day's gear, all in one corner by the tall post.
  coil(yard, moved(0.98, TOP, -1.75), 0.23, 8, 410);
  barrel(yard, [1.08, TOP, -4.35], 0.72, 420);
  basket(yard, moved(0.66, TOP, -4.75), 0.23, 0.3, 430);
  pail(yard, turned(1.12, TOP, -3.72, 0.7), 0.26, 440);
  timberBetween(yard.wood, [1.52, TOP + 1.72, -4.86], [0.92, TOP + 1.78, -4.82], 0.06, 0.075, 450, { ...BEAM, spacing: 0.04, bevel: 0.012 });
  lantern(stage, yard, [1.0, TOP + 1.72, -4.82], 0.165, 5, 460, true);
  for (const [lean, foot] of [[0.12, -5.15], [0.03, -5.32]] as const) {
    addTube(yard.wood, [new Vector3(1.0 + lean, TOP, foot), new Vector3(1.4 + lean, TOP + 1.1, foot + 0.16), new Vector3(1.62 + lean, TOP + 1.75, foot + 0.25)], () => 0.022, { around: 9 }, 470);
    timberBetween(yard.wood, [1.6 + lean, TOP + 1.7, foot + 0.24], [1.84 + lean, TOP + 2.42, foot + 0.34], 0.022, 0.14, 471, { ...BEAM, spacing: 0.05, bevel: 0.009 });
  }

  buildHouse(yard, {
    at: [HOUSE[0], lie(...HOUSE) - 0.05, HOUSE[1]], yaw: -0.36, width: 6.2, depth: 12, wall: 2.3, rise: 3.7, plinth: 0.5, walls: 'planks', roof: 'shingle', over: [0.85, 0.7], coarse: 1.5, carved: true, seed: 71,
    openings: [
      { face: 'front', x: 0, y: 0.48, width: 1.25, height: 1.95, isDoor: true }, { face: 'front', x: 0, y: 3.4, width: 0.8, height: 0.75, light: 1 },
      { face: 'front', x: -1.95, y: 1.25, width: 0.62, height: 0.7, light: 1 }, { face: 'left', x: 2.2, y: 1.2, width: 0.62, height: 0.7, light: 1 }, { face: 'left', x: -1.6, y: 1.2, width: 0.62, height: 0.7 }
    ]
  });
  plume(stage, [5, lie(...HOUSE) + 5.9, -25], 7, 3.6, [0.5, 0.45, 0.46], 0.3, 5);
  woodpile(yard, turned(0.55, lie(0.55, -17.1), -17.1, -0.3), 1.9, 1, 0.45, 480);
  // The boat's own sail and yard, hung to dry on a rail above where she is hauled out, her spare gear beneath.
  const sail = new Sculpture();
  const [rx, rz] = [-3.6, -14.6];
  for (const side of [-1, 1]) timberBetween(yard.wood, [rx + side * 1.25, lie(rx, rz) - 0.2, rz + side * 0.3], [rx + side * 1.2, lie(rx, rz) + 1.75, rz + side * 0.3], 0.09, 0.09, 490 + side, BEAM);
  timberBetween(yard.wood, [rx - 1.5, lie(rx, rz) + 1.68, rz - 0.36], [rx + 1.5, lie(rx, rz) + 1.74, rz + 0.36], 0.07, 0.07, 495, BEAM);
  addCloth(sail, turned(rx + 0.1, lie(rx, rz) + 1.7, rz + 0.06, -0.24), 1.9, 1.15, 3, 0.05, 496);
  timberBetween(yard.wood, [rx - 1.75, lie(rx, rz) + 1.77, rz - 0.36], [rx + 1.7, lie(rx, rz) + 1.83, rz + 0.44], 0.075, 0.075, 497, BEAM);
  coil(yard, moved(rx + 0.55, lie(rx + 0.55, rz + 0.55), rz + 0.55), 0.25, 7, 498);
  for (const x of [-0.2, 0.05]) timberBetween(yard.wood, [rx + 1.32 + x, lie(rx + 1.5, rz + 0.8), rz + 0.75], [rx + 1.05 + x, lie(rx, rz) + 1.9, rz + 0.28], 0.05, 0.05, 499, { ...BEAM, spacing: 0.06, bevel: 0.016 });
  // In the boat: the morning's catch basket, a bailer, and a line made ready.
  basket(yard, boat.clone().multiply(moved(0.2, 0.2, -0.75)), 0.2, 0.26, 4970);
  pail(yard, boat.clone().multiply(new Matrix4().makeRotationZ(0.5).setPosition(-0.2, 0.22, 0.45)), 0.2, 4980);
  coil(yard, boat.clone().multiply(moved(0, 0.47, 1.2)), 0.16, 6, 4990);
  stage.add(sail.geometry(), (material) => {
    const seam = smoothstep(float(0.03), float(0.012), local.x.mul(2.1).fract().sub(0.5).abs());
    material.colorNode = mix(vec3(0.34, 0.27, 0.18), vec3(0.17, 0.12, 0.075), seam.max(smoothstep(float(-0.1), float(0.5), cloud(1.6, 11)).mul(0.6))).mul(cloud(2.3, 7).mul(0.4).add(0.9));
    material.roughness = 0.95;
    material.side = DoubleSide;
  });

  await raiseYard(stage, yard, { timber, stone, loam }, {
    wood: [{ layer: 'dirt', amount: 0.25 }, { layer: 'damp', amount: smoothstep(float(0.5), float(0.15), worldPosition.y).mul(0.8) as never, riseMetres: 0.35 }, { layer: 'moss', amount: smoothstep(float(0.7), float(0.1), worldPosition.y).mul(0.3) as never }],
    roof: [{ layer: 'moss', amount: smoothstep(float(-0.1), float(0.5), cloud(0.4, 91)).mul(0.55).add(0.08) as never }], woodTint: [0.98, 0.95, 0.92]
  });

  // Weather and feet have silvered the boards; the planks' edges stay dark and wet.
  let trod = weathered(carved(timber, 1.3, 0.8), [1.12, 1.2, 1.28]);
  const worn = smoothstep(float(0.85), float(0.2), worldPosition.x.sub(0.2).abs().add(cloud(1.3, 7).mul(0.4))).toVar();
  trod = { ...tinted(trod, worn.mul(0.35).add(0.78) as unknown as Float), roughness: trod.roughness.sub(worn.mul(0.12)) as unknown as Float };
  const grey = trod.colour.r.mul(0.4).add(trod.colour.g.mul(0.6));
  trod = { ...trod, colour: mix(trod.colour, vec3(1.1, 1.04, 0.95).mul(grey).mul(1.15), 0.5) as unknown as Vec3 };
  const splits = drift(1, 51, vec3(local.x.mul(1.1), local.y.mul(34), piece.x.mul(40)) as unknown as Vec3).add(drift(1, 53, vec3(local.x.mul(3), local.y.mul(90), piece.x.mul(20)) as unknown as Vec3).mul(0.4)).toVar();
  const open = smoothstep(float(0.34), float(0.52), splits).mul(smoothstep(float(0.2), float(0.6), piece.y.add(cloud(1.7, 55).mul(0.3))));
  trod = raise(tinted(trod, open.mul(-0.7).add(1) as unknown as Float), open.mul(-0.006) as unknown as Float);
  stage.add(boards.geometry(), await stage.coat(trod, [{ layer: 'dirt', amount: 0.3 }, { layer: 'moss', amount: smoothstep(float(0.75), float(1.35), worldPosition.x.sub(0.2).abs()).mul(0.5).mul(smoothstep(float(-0.2), float(0.4), cloud(0.9, 57))) as never }, { layer: 'wet', amount: smoothstep(float(0.05), float(0.5), cloud(0.75, 59)).mul(0.42) as never }]));
  stage.add(hind.geometry(), trod, false);
  stage.add(nails.geometry(), (material) => {
    material.colorNode = vec3(0.09, 0.055, 0.04);
    material.roughness = 0.55;
    material.metalness = 0.6;
  });
  stage.add(planks.geometry(), (material) => {
    const tarred = tinted(weathered(carved(timber, 1.1, 1)), vec3(0.72, 0.6, 0.5) as unknown as Vec3);
    material.colorNode = mix(tarred.colour, vec3(0.07, 0.15, 0.16).mul(cloud(5, 3).mul(0.5).add(1)), smoothstep(float(0.8), float(0.84), worldPosition.y.add(0).sub(local.x.abs().pow(3).mul(0.022)).add(0.36)).mul(smoothstep(float(0.35), float(0.05), cloud(6, 91))).mul(0.85));
    material.roughness = 0.55;
    material.side = DoubleSide;
  });

  await bank(stage, { loam: ground(loam, 1.4), turf: ground(turf, 1.2), pebble: wrapped(pebble, 1.2, 1.5) }, random);
  const [cos, sin] = [Math.cos(0.13), Math.sin(0.13)];
  const [bx, bz] = [worldPosition.x.add(2.42), worldPosition.z.add(2.6)];
  const afloat = vec3(bx.mul(cos).sub(bz.mul(sin)), 0, bx.mul(sin).add(bz.mul(cos)));
  layWater(stage, {
    level: 0, kept: smoothstep(float(0), float(0.02), afloat.x.abs().sub(float(0.6).mul(afloat.z.div(BOAT.long * 0.9).abs().clamp(0, 1).pow(2.3).oneMinus().pow(1.05)))).max(smoothstep(float(0.89), float(0.91), afloat.z.div(BOAT.long).abs())) as unknown as Float, centre: [0, 0], size: [420, 420], sharpness: 0.5, ripples: 1.15, stretch: 2.6, bend: 0.02, body: [0.02, 0.045, 0.05], murk: 0.72, least: 0.05
  });

  stage.sky('#3f74b4', '#dcc3ae', '#38484c', 0.72, { colour: '#ffd9a0', direction: SUN, strength: 0.72, tightness: 24, veils: true }, { colour: '#ffe6cc', shade: '#8494ae', amount: 0.75, seed: 31 });
  raiseHills(stage, { near: 75, far: 150, foot: -0.6, rise: 20, hills: 0.13, from: 75, to: -60, low: '#3a4d2e', high: '#66703c', trees: 900, treeMetres: 8, leaf: '#1d2f22', seed: 41, treesFrom: 0.02 });
  raiseHills(stage, { near: 170, far: 285, foot: 0, rise: 82, hills: 0.16, from: 75, to: -60, low: '#4a5f5c', high: '#8791a0', trees: 420, treeMetres: 11, leaf: '#26393a', seed: 47 });
  stage.sun('#ffc58c', 5.2, SUN, [0.4, 0, -8], 17, 1.8, 0.03);
  stage.fill('#a8c4ea', '#4c5046', 0.75);
  stage.haze('#c3c2c0', 0.006, 0.02, 8, 0.6);
  stage.compose({
    exposure: 0.92, shadows: [0.92, 1, 1.07], highlights: [1.03, 1, 0.95], lift: [0.008, 0.014, 0.02], contrast: 1.09, saturation: 1.03, occlusion: 0.85, occlusionMetres: 0.25, occlusionSamples: 8, bloom: 0.13, bloomThreshold: 1.1
  }, { glows: yard.glows, mist: { colour: '#e2d3c4', density: 0.03, height: 0.7, level: 0, banks: 0.09 } });
}

type Ground = ReturnType<typeof ground>;

/** Shingle at the water's edge, then turf, with reeds, flags and birches where each would stand. */
async function bank(stage: SceneStage, { loam, turf, pebble }: Record<'loam' | 'turf' | 'pebble', Ground>, random: Random): Promise<void> {
  const sandy = tinted(loam, vec3(1.9, 1.65, 1.35) as unknown as Vec3);
  const sod = tinted(turf, mix(vec3(0.95, 1, 0.8), vec3(1.5, 1.25, 0.8), smoothstep(float(-0.3), float(0.4), cloud(0.2, 23))) as unknown as Vec3);
  const bare = smoothstep(float(0.35), float(0.65), max(paint.x, paint.y).add(cloud(3, 3).mul(0.25)));
  let soil = mixLayers(sod, sandy, bare as unknown as Float);
  const soaked = smoothstep(float(0.16), float(0.02), worldPosition.y.add(cloud(2, 61).mul(0.05)));
  soil = { ...tinted(soil, soaked.mul(-0.5).add(1) as unknown as Float), roughness: mix(soil.roughness, float(0.55), soaked.mul(0.8)) as unknown as Float };
  const masks = (x: number, z: number): readonly [number, number, number, number] => [step(2.3, 0.8, inland(x, z) + fractal(x * 0.7, 2, z * 0.7, 21, 3) * 1.6) * (z > 8 && x < 10 ? step(0.7, 0.15, lie(x, z)) : 1), step(0.95, 0.35, Math.abs(x - way(z)) + fractal(x, 4, z, 23, 2) * 0.3) * step(0, -6, z), 0, 0];
  stage.add(terrain({ x: [-115, 115], z: [-110, 3] }, 860, 620, lie, 2.6, masks, 1.5), soil);
  stage.add(terrain({ x: [-115, 115], z: [115, 2.9] }, 460, 320, lie, 1.6, masks, 1.6), soil);

  const stones = new Sculpture();
  for (let index = 0; index < 2600; index += 1) {
    const x = random.around(12) + 1;
    const z = -7 - 12 * random.next();
    const d = inland(x, z);
    if (d < -0.9 || d > 2.2 || random.next() > step(2.3, 0.4, d) * (0.45 + fractal(x * 0.6, 0, z * 0.6, 27, 2) * 1.6)) continue;
    const radius = 0.02 + 0.13 * random.next() ** 4;
    addStone(stones, [x, lie(x, z) + radius * 0.2, z], radius, radius > 0.06 ? 14 : 7, index + 3000, random.between(0.45, 0.75));
  }
  for (const [sx, sz, radius] of [[-2.5, -9.4, 0.42], [-3.25, -9.9, 0.27], [2.6, -8.3, 0.36], [3.05, -7.7, 0.2], [-6.2, -13.4, 0.6], [6.4, -6.8, 0.55], [7.2, -6.1, 0.34]] as const) addStone(stones, [sx, Math.max(lie(sx, sz), -0.12) + radius * 0.22, sz], radius, 60, Math.round(sx * 100) + 9000, 0.7);
  // Broad stones let into the bank carry the jetty's last boards on to the path.
  for (let index = 0; index < 15; index += 1) {
    const sz = LANDING - 0.05 - index * 0.62;
    const sx = way(sz) + random.around(0.22);
    const sides = Array.from({ length: 7 }, (_, side): [number, number] => [side / 7 * 6.28 + random.around(0.3), random.between(0.24, 0.42)]);
    addFlagstone(stones, [sx, lie(sx, sz) + 0.055, sz], sides, { bevel: 0.05, thickness: 0.1, lumps: 0.014, lumpMetres: 0.3, chips: 0.03, around: 44, rings: 9 }, 9200 + index);
  }
  const rock = tinted(pebble, piece.x.mul(0.6).add(0.55) as unknown as Float);
  stage.add(stones.geometry(), await stage.coat({ ...tinted(rock, soaked.mul(-0.5).add(1) as unknown as Float), roughness: mix(rock.roughness, float(0.25), soaked.mul(0.8)) as unknown as Float }, [{ layer: 'moss', amount: smoothstep(float(0.1), float(0.6), worldPosition.y).mul(smoothstep(float(0.2), float(0.8), worldNormal.y)).mul(0.4) as never }]));

  const blades: Blade[] = [];
  const reeds: Blade[] = [];
  const round: Blade[] = [];
  const [west, east] = [(z: number): number => -5 + z * 1.3, (z: number): number => 7 - z * 0.85];
  function* places(): Generator<readonly [number, number, Blade[]]> {
    for (let index = 0; index < 190000; index += 1) {
      const z = -6 - 52 * random.next() ** 1.6;
      yield [random.between(west(z), east(z)), z, blades];
    }
    for (const [count, near, far] of [[110000, 5, 30], [70000, 26, 62]] as const) {
      for (const [x, z] of strewn(random, count, [0.6, 2.5], near, far, 1.05)) if (z > -6 || x < west(z) || x > east(z)) yield [x, z, round];
    }
  }
  for (const [x, z, into] of places()) {
    const isHolm = z > 8 && x < 10;
    const d = isHolm ? (lie(x, z) - 0.25) * 3 : inland(x, z);
    if (d < 0.7 || random.next() > step(0.7, 2.6, d + fractal(x * 0.7, 2, z * 0.7, 21, 3) * 1.6)) continue;
    const trodden = z > -7 ? 1 : step(0.35, 1.1, Math.abs(x - way(z)));
    const patch = fractal(x * 0.35, 7, z * 0.35, 48, 3) * 1.3 + (fractal(x * 1.4, 8, z * 1.4, 49, 2) > 0.16 ? 0.22 : 0);
    if (random.next() > trodden * (0.75 + patch * 1.6)) continue;
    const away = Math.hypot(x, z - 2);
    into.push({ root: [x, lie(x, z) - 0.02, z], height: random.between(0.16, 0.36) * (1 + patch * 1.6), heading: 0.6 + patch * 4 + random.around(1.1), lean: random.between(0.15, 0.7), width: 0.007 + (into === round ? 0.004 : 0) + Math.max(away - 9, 0) * (into === round ? 0.0009 : 0.0006), tone: Math.min(Math.max(random.next() * 0.7 + 0.15 + patch, 0), 1) });
  }
  // Reeds stand in beds of their own, not in a fringe.
  for (const [cx, cz, rx, rz, count] of [[3.9, -5.4, 1.5, 1.3, 520], [6.6, -3.9, 1.8, 1.1, 520], [-5.4, -11.2, 1.6, 0.9, 420], [-7.6, -11.9, 1.1, 0.6, 130], [-9, -13.8, 1.5, 0.7, 170], [-9.4, -17, 3.2, 1.6, 700], [3, -7.3, 0.5, 0.4, 90], [-13.5, -20.5, 3, 1.5, 520], [-21, -31, 5, 2.2, 700], [10.5, -1.6, 2.2, 1.3, 460], [14.5, 1.6, 2.4, 1.4, 420], [-6.5, 30.5, 3.4, 1.4, 420]] as const) {
    for (let index = 0; index < count; index += 1) {
      const [a, out] = [random.between(0, 6.28), 0.62 * Math.sqrt(-Math.log(1 - random.next() * 0.985))];
      // Thick at heart, thinning raggedly into open water.
      const [x, z] = [cx + Math.cos(a) * out * rx, cz + Math.sin(a) * out * rz];
      if (out > 0.45 && fractal(x * 1.1, 5, z * 1.1, 29, 2) < (out - 0.9) * 0.4) continue;
      const foot = lie(x, z);
      // They give out by degrees as the bed falls away.
      if (foot > 0.25 || random.next() > step(-1.6, -0.55, foot + fractal(x * 0.9, 1, z * 0.9, 31, 2) * 0.7)) continue;
      reeds.push({ root: [x, foot, z], height: -foot + random.between(0.7, 1.75) * step(-2.4, -0.7, foot) * Math.max(1.15 - out * 0.5, 0.45), heading: 0.4 + random.around(0.9), lean: random.between(0.05, 0.4), width: random.between(0.007, 0.013), tone: random.next() });
    }
  }
  const sward = { root: [0.04, 0.09, 0.03], middle: [0.16, 0.28, 0.06], tip: [0.36, 0.44, 0.13], dry: [0.52, 0.4, 0.17], dryness: 0.26, glow: 0.04, through: [0.42, 0.52, 0.1] } as const;
  plantGrass(stage, blades, sward);
  plantGrass(stage, round, sward, false, [0.6, 2.5]);
  plantGrass(stage, reeds, { root: [0.06, 0.09, 0.03], middle: [0.17, 0.25, 0.07], tip: [0.42, 0.38, 0.16], dry: [0.5, 0.38, 0.18], dryness: 0.42, glow: 0.03, through: [0.5, 0.45, 0.12] });

  const plants = (list: ReadonlyArray<readonly [number, number, number, number]>, low: number, high: number): Plant[] => list.flatMap(([cx, cz, spread, count]) => Array.from({ length: count }, (): Plant => {
    const [a, out] = [random.between(0, 6.28), spread * Math.sqrt(random.next())];
    const [x, z] = [cx + Math.cos(a) * out, cz + Math.sin(a) * out];
    return { at: [x, lie(x, z) - 0.01, z], size: random.between(low, high), turn: random.between(0, 6.28), tilt: [random.around(0.2), random.around(0.2)] };
  }));
  plantUndergrowth(stage, 'fern', plants([[-2.1, -12.4, 0.9, 8], [-5.6, -15.8, 1.2, 9], [5.4, -10.5, 1.1, 9]], 0.8, 1.4), { dark: [0.03, 0.085, 0.02], light: [0.07, 0.15, 0.03], through: [0.12, 0.2, 0.025] }, 61);
  plantUndergrowth(stage, 'daisy', plants([[-1.6, -11.3, 0.7, 26], [2.3, -11.6, 0.8, 22], [-4.6, -13.4, 1.1, 30]], 0.26, 0.46), { dark: [0.05, 0.12, 0.03], light: [0.2, 0.32, 0.08], through: [0.3, 0.45, 0.1], petal: [0.82, 0.8, 0.74], eye: [0.7, 0.42, 0.03] }, 63, 0.06);

  const birches = [0, 1, 2].map((kind) => growTree({ trunk: 4.6 + kind * 0.8, crown: 0.62, girth: 0.16 + kind * 0.025, lean: [0.6 - kind * 0.55, 0.3], limbs: 11 + kind, boughs: 4, twigs: 3, limbMetres: 1.75, boughMetres: 1.05, twigMetres: 0.7, gnarl: 0.65, leaves: 62, spray: 0.46, leafMetres: 0.12, around: 10, roots: 3 }, 130 + kind * 7));
  const stands = [[[-7.2, -18.5, 1.3, 0.3], [-13.5, -30, 1.7, 2]], [[-9.4, -21.5, 1.05, 1.2], [10.6, -15.5, 1.3, 4.4], [13.5, -24, 1.7, 0.9]], [[-6.1, -21.5, 1.2, 5], [13.4, -18.6, 1.5, 2.2]]] as const;
  const leafy = { dark: [0.025, 0.06, 0.016], light: [0.13, 0.2, 0.04], through: [0.24, 0.26, 0.035], strength: 1.1, isBirch: true } as const;
  for (const [index, places] of ([[[21, -9, 1.5, 1], [25, -2, 1.7, 3], [19.5, -15, 1.3, 5]], [[31, 7, 1.6, 2], [38, 14, 1.8, 4]], [[-10, 35, 1.1, 0.5], [-16.5, 37, 1.3, 2.4]]] as const).entries()) plantTrees(stage, birches[index]!, places.map(([x, z, scale, turn]) => [x, lie(x, z) - 0.05, z, scale, turn] as const), leafy, null, false);
  for (const [index, places] of ([[[27, -13, 12], [31, -8, 14], [33, -1, 11.5], [37, 3, 14], [24, -20, 11]], [[-13, 36.5, 7.5], [-14.8, 34.5, 5.5]]] as const).entries()) plantConifers(stage, places.map(([x, z, tall]) => [x, lie(x, z) - 0.2, z, tall] as const), '#2d4630', 45 + index, false, 0, true, '#3c5620');
  for (const [kind, places] of stands.entries()) plantTrees(stage, birches[kind]!, places.map(([x, z, scale, turn]) => [x, lie(x, z) - 0.05, z, scale, turn] as const), leafy, null, true);
  plantConifers(stage, ([[-15, -34, 10], [-18.5, -38, 13], [-11.5, -40, 8.5], [11.5, -33, 12.5], [15.5, -36, 10], [18.5, -31, 14], [8.6, -39, 9]] as const).map(([x, z, tall]) => [x, lie(x, z) - 0.2, z, tall] as const), '#2d4630', 31, false, 0, true, '#3c5620');
}
