import { Matrix4, Vector3 } from 'three/webgpu';
import { BEAM, BOARD, moved, timberBetween } from './carpentry';
import { addTube, addTurned, curve, rounded } from '../shapes/tubes';
import type { Yard } from './homestead';
import { Random } from '../shapes/noise';
import { addBlock, type Sculpture } from '../shapes/sculpture';
import type { Triple } from './stage';

const FINE = { ...BEAM, spacing: 0.07, bevel: 0.012, lumps: 0.006 };

const put = (matrix: Matrix4, x: number, y: number, z: number): Triple => {
  const point = new Vector3(x, y, z).applyMatrix4(matrix);
  return [point.x, point.y, point.z];
};

/** A spoked wheel standing in the matrix's xy plane, its hub at the origin. */
export function wheel(yard: Yard, matrix: Matrix4, radius: number, seed: number): void {
  const felloes = 6;
  for (let part = 0; part < felloes; part += 1) {
    const path = Array.from({ length: 9 }, (_, step) => {
      const angle = (part + 0.012 + step / 8 * 0.976) / felloes * Math.PI * 2;
      return new Vector3(Math.cos(angle) * radius * 0.93, Math.sin(angle) * radius * 0.93, 0).applyMatrix4(matrix);
    });
    addTube(yard.wood, path, () => radius * 0.075, { around: 8, lumps: 0.004, lumpMetres: 0.1 }, seed + part);
  }
  addTurned(yard.iron, matrix.clone().multiply(new Matrix4().makeRotationX(Math.PI / 2)), [[radius * 0.99, -radius * 0.05], [radius * 1.01, -radius * 0.05], [radius * 1.01, radius * 0.05], [radius * 0.99, radius * 0.05]], { around: 48 }, seed);
  addTurned(yard.wood, matrix.clone().multiply(new Matrix4().makeRotationX(Math.PI / 2)), rounded([[0, -radius * 0.2], [radius * 0.1, -radius * 0.2], [radius * 0.15, 0], [radius * 0.1, radius * 0.2], [0, radius * 0.2]], 0.02), { around: 18 }, seed + 7);
  for (let spoke = 0; spoke < 12; spoke += 1) {
    const angle = (spoke + 0.5) / 12 * Math.PI * 2;
    addTube(yard.wood, [0.1, 0.5, 0.9].map((t) => new Vector3(Math.cos(angle) * radius * t, Math.sin(angle) * radius * t, 0).applyMatrix4(matrix)), (t) => radius * (0.045 - t * 0.012), { around: 6 }, seed + 10 + spoke);
  }
}

/** A two-wheeled handcart, tipped forward on its shafts. The matrix's x is its axle, z points down the shafts. */
export function handcart(yard: Yard, matrix: Matrix4, seed: number): void {
  const tip = matrix.clone().multiply(new Matrix4().makeRotationX(0.2).setPosition(0, 0.5, 0));
  for (const side of [-1, 1]) {
    wheel(yard, matrix.clone().multiply(new Matrix4().makeRotationY(Math.PI / 2 + side * 0.03).setPosition(side * 0.6, 0.48, 0)).multiply(new Matrix4().makeRotationZ(side * 0.7)), 0.48, seed + side * 40);
    timberBetween(yard.wood, put(tip, side * 0.42, 0.02, -0.75), put(tip, side * 0.36, 0.02, 2.05), 0.06, 0.08, seed + side, FINE);
    for (const high of [0.2, 0.34]) timberBetween(yard.wood, put(tip, side * 0.45, high, -0.72), put(tip, side * 0.45, high, 0.72), 0.025, 0.12, seed + 3 + side + high * 10, FINE);
    for (const z of [-0.66, 0, 0.66]) timberBetween(yard.wood, put(tip, side * 0.43, 0, z), put(tip, side * 0.5, 0.48, z), 0.045, 0.045, seed + 9 + side + z * 3, FINE);
  }
  timberBetween(yard.wood, put(matrix, -0.62, 0.48, 0), put(matrix, 0.62, 0.48, 0), 0.07, 0.07, seed + 5, FINE);
  timberBetween(yard.wood, put(tip, -0.38, 0.03, 1.94), put(tip, 0.38, 0.03, 1.94), 0.05, 0.05, seed + 6, FINE);
  for (let board = 0; board < 7; board += 1) addBlock(yard.wood, tip.clone().multiply(moved(0, 0.075, -0.65 + board * 0.215)), [0.9, 0.03, 0.2], { ...BOARD, bevel: 0.007 }, seed + 20 + board);
}

/** Split logs stacked in rows, cut ends towards the matrix's +z. No two rows hold the same number. */
export function woodpile(yard: Yard, matrix: Matrix4, long: number, high: number, deep: number, seed: number): void {
  const random = new Random(seed);
  let y = 0.07;
  let row = 0;
  while (y < high) {
    let x = -long / 2 + random.next() * 0.1 + Math.max(y - high * 0.6, 0) * 0.5;
    let tallest = 0;
    while (x < long / 2 - Math.max(y - high * 0.5, 0) * 0.7) {
      const girth = random.between(0.045, 0.085);
      const jut = random.around(0.05);
      const path = [0, 0.5, 1].map((t) => new Vector3(x + girth + random.around(0.006), y + random.around(0.006), jut - deep * t).applyMatrix4(matrix));
      addTube(yard.wood, path, () => girth, { sawn: true, around: 11, flutes: random.next() < 0.4 ? 0.14 : 0.03, fluteCount: 3, lumps: 0.01, lumpMetres: 0.1, tone: 0.35 + random.next() * 0.65 }, seed + row * 40 + Math.round(x * 30));
      x += girth * 1.95;
      tallest = Math.max(tallest, girth);
    }
    y += 0.115;
    row += 1;
  }
}

/** A coopered pail with an iron-bound rim and a rope bail. */
export function pail(yard: Yard, matrix: Matrix4, size: number, seed: number): void {
  addTurned(yard.wood, matrix, [[0, 0.01], [size * 0.38, 0.01], [size * 0.4, 0], [size * 0.5, size], [size * 0.45, size], [size * 0.38, size * 0.55], [0, size * 0.5]], { around: 44, staves: 11, staveDepth: 0.004 }, seed);
  for (const t of [0.2, 0.82]) addTurned(yard.iron, matrix, [[size * (0.395 + t * 0.1), size * t - 0.014], [size * (0.42 + t * 0.1), size * t - 0.014], [size * (0.42 + t * 0.1), size * t + 0.014], [size * (0.395 + t * 0.1), size * t + 0.014]], { around: 32 }, seed + 1);
  addTube(yard.straw, curve([[-size * 0.49, size * 0.93, 0], [-size * 0.45, size * 1.35, 0.03], [0, size * 1.55, 0.05], [size * 0.45, size * 1.35, 0.03], [size * 0.49, size * 0.93, 0]], 6).map((point) => point.applyMatrix4(matrix)), () => 0.009, { around: 5 }, seed + 2);
}

/** A tied sack, slumped on its foot. */
export function sack(into: Sculpture, matrix: Matrix4, size: number, seed: number): void {
  addTurned(into, matrix, rounded([[0, 0], [size * 0.36, 0], [size * 0.47, size * 0.16], [size * 0.44, size * 0.5], [size * 0.34, size * 0.74], [size * 0.13, size * 0.87], [size * 0.12, size * 0.92], [size * 0.27, size * 1.08], [size * 0.16, size * 1.04], [0, size * 0.98]], size * 0.1, 4), { around: 56, lumps: size * 0.17, lumpMetres: size * 0.36 }, seed);
}

/** A basket woven of split willow. */
export function basket(yard: Yard, matrix: Matrix4, radius: number, tall: number, seed: number): void {
  const rows = Math.round(tall / 0.018);
  for (let row = 0; row < rows; row += 1) {
    const t = row / (rows - 1);
    const out = radius * (0.72 + 0.28 * Math.sin(t * 2.1));
    const path = Array.from({ length: 73 }, (_, step) => {
      const angle = step / 72 * Math.PI * 2;
      const weave = Math.sin(angle * 9 + (row % 2) * Math.PI) * 0.013;
      return new Vector3(Math.cos(angle) * (out + weave), t * tall, Math.sin(angle) * (out + weave)).applyMatrix4(matrix);
    });
    addTube(yard.straw, path, () => row === rows - 1 ? 0.018 : 0.0105, { around: 5, tone: 0.1 + 0.45 * ((row * 0.37) % 1) }, seed + row);
  }
  for (let stake = 0; stake < 18; stake += 1) {
    const angle = (stake + 0.5) / 18 * Math.PI * 2;
    addTube(yard.straw, [0, 0.35, 0.7, 1.06].map((t) => {
      const out = radius * (0.72 + 0.28 * Math.sin(t * 2.1));
      return new Vector3(Math.cos(angle) * out, t * tall, Math.sin(angle) * out).applyMatrix4(matrix);
    }), () => 0.0095, { around: 5, tone: 0.2 }, seed + 90 + stake);
  }
  const handle = curve([[-radius * 0.95, tall * 0.9, 0], [-radius * 0.72, tall + radius * 0.75, 0], [0, tall + radius * 1.1, 0], [radius * 0.72, tall + radius * 0.75, 0], [radius * 0.95, tall * 0.9, 0]], 8);
  for (const phase of [0, 2.1, 4.2]) addTube(yard.straw, handle.map((point, step) => point.clone().add(new Vector3(Math.cos(step * 0.6 + phase) * 0.009, 0, Math.sin(step * 0.6 + phase) * 0.012)).applyMatrix4(matrix)), () => 0.0095, { around: 5, tone: 0.25 }, seed + 120);
  addTurned(yard.dark, matrix, [[0, tall * 0.35], [radius * 0.85, tall * 0.4]], { around: 20 }, seed);
}

/** Rope laid down in a loose coil. */
export function coil(yard: Yard, matrix: Matrix4, radius: number, turns: number, seed: number): void {
  const path = Array.from({ length: turns * 70 + 1 }, (_, step) => {
    const angle = step / 70 * Math.PI * 2;
    const turn = step / 70;
    const out = radius * (1 - 0.12 * ((turn * 1.37) % 3)) + 0.008 * Math.sin(angle * 1.7) + 0.02 * Math.sin(angle * 0.5 + seed);
    return new Vector3(Math.cos(angle) * out, 0.018 + Math.floor(turn / 3) * 0.032 + 0.004 * Math.sin(angle * 3), Math.sin(angle) * out * 0.92).applyMatrix4(matrix);
  });
  addTube(yard.straw, path, () => 0.017, { around: 12, flutes: 0.2, fluteCount: 3, twist: 26, tone: 0.45 }, seed);
}
