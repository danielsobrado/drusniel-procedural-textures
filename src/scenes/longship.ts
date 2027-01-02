import { Matrix4, Vector3 } from 'three/webgpu';
import { BEAM, barrel, moved, shield, timberBetween } from './carpentry';
import { addTube, addTurned } from '../shapes/tubes';
import { Random, fractal } from '../shapes/noise';
import { Sculpture } from '../shapes/sculpture';
import type { Triple } from './stage';

/** Half length and half beam, depth of hull amidships from keel to rail, and how much of it is under water, in metres. */
export const SHIP = { long: 8.6, beam: 1.85, deep: 1.75, draught: 0.72 } as const;

const STRAKES = 9;
const LAP = 0.03;
/** Boards on the baked hull are this wide. */
const BOARD = 1.6 / 6;

/** What a ship is made of, a mesh to each stuff. */
export class Rigging {
  public readonly hull = new Sculpture();
  public readonly timber = new Sculpture();
  public readonly rope = new Sculpture();
  public readonly sail = new Sculpture();
  public readonly iron = new Sculpture();
  public readonly shields = new Sculpture();
  public readonly cargo = new Sculpture();
}

/** Half width of the hull at the water, for keeping the sea out: `t` runs from stern to prow in [-1, 1]. */
export const waistOf = (t: number): number => SHIP.beam * Math.max(1 - Math.abs(t) ** 2.4, 0) ** 0.9;

/** A point of the hull: `t` from stern to prow, `u` from keel to rail, 0 the keel's foot. */
function skin(t: number, u: number, side: number, out: number): Vector3 {
  const end = Math.abs(t);
  const beam = waistOf(t);
  const sheer = SHIP.deep + 1.15 * end ** 3.2 + (t > 0 ? 0.3 * t ** 5 : 0);
  const keel = 0.95 * end ** 5;
  const angle = u * Math.PI / 2;
  const point = new Vector3(side * beam * Math.sin(angle) ** 0.75, keel + (sheer - keel) * (0.42 * u + 0.58 * (1 - Math.cos(angle))), t * (SHIP.long - 0.55 * (1 - u) ** 2 * end));
  return point.add(new Vector3(side * Math.sin(angle * 0.8 + 0.25), -Math.cos(angle * 0.8 + 0.25), 0).multiplyScalar(out * (1 - end ** 9)));
}

/** Two strands that rise from a stem, wind about each other, and part to hold a ring. */
function crest(into: Sculpture, foot: Vector3, lean: number, tall: number, matrix: Matrix4, seed: number): void {
  const centre = (t: number): Vector3 => new Vector3(0, foot.y + tall * t, foot.z + lean * (0.55 * Math.sin(t * 2.2) - 0.34 * t * t));
  const ring = centre(1);
  const reach = 0.29;
  for (const strand of [0, 1]) {
    const path: Vector3[] = [];
    for (let step = 0; step <= 60; step += 1) {
      const t = step / 60 * 0.94;
      const angle = t * 11 + strand * Math.PI;
      const wide = 0.085 * (1 - t * 0.35);
      path.push(centre(t).add(new Vector3(Math.cos(angle) * wide, 0, Math.sin(angle) * wide)));
    }
    // Each strand runs half way round the ring and ends in a small curl of its own.
    const hand = strand === 0 ? 1 : -1;
    for (let step = 0; step <= 44; step += 1) {
      const angle = -Math.PI / 2 + hand * step / 44 * Math.PI * 1.32;
      const out = reach * (1 + 0.55 * Math.max(step / 44 - 0.76, 0) * 4);
      path.push(new Vector3(hand * 0.035, ring.y + reach + Math.sin(angle) * out, ring.z + Math.cos(angle) * out));
    }
    addTube(into, path.map((point) => point.applyMatrix4(matrix)), (t) => 0.085 * (1 - t * 0.62), { around: 14, flat: 1, lumps: 0.006, lumpMetres: 0.12, tone: 0.75 }, seed + strand);
  }
  for (const [height, girth] of [[0.02, 0.2], [0.1, 0.17], [0.82, 0.13]] as const) {
    const at = centre(height);
    addTurned(into, matrix.clone().multiply(moved(at.x, at.y, at.z)), [[girth * 0.7, -0.05], [girth, -0.03], [girth, 0.03], [girth * 0.7, 0.05]], { around: 20, tone: 0.9 }, seed + 5);
  }
}

/** A clinker ship under sail. The matrix's origin is on her keel amidships, her prow towards +z. `wind` is how far her sail bellies forward. */
export function buildShip(kit: Rigging, matrix: Matrix4, wind: number, seed: number): void {
  const random = new Random(seed);
  const steps = 90;
  const [along, across] = [new Vector3(0, 0, 1).transformDirection(matrix), new Vector3(0, 1, 0).transformDirection(matrix)];
  const spot = (x: number, y: number, z: number): Triple => {
    const point = new Vector3(x, y, z).applyMatrix4(matrix);
    return [point.x, point.y, point.z];
  };
  for (const side of [-1, 1]) {
    for (let strake = 0; strake < STRAKES; strake += 1) {
      const [low, high] = [strake / STRAKES, Math.min((strake + 1.1) / STRAKES, 1)];
      const [first, start] = [kit.hull.vertexCount, kit.hull.indexCount];
      const tone = (strake * 0.37 + (side > 0 ? 0.21 : 0.6)) % 1;
      for (let step = 0; step <= steps; step += 1) {
        const t = step / steps * 2 - 1;
        for (const [row, [v, out]] of ([[0, -0.002], [0, LAP], [0.25, LAP * 0.8], [0.6, LAP * 0.4], [1, 0]] as const).entries()) {
          const point = skin(t, low + (high - low) * v, side, out).applyMatrix4(matrix);
          kit.hull.vertex(point, [t * SHIP.long + strake * 2.3 + side, (strake + (row === 0 ? 0 : 0.04 + v * 0.93)) * BOARD], along, across, [tone, (tone * 5.3) % 1, v * (1 - v), v], [t * SHIP.long, v, side, strake]);
        }
      }
      for (let step = 0; step < steps; step += 1) {
        for (let row = 0; row < 4; row += 1) {
          const a = first + step * 5 + row;
          if (side > 0) kit.hull.quad(a, a + 1, a + 6, a + 5);
          else kit.hull.quad(a, a + 5, a + 6, a + 1);
        }
      }
      kit.hull.smooth(first, start);
    }
    const rail = (out: number, drop: number): Vector3[] => Array.from({ length: 70 }, (_, step) => skin(step / 69 * 1.96 - 0.98, 1, side, out).add(new Vector3(0, -drop, 0)).applyMatrix4(matrix));
    addTube(kit.timber, rail(0.01, 0), () => 0.055, { around: 10, flat: 1.3, tone: 0.7 }, seed + side);
    addTube(kit.timber, rail(0.05, 0.3), () => 0.03, { around: 8, tone: 0.55 }, seed + 3 + side);
    // Shields hang outside the rail amidships, one missing, none quite straight.
    for (let place = 0; place < 9; place += 1) {
      if ((side > 0 && place === 6) || (side < 0 && place === 2)) continue;
      const t = -0.5 + place * 0.118 + random.around(0.022);
      const at = skin(t, 0.93, side, 0.13);
      const facing = matrix.clone().multiply(new Matrix4().makeRotationY(side * Math.PI / 2 - Math.atan2(waistOf(t + 0.02) - waistOf(t - 0.02), 0.04 * SHIP.long) * side))
        .setPosition(at.clone().applyMatrix4(matrix)).multiply(new Matrix4().makeRotationX(random.between(-0.22, -0.02))).multiply(new Matrix4().makeRotationZ(random.around(0.9)));
      shield(kit.shields, kit.iron, facing, random.between(0.4, 0.47), Math.round(seed + place * 7 + side * 40));
    }
  }
  // Keel and stems in one sweep.
  const spine = Array.from({ length: 60 }, (_, step) => skin(step / 59 * 2 - 1, 0, 1, 0).setX(0).add(new Vector3(0, -0.06, 0)));
  const [stern, prow] = [spine[0]!, spine.at(-1)!];
  const stems = [new Vector3(0, stern.y + 2.35, stern.z - 0.42), new Vector3(0, stern.y + 1.3, stern.z - 0.36), new Vector3(0, stern.y + 0.55, stern.z - 0.18), ...spine, new Vector3(0, prow.y + 0.6, prow.z + 0.2), new Vector3(0, prow.y + 1.5, prow.z + 0.4), new Vector3(0, prow.y + 2.5, prow.z + 0.46)];
  addTube(kit.timber, stems.map((point) => point.applyMatrix4(matrix)), () => 0.115, { around: 12, lumps: 0.008, lumpMetres: 0.2, tone: 0.45 }, seed + 20);
  crest(kit.timber, new Vector3(0, 0.95 + 2.38, SHIP.long - 0.09), 0.9, 1.35, matrix, seed + 30);
  crest(kit.timber, new Vector3(0, 0.95 + 2.2, -SHIP.long + 0.15), -0.55, 0.85, matrix, seed + 36);

  for (let rib = -8; rib <= 8; rib += 1) {
    const t = rib / 9.4;
    addTube(kit.timber, Array.from({ length: 21 }, (_, step) => {
      const u = step / 10 - 1;
      return skin(t, Math.abs(u) * 0.98, Math.sign(u) || 1, -0.05).applyMatrix4(matrix);
    }), () => 0.045, { around: 6 }, seed + 50 + rib);
  }
  // A deck of loose boards, and thwarts across it.
  for (let board = 0; board < 26; board += 1) {
    const z = -6.2 + board * 0.49;
    const half = waistOf(z / SHIP.long) * 0.76;
    timberBetween(kit.timber, spot(-half, 0.82 + random.around(0.012), z), spot(half, 0.82 + random.around(0.012), z), 0.46, 0.04, seed + 70 + board, { ...BEAM, spacing: 0.16, bevel: 0.01 });
  }
  for (const z of [-5.1, -3.6, -2.2, 1.6, 3, 4.4, 5.6]) {
    const half = waistOf(z / SHIP.long) * 0.93;
    timberBetween(kit.timber, spot(-half, 1.22, z), spot(half, 1.22, z), 0.26, 0.06, Math.round(seed + 100 + z * 3), { ...BEAM, spacing: 0.12, bevel: 0.012 });
  }

  // Mast, yard and sail.
  const [step, head] = [0.35, 9.1];
  addTube(kit.timber, [0.2, 3, 6, head].map((y) => new Vector3(0, y, step - y * 0.012).applyMatrix4(matrix)), (t) => 0.135 - t * 0.055, { around: 14, lumps: 0.01, lumpMetres: 0.4 }, seed + 120);
  const [wide, tall, top] = [6.7, 5.35, 8.05];
  const brace = 0.16;
  const sailAt = (s: number, v: number): Vector3 => {
    // Fullest a little below the middle, and drawn in where the sheets hold its corners.
    const belly = wind * Math.sin(Math.PI * Math.min(v * 0.86 + 0.06, 1)) ** 0.9 * (1 - (Math.abs(s * 2) ** 2.4) * 0.75);
    const x = s * wide * (1 - 0.09 * v - 0.085 * Math.sin(v * Math.PI));
    const flutter = 0.06 * Math.sin(s * 19 + v * 5) * v * (1 - v * 0.4) + 0.08 * fractal(s * 3, v * 3, 0, seed + 7, 3);
    // The pull of the wind runs into the lower corners as fans of folds, and into the lashings as short pleats, with the head sagging between them.
    let folds = 0.03 * Math.cos(s * 17 * Math.PI * 2 + Math.PI) * Math.exp(-v * 7);
    for (const side of [-1, 1]) {
      const [aside, above] = [(0.5 - s * side) * wide, (1 - v) * tall];
      const away = Math.hypot(aside, above);
      folds += 0.085 * Math.sin(Math.atan2(aside, above) * 13 + side) * Math.min(away * 1.6, 1) * Math.exp(-away * 0.55);
    }
    const sag = 0.055 * Math.abs(Math.sin((s + 0.5) * 17 * Math.PI)) * (1 - v) ** 12;
    return new Vector3(x, top - tall * v - sag + 0.62 * v ** 3 * (1 - (s * 2) ** 2), step + 0.2 + belly + flutter + folds + s * brace * 6);
  };
  const [columns, rows] = [80, 60];
  const [first, start] = [kit.sail.vertexCount, kit.sail.indexCount];
  const [right, down] = [new Vector3(1, 0, brace).normalize().transformDirection(matrix), new Vector3(0, -1, 0).transformDirection(matrix)];
  for (let row = 0; row <= rows; row += 1) {
    for (let column = 0; column <= columns; column += 1) {
      const [s, v] = [column / columns - 0.5, row / rows];
      kit.sail.vertex(sailAt(s, v).applyMatrix4(matrix), [s * wide, v * tall], right, down, [0.5, 0.5, Math.min(0.5 - Math.abs(s), v, 1 - v), 0], [s, v, wide, tall]);
      if (row === rows || column === columns) continue;
      const a = first + row * (columns + 1) + column;
      kit.sail.quad(a, a + 1, a + columns + 2, a + columns + 1);
    }
  }
  kit.sail.smooth(first, start);
  const line = (from: Vector3, to: Vector3, slack: number, thick: number, salt: number): void => {
    const path = Array.from({ length: 15 }, (_, index) => from.clone().lerp(to, index / 14).add(new Vector3(0, -slack * Math.sin(index / 14 * Math.PI), 0)).applyMatrix4(matrix));
    addTube(kit.rope, path, () => thick, { around: 7, tone: 0.5 }, seed + 200 + salt);
  };
  const yard = [-0.54, -0.25, 0, 0.25, 0.54].map((s) => new Vector3(s * wide, top + 0.1 - Math.abs(s) * 0.12, step + 0.16 + s * brace * 6).applyMatrix4(matrix));
  addTube(kit.timber, yard, (t) => 0.085 - Math.abs(t - 0.5) * 0.06, { around: 12, lumps: 0.008, lumpMetres: 0.3 }, seed + 121);
  // Lashings hold the sail to its yard.
  for (let tie = 0; tie <= 17; tie += 1) {
    const s = tie / 17 - 0.5;
    const at = sailAt(s, 0);
    addTube(kit.rope, Array.from({ length: 11 }, (_, index) => new Vector3(at.x, top + 0.075 - Math.abs(s) * 0.12 + Math.cos(index / 10 * Math.PI * 2) * 0.11, step + 0.17 + s * brace * 6 + Math.sin(index / 10 * Math.PI * 2) * 0.1).applyMatrix4(matrix)), () => 0.014, { around: 5 }, seed + 130 + tie);
  }
  const peak = new Vector3(0, head - 0.15, step - 0.1);
  line(peak, new Vector3(0, 3.1, SHIP.long + 0.1), 0.12, 0.022, 0);
  line(peak, new Vector3(0, 2.9, -SHIP.long + 0.1), 0.15, 0.022, 1);
  for (const side of [-1, 1]) {
    for (const [index, z] of [-1.7, -0.9, -0.2].entries()) line(peak, new Vector3(side * waistOf(z / SHIP.long), 1.75, z), 0.05, 0.019, 4 + index + side * 10);
    line(sailAt(side * 0.5, 1), new Vector3(side * waistOf(-0.45), 1.95, -3.9), 0.3, 0.02, 30 + side);
    line(new Vector3(side * 0.53 * wide, top + 0.02, step + 0.16 + side * 0.53 * brace * 6), new Vector3(side * waistOf(-0.62), 2.1, -5.4), 0.25, 0.017, 34 + side);
  }
  // A vane at the masthead.
  addTurned(kit.iron, matrix.clone().multiply(moved(0, head - 0.05, step - 0.1)), [[0.05, 0], [0.05, 0.1], [0.02, 0.16], [0.015, 0.55], [0, 0.6]], { around: 10 }, seed + 140);

  // Steering oar on her right quarter, and stores lashed about the mast.
  const board = [spot(-waistOf(-0.86) - 0.12, 2.9, -7.25), spot(-waistOf(-0.86) - 0.3, 0.1, -7.75)] as const;
  timberBetween(kit.timber, board[0], board[1], 0.07, 0.11, seed + 150, { ...BEAM, spacing: 0.1, bevel: 0.03 });
  timberBetween(kit.timber, spot(-waistOf(-0.86) - 0.24, 0.95, -7.6), spot(-waistOf(-0.86) - 0.36, -0.35, -7.85), 0.06, 0.42, seed + 151, { ...BEAM, spacing: 0.1, bevel: 0.025 });
  timberBetween(kit.timber, spot(-waistOf(-0.86) - 0.12, 2.8, -7.25), spot(-0.1, 2.75, -6.7), 0.05, 0.05, seed + 152, { ...BEAM, spacing: 0.1, bevel: 0.015 });
  const stores = { wood: kit.cargo, iron: kit.iron };
  for (const [x, z, high] of [[-0.55, -1.15, 0.74], [0.1, -1.4, 0.68], [0.62, -0.85, 0.72], [-0.2, 2.35, 0.7]] as const) barrel(stores, spot(x, 0.84, z), high, Math.round(seed + 160 + z * 9));
}
