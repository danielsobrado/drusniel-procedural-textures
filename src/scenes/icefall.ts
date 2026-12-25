import { Matrix4, Vector3 } from 'three/webgpu';
import { addCrag } from './crags';
import { addTurned } from './forms';
import { Random, facets, fractal, noise, smoothstep as step } from './noise';
import type { Sculpture } from './shapes';

export interface Icefall {
  /** The foot of the face, its ice on the left hand of whoever walks along it from the first point. */
  foot: readonly Vector3[];
  /** Height of the top over the foot, at metres along. */
  tall: (along: number) => number;
  lie: (x: number, z: number) => number;
}

interface Column { from: number; out: number; lean: number; ledge: number; back: number; cap: number; turn: number }

/** The broken front of a glacier: tall planes and columns split by crevices, set back at ledges, with icicles below them and fallen blocks at its foot. */
export function addIcefall(into: Sculpture, icicles: Sculpture, fall: Icefall, seed: number): void {
  const random = new Random(seed);
  const reaches = [0];
  for (let index = 1; index < fall.foot.length; index += 1) reaches.push(reaches[index - 1]! + fall.foot[index]!.distanceTo(fall.foot[index - 1]!));
  const total = reaches.at(-1)!;
  const columns: Column[] = [];
  for (let from = -1; from < total + 3;) {
    columns.push({ from, out: random.around(0.75), lean: random.between(-0.05, 0.13), ledge: random.between(0.36, 0.86), back: random.next() < 0.6 ? random.between(0.35, 1.3) : -random.between(0.15, 0.5), cap: random.between(0.86, 1.13), turn: random.around(0.42) });
    from += random.between(0.7, 1.4) * (random.next() < 0.3 ? 2.4 : 1.25);
  }
  const columnAt = (along: number): number => {
    let index = 0;
    while (index + 2 < columns.length && columns[index + 1]!.from <= along) index += 1;
    return index;
  };
  const place = (along: number): { at: Vector3; side: Vector3; way: Vector3 } => {
    let index = 1;
    while (index + 1 < reaches.length && reaches[index]! < along) index += 1;
    const [a, b] = [fall.foot[index - 1]!, fall.foot[index]!];
    const way = b.clone().sub(a).normalize();
    return { at: a.clone().addScaledVector(way, along - reaches[index - 1]!), side: new Vector3(-way.z, 0, way.x), way };
  };
  /** How far the face stands out over its foot, and how deep in a crevice the place is. */
  const face = (along: number, high: number, top: number): readonly [number, number] => {
    const bent = along + 0.32 * fractal(along * 0.5, high * 0.35, 0, seed, 3);
    const index = columnAt(bent);
    const column = columns[index]!;
    const next = columns[index + 1]!.from;
    const edge = Math.min(bent - column.from, next - bent);
    const crevice = Math.exp(-((edge / 0.085) ** 2));
    const above = step(-0.035, 0.035, high - column.ledge * top - 0.12 * noise(along * 1.7, 3, 0, seed + 2));
    const chips = facets(along * 1.05, high * 0.5, index * 3.1, seed + 3, 0.05) * 0.26 + facets(along * 3.3, high * 2, index, seed + 5, 0.06) * 0.07;
    const out = column.out + column.turn * (bent - (column.from + next) / 2) - column.lean * high - column.back * above + chips
      - crevice * (0.55 + 0.4 * noise(index * 2.3, high * 0.6, 0, seed + 7)) + 0.35 * step(0.8, 0, high) + 0.4 * step(0.72, 1, high / top) * (index % 3 === 0 ? 1 : 0);
    return [out, Math.max(crevice, above * step(0.5, 0, high - column.ledge * top) * 0.5)];
  };
  const [across, rows, deep] = [Math.round(total / 0.095), 110, 26];
  const [first, start] = [into.vertexCount, into.indexCount];
  const point = new Vector3();
  const up = new Vector3(0, 1, 0);
  for (let row = 0; row <= rows + deep; row += 1) {
    for (let step0 = 0; step0 <= across; step0 += 1) {
      const along = step0 / across * total;
      const { at, side, way } = place(along);
      const bent = along + 0.32 * fractal(along * 0.5, fall.tall(along) * 0.35, 0, seed, 3);
      const top = Math.max(fall.tall(along) * columns[columnAt(bent)]!.cap + 0.3 * fractal(along * 1.3, 9, 0, seed + 9, 3), 0.05);
      const high = top * Math.min(row / rows, 1);
      const [out, crevice] = face(along, high, top);
      const inwards = Math.max(row - rows, 0) / deep;
      point.copy(at).addScaledVector(side, out - inwards ** 1.6 * 26);
      const ground = fall.lie(at.x, at.z) - 0.4;
      // Behind the brink the ice cap goes on up under its snow.
      point.y = ground + high + (inwards > 0 ? (inwards * 3.2 + 0.5 * fractal(point.x * 0.2, 1, point.z * 0.2, seed + 11, 3) * Math.min(inwards * 5, 1)) * Math.min(top / 5, 1) : 0);
      into.vertex(point, [along, high - inwards * 26], way, up, [crevice, high / Math.max(top, 0.1), inwards, top], [along, high, top, inwards]);
      if (row === rows + deep || step0 === across) continue;
      const a = first + row * (across + 1) + step0;
      into.quad(a, a + 1, a + across + 2, a + across + 1);
    }
  }
  into.smooth(first, start);
  for (let along = 0.3; along < total; along += random.between(0.05, 0.24)) {
    const top = fall.tall(along) * columns[columnAt(along)]!.cap;
    const column = columns[columnAt(along)]!;
    if (top < 2 || fractal(along * 0.7, 2, 0, seed + 13, 2) < -0.08) continue;
    const isLedge = column.back < 0;
    const high = isLedge ? top * column.ledge + 0.08 : top * 0.985;
    const { at, side } = place(along);
    const [out] = face(along, high + (isLedge ? 0.15 : 0), top);
    const drop = random.between(0.15, 1.1) * random.between(0.4, 1);
    addTurned(icicles, new Matrix4().setPosition(at.x + side.x * (out + 0.03), fall.lie(at.x, at.z) - 0.4 + high - drop, at.z + side.z * (out + 0.03)), [[0, 0], [0.007, drop * 0.12], [0.022, drop * 0.5], [0.05, drop], [0.02, drop + 0.08]], { around: 7, lumps: 0.008, lumpMetres: 0.09 }, seed * 3 + Math.round(along * 40));
  }
  // What has come down: a heap against the foot, thinning outwards, and most of it where the front gives out.
  for (let index = 0; index < 120; index += 1) {
    const isEnd = index < 46;
    const along = isEnd ? random.between(0, 9) : random.between(4, total);
    if (!isEnd && fractal(along * 0.22, 5, 0, seed + 17, 2) < 0) continue;
    const { at, side } = place(along);
    const out = 0.7 + random.next() ** 1.7 * (isEnd ? 5 : 3.4) - (isEnd ? 1.8 : 0);
    const [x, z] = [at.x + side.x * out, at.z + side.z * out];
    const size = random.between(0.25, 1.5) * random.between(0.5, 1) * (1.15 - Math.max(out, 0) * 0.14);
    addCrag(into, new Matrix4().makeRotationY(random.between(0, 6)).multiply(new Matrix4().makeRotationX(random.around(0.75))).multiply(new Matrix4().makeRotationZ(random.around(0.4))).setPosition(x, fall.lie(x, z) - size * 0.3, z), {
      size: [size, size * random.between(0.8, 1.4), size * random.between(0.6, 1)], sides: 5 + index % 3, taper: 0.2, cut: [random.around(0.6), random.around(0.6)], rough: 0.07 * size, roughMetres: 0.35, spacing: 0.07
    }, seed + 200 + index);
  }
}
