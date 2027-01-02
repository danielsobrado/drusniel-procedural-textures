import { Matrix4, Mesh, MeshBasicNodeMaterial, PlaneGeometry, Vector3, type MeshStandardNodeMaterial } from 'three/webgpu';
import { float, max, mix, smoothstep, uv, vec3 } from 'three/tsl';
import type { Float, Vec3 } from '../surface/nodes/types';
import type { Glow, Shaft } from './atmosphere';
import { rockForm, slabForm } from './crags';
import { blow } from './dust';
import { FIRE, flame } from './flame';
import { addTube, addTurned } from '../shapes/tubes';
import { plantGrass, strewn, type Blade } from './grass';
import { plantConifers } from './horizon';
import { calmed, carved, cloud, drift, ground, mixLayers, paint, piece, tinted, worldNormal, worldPosition, wrapped } from './layers';
import { addMasonry } from './masonry';
import { Random, fractal, smoothstep as step } from '../shapes/noise';
import { Seats } from './seats';
import { Sculpture, addBlock, addBoulder, addStone, groundAndPatch, terrain, type BlockStyle } from '../shapes/sculpture';
import type { SceneStage, Triple } from './stage';
import { plantUndergrowth, type Plant, type PlantColours } from './undergrowth';
import { addLimbs, addRoot, addTrunk, hangFronds, plantCrowns, type Hung, type Trunk } from './wildwood';

const SUN = [-0.68, 0.33, -0.56] as const;
/** The barrow: its middle, its reach and height, and which way its door looks. */
const MOUND = [4.6, -14.6] as const;
const [REACH, RISE] = [6.4, 3.1];
const DOOR = -0.34;
const [DX, DZ] = [Math.sin(DOOR), Math.cos(DOOR)];
/** How far the door stands out from the barrow's middle, and half the width and the length of the passage. */
const FRONT = 3.9;
const [HALF, PASSAGE] = [0.72, 2.7];
const MEGALITH: BlockStyle = { bevel: 0.07, bevelSteps: 4, spacing: 0.045, lumps: 0.09, lumpMetres: 0.7, chips: 0.08, chipMetres: 0.3, scars: 0.03, scarMetres: 0.4 };

const PINE = { dark: [0.012, 0.035, 0.018], light: [0.055, 0.105, 0.035], through: [0.17, 0.2, 0.035], strength: 0.75 } as const;

/** A place seen from the barrow's door: metres to its right hand, and out in front of it. */
const doorway = (x: number, z: number): readonly [number, number] => [(x - MOUND[0]) * DZ - (z - MOUND[1]) * DX, (x - MOUND[0]) * DX + (z - MOUND[1]) * DZ - FRONT];
const byDoor = (u: number, v: number): readonly [number, number] => [MOUND[0] + u * DZ + (v + FRONT) * DX, MOUND[1] - u * DX + (v + FRONT) * DZ];

/** The trodden way, from the viewer's feet to the door. */
function pathAt(z: number): number {
  const [ex] = byDoor(0, 0.6);
  return 0.1 + (ex - 0.1) * step(-1, -10.4, z) + 0.75 * Math.sin(z * 0.42) * step(-10.4, -6, z) + 1.6 * Math.sin((z - 1) * 0.15) * step(1, 9, z);
}

function floorAt(x: number, z: number): number {
  return fractal(x * 0.11, 1, z * 0.11, 31, 3) * 1.1 + fractal(x * 0.5, 4, z * 0.5, 33, 3) * 0.16 + 0.05 * Math.max(Math.hypot(x, z) - 16, 0);
}

/** The barrow's own height over the ground it stands on. */
function heapAt(x: number, z: number): number {
  const from = Math.hypot(x - MOUND[0], z - MOUND[1]) / REACH;
  return RISE * Math.max(1 - (from + fractal(x * 0.4, 7, z * 0.4, 35, 3) * 0.12) ** 2, 0) ** 0.8;
}

function lie(x: number, z: number): number {
  const base = floorAt(x, z);
  const from = Math.hypot(x - MOUND[0], z - MOUND[1]) / REACH;
  const [u, v] = doorway(x, z);
  if (from > 1.5 && v > 6) return base - 0.05 * step(0.5, 0.15, Math.abs(x - pathAt(z))) * step(-12, -9, z);
  const level = floorAt(...byDoor(0, 0.5));
  const heap = heapAt(x, z);
  // The mound is cut back to a wall about its door, and a passage runs in behind it.
  const court = step(0.12, 0.3, v) * step(4.4, 1.6, Math.abs(u));
  const passage = step(HALF + 0.35, HALF + 0.2, Math.abs(u)) * step(-PASSAGE - 0.6, -PASSAGE - 0.4, v);
  const open = Math.max(court, v < 0.35 ? passage : 0);
  const flat = step(4.6, 1.5, Math.hypot(u, v * 0.8));
  const trod = 0.05 * step(0.5, 0.15, Math.abs(x - pathAt(z))) * (v > 0.3 ? 1 : 0);
  return base + (level - base) * flat + heap * (1 - open) - trod;
}

/** A barrow under old pines: low sun finds its door, where someone has left a light. */
export async function pinewood(stage: SceneStage): Promise<void> {
  const [bark, floor, outcrop, ore, barrow] = [
    await stage.bake('pinewood-bark', 2048), await stage.bake('pinewood-floor', 2048), await stage.bake('pinewood-outcrop', 2048), await stage.bake('pinewood-ore', 1024), await stage.bake('pinewood-barrow', 1024)
  ];
  stage.view({ position: [0, lie(0, 0) + 1.6, 0], yaw: -4, pitch: 5, fov: 58, orbit: { ahead: 4.5, far: 1.25 } });
  const random = new Random(19);
  const glows: Glow[] = [];
  const seats = new Seats(2.2, 5);

  // The pines. Those at hand have ribs, crawling roots and dead snags; those behind only stand.
  const [near, far] = [new Sculpture(), new Sculpture()];
  const boughs: Hung[] = [];
  const crowns: Array<readonly [number, number, number, number]> = [];
  const crowd: Array<readonly [number, number, number, number, number]> = [];
  const pine = (x: number, z: number, girth: number, seed: number, isNear: boolean): void => {
    const own = new Random(seed);
    const tall = 21 + own.between(-3, 4);
    const trunk: Trunk = {
      at: [x, lie(x, z), z], height: tall, girth, top: 0.34, lean: [own.around(1.1), own.around(1.1)], crook: 0.35, ribs: 5 + Math.floor(own.next() * 3), flare: 0.95, rise: 0.5, sharp: 2.4,
      around: isNear ? 72 : 26, rows: isNear ? 150 : 44, barkMetres: bark.tileMetres
    };
    const into = isNear ? near : far;
    const stem = addTrunk(into, trunk, seed);
    seats.add(x, z, girth * 1.25);
    crowd.push([x, z, girth, 0, 0]);
    if (isNear) {
      for (const [index, [heading, reach]] of stem.ribs.entries()) addRoot(into, [x + Math.cos(heading) * girth * 1.25, z + Math.sin(heading) * girth * 1.25], heading, girth * 2.6 * reach + 0.6, girth * 0.21, lie, seed * 5 + index);
    }
    // Snags low down, where the shade has killed them.
    addLimbs(into, trunk, stem, { from: 0.12, to: 0.36, count: isNear ? 9 : 5, metres: 1.5, shrink: 0.3, thick: isNear ? 0.045 : 0.08, climb: -0.08, crook: 0.2, forks: isNear ? 1 : 0 }, seed + 3);
    const away = Math.hypot(x, z);
    if (!isNear && away > 19) {
      crowns.push([x, lie(x, z) + tall * 0.02, z, tall * 1.06]);
      return;
    }
    const count = isNear ? 52 : 58;
    for (let index = 0; index < count; index += 1) {
      const share = 0.3 + 0.7 * (index + own.next()) / count;
      const at = stem.spine(share * tall);
      const heading = index * 2.4 + own.around(0.5);
      boughs.push({ at: [at.x, at.y, at.z], heading, size: (1.25 - share) * 4.6 * own.between(0.65, 1.2) + 0.5, droop: own.between(0.0, 0.42) });
    }
  };
  for (const [index, [x, z, girth]] of ([
    [-3.35, -4.3, 0.86], [-7.4, -9.4, 0.74], [-1.3, -15.8, 0.82], [9.9, -8.6, 0.9], [6.7, -4.2, 0.62], [-5.9, 2.6, 0.8], [3.7, 5.6, 0.78]
  ] as const).entries()) pine(x, z, girth, 400 + index * 11, true);
  const clear = (x: number, z: number, gap: number): boolean => crowd.every(([cx, cz, girth]) => Math.hypot(x - cx, z - cz) > gap + girth) && Math.abs(x - pathAt(z)) > 1.3 && Math.hypot(x - MOUND[0], z - MOUND[1]) > REACH + 0.8;
  for (let index = 0; index < 420 && crowd.length < 74; index += 1) {
    const [angle, away] = [random.between(0, Math.PI * 2), 9 + 33 * random.next() ** 0.8];
    const [x, z] = [Math.cos(angle) * away, Math.sin(angle) * away - 3];
    // Glades where the light comes from, thickets elsewhere.
    if (!clear(x, z, 1.7) || fractal(x * 0.09, 3, z * 0.09, 37, 2) < -0.2) continue;
    if (Math.abs(Math.atan2(-x, -z) - 0.88) < 0.09 && away < 30) continue;
    pine(x, z, random.between(0.34, 0.72), 600 + index, false);
  }
  const mossed = (from: number, most: number): never => smoothstep(float(from), float(from + 0.6), worldNormal.y.mul(0.55).add(cloud(1.1, 33).mul(0.7)).add(smoothstep(float(2.6), float(-0.3), worldPosition.y).mul(0.55))).mul(most) as never;
  const scaly = carved(bark, 1.5, 1, false, true);
  const plates = tinted(tinted(scaly, piece.x.mul(0.35).add(0.75).mul(cloud(0.5, 3).mul(0.3).add(1)) as unknown as Float), mix(vec3(0.62, 0.66, 0.7), vec3(1.05, 0.98, 0.9), smoothstep(float(0.5), float(7), worldPosition.y)) as unknown as Vec3);
  const moss = { layer: 'moss', deep: '#1a260c', body: '#41591c', tip: '#8a9c36', dryness: 0.12, thickness: 0.02 } as const;
  stage.add(near.geometry(), await stage.coat(plates, [{ ...moss, amount: mossed(0.25, 0.85) }]));
  stage.add(far.geometry(), plates);
  const isAtHand = ({ at }: Hung): boolean => Math.hypot(at[0], at[1] - 2, at[2]) < 11.5;
  const isFar = ({ at }: Hung): boolean => Math.hypot(at[0], at[2]) >= 13;
  hangFronds(stage, 'needled', boughs.filter(isAtHand), PINE, 73);
  hangFronds(stage, 'fineBough', boughs.filter((bough) => !isAtHand(bough) && !isFar(bough)), PINE, 74);
  hangFronds(stage, 'bough', boughs.filter((bough) => !isAtHand(bough) && isFar(bough)), PINE, 71, false);
  plantCrowns(stage, crowns, { bare: 0.34, girth: 0.17, taper: 0.62, boughs: 105, twigs: 10, hasTrunk: false }, { ...PINE, strength: 0.26 }, 77);

  // The barrow: kerb, dry-stone wings, and a door of three great stones.
  const door = new Matrix4().makeRotationY(DOOR).setPosition(...((): Triple => { const [x, z] = byDoor(0, 0); return [x, lie(...byDoor(0, 0.6)), z]; })());
  const at = (x: number, y: number, z: number, yaw = 0, tilt = 0): Matrix4 => door.clone().multiply(new Matrix4().makeRotationY(yaw)).multiply(new Matrix4().makeRotationZ(tilt)).setPosition(new Vector3(x, y, z).applyMatrix4(door));
  const [walls, stones] = [new Sculpture(), new Sculpture()];
  const crown = (x: number): number => Math.max(2.15 - 0.045 * x * x * 1.6 - 0.26 * Math.max(Math.abs(x) - 2, 0) ** 1.4 + 0.18 * fractal(x * 1.3, 2, 0, 41, 2), 0.2);
  for (const side of [-1, 1]) {
    const wing = at(side < 0 ? -4 : HALF + 0.42, -0.2, 0.58, 0);
    addMasonry(walls, wing, { width: 4 - HALF - 0.42, height: 2.6, thick: 0.45, stone: [0.52, 0.19], uneven: 0.4, bulge: 0.12, batter: 0.09, loose: 0.03, keep: (x, y) => y - 0.2 < crown(side < 0 ? x - 4 : x + HALF + 0.42) }, 700 + side);
    addMasonry(walls, at(side * HALF, -0.2, side < 0 ? 0.1 : -PASSAGE - 0.4, side < 0 ? Math.PI / 2 : -Math.PI / 2), { width: PASSAGE + 0.5, height: 1.9, thick: 0.3, stone: [0.5, 1 / 6], loose: 0.03 }, 710 + side);
  }
  addMasonry(walls, at(-HALF - 0.1, -0.2, -PASSAGE), { width: HALF * 2 + 0.3, height: 1.9, thick: 0.3, stone: [0.5, 1 / 6] }, 720);
  // Raw slabs, none of a size, each leaning on its neighbour.
  const slab = (matrix: Matrix4, half: Triple, seed: number, detail = 90): void => addBoulder(stones, matrix.multiply(new Matrix4().makeScale(...half)), detail, slabForm(seed, half, 6, true), seed);
  slab(at(-HALF - 0.3, 0.8, 0.66, 0.2, -0.07), [0.42, 1.36, 0.4], 730);
  slab(at(HALF + 0.34, 0.7, 0.7, -0.25, 0.09), [0.5, 1.24, 0.36], 731);
  slab(at(0.12, 2.1, 0.62, 0.05, -0.06), [1.75, 0.38, 0.78], 732, 120);
  slab(at(-1.75, 0.36, 1, 0.5, -0.2), [0.42, 0.85, 0.34], 733);
  slab(at(2.05, 0.3, 1.02, -0.4, 0.28), [0.5, 0.74, 0.36], 734);
  for (let cover = 0; cover < 3; cover += 1) addBlock(stones, at(random.around(0.1), 1.9 + random.around(0.04), -0.18 - cover * 0.92, random.around(0.1), random.around(0.03)), [2.1, 0.34, 0.9], MEGALITH, 740 + cover);
  addBlock(stones, at(0, -0.06, 0.95, 0.05), [1.3, 0.2, 0.6], { ...MEGALITH, bevel: 0.05, lumps: 0.03 }, 745);
  // One doorstone was dragged aside long ago and lies where it fell.
  slab(at(-1.75, 0.1, 2.35, 0.7).multiply(new Matrix4().makeRotationX(-1.36)), [0.55, 1.02, 0.2], 746);
  for (let index = 0; index < 34; index += 1) {
    const angle = index / 34 * Math.PI * 2 + random.around(0.07);
    const out = REACH * random.between(0.9, 0.99);
    const [x, z] = [MOUND[0] + Math.sin(angle) * out, MOUND[1] + Math.cos(angle) * out];
    const [u, v] = doorway(x, z);
    if ((Math.abs(u) < 3.4 && v > -1.4) || random.next() < 0.14) continue;
    const size = random.between(0.24, 0.62) * (index % 5 === 0 ? 1.35 : 1);
    addStone(stones, [x, lie(x, z) + size * 0.25, z], size, 26, 760 + index, random.between(0.6, 1.1));
    seats.add(x, z, size);
  }
  for (const [x, z, size] of [[-1.5, -5.6, 0.34], [-1.95, -6.2, 0.2], [-4.9, -7.2, 0.7], [-5.6, -6.7, 0.3], [2.6, -5.9, 0.24], [1.6, -8.3, 0.17], [-9.8, -14, 1.2], [12.6, -13.4, 1.5], [-2.2, 4.8, 0.7], [8.4, 3.4, 1.1], [-10, 7.5, 1.3]] as const) {
    addStone(stones, [x, lie(x, z) + size * 0.18, z], size, Math.round(26 + size * 44), Math.round(x * 90) + 800, 0.7);
    seats.add(x, z, size);
  }
  // Daylight dies a few steps in.
  const [ox, oz] = [worldPosition.x.sub(MOUND[0]), worldPosition.z.sub(MOUND[1])];
  const deep = ox.mul(DX).add(oz.mul(DZ)).sub(FRONT);
  const gloom = mix(float(1), smoothstep(float(-2.3), float(-0.3), deep).mul(0.995).add(0.005), smoothstep(float(HALF + 0.5), float(HALF + 0.25), ox.mul(DZ).sub(oz.mul(DX)).abs()).mul(smoothstep(float(2.1), float(1.9), worldPosition.y.sub(lie(...byDoor(0, 0.6)))))) as unknown as Float;
  const inShade = (dress: (material: MeshStandardNodeMaterial) => void) => (material: MeshStandardNodeMaterial): void => {
    dress(material);
    material.colorNode = vec3(material.colorNode as never).mul(gloom);
  };
  const grown = tinted(wrapped(outcrop, 1.35, 1.1), piece.x.mul(0.4).add(0.78).mul(gloom) as unknown as Float);
  stage.add(stones.geometry(), inShade(await stage.coat(grown, [{ ...moss, amount: smoothstep(float(0.2), float(0.85), worldNormal.y.add(cloud(1.6, 21).mul(0.6))).mul(0.75) as never }])));
  stage.add(walls.geometry(), inShade(await stage.coat(tinted(carved(barrow, 1.6), cloud(0.8, 5).mul(0.3).add(0.95).mul(gloom) as unknown as Float), [{ layer: 'dirt', amount: 0.3 }, { ...moss, amount: smoothstep(float(-0.15), float(0.5), cloud(1.2, 23)).mul(0.6) as never }])));

  // Past the reach of the flame nothing can be made out at all.
  const dark = new MeshBasicNodeMaterial({ fog: false, transparent: true });
  dark.colorNode = vec3(0.006, 0.0045, 0.003);
  dark.opacityNode = smoothstep(float(0.1), float(0.42), uv().y.add(cloud(3, 9).mul(0.06))).mul(0.94);
  const pit = stage.put(new Mesh(new PlaneGeometry(HALF * 2 + 0.2, 2.2), dark), false);
  pit.applyMatrix4(at(0, 0.95, -1.7));

  // Someone still comes: a hollowed stone holds a flame on the sill, and a second burns far in.
  const bowls = new Sculpture();
  const light = (x: number, y: number, z: number, size: number, seed: number): Triple => {
    const spot = new Vector3(x, y, z).applyMatrix4(door);
    addTurned(bowls, new Matrix4().setPosition(spot), [[0, 0], [size * 0.7, 0], [size, size * 0.5], [size * 0.95, size * 0.62], [size * 0.75, size * 0.5], [0, size * 0.35]], { around: 32, lumps: size * 0.12, lumpMetres: size * 0.6 }, seed);
    flame(stage, [spot.x, spot.y + size * 0.36, spot.z], size * 1.7, FIRE, seed);
    glows.push({ at: [spot.x, spot.y + size * 1.1, spot.z], colour: '#ff9a48', strength: 0.02, core: 0.16, reach: 0.7 });
    return [spot.x, spot.y + size * 1.5, spot.z];
  };
  stage.lamp('#ff9442', 13, light(0.36, 0.0, -0.75, 0.15, 5), true);
  stage.add(bowls.geometry(), tinted(wrapped(ore, 0.8, 2.2), 0.7), false);

  // A copper lode has broken through beside the path.
  const lode = new Sculpture();
  for (const [x, z, wide, tall, deeper, turn, seed] of [[4.15, -5.5, 1.15, 0.95, 0.85, 0.5, 3], [3.2, -4.95, 0.42, 0.34, 0.5, 1.4, 5], [5.25, -6.25, 0.7, 0.55, 0.8, 2.2, 7], [3.35, -6.3, 0.5, 0.28, 0.4, 0.2, 9]] as const) {
    const size: Triple = [wide, tall, deeper];
    addBoulder(lode, new Matrix4().makeRotationZ(random.around(0.15)).multiply(new Matrix4().makeRotationY(turn)).multiply(new Matrix4().makeScale(...size)).setPosition(x, lie(x, z) + tall * 0.45, z), wide > 1 ? 150 : 80, rockForm(900 + seed, 12, 0.07), 900 + seed);
    seats.add(x, z, wide * 1.05);
  }
  // The ore stands in the rock as a few leaning sheets, one of them thick: bright metal in the middle, and verdigris that has run down from it.
  const sheets = worldPosition.x.mul(0.8).add(worldPosition.y.mul(0.42)).sub(worldPosition.z.mul(0.43)).div(0.74).add(drift(1.3, 71).mul(0.2)).add(drift(4.2, 73).mul(0.045)).toVar();
  const rich = smoothstep(float(-0.1), float(0.3), drift(1, 75, vec3(sheets.floor().mul(5.3), 2, worldPosition.y.mul(0.5)) as unknown as Vec3));
  const aside = sheets.fract().sub(0.5).mul(0.74).toVar();
  const fold = aside.abs().add(rich.oneMinus().mul(0.09)).toVar();
  const metal = smoothstep(float(0.034), float(0.012), fold.sub(rich.mul(0.018)));
  // Rain has drawn the green out below each sheet in streaks, and hardly at all above it.
  const run = drift(1, 77, vec3(worldPosition.x.mul(11), worldPosition.y.mul(1.3), worldPosition.z.mul(11)) as unknown as Vec3);
  const stain = smoothstep(run.mul(0.09).add(0.15), float(0.015), aside.negate().max(aside.mul(4)).add(rich.oneMinus().mul(0.12))).mul(0.62);
  const verdigris = tinted(calmed(wrapped(outcrop, 1.35, 1.1), float(0.7) as unknown as Float), 1);
  let host = tinted(wrapped(outcrop, 1.35, 1.1), 0.72);
  host = mixLayers(host, { ...verdigris, colour: mix(vec3(0.035, 0.085, 0.078), vec3(0.085, 0.2, 0.16), drift(14, 79).mul(0.5).add(0.5)) as unknown as Vec3 }, stain as unknown as Float);
  host = mixLayers(host, tinted(wrapped(ore, 0.9, 1.6), vec3(1.5, 1.15, 0.95) as unknown as Vec3), metal as unknown as Float);
  stage.add(lode.geometry(), await stage.coat(host, [{ ...moss, amount: smoothstep(float(0.5), float(0.8), worldNormal.y.add(cloud(1.7, 27).mul(0.22)).add(drift(9, 29).mul(0.06))).mul(metal.oneMinus()).mul(0.85) as never }]));

  // A fallen giant, its root plate torn up, lies rotting on the left.
  const log = new Sculpture();
  const lying = [[-7.9, -11.9], [-5.6, -10.9], [-3.4, -10.1], [-1.75, -9.65]] as const;
  addTube(log, lying.map(([x, z], index) => new Vector3(x, floorAt(x, z) + 0.33 + (index === 0 ? 0.25 : 0), z)), (t) => 0.5 - t * 0.12, { around: 60, sawn: false, lumps: 0.07, lumpMetres: 0.5, flutes: 0.05, fluteCount: 7 }, 850);
  addTurned(log, new Matrix4().makeRotationZ(-1.45).multiply(new Matrix4().makeRotationX(0.42)).setPosition(-1.72, floorAt(-1.75, -9.65) + 0.33, -9.64), [[0.38, -0.02], [0.33, -0.06], [0.24, -0.4], [0, -0.5]], { around: 36, lumps: 0.05, lumpMetres: 0.2 }, 851);
  stage.add(log.geometry(), await stage.coat(tinted(carved(bark, 1.4, 1, false, true), 0.6), [{ ...moss, amount: smoothstep(float(-0.2), float(0.6), worldNormal.y.add(cloud(1.4, 3).mul(0.4))).mul(0.95) as never }]));

  // Needles over everything; earth along the path; moss where the shade is deep and over the mound.
  let bed = ground(floor, 1.5);
  bed = tinted(bed, cloud(0.35, 13).mul(0.3).add(0.92) as unknown as Float);
  const trodden = smoothstep(float(0.25), float(0.7), paint.y.add(cloud(3, 5).mul(0.22)));
  bed = mixLayers(bed, tinted(calmed(bed, float(0.5) as unknown as Float), vec3(0.62, 0.55, 0.5) as unknown as Vec3), trodden as unknown as Float);
  bed = tinted(bed, paint.x.mul(-0.55).add(1).mul(gloom) as unknown as Float);
  const carpet = smoothstep(float(0.1), float(0.62), cloud(0.42, 61).mul(0.75).add(cloud(2.3, 63).mul(0.3)).add(max(paint.z, paint.x.mul(0.5)))).mul(trodden.oneMinus());
  const dress = await stage.coat(bed, [{ ...moss, amount: carpet.mul(0.95) as never, thickness: 0.035 }]);
  const masks = (x: number, z: number): readonly [number, number, number, number] => {
    const [u, v] = doorway(x, z);
    const inside = v < 0.4 && Math.abs(u) < HALF + 0.3 && v > -PASSAGE - 0.6 ? 1 : 0;
    const mound = step(1.05, 0.75, Math.hypot(x - MOUND[0], z - MOUND[1]) / REACH) * (1 - step(-0.3, 0.5, v) * step(4.2, 2.5, Math.abs(u)));
    return [Math.max(seats.near(x, z), inside), Math.max(step(0.75, 0.25, Math.abs(x - pathAt(z) + fractal(x, 2, z, 43, 2) * 0.35)) * (v > 0 || z > -9 ? 1 : 0), step(2.4, 0.6, Math.hypot(u, v - 0.8)) * 0.8, inside), mound * 0.7, 0];
  };
  for (const part of groundAndPatch({ x: [-62, 62], z: [-66, 2] }, [420, 300], 1.8, { x: [-6.5, 11.5], z: [-19, 1.9] }, [640, 740], lie, masks)) stage.add(part, dress);
  stage.add(terrain({ x: [-62, 62], z: [62, 1.9] }, 340, 220, lie, 2.2, masks, 1.8), dress);

  // Ground cannot hang over a hollow, so the turf above the passage is a piece of its own.
  const lid = terrain({ x: [-1.25, 1.25], z: [-PASSAGE - 1, 0.42] }, 60, 70, (u, v) => { const [x, z] = byDoor(u, v); return Math.max(lie(...byDoor(0, 0.5)) + heapAt(x, z) + 0.03 - 0.12 * step(1.05, 1.25, Math.abs(u)), lie(x, z) - 0.05); }, 1, () => [0, 0, 0.7, 0]);
  stage.add(lid.applyMatrix4(new Matrix4().makeRotationY(DOOR).setPosition(byDoor(0, 0)[0], 0, byDoor(0, 0)[1])), dress);

  // Ferns crowd the damp places; seedlings and thin grass find the light.
  const [ferns, herbs]: [Plant[], Plant[]] = [[], []];
  const sow = (into: Plant[], cx: number, cz: number, spread: number, count: number, low: number, high: number): void => {
    for (let index = 0; index < count; index += 1) {
      const [angle, out] = [random.between(0, 6.28), spread * random.next() ** 0.7];
      const [x, z] = [cx + Math.cos(angle) * out, cz + Math.sin(angle) * out];
      const [u, v] = doorway(x, z);
      if (seats.near(x, z) > 0.85 || Math.abs(x - pathAt(z)) < 0.55 || (Math.abs(u) < 2.4 && v > -2.8 && v < 2.6)) continue;
      into.push({ at: [x, lie(x, z) - 0.02, z], size: random.between(low, high), turn: random.between(0, 6.28), tilt: [random.around(0.22), random.around(0.22)] });
    }
  };
  for (const [x, z, spread, count] of [[-1.75, -3.1, 0.6, 9], [-4.6, -5.6, 1.4, 20], [2.7, -3.5, 0.7, 9], [4.9, -4.6, 1.1, 14], [-3, -9, 1.6, 20], [-6.5, -12.4, 2.2, 24], [1.2, -11.9, 1.2, 14], [8.6, -9.2, 2, 26], [0.2, -16, 2.4, 22], [11, -16, 3, 24], [-9, -4, 2.6, 26], [-7, 4, 2.4, 22], [5, 6.4, 2.2, 22], [-1.5, 8.5, 2.4, 20], [10, 1, 3, 24], [-13, 2, 3, 20]] as const) sow(ferns, x, z, spread, count, 0.8, 1.75);
  for (const [x, z, spread, count] of [[-0.9, -3.7, 0.7, 14], [1.6, -3.9, 0.6, 12], [0.9, -7.2, 1.3, 22], [-3.6, -8, 1.6, 22], [3, -8, 1.2, 18], [6.6, -7.2, 1.6, 20], [4.6, -14.6, 5.4, 70], [-5, 5, 3, 30], [6, 4, 3, 26]] as const) sow(herbs, x, z, spread, count, 0.4, 1);
  const FERN = { dark: [0.014, 0.045, 0.012], light: [0.2, 0.32, 0.05], through: [0.2, 0.3, 0.03], strength: 0.9 } satisfies PlantColours;
  const isClose = ({ at }: Plant): boolean => Math.hypot(at[0], at[2]) < 9;
  for (const fern of ferns) fern.size *= 0.62 + 0.38 * step(2.5, 6.5, Math.hypot(fern.at[0], fern.at[2]));
  plantUndergrowth(stage, 'bracken', ferns.filter((fern, index) => isClose(fern) && index % 2 === 0), FERN, 81);
  plantUndergrowth(stage, 'bracken', ferns.filter((fern, index) => isClose(fern) && index % 2 === 1), FERN, 83);
  plantUndergrowth(stage, 'fern', ferns.filter((fern) => !isClose(fern)), FERN, 84);
  plantUndergrowth(stage, 'herb', herbs, { dark: [0.02, 0.06, 0.018], light: [0.07, 0.14, 0.035], through: [0.14, 0.2, 0.025] }, 82);
  const blades: Blade[] = [];
  for (const [x, z] of strewn(random, 60000, [0, -5], 0.9, 24, 0.9)) {
    const patch = fractal(x * 0.42, 7, z * 0.42, 47, 3);
    const onMound = Math.hypot(x - MOUND[0], z - MOUND[1]) < REACH * 0.92;
    const [u, v] = doorway(x, z);
    if (patch < (onMound ? -0.08 : 0.14) || Math.abs(x - pathAt(z)) < 0.55 || seats.near(x, z) > 0.8 || (Math.abs(u) < 2.4 && v > -2.8 && v < 2.6)) continue;
    blades.push({ root: [x, lie(x, z) - 0.02, z], height: random.between(0.1, 0.3) * (1 + patch), heading: 1 + patch * 6 + random.around(1), lean: random.between(0.25, 0.9), width: 0.005 + Math.max(Math.hypot(x, z) - 8, 0) * 0.0006, tone: random.next() });
  }
  plantGrass(stage, blades, { root: [0.03, 0.07, 0.02], middle: [0.1, 0.19, 0.04], tip: [0.26, 0.34, 0.08], dry: [0.4, 0.3, 0.12], dryness: 0.2, glow: 0.03, through: [0.4, 0.5, 0.07] }, false, [0, -5]);
  // A dead limb came down across the kerb, and a sapling has pushed up through the cover stones.
  const windfall = new Sculpture();
  const limb: Trunk = { at: [6.9, lie(6.9, -9.9) + 0.12, -9.9], height: 5.2, girth: 0.17, top: 0.3, lean: [-3.6, 0.7], crook: 0.5, ribs: 3, flare: 0.1, rise: 0.2, sharp: 2, around: 26, rows: 50, barkMetres: bark.tileMetres };
  limb.at = [limb.at[0], limb.at[1], limb.at[2]];
  const fallen = addTrunk(windfall, { ...limb, height: 1.9 }, 870);
  addLimbs(windfall, { ...limb, height: 1.9 }, fallen, { from: 0.2, to: 0.95, count: 8, metres: 1.5, shrink: 0.3, thick: 0.45, climb: 0.1, crook: 0.2, forks: 2 }, 871);
  stage.add(windfall.geometry(), await stage.coat(tinted(carved(bark, 1.2, 1, false, true), 0.8), [{ ...moss, amount: smoothstep(float(0), float(0.7), worldNormal.y.add(cloud(1.5, 4).mul(0.4))).mul(0.8) as never }]));
  // Cones and broken twigs on the floor.
  const twigs = new Sculpture();
  for (let index = 0; index < 150; index += 1) {
    const [angle, away] = [random.between(0, 6.28), 1.2 + 11 * random.next()];
    const [x, z] = [Math.cos(angle) * away, Math.sin(angle) * away - 4];
    const [long, way] = [random.between(0.12, 0.7), random.between(0, 6.28)];
    if (doorway(x, z)[1] < 0.4 && Math.hypot(x - MOUND[0], z - MOUND[1]) < REACH) continue;
    addTube(twigs, [0, 0.4, 0.75, 1].map((t) => { const [tx, tz] = [x + Math.cos(way + t * 0.4) * long * t, z + Math.sin(way + t * 0.4) * long * t]; return new Vector3(tx, lie(tx, tz) + 0.012, tz); }), (t) => 0.004 + long * 0.016 * (1 - t), { around: 6 }, 900 + index);
  }
  stage.add(twigs.geometry(), tinted(carved(bark, 0.8, 1, false, true), 0.8), false);

  const young = ([[-10.5, -17, 5.4], [-12.2, -14.5, 3.6], [12.6, -19, 6.2], [1.4, -21.5, 4.6], [-3.6, -21, 6.6], [14, -5.5, 4.4], [-13, -7, 5], [-9.5, 9, 4.8], [10, 9.5, 5.6], [0.5, 14, 6], [-6.8, -7.7, 1.5], [7.9, -5.6, 1.3]] as const).map(([x, z, tall]) => [x, lie(x, z) - 0.1, z, tall] as const);
  plantConifers(stage, young, '#35502c', 91, false, 0, true, '#5b6f22');
  const wall = Array.from({ length: 300 }, () => {
    const [angle, away] = [random.between(0, Math.PI * 2), random.between(40, 60)];
    const [x, z] = [Math.cos(angle) * away, Math.sin(angle) * away];
    return [x, lie(x, z) - 0.5, z, random.between(13, 21)] as const;
  });
  plantCrowns(stage, wall, { bare: 0.06, girth: 0.21, taper: 0.8, boughs: 105, twigs: 6, hasTrunk: true }, { ...PINE, strength: 0.35 }, 95);

  stage.sky('#6b9fc0', '#e8cf9a', '#2c3424', 0.55, { colour: '#ffd58c', direction: SUN, strength: 1, tightness: 7, veils: true });
  stage.sun('#ffc47a', 8.5, SUN, [0.8, 0, -8], 17, 1.8, 0.03);
  stage.fill('#86b2c8', '#454a30', 0.8);
  stage.haze('#a6b0a2', 0.021, 0.03, 5, 0.42);
  const ray = new Vector3(...SUN).normalize();
  const shafts = ([[0.9, -7.6, 0.42, 0.16], [1.2, -9.7, 0.5, 0.16], [-2.4, -7.2, 0.34, 0.13], [-4.6, -9.6, 0.5, 0.14], [-0.6, -12.6, 0.45, 0.12]] as const).map(([x, z, radius, strength]): Shaft => {
    const [y, run] = [lie(x, z), 13];
    return { from: [x + ray.x * run, y + ray.y * run, z + ray.z * run], to: [x, y, z], radius, colour: '#ffd28a', strength };
  });
  blow(stage, { count: 130, centre: [0.5, 2, -6], box: [12, 4, 13], wind: [0.05, -0.02, 0.03], size: 0.006, colour: [1.6, 1.25, 0.7], opacity: 0.5, sway: 0.12, seed: 7 });
  stage.compose({ occlusionSamples: 8, occlusionScale: 0.6, exposure: 0.95, shadows: [0.84, 1, 1.14], highlights: [1.05, 1, 0.92], lift: [0.007, 0.014, 0.016], contrast: 1.1, saturation: 1.05, occlusion: 0.85, occlusionMetres: 0.35, bloom: 0.16, bloomThreshold: 1.05 }, {
    glows, shafts, mist: { colour: '#c9c79a', density: 0.014, height: 1.2, level: -0.5, banks: 0.2 }
  });
}
