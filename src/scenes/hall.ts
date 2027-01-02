import { DoubleSide, Matrix4, Vector3 } from 'three/webgpu';
import { abs, float, fract, mix, sin, smoothstep, step as above, vec3 } from 'three/tsl';
import type { Float, Vec3 } from '../surface/nodes/types';
import type { LayerUse } from '../layers';
import type { Glow, Shaft } from './atmosphere';
import { BEAM, BOARD, HEWN, JOINT, PLAIN, barrel, braid, hallTimber, hewnStone, hewnWall, moved, shield, timberBetween, turned } from './carpentry';
import { FIRE, flame } from './flame';
import { addCloth, addTube, addTurned, curve, rounded } from '../shapes/tubes';
import { carved, cloud, drift, local, mixLayers, piece, raise, tinted, worldNormal, worldPosition, wrapped, type Layer } from './layers';
import { Random, fractal, smoothstep as step } from '../shapes/noise';
import { addIron, addWax, candle, chain } from './props';
import { Sculpture, addBlock, addStone } from '../shapes/sculpture';
import type { SceneStage, Triple } from './stage';


/** Half the hall's width, the height of its walls, and of the ridge. */
const HALF = 4.7;
const EAVES = 2.75;
const RIDGE = 6.9;
const LENGTH = 14.4;
/** Posts stand in two rows this far from the middle, a truss over each pair. */
const ROW = 2.75;
const TRUSSES = [-1.6, -4.65, -7.7, -10.75, -13.8] as const;
const HEARTH_Z = -12.2;
/** The second ring of candles hangs aside, clear of the shield over the hearth. */
const FAR_CROWN = [-1.2, 2.88, TRUSSES[3] + 0.02] as const;
/** Smoke holes in the left slope of the roof: [z, half length]. */
const VENTS = [[-6.15, 0.72], [-9.2, 0.6]] as const;

const roofAt = (x: number): number => EAVES + (RIDGE - EAVES) * (1 - Math.abs(x) / (HALF + 0.35));


/** Woven wool: a field, a border and a row of lozenges, all worked in the thread. */
function wool(field: Vec3, figure: Vec3): Layer {
  const [x, y, width, length] = [local.x, local.y, local.z, local.w];
  const across = x.sub(width.mul(0.5));
  const thread = sin(x.mul(520)).mul(sin(y.mul(520)));
  const pitch = 0.36;
  const v = fract(y.sub(0.2).div(pitch)).sub(0.5).mul(pitch);
  const lozenge = abs(across).mul(0.95).add(abs(v));
  const rim = above(lozenge, 0.155).mul(above(0.112, lozenge));
  const heart = above(lozenge, 0.052);
  const side = width.mul(0.5).sub(abs(across));
  const inside = above(0.12, side);
  const zig = abs(fract(y.mul(11)).sub(0.5)).mul(0.055);
  const border = above(side.sub(0.045).sub(zig).abs(), 0.0095);
  const line = above(side.sub(0.108).abs(), 0.007);
  const foot = above(length.sub(y).sub(0.075).abs(), 0.022).add(above(length.sub(y).sub(0.135).abs(), 0.007));
  // Some are banded instead, as another loom would have it.
  const bands = above(abs(fract(y.mul(2.6)).sub(0.5)), 0.13).add(above(abs(fract(y.mul(2.6)).sub(0.12)), 0.02));
  const figured = mix(rim.add(heart), bands, above(0.5, piece.y));
  const drawn = figured.mul(inside).add(border).add(line).add(foot).clamp(0, 1);
  const worn = cloud(3, 51).mul(0.28).add(0.95);
  const colour = mix(field, figure, drawn.mul(smoothstep(float(-0.5), float(0), cloud(9, 55)).mul(0.35).add(0.6))).mul(worn).mul(thread.mul(0.12).add(0.95));
  const dusty = smoothstep(float(0.6), float(0), length.sub(y)).mul(0.35).add(smoothstep(float(0.05), float(0.5), cloud(1.7, 57)).mul(0.25));
  return {
    colour: mix(colour, vec3(0.1, 0.08, 0.06), dusty) as unknown as Vec3, bend: vec3(0) as unknown as Vec3, occlusion: piece.w.mul(0.3).add(0.7).clamp(0.3, 1) as unknown as Float,
    roughness: float(0.95) as unknown as Float, height: float(0.5) as unknown as Float
  };
}

interface Kit { wood: Sculpture; oak: Sculpture; iron: Sculpture; clay: Sculpture; wax: Sculpture; glows: Glow[]; lights: Array<readonly [Triple, number]> }

/** An iron ring of candles hung from the tie beam. */
function crown(stage: SceneStage, kit: Kit, at: Triple, radius: number, hung: number, seed: number): void {
  const ring = Array.from({ length: 49 }, (_, step) => new Vector3(at[0] + Math.cos(step / 48 * Math.PI * 2) * radius, at[1], at[2] + Math.sin(step / 48 * Math.PI * 2) * radius));
  addTube(kit.iron, ring, () => 0.03, { around: 8, flat: 1.5, lumps: 0.003, lumpMetres: 0.04 }, seed);
  for (const turn of [0.3, 0.3 + Math.PI / 2]) {
    const [dx, dz] = [Math.cos(turn) * radius, Math.sin(turn) * radius];
    addTube(kit.iron, [new Vector3(at[0] - dx, at[1], at[2] - dz), new Vector3(...at), new Vector3(at[0] + dx, at[1], at[2] + dz)], () => 0.018, { around: 8 }, seed + 1);
  }
  for (let index = 0; index < 10; index += 1) {
    const angle = (index + 0.4 + 0.12 * Math.sin(index * 5.1 + seed)) / 10 * Math.PI * 2;
    const [x, z] = [at[0] + Math.cos(angle) * radius, at[2] + Math.sin(angle) * radius];
    addTurned(kit.iron, moved(x, at[1] + 0.03, z), [[0.012, -0.02], [0.02, 0.005], [0.052, 0.022], [0.056, 0.032], [0.03, 0.028], [0, 0.026]], { around: 14 }, seed + 2);
    // Some have burned out, and the rest are not of an age.
    if ((index * 7 + seed) % 10 < 3) continue;
    candle(stage, kit.wax, [x, at[1] + 0.055, z], 0.05 + (index * 7 % 5) * 0.03, seed + 10 + index);
  }
  for (let index = 0; index < 3; index += 1) {
    const angle = 0.6 + index / 3 * Math.PI * 2;
    chain(kit.iron, [at[0], at[1] + 0.95, at[2]], [at[0] + Math.cos(angle) * radius, at[1] + 0.03, at[2] + Math.sin(angle) * radius], 0.036, seed + 3);
  }
  chain(kit.iron, [at[0], at[1] + hung, at[2]], [at[0], at[1] + 0.95, at[2]], 0.045, seed + 4);
}

/** A trestle board: planks on crossed legs, and a bench along either side. */
function longTable(kit: Kit, x: number, near: number, far: number, seed: number): void {
  const random = new Random(seed);
  const [middle, length] = [(near + far) / 2, near - far];
  for (const [index, dx] of [-0.34, 0, 0.34].entries()) {
    addBlock(kit.oak, turned(x + dx, 0.8 + random.around(0.004), middle, Math.PI / 2 + random.around(0.002)), [length + random.around(0.05), 0.065, 0.33], { ...BOARD, bevel: 0.014, spacing: 0.04 }, seed + index);
  }
  for (const side of [-1, 1]) {
    addBlock(kit.oak, turned(x + side * 0.92, 0.45, middle, Math.PI / 2), [length - 0.25, 0.06, 0.3], { ...BOARD, bevel: 0.014, spacing: 0.04 }, seed + 5 + side);
  }
  const spans = Math.round(length / 2.1);
  for (let index = 0; index <= spans; index += 1) {
    const z = near - 0.35 - (length - 0.7) * index / spans;
    for (const lean of [-1, 1]) {
      timberBetween(kit.wood, [x + lean * 0.42, 0, z + lean * 0.04], [x - lean * 0.3, 0.77, z + lean * 0.04], 0.07, 0.09, seed + 20 + index * 2 + lean, { ...BEAM, spacing: 0.05, bevel: 0.015 });
      for (const foot of [-1, 1]) timberBetween(kit.wood, [x + lean * 0.92 + foot * 0.11, 0, z], [x + lean * 0.92 + foot * 0.06, 0.42, z], 0.06, 0.06, seed + 60 + index, { ...BEAM, spacing: 0.06, bevel: 0.014 });
    }
    timberBetween(kit.wood, [x - 0.36, 0.72, z], [x + 0.36, 0.72, z], 0.08, 0.07, seed + 90 + index, { ...BEAM, spacing: 0.06, bevel: 0.014 });
  }
}

const TOP = 0.835;
function mug(kit: Kit, x: number, z: number, size: number, seed: number): void {
  addTurned(kit.oak, moved(x, TOP, z), [[0, 0], [size * 0.5, 0], [size * 0.52, size * 0.1], [size * 0.44, size * 1.2], [size * 0.46, size * 1.3], [size * 0.38, size * 1.3], [size * 0.36, size * 0.9], [0, size * 0.88]], { around: 30, staves: 10, staveDepth: 0.003 }, seed);
  for (const share of [0.22, 1.02]) {
    const ring = Array.from({ length: 21 }, (_, step) => new Vector3(x + Math.cos(step / 20 * Math.PI * 2) * size * 0.49, TOP + size * share, z + Math.sin(step / 20 * Math.PI * 2) * size * 0.49));
    addTube(kit.iron, ring, () => size * 0.035, { around: 5, flat: 1.8 }, seed);
  }
  addTube(kit.oak, curve([[x + size * 0.4, TOP + size * 1.05, z + 0.01], [x + size * 0.86, TOP + size * 0.95, z + 0.01], [x + size * 0.86, TOP + size * 0.4, z + 0.01], [x + size * 0.45, TOP + size * 0.28, z + 0.01]], 5), () => size * 0.075, { around: 7 }, seed + 1);
}

function bowl(into: Sculpture, at: Triple, radius: number, deep: number, seed: number): void {
  addTurned(into, moved(...at), rounded([[0, 0], [radius * 0.45, 0], [radius * 0.5, deep * 0.12], [radius * 0.88, deep * 0.6], [radius, deep], [radius * 0.93, deep], [radius * 0.78, deep * 0.55], [0, deep * 0.22]], 0.012), { around: 36, lumps: 0.002, lumpMetres: 0.05 }, seed);
}

/** A deep smoke-dark feasting hall, its great hearth burning at the far end. */
export async function hall(stage: SceneStage): Promise<void> {
  const [stone, timber, loam] = [await stage.bake('norse-hewn', 2048), await stage.bake('norse-timber', 2048), await stage.bake('norse-loam', 512)];
  stage.view({ position: [-0.95, 1.62, 1.35], yaw: -3.4, pitch: 3.6, fov: 55, orbit: { ahead: 2.9, near: 0.4, far: 1.1 } });
  const kit: Kit = { wood: new Sculpture(), oak: new Sculpture(), iron: new Sculpture(), clay: new Sculpture(), wax: new Sculpture(), glows: [], lights: [] };
  const random = new Random(17);
  const nearness = (z: number, finest: number): number => finest * Math.max(1, Math.min((1.5 - z) / 4.2, 3));

  // Walls of rough blocks, boarded above.
  const masonry = new Sculpture();
  const backing = new Sculpture();
  for (const side of [-1, 1]) {
    // Local x runs away from the eye along the left wall and towards it along the right.
    const at = side < 0 ? turned(-HALF, 0, 0.6, Math.PI / 2) : turned(HALF, 0, -LENGTH, -Math.PI / 2);
    hewnWall(masonry, at, LENGTH + 0.6, 5, 0.45, side < 0 ? 5 : 11, (x) => nearness(side < 0 ? 0.6 - x : x - LENGTH, 0.022));
    addBlock(backing, moved(side * (HALF + 0.27), 1.4, -LENGTH / 2), [0.4, 3, LENGTH + 2], PLAIN, 3);
    timberBetween(kit.wood, [side * (HALF - 0.05), 2.42, 0.8], [side * (HALF - 0.05), 2.42, -LENGTH], 0.34, 0.3, 40 + side);
    const rail = side < 0 ? turned(-HALF + 0.13, 2.42, 0.6, Math.PI / 2) : turned(HALF - 0.13, 2.42, -LENGTH, -Math.PI / 2);
    braid(kit.wood, rail, LENGTH, 0.24, 61 + side, 20);
  }
  const breast = 2;
  hewnWall(masonry, moved(-HALF, 0, -LENGTH + 0.55), HALF * 2, 6, 0.45, 9, () => 0.05);
  addBlock(backing, moved(0, 2, -LENGTH + 0.2), [HALF * 2, 6, 0.3], PLAIN, 5);
  for (let index = 0; index < 24; index += 1) {
    const x = -HALF + 0.2 + index * 0.4;
    addBlock(kit.wood, moved(x, 4.7, -LENGTH + 0.5), [0.39, 4.2, 0.07], { ...BOARD, spacing: 0.2 }, 700 + index);
  }

  // Roof: boards on rafters, open to the sky at the smoke holes.
  const slope = Math.atan2(RIDGE - EAVES, HALF + 0.35);
  const slant = Math.hypot(RIDGE - EAVES, HALF + 0.35);
  for (const side of [-1, 1]) {
    for (let index = 0; index < 13; index += 1) {
      const t = (index + 0.5) / 13;
      const x = side * (HALF + 0.35) * (1 - t);
      const y = EAVES + (RIDGE - EAVES) * t + 0.14;
      // Each course of boards runs the length of the hall in pieces, broken by the holes.
      const isOpen = side < 0 && t > 0.42 && t < 0.72;
      let cuts: Array<readonly [number, number]> = [[1.6, -LENGTH]];
      if (isOpen) cuts = [[1.6, VENTS[0][0] + VENTS[0][1]], [VENTS[0][0] - VENTS[0][1], VENTS[1][0] + VENTS[1][1]], [VENTS[1][0] - VENTS[1][1], -LENGTH]];
      for (const [near, far] of cuts) {
        let from = near;
        while (from > far + 0.02) {
          const to = Math.max(from - random.between(2.6, 4.6), far);
          const matrix = new Matrix4().makeRotationZ(-side * slope).setPosition(x, y + random.around(0.012), (from + to) / 2);
          addBlock(kit.wood, matrix, [slant / 13 + 0.03, 0.045, from - to - 0.01], { ...BOARD, spacing: 0.16 }, 800 + index * 31 + side + Math.round(from * 7));
          from = to;
        }
      }
    }
    for (let z = 0.6; z > -LENGTH; z -= 1.033) {
      timberBetween(kit.wood, [side * (HALF + 0.3), EAVES + 0.02, z], [side * 0.05, RIDGE - 0.02, z], 0.13, 0.16, Math.round(z * 100) + side * 7, { ...BEAM, spacing: 0.09 });
    }
    // Sods over the boards keep daylight out of every gap but the holes.
    for (const [near, far, low, high] of side > 0 ? [[2, -LENGTH, 0, 1]] as const : [
      [2, -LENGTH, 0, 0.4], [2, -LENGTH, 0.74, 1], [2, VENTS[0][0] + VENTS[0][1] + 0.05, 0.4, 0.74], [VENTS[0][0] - VENTS[0][1] - 0.05, VENTS[1][0] + VENTS[1][1] + 0.05, 0.4, 0.74],
      [VENTS[1][0] - VENTS[1][1] - 0.05, -LENGTH, 0.4, 0.74]
    ] as const) {
      const t = (low + high) / 2;
      const matrix = new Matrix4().makeRotationZ(-side * slope).setPosition(side * (HALF + 0.35) * (1 - t), EAVES + (RIDGE - EAVES) * t + 0.27, (near + far) / 2);
      addBlock(backing, matrix, [slant * (high - low) + 0.12, 0.12, near - far], PLAIN, 8);
    }
    // Purlins on the posts.
    timberBetween(kit.wood, [side * ROW, roofAt(ROW) - 0.22, 1.4], [side * ROW, roofAt(ROW) - 0.22, -LENGTH], 0.24, 0.28, 90 + side);
  }
  timberBetween(kit.wood, [0, RIDGE - 0.2, 1.4], [0, RIDGE - 0.2, -LENGTH], 0.22, 0.28, 95);

  // Trusses: posts, tie beam, curved braces, king post and collar.
  const tie = 3.86;
  for (const [index, z] of TRUSSES.entries()) {
    const seed = 1000 + index * 40;
    const fine = index < 2 ? 0.035 : 0.07;
    for (const side of [-1, 1]) {
      const x = side * ROW;
      addBlock(kit.wood, moved(x, 2.35, z), [0.32, 4.7, 0.32], { ...BEAM, spacing: fine, bevel: 0.05, lumps: 0.02 }, seed + side);
      addBlock(kit.wood, moved(x, 0.11, z), [0.5, 0.24, 0.5], { ...BEAM, spacing: fine, bevel: 0.04 }, seed + 2 + side);
      addBlock(kit.wood, moved(x, 2.72, z), [0.42, 0.13, 0.42], { ...BEAM, spacing: fine }, seed + 5 + side);
      if (index < 4) {
        const strand = new Matrix4().makeRotationZ(Math.PI / 2).setPosition(x, 0.3, z + 0.168);
        braid(kit.wood, strand, 2.3, 0.19, seed + 8 + side, index < 2 ? 40 : 22);
      }
      // Braces grown to their curve, in to the tie beam and along to the purlin.
      const arch = (dx: number, dz: number, high: number): void => {
        const path = curve([[x + dx * 0.1, high - 1.02, z + dz * 0.1], [x + dx * 0.24, high - 0.6, z + dz * 0.24], [x + dx * 0.62, high - 0.2, z + dz * 0.62], [x + dx * 1.12, high - 0.04, z + dz * 1.12]], 7);
        addTube(kit.wood, path, () => 0.092, { around: 12, lumps: 0.012, lumpMetres: 0.16, flutes: 0.05, fluteCount: 3 }, seed + 12 + side);
      };
      arch(-side, 0, tie - 0.12);
      arch(side, 0, tie - 0.32);
      if (index > 0) arch(0, 1, roofAt(ROW) - 0.36);
      if (index < TRUSSES.length - 1) arch(0, -1, roofAt(ROW) - 0.36);
      timberBetween(kit.wood, [side * 0.12, tie + 0.3, z], [side * 1.75, roofAt(1.75) - 0.12, z], 0.14, 0.16, seed + 20 + side);
      timberBetween(kit.wood, [side * ROW, 3.02, z], [side * (HALF + 0.05), 3.02, z], 0.18, 0.24, seed + 22 + side);
    }
    timberBetween(kit.wood, [-ROW - 0.35, tie, z], [ROW + 0.35, tie, z], 0.24, 0.32, seed + 26);
    braid(kit.wood, moved(-ROW + 0.35, tie, z + 0.125), (ROW - 0.35) * 2, 0.2, seed + 27, index < 2 ? 36 : 20);
    timberBetween(kit.wood, [0, tie + 0.12, z], [0, RIDGE - 0.3, z], 0.22, 0.22, seed + 28);
  }

  const porch = gable(new Random(61), slope, slant);

  // Floor of broad boards laid down the hall.
  const floor = new Sculpture();
  for (let index = 0; index < 27; index += 1) {
    const x = -HALF + 0.18 + index * 0.355;
    let z = 1.5 - random.between(0, 2.4);
    let from = 1.9;
    while (from > -LENGTH) {
      const to = Math.max(z - random.between(0, 0.3), -LENGTH);
      addBlock(floor, turned(x, -0.05 + random.around(0.005), (from + to) / 2, Math.PI / 2), [from - to - 0.008, 0.1, 0.347], { ...BOARD, bevel: 0.01, spacing: from > -4 ? 0.04 : 0.09, lumps: 0.008, lumpMetres: 0.5 }, 1600 + index * 13 + Math.round(from * 3));
      from = to;
      z = from - random.between(2.4, 4.6);
    }
  }

  hearth(stage, masonry, backing, kit, breast);

  // The long board on the right, laid for the evening.
  longTable(kit, 1.18, -2.1, -9.6, 2100);
  longTable(kit, -3.75, -5.6, -10.6, 2300);
  for (let index = 0; index < 15; index += 1) {
    const z = -2.5 - index * 0.48 + random.around(0.1);
    const x = 1.18 + (index % 2 === 0 ? -0.3 : 0.3) + random.around(0.06);
    const kind = index % 4;
    if (kind === 0 || kind === 3) mug(kit, x, z, random.between(0.095, 0.12), 2400 + index * 3);
    else if (kind === 1) bowl(kit.clay, [x, TOP, z], random.between(0.11, 0.15), 0.07, 2400 + index * 3);
    else {
      addTurned(kit.oak, moved(x, TOP, z), rounded([[0, 0], [0.13, 0], [0.16, 0.022], [0.14, 0.022], [0, 0.012]], 0.004, 1), { around: 36 }, 2400 + index);
      addStone(kit.clay, [x, TOP + 0.05, z], 0.085, 16, 2430 + index, 0.62);
    }
  }
  bowl(kit.oak, [1.16, TOP, -3.7], 0.24, 0.13, 2500);
  for (let index = 0; index < 9; index += 1) addStone(kit.clay, [1.16 + Math.cos(index * 2.4) * 0.12 * (index % 3) / 2, TOP + 0.09 + (index % 3 === 0 ? 0.05 : 0), -3.7 + Math.sin(index * 2.4) * 0.12 * (index % 3) / 2], 0.046, 12, 2510 + index, 0.92);
  mug(kit, 1.58, -2.62, 0.105, 2470);
  mug(kit, 0.86, -3.3, 0.11, 2474);
  addTurned(kit.oak, moved(1.5, TOP, -3.2), rounded([[0, 0], [0.15, 0], [0.19, 0.024], [0.165, 0.024], [0, 0.012]], 0.004, 1), { around: 40 }, 2480);
  addTurned(kit.clay, moved(1.5, TOP + 0.014, -3.2), rounded([[0.13, 0], [0.135, 0.05], [0.12, 0.062], [0, 0.066]], 0.02), { around: 30, lumps: 0.004, lumpMetres: 0.05 }, 2482);
  addStone(kit.clay, [0.86, TOP + 0.045, -2.72], 0.1, 20, 2484, 0.55);
  addTurned(kit.clay, moved(1.42, TOP, -4.7), rounded([[0, 0], [0.08, 0], [0.13, 0.1], [0.12, 0.2], [0.055, 0.28], [0.07, 0.33], [0.055, 0.33], [0.045, 0.28], [0, 0.26]], 0.03), { around: 36, lumps: 0.003, lumpMetres: 0.06 }, 2520);
  for (const [index, [x, z]] of ([[1.12, -2.95], [1.3, -6.3], [0.98, -9.05], [-3.75, -6.6]] as const).entries()) {
    addTurned(kit.iron, moved(x, TOP, z), [[0, 0.004], [0.1, 0.004], [0.115, 0.018], [0.105, 0.02], [0, 0.012]], { around: 30 }, 2530 + index);
    for (const [at, [dx, dz]] of ([[0, -0.045], [0.05, 0.03], [-0.045, 0.035]] as const).slice(0, [3, 1, 2, 2][index]).entries()) candle(stage, kit.wax, [x + dx, TOP + 0.012, z + dz], [0.2, 0.13, 0.085][at]!, 2540 + index * 4 + at, 0.025);
    kit.lights.push([[x, TOP + 0.36, z], 1.5]);
    kit.glows.push({ at: [x, TOP + 0.2, z], colour: '#ffb066', strength: 0.012, core: 0.12, reach: 0.8 });
  }

  // Stores along the walls.
  barrel(kit, [-4.1, 0, -4.0], 0.95, 2600);
  barrel(kit, [-3.42, 0, -3.75], 0.72, 2610);
  barrel(kit, [4.02, 0, -10.6], 0.95, 2620);
  barrel(kit, [3.45, 0, -11.2], 0.9, 2630);
  for (let index = 0; index < 34; index += 1) {
    const row = Math.floor(index / 7);
    const x = -3.95 + (index % 7) * 0.235 + (row % 2) * 0.11;
    const path = [0, 0.33, 0.66, 1].map((t) => new Vector3(x + random.around(0.02), 0.12 + row * 0.2, -12.6 + t * 0.72 + random.around(0.03)));
    addTube(kit.wood, path, () => 0.105, { around: 12, lumps: 0.02, lumpMetres: 0.2 }, 2700 + index);
  }

  crown(stage, kit, [0.1, 2.72, TRUSSES[1] + 0.02], 0.62, 1.02, 2800);
  crown(stage, kit, [...FAR_CROWN], 0.52, 0.86, 2850);

  // Shields on the posts and walls.
  const shields = new Sculpture();
  for (const [index, [x, y, z, radius, lean]] of ([[-ROW, 2.02, TRUSSES[1], 0.36, 0], [ROW, 1.9, TRUSSES[1], 0.4, 0.05], [-ROW, 2.16, TRUSSES[2], 0.31, -0.04], [ROW, 2.08, TRUSSES[3], 0.38, 0.03]] as const).entries()) {
    const at = turned(x, y, z + 0.235, lean).multiply(new Matrix4().makeRotationX(-0.05 - Math.abs(lean))).multiply(new Matrix4().makeRotationZ(index * 1.7));
    shield(shields, kit.iron, at, radius, 2900 + index * 5);
  }
  // One stands on the floor where its owner left it.
  shield(shields, kit.iron, turned(3.14, 0.42, TRUSSES[1] + 0.42, 0.35).multiply(new Matrix4().makeRotationX(-0.3)), 0.42, 2935);

  shield(shields, kit.iron, moved(0, 3.12, HEARTH_Z + 0.2).multiply(new Matrix4().makeRotationX(-0.08)), 0.56, 2960);

  // Cloths across the side aisles.
  const cloths = new Sculpture();
  for (const [index, [side, truss, wide, long]] of ([[-1, 1, 0.98, 1.6], [1, 1, 0.72, 1.95], [-1, 3, 1.1, 1.3]] as const).entries()) {
    const z = TRUSSES[truss];
    timberBetween(kit.wood, [side * 3.05, 2.84, z + 0.13], [side * 4.45, 2.84 - index % 2 * 0.03, z + 0.13], 0.045, 0.045, 3000 + index, { ...BEAM, spacing: 0.1, bevel: 0.015 });
    addCloth(cloths, moved(side * (3.72 + (index % 3 - 1) * 0.07), 2.83, z + 0.13), wide, long, 3, 0.035, 3010 + index * 3);
  }

  const soot = (reach: Float): LayerUse => ({ layer: 'soot', amount: reach as never });
  const nearFire = smoothstep(float(2.6), float(0.3), vec3(worldPosition.x, worldPosition.y.sub(1.75).mul(0.55), worldPosition.z.sub(HEARTH_Z + 0.2)).length());
  const dusk = hewnStone(carved(stone, 2));
  stage.add(masonry.geometry(), await stage.coat(dusk, [{ layer: 'dirt', amount: 0.35 }, { layer: 'damp', amount: 0.3, riseMetres: 0.5 }, soot(nearFire.mul(0.62).add(0.18) as unknown as Float)]));
  stage.add(backing.geometry(), raise(tinted(wrapped(loam, 1), vec3(0.6, 0.75, 0.95) as unknown as Vec3), cloud(11, 4).mul(0.012) as unknown as Float));
  const grain = hallTimber(carved(timber, 1.3));
  stage.add(kit.wood.geometry(), await stage.coat(grain, [soot(nearFire.mul(0.5).add(smoothstep(float(3), float(6.5), worldPosition.y).mul(0.3)) as unknown as Float)]));
  const board = tinted(hallTimber(carved(timber, 1.2)), vec3(1.32, 1.24, 1.14) as unknown as Vec3);
  stage.add(kit.oak.geometry(), await stage.coat(board, [{ layer: 'dirt', amount: 0.22 }, { layer: 'wear', amount: 0.45 }]));

  // Feet have polished the way to the fire; along the walls dust and rushes lie.
  const way = smoothstep(float(1.25), float(0.45), abs(worldPosition.x.add(0.72)).add(cloud(1.3, 71).mul(0.4))).toVar() as unknown as Float;
  let boards = tinted(hallTimber(carved(timber, 1.35)), vec3(1.05, 1.02, 1) as unknown as Vec3);
  boards = tinted(boards, way.mul(0.55).add(0.8) as unknown as Float);
  boards = { ...boards, roughness: boards.roughness.sub(way.mul(smoothstep(float(-0.25), float(0.4), cloud(1.9, 73))).mul(0.3)) as unknown as Float };
  const ash = smoothstep(float(2.5), float(0.7), worldPosition.sub(vec3(0, 0, HEARTH_Z + 1)).length().add(cloud(2, 75).mul(0.5)));
  boards = mixLayers(boards, { ...boards, colour: vec3(0.05, 0.045, 0.042) as unknown as Vec3, roughness: float(0.95) as unknown as Float }, ash.mul(0.75) as unknown as Float);
  stage.add(floor.geometry(), await stage.coat(boards, [
    { layer: 'dirt', amount: way.oneMinus().mul(0.4).add(0.16) as never }, { layer: 'wear', amount: way.mul(0.6) as never }
  ]));
  strewRushes(stage);
  stage.add(porch.stone.geometry(), await stage.coat(dusk, [{ layer: 'dirt', amount: 0.35 }, soot(float(0.18) as unknown as Float)]), false);
  stage.add(porch.dark.geometry(), raise(tinted(wrapped(loam, 1), vec3(0.6, 0.75, 0.95) as unknown as Vec3), cloud(11, 4).mul(0.012) as unknown as Float));
  stage.add(porch.wood.geometry(), await stage.coat(grain, [soot(smoothstep(float(3), float(6.5), worldPosition.y).mul(0.42) as unknown as Float)]));
  stage.add(porch.floor.geometry(), await stage.coat(boards, [{ layer: 'dirt', amount: 0.4 }]), false);
  addIron(stage, porch.iron);

  addIron(stage, kit.iron);
  stage.add(kit.clay.geometry(), tinted(wrapped(loam, 0.5, 2), mix(vec3(1.9, 1.75, 1.6), vec3(3, 2.55, 2.1), piece.x) as unknown as Vec3));
  addWax(stage, kit.wax);

  // Painted quarters, worn to the wood where hands and blades have been.
  const painted = carved(timber, 0.9, 1);
  const share = local.x.div(0.36).div(Math.PI * 2);
  const out = local.y;
  const sector = mix(mix(above(0.5, fract(share.mul(3))), above(0.5, fract(share.mul(2))), above(0.34, piece.y)), above(abs(fract(out.mul(3.4)).sub(0.5)), 0.2), above(0.68, piece.y));
  const ink = mix(mix(vec3(0.055, 0.12, 0.14), vec3(0.2, 0.1, 0.035), above(0.5, piece.x)), vec3(0.42, 0.35, 0.22), sector);
  const chipped = smoothstep(float(0.18), float(0.32), cloud(7, 91).add(drift(30, 93).mul(0.2)));
  stage.add(shields.geometry(), { ...painted, colour: mix(ink.mul(painted.height.mul(0.6).add(0.6)), painted.colour.mul(0.8), chipped) as unknown as Vec3, roughness: float(0.62) as unknown as Float });

  const cloth = wool(mix(vec3(0.03, 0.085, 0.11), vec3(0.15, 0.085, 0.02), above(0.5, piece.x)) as unknown as Vec3, vec3(0.42, 0.33, 0.19) as unknown as Vec3);
  stage.add(cloths.geometry(), (material) => {
    material.colorNode = cloth.colour;
    material.roughness = 0.95;
    material.aoNode = cloth.occlusion;
    material.side = DoubleSide;
    material.emissiveNode = cloth.colour.mul(0.05);
  });

  light(stage, kit);
}

/** The end one comes in by, behind the viewer: a stone wall with a barred double door, and boards above it to the ridge. */
function gable(random: Random, slope: number, slant: number): Record<'stone' | 'dark' | 'wood' | 'floor' | 'iron', Sculpture> {
  const [stone, dark, wood, floor, iron] = [new Sculpture(), new Sculpture(), new Sculpture(), new Sculpture(), new Sculpture()];
  const end = 3.1;
  const half = 1.05;
  hewnWall(stone, turned(-HALF, 0, end, Math.PI / 2), end - 0.6, 5, 0.45, 205, () => 0.05);
  hewnWall(stone, turned(HALF, 0, 0.6, -Math.PI / 2), end - 0.6, 5, 0.45, 211, () => 0.05);
  hewnWall(stone, turned(HALF, 0, end, Math.PI), HALF * 2, 5, 0.45, 217, () => 0.05, (x) => Math.abs(x - HALF) < half + 0.1);
  addBlock(dark, moved(0, 3.6, end + 0.42), [HALF * 2 + 1.4, 7.6, 0.2], PLAIN, 21);
  for (const side of [-1, 1]) {
    addBlock(dark, moved(side * (HALF + 0.27), 1.4, end / 2 + 0.6), [0.4, 3, end], PLAIN, 22);
    timberBetween(wood, [side * (HALF - 0.05), 2.42, end], [side * (HALF - 0.05), 2.42, 0.8], 0.34, 0.3, 4001 + side);
    timberBetween(wood, [side * ROW, roofAt(ROW) - 0.22, end], [side * ROW, roofAt(ROW) - 0.22, 1.4], 0.24, 0.28, 4005 + side);
    timberBetween(wood, [side * (half + 0.16), 0, end - 0.02], [side * (half + 0.16), 2.4, end - 0.02], 0.26, 0.34, 4010 + side, { ...BEAM, spacing: 0.05 });
    // Two leaves of heavy boards, each with its iron straps.
    for (let board = 0; board < 4; board += 1) addBlock(wood, moved(side * (0.012 + (board + 0.5) * half / 4), 1.12, end + 0.12), [half / 4 - 0.008, 2.24, 0.07], { ...BOARD, bevel: 0.01, spacing: 0.06 }, 4020 + board * 2 + side);
    for (const high of [0.45, 1.75]) addBlock(iron, moved(side * half * 0.53, high, end + 0.075), [half * 0.9, 0.08, 0.02], { ...PLAIN, bevel: 0.006 }, 4030 + side);
    for (const z of [1.633, 2.666]) timberBetween(wood, [side * (HALF + 0.3), EAVES + 0.02, z], [side * 0.05, RIDGE - 0.02, z], 0.13, 0.16, Math.round(z * 100) + 4040 + side * 7, { ...BEAM, spacing: 0.09 });
    for (let index = 0; index < 13; index += 1) {
      const t = (index + 0.5) / 13;
      const matrix = new Matrix4().makeRotationZ(-side * slope).setPosition(side * (HALF + 0.35) * (1 - t), EAVES + (RIDGE - EAVES) * t + 0.14 + random.around(0.012), (end + 0.4 + 1.6) / 2);
      addBlock(wood, matrix, [slant / 13 + 0.03, 0.045, end + 0.4 - 1.6 - 0.01], { ...BOARD, spacing: 0.16 }, 4060 + index * 3 + side);
    }
    addBlock(dark, new Matrix4().makeRotationZ(-side * slope).setPosition(side * (HALF + 0.35) * 0.5, EAVES + (RIDGE - EAVES) * 0.5 + 0.27, 2.8), [slant + 0.12, 0.12, 1.8], PLAIN, 23);
  }
  timberBetween(wood, [0, RIDGE - 0.2, end], [0, RIDGE - 0.2, 1.4], 0.22, 0.28, 4110);
  timberBetween(wood, [-half - 0.5, 2.42, end - 0.04], [half + 0.5, 2.42, end - 0.04], 0.32, 0.36, 4111);
  braid(wood, turned(half + 0.4, 2.42, end - 0.23, Math.PI), half * 2 + 0.8, 0.24, 4112, 24);
  timberBetween(wood, [-half - 0.08, 1.12, end - 0.02], [half + 0.08, 1.12, end - 0.02], 0.12, 0.13, 4113, { ...BEAM, spacing: 0.05 });
  timberBetween(wood, [-HALF, 2.42, end + 0.04], [HALF, 2.42, end + 0.04], 0.3, 0.3, 4114);
  for (let index = 0; index < 24; index += 1) {
    const x = -HALF + 0.2 + index * 0.4;
    const top = roofAt(x) + 0.1;
    addBlock(wood, moved(x, (2.5 + top) / 2, end + 0.12), [0.39, top - 2.5, 0.07], { ...BOARD, spacing: 0.12 }, 4120 + index);
  }
  for (let index = 0; index < 27; index += 1) addBlock(floor, turned(-HALF + 0.18 + index * 0.355, -0.05 + random.around(0.005), (1.9 + end + 0.3) / 2, Math.PI / 2), [end + 0.3 - 1.9 - 0.008, 0.1, 0.347], { ...BOARD, bevel: 0.01, spacing: 0.06, lumps: 0.008, lumpMetres: 0.5 }, 4160 + index);
  barrel({ wood, iron }, [-3.9, 0, 2.3], 0.9, 4200);
  return { stone, dark, wood, floor, iron };
}

/** Cut rushes lying where nobody walks, thickest under the benches and against the walls. */
function strewRushes(stage: SceneStage): void {
  const random = new Random(41);
  const straws = new Sculpture();
  const [along, across, point] = [new Vector3(), new Vector3(), new Vector3()];
  for (let index = 0; index < 15000; index += 1) {
    const [x, z] = [random.around(HALF), 0.6 - (LENGTH - 1.4) * random.next() ** 1.25];
    const thick = fractal(x * 0.9, 0, z * 0.7, 81, 3) + step(0.35, 1.7, Math.abs(x + 0.72)) * 0.75 - 0.38;
    if (random.next() > thick * 1.7 || Math.hypot(x, z - HEARTH_Z) < 2.3) continue;
    const heading = fractal(x * 1.3, 4, z * 1.3, 83, 2) * 5 + random.around(0.9);
    const [length, width] = [random.between(0.07, 0.26), random.between(0.0018, 0.004)];
    along.set(Math.cos(heading), random.around(0.09), Math.sin(heading)).normalize();
    across.set(-along.z, 0, along.x).normalize();
    const y = 0.006 + random.next() * 0.014 + Math.abs(along.y) * length / 2;
    const [bow, tone, first] = [random.around(0.02), random.next(), straws.vertexCount];
    for (const t of [-0.5, 0, 0.5]) {
      for (const side of [-1, 0, 1]) {
        point.set(x, y + (side === 0 ? width * 0.8 : 0), z).addScaledVector(along, t * length).addScaledVector(across, side * width + (0.25 - t * t) * bow);
        straws.vertex(point, [t * length + tone, side * width], along, across, [tone, random.next(), 1, 0]);
      }
    }
    const start = straws.indexCount;
    for (const base of [first, first + 3]) for (const column of [0, 1]) straws.quad(base + column, base + column + 1, base + column + 4, base + column + 3);
    straws.smooth(first, start);
  }
  stage.add(straws.geometry(), (material) => {
    material.colorNode = mix(vec3(0.12, 0.085, 0.04), vec3(0.36, 0.27, 0.12), piece.x);
    material.roughness = 0.6;
    material.side = DoubleSide;
  });
}

/** Stone breast, open mouth, carved lintel and a hood that narrows to the roof. */
function hearth(stage: SceneStage, masonry: Sculpture, backing: Sculpture, kit: Kit, breast: number): void {
  const front = HEARTH_Z;
  const [mouth, spring] = [1.22, 0.98];
  // Jambs of big squared stones.
  for (const side of [-1, 1]) {
    for (let row = 0; row < 4; row += 1) {
      const wide = row % 2 === 0 ? 0.74 : 0.7;
      addBlock(masonry, moved(side * (mouth + 0.36), 0.2 + 0.2 + row * 0.4, front - 0.5), [wide, 0.388, 1.1], { ...HEWN, hideBack: false, spacing: 0.035, bevel: 0.035, scars: 0.02, scarMetres: 0.24 }, 3200 + row * 3 + side);
    }
    addBlock(masonry, moved(side * (mouth + 0.36), 0.1, front - 0.42), [0.94, 0.2, 1.4], { ...HEWN, hideBack: false, spacing: 0.04, bevel: 0.04 }, 3230 + side);
  }
  // A low arch of cut wedges.
  const stones = 11;
  for (let index = 0; index < stones; index += 1) {
    const angle = Math.PI * (0.115 + 0.77 * (index + 0.5) / stones);
    const [radiusX, radiusY] = [1.42, 0.76];
    const at = [Math.cos(angle) * radiusX, spring + Math.sin(angle) * radiusY] as const;
    const lean = Math.atan2(Math.sin(angle) / radiusY, Math.cos(angle) / radiusX) - Math.PI / 2;
    const isKey = index === (stones - 1) / 2;
    addBlock(masonry, new Matrix4().makeRotationZ(lean).setPosition(at[0], at[1] + (isKey ? 0.04 : 0), front - 0.42 + (isKey ? 0.06 : 0)), [0.32, isKey ? 0.54 : 0.44, 1.1], { ...HEWN, hideBack: false, spacing: 0.03, bevel: 0.026, lumps: 0.014 }, 3260 + index, {
      corners: [[0.035, 0], [-0.035, 0], [0.035, 0], [-0.035, 0]]
    });
  }
  // Lintel beam with its braid, on two corbels.
  timberBetween(kit.wood, [-breast - 0.25, 2.14, front + 0.12], [breast + 0.25, 2.14, front + 0.12], 0.42, 0.3, 3290);
  braid(kit.wood, moved(-breast - 0.1, 2.14, front + 0.34), breast * 2 + 0.2, 0.22, 3292, 40);
  addBlock(kit.oak, moved(0, 2.33, front + 0.16), [breast * 2 + 0.7, 0.07, 0.6], { ...BOARD, spacing: 0.05 }, 3295);
  for (const [x, tall, wide] of [[-1.75, 0.3, 0.1], [-1.42, 0.2, 0.09], [1.5, 0.26, 0.11]] as const) {
    addTurned(kit.clay, moved(x, 2.365, front + 0.24), rounded([[0, 0], [wide * 0.6, 0], [wide, tall * 0.4], [wide * 0.9, tall * 0.65], [wide * 0.45, tall * 0.85], [wide * 0.58, tall], [wide * 0.4, tall], [0, tall * 0.9]], 0.03), { around: 30, lumps: 0.003, lumpMetres: 0.06 }, Math.round(x * 100) + 3700);
  }
  for (const [index, x] of [-0.95, -0.82, 0.98, 1.12, 1.9].entries()) candle(stage, kit.wax, [x, 2.365, front + 0.26], [0.18, 0.11, 0.2, 0.12, 0.15][index]!, 3720 + index, 0.026);
  // Hood, course by course.
  for (let row = 0; row < 13; row += 1) {
    const t = row / 12;
    const half = breast * (1 - t) ** 1.25 * 0.62 + breast * 0.36;
    const y = 2.55 + row * 0.36;
    const depth = 1.05 - 0.35 * t;
    let x = -half;
    const random = new Random(3300 + row);
    while (x < half - 0.05) {
      let run = random.between(0.42, 0.85);
      if (half - x - run < 0.3) run = half - x;
      addBlock(masonry, moved(x + run / 2, y, front - 0.42 - (1.1 - depth) / 2 + random.around(0.012)), [run - JOINT, 0.36 - JOINT, depth], { ...HEWN, hideBack: false, spacing: 0.04, scars: 0.03, scarMetres: 0.25, bevel: random.between(0.018, 0.04) }, 3320 + row * 11 + Math.round(x * 10));
      x += run;
    }
  }
  addBlock(backing, moved(0, 1.2, front - 1.05), [breast * 2, 2.4, 0.2], PLAIN, 6);
  addBlock(backing, moved(0, 2.1, front - 0.6), [mouth * 2 + 0.6, 0.2, 0.9], PLAIN, 7);
  for (let row = 0; row < 5; row += 1) for (let column = 0; column < 8; column += 1) {
    addBlock(masonry, moved(-1.42 + column * 0.4 + (row % 2) * 0.1, 0.33 + row * 0.29, front - 0.95), [0.39, 0.28, 0.2], { ...HEWN, spacing: 0.05, bevel: 0.02 }, 3500 + row * 7 + column);
  }
  // Raised slab with a kerb.
  for (const [index, x] of [-1.5, -0.5, 0.5, 1.5].entries()) {
    addBlock(masonry, moved(x, 0.1, front + 0.42), [0.985, 0.21, 0.95], { ...HEWN, hideBack: false, spacing: 0.035, lumps: 0.012, bevel: 0.035 }, 3540 + index);
  }
  addBlock(masonry, moved(0, 0.12, front - 0.45), [mouth * 2, 0.2, 1.1], { ...HEWN, hideBack: false, spacing: 0.06 }, 3550);

  // Logs across two iron dogs, burning.
  const random = new Random(3600);
  for (const x of [-0.42, 0.42]) {
    addTube(kit.iron, curve([[x, 0.22, front - 0.75], [x, 0.36, front - 0.7], [x, 0.36, front - 0.1], [x, 0.22, front - 0.02], [x, 0.4, front + 0.06], [x, 0.62, front + 0.04]], 6), () => 0.022, { around: 8 }, 3601);
    addStone(kit.iron, [x, 0.65, front + 0.04], 0.045, 10, 3602, 1);
  }
  const logs = new Sculpture();
  for (const [index, [y, z, tilt]] of ([[0.45, -0.24, 0.02], [0.46, -0.5, -0.03], [0.62, -0.36, 0.09], [0.3, -0.38, 0]] as const).entries()) {
    const path = Array.from({ length: 9 }, (_, step) => new Vector3(-0.68 + step * 0.17 + random.around(0.01), y + (step - 4) * tilt * 0.17 + random.around(0.008), front + z + (step - 4) * random.around(0.006)));
    addTube(logs, path, () => 0.095, { around: 18, lumps: 0.03, lumpMetres: 0.12, flutes: 0.08, fluteCount: 6 }, 3610 + index);
  }
  for (let index = 0; index < 60; index += 1) addStone(logs, [random.around(0.75), 0.23 + random.next() * 0.05, front - 0.35 + random.around(0.32)], random.between(0.025, 0.06), 8, 3630 + index, 0.8);
  stage.add(logs.geometry(), (material) => {
    const char = cloud(9, 7).toVar();
    material.colorNode = mix(vec3(0.02, 0.017, 0.016), vec3(0.16, 0.14, 0.13), smoothstep(float(0.1), float(0.5), char.add(worldNormal.y.mul(0.2))));
    material.roughness = 0.95;
    const live = smoothstep(float(0.05), float(-0.3), char.add(drift(28, 3).mul(0.3)).add(worldPosition.y.sub(0.4).mul(0.5)));
    material.emissiveNode = mix(vec3(0.7, 0.05, 0), vec3(3.6, 0.85, 0.08), live).mul(live);
  });
  for (const [x, z, tall, seed] of [[-0.3, -0.3, 0.78, 3], [0.12, -0.38, 0.98, 8], [0.42, -0.26, 0.66, 13], [-0.08, -0.16, 0.62, 21], [-0.52, -0.42, 0.52, 27], [0.6, -0.44, 0.44, 31]] as const) {
    flame(stage, [x, 0.42, front + z], tall, FIRE, seed);
  }

  // A cauldron swung clear on its crane.
  addTube(kit.iron, curve([[1.0, 0.3, front + 0.08], [1.0, 1.42, front + 0.08], [0.93, 1.5, front + 0.1], [0.5, 1.5, front + 0.24]], 5), () => 0.02, { around: 8 }, 3700);
}

function light(stage: SceneStage, kit: Kit): void {
  const fire = [0, 0.95, HEARTH_Z + 0.42] as const;
  stage.sky('#59636e', '#54504e', '#2e2723', 0.6);
  stage.lamp('#ffa562', 50, fire);
  stage.lamp('#b9d0f0', 10, [-1.7, 2.9, 0.4], false);
  stage.lamp('#b4cdf2', 9, [3.6, 3.2, -0.6], false);
  stage.lamp('#ffb478', 5, [3.7, 1.9, -1.2], false);
  // Firelight thrown back by the boards of the floor finds its way up among the rafters.
  stage.lamp('#ffb27c', 8, [0.1, 4.75, -6.2], false, 1.6);
  stage.lamp('#ffc490', 17, [0.1, 2.95, TRUSSES[1]]);
  stage.lamp('#ffc490', 13, [FAR_CROWN[0], FAR_CROWN[1] + 0.23, FAR_CROWN[2]]);
  for (const [at, strength] of kit.lights) stage.lamp('#ffa860', strength, at, false);
  // Cold evening light through the smoke holes.
  const sun = [-0.62, 1, 0.16] as const;
  stage.sun('#c4daff', 6, sun, [0, 1.5, -6], 11, 2);
  const shafts: Shaft[] = VENTS.map(([z, half]) => {
    const top = [-2.15, 5.15, z] as const;
    const fall = top[1] / sun[1];
    return { from: top, to: [top[0] - sun[0] * fall, 0, top[2] - sun[2] * fall], radius: half * 0.8, colour: '#b4cffa', strength: 0.11 };
  });
  stage.haze('#4a3f3a', 0.012, 0.02, 4);
  stage.compose({
    occlusionSamples: 8, occlusionScale: 0.6, exposure: 1.16, shadows: [0.92, 1, 1.06], highlights: [1.02, 0.995, 0.96], lift: [0.01, 0.012, 0.018], contrast: 1.07, saturation: 1.02, bloom: 0.1, bloomThreshold: 1.3,
    occlusionMetres: 0.35, occlusion: 0.9, vignette: 0.32
  }, {
    glows: [
      { at: [fire[0], fire[1], fire[2] + 0.1], colour: '#ff8a3c', strength: 0.1, core: 0.5, reach: 2.6 },
      { at: [0.1, 2.85, TRUSSES[1]], colour: '#ffb070', strength: 0.022, core: 0.3, reach: 1.6 },
      { at: [FAR_CROWN[0], FAR_CROWN[1] + 0.13, FAR_CROWN[2]], colour: '#ffb070', strength: 0.022, core: 0.3, reach: 1.6 }, ...kit.glows
    ],
    shafts
  });
}
