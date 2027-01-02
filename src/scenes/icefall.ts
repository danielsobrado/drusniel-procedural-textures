import { Matrix4, Vector3 } from 'three/webgpu';
import { addCrag } from './crags';
import { addTurned } from '../shapes/tubes';
import { Random, facets, fractal, smoothstep as step } from '../shapes/noise';
import type { Sculpture } from '../shapes/sculpture';

export interface Icefall {
  /** The foot of the face, its ice on the left hand of whoever walks along it from the first point. */
  foot: readonly Vector3[];
  /** Height of the top over the foot, at metres along. */
  tall: (along: number) => number;
  lie: (x: number, z: number) => number;
}

/** The broken front of a glacier: one body of ice, split by wandering crevasses, sheer in places and slumped into broken ramps in others, with fallen blocks at its foot. */
export function addIcefall(into: Sculpture, blocks: Sculpture, icicles: Sculpture, fall: Icefall, seed: number): void {
  const random = new Random(seed);
  const reaches = [0];
  for (let index = 1; index < fall.foot.length; index += 1) reaches.push(reaches[index - 1]! + fall.foot[index]!.distanceTo(fall.foot[index - 1]!));
  const total = reaches.at(-1)!;
  const place = (along: number): { at: Vector3; side: Vector3; way: Vector3 } => {
    let index = 1;
    while (index + 1 < reaches.length && reaches[index]! < along) index += 1;
    const [a, b] = [fall.foot[index - 1]!, fall.foot[index]!];
    const way = b.clone().sub(a).normalize();
    return { at: a.clone().addScaledVector(way, along - reaches[index - 1]!), side: new Vector3(-way.z, 0, way.x), way };
  };
  /** Where the ice has given way, from 0 for a sheer face to 1 for a ramp of rubble. */
  const slumped = (along: number): number => step(-0.05, 0.3, fractal(along * 0.12, 7, 0, seed + 21, 2));
  /** How far the face stands out over its foot, and how deep in a crevasse the place is. */
  const face = (along: number, high: number, top: number): readonly [number, number] => {
    const t = high / Math.max(top, 0.1);
    // Every break leans, and the lean itself changes along the front.
    const slant = along + high * 0.75 * fractal(along * 0.1, 1, 0, seed + 1, 2) + 0.35 * fractal(along * 0.5, high * 0.4, 0, seed + 2, 3);
    const slump = slumped(along);
    const planes = facets(slant * 0.3, high * 0.17, 0, seed + 3, 0.04) * 1.5 + facets(slant * 0.85 + 3, high * 0.5 + slant * 0.2, 4, seed + 5, 0.04) * 0.6 + facets(slant * 2.6, high * 1.7 - slant * 0.4, 8, seed + 6, 0.05) * 0.16 + facets(slant * 5.2 + high * 0.8, high * 3.1, 11, seed + 15, 0.05) * 0.07;
    const open = step(-0.12, 0.12, fractal(along * 0.28, high * 0.12, 5, seed + 8, 2));
    const rift = step(0.05, 0, Math.abs(fractal(slant * 0.24, high * 0.05, 3, seed + 7, 3))) * open;
    const split = step(0.04, 0, Math.abs(fractal(slant * 0.8, high * 0.22, 6, seed + 9, 2)));
    const terrace = slump * 0.7 * fractal(along * 0.4, high * 0.9, 2, seed + 10, 3);
    const out = 2.1 * fractal(slant * 0.15, high * 0.05, 0, seed, 3) + planes + terrace - high * (0.09 + 0.62 * slump) - rift * 1.5 - split * 0.32 + 1.1 * Math.max(1 - t, 0) ** 5;
    return [out, Math.min(rift + split * 0.45, 1)];
  };
  /** The brink's height: a rough line with notches where crevasses cut it, and never a row of equal steps. */
  const brink = (along: number): number => {
    const plain = fall.tall(along) * (1 + 0.42 * fractal(along * 0.16, 3, 0, seed + 12, 3) - 0.22 * slumped(along) + 0.12 * facets(along * 0.55, 2, 0, seed + 14, 0.05));
    return Math.max(plain + 0.2 * fractal(along * 1.3, 9, 0, seed + 9, 3), 0.05);
  };
  const [across, rows, deep] = [Math.round(total / 0.095), 110, 26];
  const [first, start] = [into.vertexCount, into.indexCount];
  const point = new Vector3();
  const up = new Vector3(0, 1, 0);
  for (let row = 0; row <= rows + deep; row += 1) {
    for (let step0 = 0; step0 <= across; step0 += 1) {
      const along = step0 / across * total;
      const { at, side, way } = place(along);
      const top = brink(along);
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
    const top = brink(along);
    if (top < 2 || slumped(along) > 0.35 || fractal(along * 0.7, 2, 0, seed + 13, 2) < 0.02) continue;
    const high = top * 0.985;
    const { at, side } = place(along);
    const [out] = face(along, high, top);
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
    addCrag(blocks, new Matrix4().makeRotationY(random.between(0, 6)).multiply(new Matrix4().makeRotationX(random.around(0.75))).multiply(new Matrix4().makeRotationZ(random.around(0.4))).setPosition(x, fall.lie(x, z) - size * 0.3, z), {
      size: [size, size * random.between(0.8, 1.4), size * random.between(0.6, 1)], sides: 5 + index % 3, taper: 0.2, cut: [random.around(0.6), random.around(0.6)], rough: 0.07 * size, roughMetres: 0.35, spacing: 0.07
    }, seed + 200 + index);
  }
}
