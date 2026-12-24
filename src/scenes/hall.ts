import { DoubleSide, Matrix4, Vector3 } from 'three/webgpu';
import { abs, float, fract, mix, sin, smoothstep, step as above, vec3 } from 'three/tsl';
import type { Float, Vec3 } from '../surface/nodes/types';
import type { LayerUse } from '../layers';
import type { Glow, Shaft } from './atmosphere';
import { FIRE, flame } from './flame';
import { addCloth, addTube, addTurned, curve, rounded } from './forms';
import { calmed, carved, cloud, drift, local, mixLayers, piece, raise, tinted, worldNormal, worldPosition, wrapped, type Layer } from './layers';
import { Random, fractal, smoothstep as step } from './noise';
import { addIron, addWax, candle, chain } from './props';
import { Sculpture, addBlock, addStone, type BlockStyle } from './shapes';
import type { SceneStage, Triple } from './stage';

const HEWN: BlockStyle = { bevel: 0.03, spacing: 0.02, lumps: 0.03, lumpMetres: 0.45, chips: 0.035, chipMetres: 0.12, hideBack: true, bevelSteps: 3 };
const BEAM: BlockStyle = { bevel: 0.03, spacing: 0.06, lumps: 0.014, lumpMetres: 0.5, chips: 0.02, chipMetres: 0.14, bevelSteps: 3 };
const BOARD: BlockStyle = { bevel: 0.012, spacing: 0.09, lumps: 0.006, lumpMetres: 0.35, chips: 0.012, chipMetres: 0.1, bevelSteps: 2 };
const PLAIN: BlockStyle = { bevel: 0.01, spacing: 0.6, lumps: 0, lumpMetres: 1, chips: 0, chipMetres: 1, bevelSteps: 1 };
const JOINT = 0.014;

/** Half the hall's width, the height of its walls, and of the ridge. */
const HALF = 4.7;
const EAVES = 2.75;
const RIDGE = 6.9;
const LENGTH = 14.4;
/** Posts stand in two rows this far from the middle, a truss over each pair. */
const ROW = 2.75;
const TRUSSES = [-1.6, -4.65, -7.7, -10.75, -13.8] as const;
const HEARTH_Z = -12.2;
/** Smoke holes in the left slope of the roof: [z, half length]. */
const VENTS = [[-6.15, 0.72], [-9.2, 0.6]] as const;

const moved = (x: number, y: number, z: number): Matrix4 => new Matrix4().setPosition(x, y, z);
const turned = (x: number, y: number, z: number, yaw: number): Matrix4 => new Matrix4().makeRotationY(yaw).setPosition(x, y, z);
const roofAt = (x: number): number => EAVES + (RIDGE - EAVES) * (1 - Math.abs(x) / (HALF + 0.35));

/** Coursed blocks facing the matrix's +z. `open` leaves out a mouth, or trims a stone's run. */
function hewnWall(into: Sculpture, at: Matrix4, width: number, courses: number, course: number, seed: number, spacing: (x: number) => number, open?: (x: number, y: number) => boolean): void {
  const random = new Random(seed);
  for (let row = 0; row < courses; row += 1) {
    let x = -random.between(0, 0.5);
    while (x < width) {
      let run = (random.next() < 0.32 ? random.between(0.42, 0.62) : random.between(0.75, 1.15)) * course / 0.45;
      const from = Math.max(x, 0);
      x += run;
      run = Math.min(x, width) - from;
      if (run < 0.12 || open?.(from + run / 2, (row + 0.5) * course) === true) continue;
      const matrix = at.clone().multiply(new Matrix4().makeRotationZ(random.around(0.008)).setPosition(from + run / 2, (row + 0.5) * course, random.around(0.022) - 0.2));
      // Every mason had his own hand: some faces are dressed nearly flat, others left as they broke.
      const rough = random.next();
      const jolt = (): readonly [number, number] => [random.around(0.012), random.around(0.012)];
      addBlock(into, matrix, [run - JOINT, course - JOINT, 0.4], {
        ...HEWN, spacing: spacing(from + run / 2), bevel: 0.016 + 0.024 * rough, lumps: 0.012 + 0.03 * rough, lumpMetres: random.between(0.35, 0.7), scars: 0.012 + 0.04 * rough,
        scarMetres: random.between(0.16, 0.34), chips: random.between(0.01, 0.05)
      }, seed * 53 + row * 17 + Math.round(from * 10), { corners: [jolt(), jolt(), jolt(), jolt()] });
    }
  }
}

/** Two strands that pass over and under each other along a beam's face. The matrix's x runs along it, z out of it. */
function braid(into: Sculpture, at: Matrix4, length: number, height: number, seed: number, fine = 26): void {
  for (const strand of [0, 1]) {
    const path: Vector3[] = [];
    const steps = Math.round(length * fine);
    for (let step = 0; step <= steps; step += 1) {
      const x = step / steps * length;
      const phase = x * 1.35 / height + strand * Math.PI;
      path.push(new Vector3(x, Math.sin(phase) * height * 0.31, Math.cos(phase * 2 + strand * Math.PI) * height * 0.07).applyMatrix4(at));
    }
    addTube(into, path, () => height * 0.185, { around: 10, flat: 0.72, tone: 0.75 + strand * 0.15 }, seed + strand);
  }
}

/** A squared timber between two points, standing on its narrow side. */
function timberBetween(into: Sculpture, from: Triple, to: Triple, thick: number, deep: number, seed: number, style = BEAM): void {
  const [a, b] = [new Vector3(...from), new Vector3(...to)];
  const along = b.clone().sub(a);
  const length = along.length();
  along.normalize();
  const side = Math.abs(along.y) > 0.98 ? new Vector3(1, 0, 0) : new Vector3(0, 1, 0).cross(along).normalize();
  const up = along.clone().cross(side);
  const matrix = new Matrix4().makeBasis(along, up, side.negate().multiplyScalar(-1)).setPosition(a.add(b).multiplyScalar(0.5));
  addBlock(into, matrix, [length, deep, thick], style, seed);
}

/** Grey stone that relief, soot and firelight colour differently from block to block. */
function hewnStone(face: Layer): Layer {
  const [own, other] = [piece.x, piece.y];
  const third = own.mul(5.7).add(other.mul(2.9)).fract().toVar() as unknown as Float;
  let body = calmed(face, other.mul(0.8).add(0.35) as unknown as Float);
  body = tinted(body, own.mul(0.5).add(0.72) as unknown as Float);
  body = tinted(body, mix(vec3(0.76, 0.95, 1.18), vec3(0.94, 1, 1.06), third) as unknown as Vec3);
  // Coarse in one block, fine in the next, and hardly there in a third.
  const own3 = worldPosition.mul(own.mul(17).add(5)).add(third.mul(30)) as unknown as Vec3;
  const pocks = drift(1, 3, own3).add(drift(2.3, 5, own3).mul(0.5)).toVar();
  body = raise(body, pocks.mul(other.mul(other)).mul(0.011).div(own.mul(1.6).add(0.6)) as unknown as Float);
  // What stands proud is rubbed and catches light; what lies back holds soot.
  const proud = smoothstep(float(-0.55), float(0.4), piece.w.add(cloud(9, 2).mul(0.16)));
  body = tinted(body, mix(vec3(0.34, 0.33, 0.34), vec3(1.2, 1.19, 1.17), proud) as unknown as Vec3);
  const soot = smoothstep(float(-0.15), float(0.55), cloud(0.7, 11).add(worldPosition.y.sub(2.3).mul(0.28)).add(cloud(3, 13).mul(0.25)));
  body = tinted(body, mix(vec3(1), vec3(0.34, 0.32, 0.33), soot.mul(0.8)) as unknown as Vec3);
  const salts = smoothstep(float(0.2), float(0.62), cloud(1.5, 23).add(cloud(8, 25).mul(0.35))).mul(0.4);
  body = { ...body, colour: mix(body.colour, vec3(0.5, 0.49, 0.45), salts) as unknown as Vec3 };
  // Grit and hairline breaks keep the surface hard where it is calm.
  const grit = drift(120, 41).mul(0.6).add(drift(260, 43).mul(0.5)).mul(smoothstep(float(-0.15), float(0.4), cloud(2.1, 45).add(third.sub(0.5).mul(0.7))));
  body = raise(tinted(body, grit.mul(0.2).add(1) as unknown as Float), grit.mul(0.0011) as unknown as Float);
  const rust = smoothstep(float(0.18), float(0.6), cloud(1.9, 33)).mul(0.5);
  body = tinted(body, mix(vec3(1), vec3(1.06, 0.9, 0.76), rust) as unknown as Vec3);
  const arris = smoothstep(float(0.03), float(0.006), piece.z.add(cloud(9).mul(0.022))).mul(smoothstep(float(-0.05), float(0.4), cloud(2.7, 17).add(own.mul(0.4).sub(0.2))));
  body = { ...body, colour: mix(body.colour, body.colour.mul(0.8).add(vec3(0.13, 0.125, 0.118)), arris.mul(0.7)) as unknown as Vec3 };
  return tinted(body, smoothstep(float(-0.004), float(0.014), piece.z.add(drift(20, 5).mul(0.006))).mul(0.6).add(0.4) as unknown as Float);
}


/** Dark oak, each piece its own shade, rubbed pale along its arrises and grey with smoke high up. */
function hallTimber(face: Layer): Layer {
  let grain = calmed(face, piece.y.mul(0.7).add(0.5) as unknown as Float);
  grain = tinted(grain, piece.x.mul(0.5).add(0.42).mul(cloud(1.1, 6).mul(0.45).add(0.95)) as unknown as Float);
  grain = tinted(grain, smoothstep(float(0.001), float(0.014), piece.z).mul(0.5).add(0.5) as unknown as Float);
  const arris = smoothstep(float(0.035), float(0.012), piece.z.add(drift(9, 3).mul(0.012))).mul(smoothstep(float(-0.1), float(0.3), cloud(2.1, 19)));
  grain = tinted(grain, arris.mul(0.45).add(1) as unknown as Float);
  grain = tinted(grain, mix(vec3(1), vec3(0.6, 0.57, 0.56), smoothstep(float(2.7), float(5.4), worldPosition.y.add(cloud(1.4, 9).mul(0.8)))) as unknown as Vec3);
  grain = tinted(grain, vec3(0.78, 0.94, 1.04) as unknown as Vec3);
  return { ...grain, roughness: grain.roughness.add(0.08) as unknown as Float };
}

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
  const drawn = rim.add(heart).mul(inside).add(border).add(line).add(foot).clamp(0, 1);
  const worn = cloud(3, 51).mul(0.28).add(0.95);
  const colour = mix(field, figure, drawn.mul(smoothstep(float(-0.5), float(0), cloud(9, 55)).mul(0.35).add(0.6))).mul(worn).mul(thread.mul(0.12).add(0.95));
  const dusty = smoothstep(float(0.6), float(0), length.sub(y)).mul(0.35).add(smoothstep(float(0.05), float(0.5), cloud(1.7, 57)).mul(0.25));
  return {
    colour: mix(colour, vec3(0.1, 0.08, 0.06), dusty) as unknown as Vec3, bend: vec3(0) as unknown as Vec3, occlusion: piece.w.mul(0.3).add(0.7).clamp(0.3, 1) as unknown as Float,
    roughness: float(0.95) as unknown as Float, height: float(0.5) as unknown as Float
  };
}

/** A round board shield seen from its front, which faces the matrix's +z. */
function shield(boards: Sculpture, iron: Sculpture, at: Matrix4, radius: number, seed: number): void {
  const tipped = at.clone().multiply(new Matrix4().makeRotationX(Math.PI / 2));
  addTurned(boards, tipped, rounded([[0, 0.03], [radius * 0.5, 0.024], [radius, 0], [radius, -0.018], [0, -0.012]].reverse() as Array<[number, number]>, 0.006, 2).concat(), { around: 72 }, seed);
  addTurned(iron, tipped, [[radius * 0.965, 0.012], [radius * 1.02, 0.012], [radius * 1.035, 0], [radius * 1.02, -0.024], [radius * 0.95, -0.024]].reverse() as Array<[number, number]>, { around: 72, lumps: 0.003, lumpMetres: 0.05 }, seed + 1);
  addTurned(iron, tipped, [[radius * 0.3, 0.018], [radius * 0.29, 0.034], [radius * 0.2, 0.038], [radius * 0.18, 0.06], [radius * 0.1, 0.09], [0, 0.1]], { around: 32, lumps: 0.002, lumpMetres: 0.04 }, seed + 2);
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
    const angle = (index + 0.4) / 10 * Math.PI * 2;
    const [x, z] = [at[0] + Math.cos(angle) * radius, at[2] + Math.sin(angle) * radius];
    addTurned(kit.iron, moved(x, at[1] + 0.03, z), [[0.012, -0.02], [0.02, 0.005], [0.052, 0.022], [0.056, 0.032], [0.03, 0.028], [0, 0.026]], { around: 14 }, seed + 2);
    candle(stage, kit.wax, [x, at[1] + 0.055, z], 0.1 + (index * 7 % 5) * 0.016, seed + 10 + index);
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

function barrel(kit: Kit, at: Triple, tall: number, seed: number, lay = false): void {
  const matrix = lay ? new Matrix4().makeRotationX(Math.PI / 2).setPosition(...at) : moved(...at);
  const girth = tall * 0.36;
  const profile = Array.from({ length: 13 }, (_, step): readonly [number, number] => {
    const t = step / 12;
    return [girth * (0.8 + 0.2 * Math.sin(t * Math.PI)), t * tall];
  });
  addTurned(kit.wood, matrix, [[0, 0.04], [girth * 0.74, 0.04], [girth * 0.76, 0], ...profile, [girth * 0.74, tall], [girth * 0.73, tall - 0.04], [0, tall - 0.04]], { around: 96, staves: 15, staveDepth: 0.008, lumps: 0.006, lumpMetres: 0.2 }, seed);
  for (const t of [0.1, 0.3, 0.7, 0.9]) {
    const out = girth * (0.8 + 0.2 * Math.sin(t * Math.PI)) + 0.006;
    addTurned(kit.iron, matrix, [[out - 0.01, t * tall - 0.022], [out + 0.002, t * tall - 0.022], [out + 0.002, t * tall + 0.022], [out - 0.01, t * tall + 0.022]], { around: 48 }, seed + 1);
  }
}

/** A deep smoke-dark feasting hall, its great hearth burning at the far end. */
export async function hall(stage: SceneStage): Promise<void> {
  const [stone, timber, loam] = [await stage.bake('norse-hewn', 2048), await stage.bake('norse-timber', 2048), await stage.bake('norse-loam', 512)];
  stage.view({ position: [-0.95, 1.62, 1.35], yaw: -3.4, pitch: 3.6, fov: 55 });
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
  for (const [index, [x, z]] of ([[1.12, -2.95], [1.24, -5.35], [1.14, -7.7], [-3.75, -6.6], [-3.7, -9.1]] as const).entries()) {
    addTurned(kit.iron, moved(x, TOP, z), [[0, 0.004], [0.1, 0.004], [0.115, 0.018], [0.105, 0.02], [0, 0.012]], { around: 30 }, 2530 + index);
    for (const [at, [dx, dz]] of ([[0, -0.045], [0.05, 0.03], [-0.045, 0.035]] as const).entries()) candle(stage, kit.wax, [x + dx, TOP + 0.012, z + dz], [0.2, 0.13, 0.085][at]!, 2540 + index * 4 + at, 0.025);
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
  crown(stage, kit, [0.1, 2.72, TRUSSES[3] + 0.02], 0.62, 1.02, 2850);

  // Shields on the posts and walls.
  const shields = new Sculpture();
  for (const [index, [x, z]] of ([[-ROW, TRUSSES[1]], [ROW, TRUSSES[1]], [-ROW, TRUSSES[2]], [ROW, TRUSSES[2]], [-ROW, TRUSSES[3]], [ROW, TRUSSES[3]]] as const).entries()) {
    const at = turned(x, 2.02, z + 0.235, 0).multiply(new Matrix4().makeRotationX(-0.05)).multiply(new Matrix4().makeRotationZ(index * 1.1));
    shield(shields, kit.iron, at, 0.36, 2900 + index * 5);
  }

  shield(shields, kit.iron, moved(0, 3.12, HEARTH_Z + 0.2).multiply(new Matrix4().makeRotationX(-0.08)), 0.56, 2960);

  // Cloths across the side aisles.
  const cloths = new Sculpture();
  for (const [index, z] of TRUSSES.slice(1, 4).entries()) {
    for (const side of [-1, 1]) {
      timberBetween(kit.wood, [side * 3.05, 2.84, z + 0.13], [side * 4.45, 2.84, z + 0.13], 0.045, 0.045, 3000 + index, { ...BEAM, spacing: 0.1, bevel: 0.015 });
      addCloth(cloths, moved(side * 3.72, 2.84, z + 0.13), 0.94, 1.55, 3, 0.035, 3010 + index * 2 + side);
    }
  }

  const soot = (reach: Float): LayerUse => ({ layer: 'soot', amount: reach as never });
  const nearFire = smoothstep(float(2.6), float(0.3), vec3(worldPosition.x, worldPosition.y.sub(1.75).mul(0.55), worldPosition.z.sub(HEARTH_Z + 0.2)).length());
  const dusk = hewnStone(carved(stone, 2));
  stage.add(masonry.geometry(), await stage.coat(dusk, [{ layer: 'dirt', amount: 0.35 }, { layer: 'damp', amount: 0.3, riseMetres: 0.5 }, soot(nearFire.mul(0.62).add(0.18) as unknown as Float)]));
  stage.add(backing.geometry(), raise(tinted(wrapped(loam, 1), vec3(0.6, 0.75, 0.95) as unknown as Vec3), cloud(11, 4).mul(0.012) as unknown as Float));
  const grain = hallTimber(carved(timber, 1.3));
  stage.add(kit.wood.geometry(), await stage.coat(grain, [soot(nearFire.mul(0.5).add(smoothstep(float(3), float(6.5), worldPosition.y).mul(0.42)) as unknown as Float)]));
  const board = tinted(hallTimber(carved(timber, 1.2)), vec3(1.32, 1.24, 1.14) as unknown as Vec3);
  stage.add(kit.oak.geometry(), await stage.coat(board, [{ layer: 'dirt', amount: 0.22 }, { layer: 'wear', amount: 0.45 }]));

  // Feet have polished the way to the fire; along the walls dust and rushes lie.
  const way = smoothstep(float(1.25), float(0.45), abs(worldPosition.x.add(0.72)).add(cloud(1.3, 71).mul(0.4))).toVar() as unknown as Float;
  let boards = tinted(hallTimber(carved(timber, 1.35)), vec3(1.05, 1.02, 1) as unknown as Vec3);
  boards = tinted(boards, way.mul(0.55).add(0.8) as unknown as Float);
  boards = { ...boards, roughness: boards.roughness.sub(way.mul(0.38)) as unknown as Float };
  const ash = smoothstep(float(2.5), float(0.7), worldPosition.sub(vec3(0, 0, HEARTH_Z + 1)).length().add(cloud(2, 75).mul(0.5)));
  boards = mixLayers(boards, { ...boards, colour: vec3(0.05, 0.045, 0.042) as unknown as Vec3, roughness: float(0.95) as unknown as Float }, ash.mul(0.75) as unknown as Float);
  stage.add(floor.geometry(), await stage.coat(boards, [
    { layer: 'dirt', amount: way.oneMinus().mul(0.4).add(0.16) as never }, { layer: 'wear', amount: way.mul(0.6) as never }
  ]));
  strewRushes(stage);

  addIron(stage, kit.iron);
  stage.add(kit.clay.geometry(), tinted(wrapped(loam, 0.5, 2), mix(vec3(1.9, 1.75, 1.6), vec3(3, 2.55, 2.1), piece.x) as unknown as Vec3));
  addWax(stage, kit.wax);

  // Painted quarters, worn to the wood where hands and blades have been.
  const painted = carved(timber, 0.9, 1);
  const sector = above(0.5, fract(local.x.div(0.36).div(Math.PI * 2).mul(3)));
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
  stage.lamp('#cfd8e6', 7, [-1.7, 2.9, 0.4], false);
  stage.lamp('#c4d4ea', 6, [3.6, 3.2, -0.6], false);
  stage.lamp('#ffb478', 5, [3.7, 1.9, -1.2], false);
  stage.lamp('#ffc490', 17, [0.1, 2.95, TRUSSES[1]]);
  stage.lamp('#ffc490', 13, [0.1, 2.95, TRUSSES[3]]);
  for (const [at, strength] of kit.lights) stage.lamp('#ffa860', strength, at, false);
  // Cold evening light through the smoke holes.
  const sun = [-0.62, 1, 0.16] as const;
  stage.sun('#cfe0ff', 6, sun, [0, 1.5, -7.5], 9, 2);
  const shafts: Shaft[] = VENTS.map(([z, half]) => {
    const top = [-2.15, 5.15, z] as const;
    const fall = top[1] / sun[1];
    return { from: top, to: [top[0] - sun[0] * fall, 0, top[2] - sun[2] * fall], radius: half * 0.8, colour: '#bcd2f5', strength: 0.075 };
  });
  stage.haze('#4a3f3a', 0.012, 0.02, 4);
  stage.compose({
    exposure: 1.16, shadows: [0.92, 1, 1.06], highlights: [1.02, 0.995, 0.96], lift: [0.01, 0.012, 0.018], contrast: 1.07, saturation: 1.02, bloom: 0.1, bloomThreshold: 1.3,
    occlusionMetres: 0.35, occlusion: 0.9, vignette: 0.32
  }, {
    glows: [
      { at: [fire[0], fire[1], fire[2] + 0.1], colour: '#ff8a3c', strength: 0.1, core: 0.5, reach: 2.6 },
      { at: [0.1, 2.85, TRUSSES[1]], colour: '#ffb070', strength: 0.022, core: 0.3, reach: 1.6 },
      { at: [0.1, 2.85, TRUSSES[3]], colour: '#ffb070', strength: 0.022, core: 0.3, reach: 1.6 }, ...kit.glows
    ],
    shafts
  });
}
