import { DoubleSide, Matrix4, Vector3 } from 'three/webgpu';
import { abs, float, fract, max, mix, smoothstep, vec3 } from 'three/tsl';
import type { LayerUse } from '../layers';
import type { BakedSurface } from '../surface';
import type { Float, Vec3 } from '../surface/nodes/types';
import type { Glow } from './atmosphere';
import { BEAM, BOARD, HEWN, PLAIN, braid, hewnStone, moved } from './carpentry';
import { FIRE, flame } from './flame';
import { addTube, curve } from './forms';
import { calmed, carved, cloud, drift, local, piece, raise, tinted, worldNormal, worldPosition, wrapped, type Layer } from './layers';
import { Random, fractal } from './noise';
import { addIron } from './props';
import { Sculpture, addBlock } from './shapes';
import type { SceneStage, Triple } from './stage';

/** Everything a yard is built from, one mesh to each stuff. */
export class Yard {
  public readonly wood = new Sculpture();
  public readonly stone = new Sculpture();
  public readonly daub = new Sculpture();
  public readonly shingle = new Sculpture();
  public readonly thatch = new Sculpture();
  public readonly straw = new Sculpture();
  public readonly iron = new Sculpture();
  public readonly panes = new Sculpture();
  public readonly dark = new Sculpture();
  public readonly glows: Glow[] = [];
}

export type Face = 'front' | 'back' | 'left' | 'right';

export interface Opening {
  face: Face;
  /** Middle of the opening along its wall, and its sill above the ground. */
  x: number;
  y: number;
  width: number;
  height: number;
  isDoor?: boolean;
  /** How brightly it is lit from within; 0 is dark. */
  light?: number;
  shutters?: boolean;
}

export interface House {
  at: Triple;
  yaw: number;
  /** Across the gable, along the ridge, up to the eaves, and from there to the ridge. */
  width: number;
  depth: number;
  wall: number;
  rise: number;
  plinth: number;
  walls: 'planks' | 'daub' | 'logs';
  roof: 'shingle' | 'thatch' | 'bare';
  /** How far the roof stands out over the gables and the eaves. */
  over?: readonly [number, number];
  /** 1 for a house close by; more for one further off, which needs less detail. */
  coarse: number;
  openings: readonly Opening[];
  /** Carved strands on the tie beam and crossed boards over the gable. */
  carved?: boolean;
  seed: number;
}

/** The slopes of a gabled roof: x along the ridge, y up the slope, z out of it, from the middle of the eave. */
export function slopes(frame: Matrix4, { width, depth, wall, rise, over = [0.45, 0.4] }: Pick<House, 'width' | 'depth' | 'wall' | 'rise' | 'over'>): Array<{ matrix: Matrix4; run: number; long: number }> {
  const slant = Math.hypot(width / 2, rise);
  const [cos, sin] = [width / 2 / slant, rise / slant];
  return [-1, 1].map((side) => {
    const out = new Vector3(side * sin, cos, 0);
    const up = new Vector3(-side * cos, sin, 0);
    const along = up.clone().cross(out);
    const eave = new Vector3(side * width / 2, wall, 0).addScaledVector(up, -over[1]);
    return { matrix: frame.clone().multiply(new Matrix4().makeBasis(along, up, out).setPosition(eave)), run: slant + over[1], long: depth + over[0] * 2 };
  });
}

/** Split shingles in overlapping courses. Some have slipped, some are lost. */
export function layShingles(into: Sculpture, under: Sculpture, matrix: Matrix4, run: number, long: number, coarse: number, seed: number): void {
  addBlock(under, matrix.clone().multiply(moved(0, run / 2, 0)), [long - 0.06, run, 0.07], PLAIN, seed);
  const random = new Random(seed);
  const gauge = 0.17 * Math.sqrt(coarse);
  const courses = Math.ceil(run / gauge);
  for (let course = 0; course < courses; course += 1) {
    let x = -long / 2 - random.next() * 0.1;
    const y = course * gauge;
    while (x < long / 2) {
      const wide = random.between(0.11, 0.23) * Math.sqrt(coarse);
      if (random.next() > 0.012) {
        const tall = Math.min(gauge * 2.1, run - y + 0.05);
        const at = matrix.clone().multiply(new Matrix4().makeRotationX(0.075).setPosition(x + wide / 2, y + tall / 2 - 0.05 + random.around(0.018) - (random.next() < 0.03 ? 0.07 : 0), 0.055 + random.around(0.005)))
          .multiply(new Matrix4().makeRotationZ(random.around(0.022)));
        addBlock(into, at, [wide - 0.008, tall, 0.022], { bevel: 0.006, bevelSteps: 1, spacing: coarse > 1.5 ? 0.4 : 0.12, lumps: 0.006, lumpMetres: 0.1, chips: 0.012, chipMetres: 0.05 }, seed * 7 + course * 131 + Math.round(x * 50));
      }
      x += wide;
    }
  }
}

/** One stalk: a creased strip `length` long, bowed a little. */
function addStalk(into: Sculpture, at: Vector3, along: Vector3, out: Vector3, length: number, width: number, bow: number, tone: number, shade: number): void {
  const across = new Vector3().crossVectors(out, along).normalize();
  const point = new Vector3();
  const [first, start] = [into.vertexCount, into.indexCount];
  for (const t of [-0.5, 0.1, 0.5]) {
    for (const side of [-1, 0, 1]) {
      point.copy(at).addScaledVector(along, t * length).addScaledVector(across, side * width + (0.25 - t * t) * bow).addScaledVector(out, side === 0 ? width * 0.8 : 0);
      into.vertex(point, [t * length + tone, side * width], along, across, [tone, shade, 1, 0]);
    }
  }
  for (const base of [first, first + 3]) for (const column of [0, 1]) into.quad(base + column, base + column + 1, base + column + 4, base + column + 3);
  into.smooth(first, start);
}

/** Thatch: a thick quilt cut round at its edges, with loose stalks lying down it and hanging from its hems. */
export function layThatch(yard: Yard, matrix: Matrix4, run: number, long: number, coarse: number, seed: number): void {
  const thick = 0.26;
  addBlock(yard.thatch, matrix.clone().multiply(moved(0, run / 2 - 0.06, thick / 2 - 0.05)), [long, run + 0.3, thick], { bevel: 0.12, bevelSteps: 5, spacing: 0.09 * coarse, lumps: 0.05, lumpMetres: 0.55, chips: 0.03, chipMetres: 0.25 }, seed);
  const random = new Random(seed + 1);
  const [down, out, side] = [new Vector3(0, -1, 0).transformDirection(matrix), new Vector3(0, 0, 1).transformDirection(matrix), new Vector3(1, 0, 0).transformDirection(matrix)];
  const count = Math.round(run * long * 420 / coarse);
  const at = new Vector3();
  const along = new Vector3();
  for (let index = 0; index < count; index += 1) {
    const isHem = random.next() < 0.22;
    const isEnd = !isHem && random.next() < 0.1;
    const x = isEnd ? (random.next() < 0.5 ? -1 : 1) * (long / 2 - 0.02 + random.around(0.05)) : random.around(long / 2 - 0.03);
    const y = isHem ? -0.17 + random.around(0.07) : random.between(-0.05, run + 0.02);
    // Layers of thatch end in soft steps.
    const step = (y * 1.35 + fractal(x * 0.8, 1, 0, seed, 2) * 0.35) % 1;
    const lift = isHem ? random.between(0.0, thick * 0.75) : thick - 0.045 + 0.022 * (1 - Math.abs(step)) + fractal(x / 0.55, y / 0.55, 3, seed, 3) * 0.02;
    at.set(x, y, lift - (isEnd ? random.next() * thick * 0.7 : 0)).applyMatrix4(matrix);
    along.copy(down).addScaledVector(side, random.around(0.16)).addScaledVector(out, random.around(0.05) - (isHem ? 0.06 : 0)).normalize();
    addStalk(yard.straw, at, along, out, random.between(0.2, 0.5) * Math.sqrt(coarse), random.between(0.0025, 0.0055) * coarse, random.around(0.03), random.next(), random.next());
  }
}

/** A frame standing on one of the house's walls: x along it, y up, z outwards. */
function wallFrame(frame: Matrix4, face: Face, width: number, depth: number): Matrix4 {
  const [yaw, out] = ({ front: [0, depth / 2], back: [Math.PI, depth / 2], right: [Math.PI / 2, width / 2], left: [-Math.PI / 2, width / 2] } as const)[face];
  const turn = new Matrix4().makeRotationY(yaw);
  return frame.clone().multiply(turn).multiply(moved(0, 0, out));
}

/** A timber on a wall or a roof: `thick` out of the frame's xy plane, `deep` across it. */
function between(into: Sculpture, frame: Matrix4, from: Triple, to: Triple, thick: number, deep: number, seed: number, style = BEAM): void {
  const [a, b] = [new Vector3(...from).applyMatrix4(frame), new Vector3(...to).applyMatrix4(frame)];
  const along = b.clone().sub(a);
  const length = along.length();
  along.normalize();
  const up = new Vector3(0, 0, 1).transformDirection(frame).cross(along).normalize();
  const out = along.clone().cross(up);
  addBlock(into, new Matrix4().makeBasis(along, up, out).setPosition(a.add(b).multiplyScalar(0.5)), [length, deep, thick], style, seed);
}

function fitOpening(yard: Yard, wall: Matrix4, hole: Opening, house: House, seed: number): void {
  const { x, y, width, height, light = 0, isDoor = false } = hole;
  const { coarse } = house;
  const style = { ...BEAM, spacing: 0.06 * coarse, bevel: 0.014, lumps: 0.006 };
  const random = new Random(seed);
  const jamb = isDoor ? 0.15 : 0.085;
  for (const side of [-1, 1]) between(yard.wood, wall, [x + side * (width / 2 + jamb / 2), y - 0.02, 0.05], [x + side * (width / 2 + jamb / 2 - (isDoor ? 0.02 : 0)), y + height + 0.03, 0.05], 0.17, jamb, seed + side, style);
  between(yard.wood, wall, [x - width / 2 - jamb * 1.7, y + height + jamb / 2, 0.06], [x + width / 2 + jamb * 1.7, y + height + jamb / 2 + random.around(0.008), 0.06], 0.2, jamb * 1.15, seed + 3, style);
  between(yard.wood, wall, [x - width / 2 - jamb * 1.5, y - jamb * 0.4, 0.075], [x + width / 2 + jamb * 1.5, y - jamb * 0.4, 0.075], 0.23, jamb * 0.9, seed + 4, style);
  if (isDoor) {
    const boards = Math.max(3, Math.round(width / 0.2));
    for (let board = 0; board < boards; board += 1) {
      addBlock(yard.wood, wall.clone().multiply(moved(x - width / 2 + (board + 0.5) * width / boards, y + height / 2, -0.015)), [width / boards - 0.006, height, 0.05], { ...BOARD, spacing: 0.1 * coarse }, seed + 10 + board);
    }
    for (const high of [0.2, 0.78]) {
      addBlock(yard.iron, wall.clone().multiply(moved(x - 0.04, y + height * high, 0.016)), [width * 0.88, 0.045, 0.012], { ...PLAIN, bevel: 0.004 }, seed + 20);
      const curl = curve([[x + width * 0.34, y + height * high, 0.02], [x + width * 0.42, y + height * high + 0.05, 0.02], [x + width * 0.36, y + height * high + 0.09, 0.02]], 4).map((point) => point.applyMatrix4(wall));
      addTube(yard.iron, curl, () => 0.011, { around: 5 }, seed + 21);
    }
    const ring = Array.from({ length: 15 }, (_, step) => new Vector3(x - width * 0.32 + Math.cos(step / 14 * Math.PI * 2) * 0.055, y + height * 0.47 + Math.sin(step / 14 * Math.PI * 2) * 0.055, 0.03).applyMatrix4(wall));
    addTube(yard.iron, ring, () => 0.009, { around: 5 }, seed + 22);
    return;
  }
  addBlock(light > 0 ? yard.panes : yard.dark, wall.clone().multiply(moved(x, y + height / 2, -0.02)), [width, height, 0.02], { ...PLAIN, spacing: 0.1, uvOffset: [light, random.next()] }, seed + 30);
  const [across, down] = [Math.max(1, Math.round(width / 0.24)), Math.max(1, Math.round(height / 0.3))];
  for (let bar = 1; bar < across; bar += 1) between(yard.wood, wall, [x - width / 2 + bar * width / across, y, 0.012], [x - width / 2 + bar * width / across, y + height, 0.012], 0.03, 0.026, seed + 31 + bar, { ...style, bevel: 0.006 });
  for (let bar = 1; bar < down; bar += 1) between(yard.wood, wall, [x - width / 2, y + bar * height / down, 0.014], [x + width / 2, y + bar * height / down, 0.014], 0.03, 0.026, seed + 41 + bar, { ...style, bevel: 0.006 });
  if (hole.shutters !== true) return;
  for (const side of [-1, 1]) {
    const open = side * random.between(0.16, 0.5);
    const hinge = wall.clone().multiply(new Matrix4().makeRotationY(-open).setPosition(x + side * (width / 2 + jamb), y + height / 2, 0.12));
    const leaf = width / 2 + 0.02;
    for (let board = 0; board < 2; board += 1) addBlock(yard.wood, hinge.clone().multiply(moved(side * (board + 0.5) * leaf / 2, 0, 0)), [leaf / 2 - 0.005, height + 0.04, 0.028], { ...BOARD, bevel: 0.006, spacing: 0.1 }, seed + 50 + board + side);
    for (const high of [-0.3, 0.3]) addBlock(yard.wood, hinge.clone().multiply(moved(side * leaf / 2, high * height, 0.024)), [leaf * 0.92, 0.055, 0.022], { ...BOARD, bevel: 0.005, spacing: 0.2 }, seed + 60 + side);
  }
}

/** Builds a timbered house on a stone footing, its front gable facing the matrix's +z. */
export function buildHouse(yard: Yard, house: House): void {
  const { at, yaw, width, depth, wall, rise, plinth, coarse, seed, openings, over = [0.45, 0.4] } = house;
  const frame = new Matrix4().makeRotationY(yaw).setPosition(...at);
  const random = new Random(seed);
  const heavy = { ...BEAM, spacing: 0.06 * coarse, bevel: 0.03 };
  addBlock(yard.dark, frame.clone().multiply(moved(0, wall / 2, 0)), [width - 0.24, wall + 0.1, depth - 0.24], PLAIN, seed);

  for (const [index, face] of (['front', 'back', 'left', 'right'] as const).entries()) {
    const isGable = index < 2;
    const long = isGable ? width : depth;
    const stand = wallFrame(frame, face, width, depth);
    const holes = openings.filter((hole) => hole.face === face);
    // Stones of the footing, no two alike.
    const courses = Math.max(1, Math.round((plinth + 0.25) / 0.3));
    const course = (plinth + 0.25) / courses;
    for (let row = 0; row < courses; row += 1) {
      let x = -long / 2 - 0.07 - (row % 2) * 0.1;
      while (x < long / 2) {
        const run = Math.min(random.between(0.28, 0.85), long / 2 + 0.1 - x);
        if (run < 0.1) break;
        addBlock(yard.stone, stand.clone().multiply(moved(x + run / 2, -0.25 + (row + 0.5) * course, -0.06 + random.around(0.03))), [run - 0.012, course - 0.01, 0.34], {
          ...HEWN, spacing: 0.035 * coarse, bevel: random.between(0.02, 0.05), scars: random.between(0.01, 0.04), scarMetres: random.between(0.14, 0.3)
        }, seed * 17 + index * 71 + row * 13 + Math.round(x * 20));
        x += run;
      }
    }
    const top = (x: number): number => isGable ? wall + rise * Math.max(1 - Math.abs(x) / (width / 2), 0) : wall;
    /** Fills an upright strip of wall, leaving out what openings take. */
    const strip = (x: number, wide: number, fill: (low: number, high: number) => void): void => {
      let low = plinth;
      const high = Math.min(top(x - wide / 2), top(x + wide / 2)) + (isGable ? 0.12 : 0);
      for (const hole of holes.filter((one) => Math.abs(one.x - x) < one.width / 2 + wide * 0.3).sort((a, b) => a.y - b.y)) {
        if (hole.y - low > 0.03) fill(low, hole.y);
        low = Math.max(low, hole.y + hole.height);
      }
      if (high - low > 0.03) fill(low, high);
    };
    if (house.walls === 'logs') {
      const girth = 0.26;
      for (let y = plinth + girth / 2; y < (isGable ? wall + rise : wall); y += girth * 0.93) {
        const reach = isGable && y > wall ? (1 - (y - wall) / rise) * width / 2 : long / 2 + 0.22;
        let from = -reach;
        const cuts = holes.filter((hole) => y > hole.y - 0.02 && y < hole.y + hole.height + 0.02).sort((a, b) => a.x - b.x);
        for (const stop of [...cuts.map((hole): readonly [number, number] => [hole.x - hole.width / 2, hole.x + hole.width / 2]), [reach, reach] as const]) {
          const span = stop[0] - from;
          if (span > 0.12) {
            const steps = Math.max(2, Math.ceil(span / (0.12 * coarse)));
            const bow = random.around(0.012);
            const path = Array.from({ length: steps + 1 }, (_, step) => new Vector3(from + span * step / steps, y + (isGable && y < wall ? girth * 0.46 : 0) + bow * Math.sin(step / steps * Math.PI), -0.1).applyMatrix4(stand));
            addTube(yard.wood, path, () => girth / 2 * random.between(0.985, 1.015), { around: coarse > 1.4 ? 10 : 18, lumps: 0.016, lumpMetres: 0.22, flutes: 0.02, fluteCount: 5 }, seed * 3 + index * 41 + Math.round(y * 30));
          }
          from = stop[1];
        }
      }
    } else if (house.walls === 'planks') {
      let x = -long / 2 + 0.1;
      while (x < long / 2 - 0.1) {
        const wide = Math.min(random.between(0.17, 0.31), long / 2 - 0.1 - x);
        const set = random.around(0.014);
        strip(x + wide / 2, wide, (low, high) => addBlock(yard.wood, stand.clone().multiply(new Matrix4().makeRotationZ(random.around(0.003)).setPosition(x + wide / 2, (low + high) / 2, -0.03 + set)), [wide - 0.007, high - low, 0.055], { ...BOARD, spacing: 0.1 * coarse, bevel: 0.01 }, seed * 5 + index * 97 + Math.round(x * 40 + low * 9)));
        x += Math.max(wide, 0.05);
      }
    } else {
      const wide = 0.24;
      for (let x = -long / 2 + 0.1 + wide / 2; x < long / 2 - 0.1; x += wide) {
        strip(x, wide, (low, high) => addBlock(yard.daub, stand.clone().multiply(moved(x, (low + high) / 2, -0.07)), [wide + 0.004, high - low + 0.004, 0.05], { ...PLAIN, bevel: 0.001, spacing: 0.08 * coarse, lumps: 0, uvOffset: [0, 0] }, seed));
      }
      // Studs and a wandering brace or two, wherever no opening stands in their way.
      const studs = Math.max(2, Math.round(long / 1.15));
      for (let stud = 1; stud < studs; stud += 1) {
        const sx = -long / 2 + stud * long / studs + random.around(0.06);
        strip(sx, 0.16, (low, high) => between(yard.wood, stand, [sx + random.around(0.015), low, -0.01], [sx, high, -0.01], 0.13, 0.15, seed + 200 + stud + index * 9, heavy));
      }
      for (const side of [-1, 1]) between(yard.wood, stand, [side * (long / 2 - 0.12), plinth + 0.55 + random.around(0.1), 0], [side * (long / 2 - 0.95), plinth + 0.06, 0], 0.1, 0.13, seed + 230 + side + index * 3, heavy);
    }
    if (house.walls !== 'logs') {
      between(yard.wood, stand, [-long / 2 - 0.1, plinth + 0.05, 0.015], [long / 2 + 0.1, plinth + 0.05, 0.015], 0.24, 0.2, seed + 100 + index, heavy);
      between(yard.wood, stand, [-long / 2 - 0.16, wall, 0.025], [long / 2 + 0.16, wall, 0.025], 0.24, 0.24, seed + 110 + index, heavy);
      for (const side of [-1, 1]) between(yard.wood, stand, [side * (long / 2 - 0.04), plinth - 0.05, -0.04], [side * (long / 2 - 0.04), wall + 0.05, -0.04], 0.24, 0.24, seed + 120 + index * 2 + side, heavy);
      if (house.carved === true && isGable) braid(yard.wood, stand.clone().multiply(moved(-long / 2 + 0.1, wall, 0.155)), long - 0.2, 0.18, seed + 140, 26);
    }
    for (const [number, hole] of holes.entries()) fitOpening(yard, stand, hole, house, seed * 11 + index * 131 + number * 71);
  }

  for (const [side, { matrix, run, long }] of slopes(frame, house).entries()) {
    if (house.roof === 'shingle') layShingles(yard.shingle, yard.dark, matrix, run, long, coarse, seed + 300 + side);
    else if (house.roof === 'thatch') layThatch(yard, matrix, run, long, coarse, seed + 310 + side);
    else addBlock(yard.wood, matrix.clone().multiply(moved(0, run / 2, 0)), [long, run, 0.09], { ...BOARD, spacing: 0.3 }, seed + 320 + side);
    // Rafter tails under the eaves, and purlins that carry the overhang.
    for (let x = -depth / 2 + 0.1; x <= depth / 2; x += 0.72) between(yard.wood, matrix, [x, 0.03, -0.1], [x, over[1] + 0.3, -0.1], 0.09, 0.11, seed + 330 + Math.round(x * 9), heavy);
    for (const share of [0.2, 0.62]) between(yard.wood, matrix, [-long / 2 + 0.03, run * share, -0.12], [long / 2 - 0.03, run * share, -0.12], 0.14, 0.14, seed + 350 + side, heavy);
    if (house.roof === 'thatch') continue;
    // Barge boards; on a carved house they cross above the ridge.
    const beyond = house.carved === true ? 0.42 : 0.03;
    for (const end of [-1, 1]) between(yard.wood, matrix, [end * (long / 2 - 0.02), -0.04, 0.03], [end * (long / 2 - 0.02 - (side === 0 ? 0 : 0.05)), run + beyond, 0.03], 0.055, 0.2, seed + 360 + side * 2 + end, { ...BEAM, spacing: 0.07 * coarse, bevel: 0.014 });
  }
  const ridge = wall + rise + (house.roof === 'thatch' ? 0.2 : 0.1);
  if (house.roof !== 'thatch') between(yard.wood, frame, [0, ridge, -depth / 2 - over[0]], [0, ridge, depth / 2 + over[0]], 0.2, 0.12, seed + 370, heavy);
  else {
    // A rolled ridge held down by crossed hazel rods.
    const steps = Math.ceil(depth * 5);
    const path = Array.from({ length: steps + 1 }, (_, step) => new Vector3(0, ridge + 0.02 + 0.03 * fractal(step * 0.21, 2, 0, seed, 2), (step / steps - 0.5) * (depth + over[0] * 1.9)).applyMatrix4(frame));
    addTube(yard.thatch, path, () => 0.2, { around: 14, lumps: 0.05, lumpMetres: 0.3, flat: 0.8 }, seed + 380);
    for (let z = -depth / 2; z < depth / 2; z += 0.55) {
      for (const lean of [-1, 1]) between(yard.wood, frame, [-0.34, ridge - 0.1, z], [0.12 * lean + 0.2, ridge + 0.28, z + lean * 0.12], 0.025, 0.025, seed + 390, { ...BEAM, spacing: 0.2, bevel: 0.009 });
    }
  }
}

/** Upright stakes with rods woven between them, along a path over the ground. Every length sags and leans in its own way. */
export function wattle(yard: Yard, path: ReadonlyArray<readonly [number, number]>, lie: (x: number, z: number) => number, tall: number, coarse: number, seed: number): void {
  const random = new Random(seed);
  const line = curve(path.map(([x, z]): Triple => [x, 0, z]), 40);
  const along: number[] = [0];
  for (let index = 1; index < line.length; index += 1) along.push(along[index - 1]! + line[index]!.distanceTo(line[index - 1]!));
  const total = along.at(-1)!;
  const spot = (metres: number): Vector3 => {
    let index = 1;
    while (index < line.length - 1 && along[index]! < metres) index += 1;
    return line[index - 1]!.clone().lerp(line[index]!, Math.min((metres - along[index - 1]!) / Math.max(along[index]! - along[index - 1]!, 1e-6), 1));
  };
  const pitch = 0.42;
  const stakes = Math.round(total / pitch);
  const leans = Array.from({ length: stakes + 1 }, () => [random.around(0.05), random.around(0.05)] as const);
  const [heading, side] = [new Vector3(), new Vector3()];
  for (let stake = 0; stake <= stakes; stake += 1) {
    const foot = spot(stake / stakes * total);
    const y = lie(foot.x, foot.z);
    const high = tall * random.between(1, 1.25);
    addTube(yard.wood, [-0.2, 0.3, 0.7, 1].map((t) => new Vector3(foot.x + leans[stake]![0] * Math.max(t, 0), y + high * t, foot.z + leans[stake]![1] * Math.max(t, 0))), (t) => 0.027 * (1 - t * 0.25), { around: coarse > 1 ? 6 : 9, lumps: 0.006, lumpMetres: 0.08 }, seed + stake);
  }
  const rods = Math.round(tall / 0.052);
  for (let rod = 0; rod < rods; rod += 1) {
    const share = (rod + 0.5) / rods;
    let from = -random.between(0, 1.5);
    while (from < total) {
      const to = Math.min(from + random.between(2.2, 4.2), total);
      const start = Math.max(from, 0);
      // The top rods have broken away here and there.
      if (!(share > 0.72 && fractal(start * 0.4, share * 2, 0, seed, 2) > 0.22) && to - start > 0.3) {
        const steps = Math.ceil((to - start) / (0.07 * coarse));
        const thick = random.between(0.012, 0.021);
        const rods3 = Array.from({ length: steps + 1 }, (_, step) => {
          const metres = start + (to - start) * step / steps;
          const at = spot(metres);
          heading.copy(spot(Math.min(metres + 0.1, total))).sub(spot(Math.max(metres - 0.1, 0))).normalize();
          side.set(-heading.z, 0, heading.x);
          const weave = Math.sin(metres / (total / stakes) * Math.PI + (rod % 2) * Math.PI) * 0.032;
          const sag = fractal(metres * 0.5, rod * 0.13, 0, seed + 5, 2) * 0.05;
          // Between two stakes a rod passes smoothly from the lean of one to that of the next.
          const stake = metres / total * stakes;
          const [near, next] = [leans[Math.min(Math.floor(stake), stakes)]!, leans[Math.min(Math.floor(stake) + 1, stakes)]!];
          const lean = [0, 1].map((axis) => near[axis]! + (next[axis]! - near[axis]!) * (stake % 1)) as [number, number];
          return at.clone().setY(lie(at.x, at.z) + 0.04 + share * tall * 0.95 + sag).addScaledVector(side, weave).add(new Vector3(lean[0] * share, 0, lean[1] * share));
        });
        addTube(yard.wood, rods3, (t) => thick * (1 - t * 0.35), { around: coarse > 1 ? 4 : 6, tone: random.next() }, seed + 400 + rod);
      }
      from = to - random.between(-0.05, 0.3);
    }
  }
}

/** A lantern of horn panes in an iron cage, its bail at `at`. */
export function lantern(stage: SceneStage, yard: Yard, at: Triple, size: number, strength: number, seed: number, casts = false): void {
  const [x, y, z] = [at[0], at[1] - size * 1.75, at[2]];
  const half = size * 0.42;
  for (const dx of [-1, 1]) for (const dz of [-1, 1]) addTube(yard.iron, [new Vector3(x + dx * half, y, z + dz * half), new Vector3(x + dx * half, y + size * 1.15, z + dz * half)], () => size * 0.05, { around: 5 }, seed);
  for (const [high, wide, thick] of [[0, 1.12, 0.09], [1.15, 1.18, 0.07], [1.27, 0.8, 0.12], [1.4, 0.4, 0.12]] as const) addBlock(yard.iron, moved(x, y + size * high, z), [size * wide, size * thick, size * wide], { ...PLAIN, bevel: size * 0.03 }, seed + 1);
  addTube(yard.iron, Array.from({ length: 13 }, (_, step) => new Vector3(x + Math.cos(step / 12 * Math.PI * 2) * size * 0.16, y + size * 1.6 + Math.sin(step / 12 * Math.PI * 2) * size * 0.16, z)), () => size * 0.028, { around: 5 }, seed + 2);
  flame(stage, [x, y + size * 0.14, z], size * 0.85, FIRE, seed);
  if (strength > 0) stage.lamp('#ffa65c', strength, [x, y + size * 0.55, z], casts);
  yard.glows.push({ at: [x, y + size * 0.55, z], colour: '#ffa050', strength: 0.022, core: 0.14, reach: 1.1 });
}

export interface Stuffs { timber: BakedSurface; stone: BakedSurface; loam: BakedSurface }
export interface Finish {
  /** What has settled on wood, stone and roofs. */
  wood?: readonly LayerUse[];
  stone?: readonly LayerUse[];
  roof?: readonly LayerUse[];
  /** Colours the wood and the daub are multiplied by. */
  woodTint?: Triple;
  daubTint?: Triple;
}

/** Oak left out of doors: silvered where rain reaches it, brown under cover, each piece its own shade. */
export function weathered(face: Layer, tint: Triple = [1, 1, 1]): Layer {
  let grain = calmed(face, piece.y.mul(0.7).add(0.5) as unknown as Float);
  grain = tinted(grain, piece.x.mul(0.75).add(0.6).mul(cloud(0.9, 6).mul(0.5).add(1)) as unknown as Float);
  const silver = smoothstep(float(-0.25), float(0.45), cloud(0.7, 31).add(piece.y.sub(0.5).mul(0.7)).add(worldNormal.y.mul(0.35)));
  const grey = grain.colour.r.add(grain.colour.g).mul(0.5);
  grain = { ...grain, colour: mix(grain.colour, vec3(1.06, 1.02, 0.96).mul(grey).mul(1.25), silver.mul(0.72)) as unknown as Vec3 };
  grain = tinted(grain, smoothstep(float(0.001), float(0.016), piece.z).mul(0.5).add(0.5) as unknown as Float);
  const arris = smoothstep(float(0.035), float(0.012), piece.z.add(drift(9, 3).mul(0.012))).mul(smoothstep(float(-0.1), float(0.3), cloud(2.1, 19)));
  return tinted(tinted(grain, arris.mul(0.4).add(1) as unknown as Float), vec3(...tint) as unknown as Vec3);
}

/** Straw thatch, golden where new and grey-brown where old; `local.y` runs up the slope. */
function thatched(loam: BakedSurface): Layer {
  const at = vec3(local.x.mul(46), local.y.mul(3.2), worldPosition.y) as unknown as Vec3;
  const reeds = drift(1, 3, at).add(drift(2.3, 7, at).mul(0.6)).toVar();
  const base = wrapped(loam, 0.4);
  const colour = mix(vec3(0.075, 0.056, 0.032), vec3(0.3, 0.225, 0.115), smoothstep(float(-0.6), float(0.7), reeds.add(cloud(0.8, 5).mul(0.6))));
  return raise({ ...base, colour: colour as unknown as Vec3, roughness: float(0.92) as unknown as Float, occlusion: smoothstep(float(-0.7), float(0.2), reeds).mul(0.5).add(0.5) as unknown as Float }, reeds.mul(0.006) as unknown as Float);
}

/** Puts every finished part of the yard on the stage. */
export async function raiseYard(stage: SceneStage, yard: Yard, { timber, stone, loam }: Stuffs, finish: Finish = {}): Promise<void> {
  const { wood = [{ layer: 'dirt', amount: 0.25 }], stone: footing = [{ layer: 'dirt', amount: 0.35 }, { layer: 'moss', amount: 0.3 }], roof = [{ layer: 'moss', amount: 0.42 }] } = finish;
  if (yard.wood.vertexCount > 0) stage.add(yard.wood.geometry(), await stage.coat(weathered(carved(timber, 1.35), finish.woodTint), wood));
  if (yard.stone.vertexCount > 0) stage.add(yard.stone.geometry(), await stage.coat(hewnStone(carved(stone, 1.8)), footing));
  if (yard.shingle.vertexCount > 0) {
    const split = tinted(weathered(carved(timber, 1.5, 1.4)), piece.x.mul(1.1).add(0.45) as unknown as Float);
    stage.add(yard.shingle.geometry(), await stage.coat(split, roof));
  }
  if (yard.thatch.vertexCount > 0) stage.add(yard.thatch.geometry(), await stage.coat(thatched(loam), roof));
  if (yard.straw.vertexCount > 0) {
    stage.add(yard.straw.geometry(), (material) => {
      const old = smoothstep(float(-0.3), float(0.4), cloud(0.8, 5));
      material.colorNode = mix(mix(vec3(0.12, 0.09, 0.05), vec3(0.42, 0.32, 0.16), piece.x), vec3(0.17, 0.15, 0.11), old.mul(0.55).mul(piece.y)).mul(smoothstep(float(-0.16), float(0.08), piece.w).mul(0.75).add(0.25)).mul(cloud(3.3, 77).mul(0.3).add(1));
      material.roughness = 0.7;
      material.side = DoubleSide;
    });
  }
  if (yard.daub.vertexCount > 0) {
    let lime = wrapped(loam, 0.7);
    const fallen = smoothstep(float(0.02), float(0.3), cloud(1.6, 41).mul(0.5).add(smoothstep(float(1.3), float(0.3), worldPosition.y).mul(0.45)).add(cloud(6.5, 43).mul(0.3)).sub(0.28)).toVar();
    const crack = smoothstep(float(0.025), float(0.004), abs(drift(2.3, 47).add(drift(7, 49).mul(0.4)))).mul(smoothstep(float(0.1), float(0.4), cloud(1.1, 45))).mul(0.3);
    const shell = vec3(0.42, 0.37, 0.28).mul(cloud(1.7, 51).mul(0.3).add(0.95)).mul(vec3(...(finish.daubTint ?? [1, 1, 1])));
    lime = { ...lime, colour: mix(shell, lime.colour.mul(vec3(1.5, 1.4, 1.25)), fallen).mul(crack.mul(-1).add(1)) as unknown as Vec3, roughness: float(0.93) as unknown as Float };
    stage.add(yard.daub.geometry(), await stage.coat(raise(lime, fallen.mul(-0.012).add(cloud(6, 53).mul(0.006)) as unknown as Float), [{ layer: 'streaks', amount: 0.4 }, { layer: 'dirt', amount: 0.3 }, { layer: 'damp', amount: 0.4, riseMetres: 0.8 }]));
  }
  if (yard.iron.vertexCount > 0) addIron(stage, yard.iron);
  if (yard.dark.vertexCount > 0) {
    stage.add(yard.dark.geometry(), (material) => {
      material.colorNode = vec3(0.018, 0.015, 0.013);
      material.roughness = 0.9;
    });
  }
  if (yard.panes.vertexCount > 0) {
    stage.add(yard.panes.geometry(), (material) => {
      // Firelight through horn: brightest low down and to one side, never even.
      const spot = max(local.x.div(local.z).sub(piece.x.sub(0.5)).abs().mul(0.5), 0).add(local.y.div(local.w).add(0.25).abs().mul(0.45));
      const light = smoothstep(float(1.05), float(0), spot).mul(cloud(7, 5).mul(0.35).add(0.9)).mul(fract(piece.y.mul(7.3)).mul(0.5).add(0.6));
      material.colorNode = vec3(0.03, 0.02, 0.012);
      material.emissiveNode = mix(vec3(0.5, 0.13, 0.02), vec3(2.5, 1.02, 0.26), light).mul(light.mul(0.95).add(0.16));
      material.roughness = 0.35;
    }, false);
  }
}

