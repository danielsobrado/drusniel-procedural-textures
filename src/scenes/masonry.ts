import { Vector3, type Matrix4 } from 'three/webgpu';
import { Random, fractal } from '../shapes/noise';
import type { Sculpture } from '../shapes/sculpture';

export interface Masonry {
  width: number;
  height: number;
  thick: number;
  /** One stone of the baked bond, across and up, so that a broken edge follows its joints. */
  stone: readonly [number, number];
  /** Which stones still stand, by the middle of each. */
  keep?: (x: number, y: number) => boolean;
  /** Bends the wall round an upright cylinder of this radius, its face outwards. */
  radius?: number;
  /** How far the wall has bulged, in metres, and how much each stone has shifted. */
  bulge?: number;
  loose?: number;
  /** How unequal its courses and its stones are, as a share of one: 0 is a perfect grid. */
  uneven?: number;
  /** How far up its stones a wall of this kind leans back, in metres a metre. */
  batter?: number;
}

/** A standing wall dressed with a baked bond, its face towards the matrix's +z and its lower left corner at the origin. Where stones are gone its edge steps along their joints. */
export function addMasonry(into: Sculpture, matrix: Matrix4, wall: Masonry, seed: number): void {
  const { width, height, thick, stone: [run, rise], keep = () => true, radius, bulge = 0.03, loose = 0.012, batter = 0, uneven = 0 } = wall;
  const [columns, rows] = [Math.max(1, Math.round(width / run)), Math.max(1, Math.round(height / rise))];
  const random = new Random(seed);
  const moves = Array.from({ length: columns * rows }, () => [random.around(loose), random.next(), random.next()] as const);
  const shift = (row: number): number => row % 2 === 0 ? 0 : run / 2;
  const levels = Array.from({ length: rows + 1 }, (_, row) => (row + (row === 0 || row === rows ? 0 : random.around(uneven))) * rise);
  const joints = Array.from({ length: columns * rows }, () => random.around(uneven));
  /** Where the stone's left side stands. The last one meets the first where the wall is round. */
  const jointAt = (row: number, column: number): number => column * run + shift(row) - run / 4 + joints[row * columns + column % columns]! * run;
  const stands = (column: number, row: number): boolean => column >= 0 && column < columns && row >= 0 && row < rows && keep((column + 0.5) * run + shift(row) - run / 4, (row + 0.5) * rise);
  const point = new Vector3();
  const [along, across] = [new Vector3(), new Vector3()];
  /** `d` is depth into the wall from its face. */
  const place = (x: number, y: number, d: number, move: number): Vector3 => {
    const out = -d + move + bulge * fractal(x * 0.5, y * 0.5, seed, seed, 3) - batter * y + 0.022 * fractal(x * 5, y * 5, d * 5 + seed, seed + 3, 3);
    const ragged = 0.03 * fractal(x * 4 + 7, y * 4, d * 4, seed + 7, 2);
    if (radius === undefined) return point.set(x + ragged, y + ragged, out);
    const angle = x / radius;
    return point.set(Math.sin(angle) * (radius + out), y + ragged, Math.cos(angle) * (radius + out));
  };
  const face = (corner: (s: number, t: number) => readonly [number, number, number], size: readonly [number, number], uv: (s: number, t: number) => readonly [number, number], move: readonly [number, number, number], flips: boolean, way: 'along' | 'in' | 'up'): void => {
    const [across2, up2] = [Math.max(1, Math.round(size[0] / 0.16)), Math.max(1, Math.round(size[1] / 0.16))];
    const [first, start] = [into.vertexCount, into.indexCount];
    for (let row = 0; row <= up2; row += 1) {
      for (let column = 0; column <= across2; column += 1) {
        const [s, t] = [column / across2, row / up2];
        const [x, y, d] = corner(s, t);
        const turn = radius === undefined ? 0 : x / radius;
        const [right, out] = [new Vector3(Math.cos(turn), 0, -Math.sin(turn)), new Vector3(Math.sin(turn), 0, Math.cos(turn))];
        along.copy(way === 'in' ? out : right).transformDirection(matrix);
        across.copy(way === 'up' ? out.negate() : new Vector3(0, 1, 0)).transformDirection(matrix);
        const edge = Math.min(Math.min(s, 1 - s) * size[0], Math.min(t, 1 - t) * size[1]);
        into.vertex(place(x, y, d, move[0]).applyMatrix4(matrix), uv(s, t), along, across, [move[1], move[2], edge, 0], [x, y, width, height]);
        if (row === up2 || column === across2) continue;
        const a = first + row * (across2 + 1) + column;
        if (flips) into.quad(a, a + across2 + 1, a + across2 + 2, a + 1);
        else into.quad(a, a + 1, a + across2 + 2, a + across2 + 1);
      }
    }
    into.smooth(first, start);
  };
  for (let row = 0; row < rows; row += 1) {
    for (let column = 0; column < columns; column += 1) {
      if (!stands(column, row)) continue;
      const [low, tall] = [levels[row]!, levels[row + 1]! - levels[row]!];
      // A straight wall ends flush: its last stone in a course is longer or shorter than the rest.
      const isFlat = radius === undefined;
      const x0 = isFlat && column === 0 ? 0 : jointAt(row, column);
      const x1 = isFlat && column === columns - 1 ? columns * run : jointAt(row, column + 1);
      const wide = x1 - x0;
      const move = moves[row * columns + column]!;
      const at = (d: number) => (s: number, t: number): readonly [number, number, number] => [x0 + wide * s, low + tall * t, d];
      // The baked joints follow the stone as it was laid, however far it is from the regular bond.
      const nominal = (of: number): number => of * run + shift(row) - run / 4;
      const [u0, u1] = uneven === 0 ? [x0, x1] : [isFlat && column === 0 ? 0 : nominal(column), isFlat && column === columns - 1 ? columns * run : nominal(column + 1)];
      const [v0, v1] = uneven === 0 ? [low, low + tall] : [row * rise, (row + 1) * rise];
      const flat = (s: number, t: number): readonly [number, number] => [u0 + (u1 - u0) * s, v0 + (v1 - v0) * t];
      face(at(0), [wide, tall], flat, move, false, 'along');
      face(at(thick), [wide, tall], flat, move, true, 'along');
      if (!stands(column - 1, row)) face((s, t) => [x0, low + tall * t, thick * (1 - s)], [thick, tall], (s, t) => [x0 + thick * s, low + tall * t], move, false, 'in');
      if (!stands(column + 1, row)) face((s, t) => [x1, low + tall * t, thick * (1 - s)], [thick, tall], (s, t) => [x1 + thick * s, low + tall * t], move, true, 'in');
      // The course above is set half a stone along, so a top is bare only where both stones over it have gone.
      const step = row % 2 === 0 ? -1 : 0;
      if (!stands(column + step, row + 1) || !stands(column + step + 1, row + 1)) face((s, t) => [x0 + wide * s, low + tall, thick * t], [wide, thick], (s, t) => [x0 + wide * s, low + thick * t], move, false, 'up');
      if (row > 0 && (!stands(column + step, row - 1) || !stands(column + step + 1, row - 1))) face((s, t) => [x0 + wide * s, low, thick * t], [wide, thick], (s, t) => [x0 + wide * s, low + thick * t], move, true, 'up');
    }
  }
}
