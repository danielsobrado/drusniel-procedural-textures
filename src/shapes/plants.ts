import { Vector3, type BufferGeometry } from 'three';
import { Leaves } from './leaves';
import { Random } from './noise';

const UP = new Vector3(0, 1, 0);

/** How finely a plant is drawn: of how many leaves, and each of how many rows and columns of corners. */
export interface LeafDetail { leaves: number; rows: number; columns: number }

/** A tuft of broad low leaves. */
export function herb(seed: number, count = 15, broad = 1): BufferGeometry {
  const random = new Random(seed);
  const leaves = new Leaves();
  for (let leaf = 0; leaf < count; leaf += 1) {
    const heading = leaf * 2.4 + random.around(0.4);
    const [length, tone, steep] = [random.between(0.1, 0.24), random.next(), random.between(0.35, 1.2)];
    const out = new Vector3(Math.cos(heading), 0, Math.sin(heading));
    const side = new Vector3(-out.z, 0, out.x);
    const spine = (t: number): Vector3 => out.clone().multiplyScalar(length * t).addScaledVector(UP, length * (steep * t - 0.75 * t * t));
    let before: readonly number[] | null = null;
    for (const [t, wide] of [[0, 0.06 * broad], [0.3, 0.17 * broad], [0.6, 0.24 * broad], [0.85, 0.15 * broad], [1, 0.01]] as const) {
      const centre = spine(t);
      const row = [-1, 0, 1].map((hand) => leaves.point(centre.clone().addScaledVector(side, hand * wide * length).addScaledVector(UP, Math.abs(hand) * wide * length * 0.5), tone, t));
      if (before !== null) for (const column of [0, 1]) leaves.face(before[column]!, before[column + 1]!, row[column + 1]!, row[column]!);
      before = row;
    }
  }
  return leaves.geometry();
}

/** A cabbage a unit across: loose outer leaves lying open round a tight head. */
export function cabbage(seed: number, { leaves: share, rows, columns }: LeafDetail = { leaves: 1, rows: 10, columns: 12 }): BufferGeometry {
  const random = new Random(seed);
  const leaves = new Leaves();
  // Some have hearted up and some still stand open; the outer leaves are the worse for slugs and weather.
  const [count, open, twist] = [Math.round(random.between(18, 25) * share), random.between(0.8, 1.25), random.between(2.1, 2.6)];
  for (let leaf = 0; leaf < count; leaf += 1) {
    const ring = leaf / (count - 1);
    const heading = leaf * twist + random.around(0.4);
    const [out, side] = [new Vector3(Math.cos(heading), 0, Math.sin(heading)), new Vector3(-Math.sin(heading), 0, Math.cos(heading))];
    const [long, tone] = [(0.52 * (1 + random.around(0.2) * (1 - ring)) - 0.24 * ring) * (1 + (open - 1) * (1 - ring)), random.next()];
    const eaten = ring < 0.55 ? random.between(0.05, 0.3) : 0.03;
    // Outer leaves arch out and down; the innermost close over the heart.
    const steep = (0.35 + random.around(0.22) * (1 - ring)) + 1.5 * ring;
    const wave = random.between(0, 6);
    let before: number[] | null = null;
    for (let row = 0; row <= rows; row += 1) {
      const t = row / rows;
      const middle = out.clone().multiplyScalar(long * (0.06 + t * (1 - 0.62 * ring) - 0.36 * ring * t * t)).addScaledVector(UP, 0.05 + long * (steep * t * 0.85 - (0.75 - 0.35 * ring) * t * t));
      const wide = long * 0.62 * Math.sin(Math.min(t * 0.86 + 0.12, 1) * Math.PI) ** 0.6;
      const line = Array.from({ length: columns + 1 }, (_, column) => {
        const s = column / columns * 2 - 1;
        const frill = (Math.sin(s * 7 + t * 9 + wave) * 0.028 + Math.sin(s * 15 - t * 13 + wave * 3) * 0.012) * (Math.abs(s) * 0.7 + t * t);
        // Veins sink, the blade between them blisters, and the rim is torn.
        const blister = 0.011 * Math.sin((Math.abs(s) * 1.6 - t) * 21) * (1 - ring * 0.5) * Math.min(Math.abs(s) * 3, 1);
        const rim = 1 - eaten * Math.max(Math.sin(t * 17 + wave * 5 + (s > 0 ? 2 : 0)), 0) * Math.abs(s) ** 3;
        return leaves.point(middle.clone().addScaledVector(side, s * wide * rim).addScaledVector(UP, s * s * wide * (0.32 + 0.3 * ring) + frill + blister).addScaledVector(out, -s * s * wide * 0.3 * ring), tone * 0.5 + (column * 2 === columns ? 0.9 : column % 3 === 0 ? 0.25 : 0), Math.max(Math.abs(s) * 0.8, t) * (1 - ring * 0.35));
      });
      if (before !== null) for (let column = 0; column < columns; column += 1) leaves.face(before[column]!, before[column + 1]!, line[column + 1]!, line[column]!);
      before = line;
    }
  }
  return leaves.geometry();
}

/** A leek or an onion top half a metre tall: a fan of long folded straps. */
export function leek(seed: number, { leaves: count, rows }: Omit<LeafDetail, 'columns'> = { leaves: 9, rows: 7 }, broad = 1): BufferGeometry {
  const random = new Random(seed);
  const leaves = new Leaves();
  for (let leaf = 0; leaf < count; leaf += 1) {
    const heading = (leaf % 2) * Math.PI + random.around(0.75);
    const [out, side] = [new Vector3(Math.cos(heading), 0, Math.sin(heading)), new Vector3(-Math.sin(heading), 0, Math.cos(heading))];
    const [tall, bow, tone] = [random.between(0.34, 0.6), random.between(0.1, 0.42), random.next()];
    let before: number[] | null = null;
    for (let row = 0; row <= rows; row += 1) {
      const t = row / rows;
      const middle = out.clone().multiplyScalar(bow * t * t).addScaledVector(UP, tall * (t - bow * 1.1 * t ** 3));
      const wide = 0.021 * broad * (1 - t ** 2.4) + 0.001;
      const line = [-1, 0, 1].map((s) => leaves.point(middle.clone().addScaledVector(side, s * wide).addScaledVector(out, -Math.abs(s) * wide * 0.7), tone * 0.6, t));
      if (before !== null) for (const column of [0, 1]) leaves.face(before[column]!, before[column + 1]!, line[column + 1]!, line[column]!);
      before = line;
    }
  }
  return leaves.geometry();
}

/** A bean plant a unit tall, wound round a pole that stands at the origin. */
export function bean(seed: number, stalks = 46, broad = 1): BufferGeometry {
  const random = new Random(seed);
  const leaves = new Leaves();
  for (let stalk = 0; stalk < stalks; stalk += 1) {
    const high = ((stalk + random.next()) / stalks) ** 0.85;
    const heading = stalk * 2.4 + random.around(0.4);
    const reach = random.between(0.05, 0.15) * (1.2 - high * 0.6);
    const base = new Vector3(Math.cos(heading) * reach, high, Math.sin(heading) * reach);
    const tone = random.next();
    for (const turn of [-1.15, 0, 1.15]) {
      const [out, side] = [new Vector3(Math.cos(heading + turn), -0.35, Math.sin(heading + turn)), new Vector3(-Math.sin(heading + turn), 0, Math.cos(heading + turn))];
      const long = random.between(0.055, 0.085) * broad * (1.15 - high * 0.45);
      const [root, tip] = [leaves.point(base, tone, high), leaves.point(base.clone().addScaledVector(out, long), tone, 1)];
      const rib = leaves.point(base.clone().addScaledVector(out, long * 0.42).addScaledVector(UP, -long * 0.1), tone, high);
      for (const hand of [-1, 1]) {
        const edge = leaves.point(base.clone().addScaledVector(out, long * 0.36).addScaledVector(side, hand * long * 0.42).addScaledVector(UP, long * 0.08), tone, high);
        leaves.face(root, edge, rib);
        leaves.face(rib, edge, tip);
      }
    }
  }
  return leaves.geometry();
}
