import { Matrix4, Vector3 } from 'three/webgpu';
import { addCrag } from './crags';
import { addTurned } from './forms';
import { Random, facets, fractal, smoothstep as step } from './noise';
import type { Sculpture } from './shapes';

export interface Icefall {
  /** The foot of the face, its ice on the left hand of whoever walks along it from the first point. */
  foot: readonly Vector3[];
  /** Height of the top over the foot, at metres along. */
  tall: (along: number) => number;
  lie: (x: number, z: number) => number;
}

/** One flat face left where ice has parted: where its middle is, how far it stands out, how it tilts, and a number of its own from 0 to 1. */
type Face = readonly [x: number, y: number, out: number, tiltX: number, tiltY: number, own: number];

interface Break {
  /** The face at metres (u, v), how far off its border is, and which way that lies. */
  find: (u: number, v: number) => { face: Face; border: number; towards: readonly [number, number] };
  out: (face: Face, u: number, v: number) => number;
}

/** Ice broken into flat faces about `wide` by `tall` metres, that stand out by up to `jut`. */
function broken(wide: number, tall: number, jut: number, tilt: number, seed: number): Break {
  const known = new Map<number, Face>();
  const cell = (i: number, j: number): Face => {
    const key = i * 4096 + j;
    const found = known.get(key);
    if (found !== undefined) return found;
    const own = new Random(seed * 65536 + key);
    const made: Face = [i + own.between(0.12, 0.88), j + own.between(0.12, 0.88), own.around(jut), own.around(tilt), own.around(tilt * 0.7), own.next()];
    known.set(key, made);
    return made;
  };
  return {
    find: (u, v) => {
      const [x, y] = [u / wide, v / tall];
      const [i, j] = [Math.floor(x), Math.floor(y)];
      let [least, next] = [9, 9];
      let [face, beside] = [cell(i, j), cell(i, j)];
      for (let dj = -1; dj <= 1; dj += 1) {
        for (let di = -1; di <= 1; di += 1) {
          const other = cell(i + di, j + dj);
          const away = Math.hypot(other[0] - x, other[1] - y);
          if (away < least) [next, least, beside, face] = [least, away, face, other];
          else if (away < next) [next, beside] = [away, other];
        }
      }
      const [across, up] = [(beside[0] - face[0]) / wide, (beside[1] - face[1]) / tall];
      const slope = Math.max(Math.hypot(across, up), 1e-3);
      return { face, border: (next * next - least * least) / 2 / slope, towards: [across / slope, up / slope] };
    },
    out: (face, u, v) => face[2] + face[3] * (u - face[0] * wide) + face[4] * (v - face[1] * tall)
  };
}

/** The broken front of a glacier: `piece` is [how deep in a crevasse, share of the height, share of the way inwards, which face], and the third part of `local` is how far off that face's border is, in metres. one body of ice, split by wandering crevasses, sheer in places and slumped into broken ramps in others, with fallen blocks at its foot. */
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
  // Great sheets have come away one after another, and what they left has split again into plates.
  const [sheets, plates] = [broken(2.3, 4.6, 0.75, 0.32, seed + 3), broken(0.8, 1.45, 0.2, 0.34, seed + 5)];
  type Owner = readonly [sheet: Face, plate: Face];
  /** Every break leans, and the lean itself changes along the front. */
  const leaning = (along: number): number => 0.75 * fractal(along * 0.1, 1, 0, seed + 1, 2);
  const spots = (along: number, high: number): readonly [readonly [number, number], readonly [number, number]] => {
    const slant = along + high * leaning(along);
    return [[slant, high + slant * 0.25], [slant - high * 0.18, high + slant * 0.4]];
  };
  const ownerAt = (along: number, high: number): Owner => {
    const [sheet, plate] = spots(along, high);
    return [sheets.find(...sheet).face, plates.find(...plate).face];
  };
  /** Moves a place that lies within `reach` of a break onto the break itself. */
  const drawn = (along: number, high: number, reach: number): readonly [number, number] => {
    const lean = leaning(along);
    const [sheet, plate] = spots(along, high);
    const [large, small] = [sheets.find(...sheet), plates.find(...plate)];
    if (Math.min(large.border, small.border) > reach) return [along, high];
    if (large.border <= reach) {
      const [du, dv] = [large.towards[0] * large.border, large.towards[1] * large.border];
      const up = dv - 0.25 * du;
      return [along + du - lean * up, high + up];
    }
    const [du, dv] = [small.towards[0] * small.border, small.towards[1] * small.border];
    const up = (dv - 0.4 * du) / 1.072;
    return [along + du + (0.18 - lean) * up, high + up];
  };
  /** How far off the nearest break is, in metres. */
  const borderAt = (along: number, high: number): number => {
    const [sheet, plate] = spots(along, high);
    return Math.min(sheets.find(...sheet).border, plates.find(...plate).border + 0.03);
  };
  /** How far the face stands out over its foot, and how deep in a crevasse the place is. */
  const face = (along: number, high: number, top: number, owner = ownerAt(along, high)): readonly [number, number] => {
    const t = high / Math.max(top, 0.1);
    const slant = along + high * leaning(along);
    const slump = slumped(along);
    const [sheet, plate] = spots(along, high);
    const planes = sheets.out(owner[0], ...sheet) + plates.out(owner[1], ...plate) * (0.6 + 0.8 * slump) + facets(slant * 2.6, high * 1.7 - slant * 0.4, 8, seed + 6, 0.05) * 0.07;
    const open = step(-0.12, 0.12, fractal(along * 0.28, high * 0.12, 5, seed + 8, 2));
    const rift = step(0.05, 0, Math.abs(fractal(slant * 0.24, high * 0.05, 3, seed + 7, 3))) * open;
    const split = step(0.04, 0, Math.abs(fractal(slant * 0.8, high * 0.22, 6, seed + 9, 2)));
    const terrace = slump * 0.7 * facets(along * 0.4, high * 0.9, 2, seed + 10, 0.05);
    const out = 2.1 * fractal(slant * 0.15, high * 0.05, 0, seed, 2) + planes + terrace - high * (0.09 + 0.62 * slump) - rift * 1.5 - split * 0.16 + 1.1 * Math.max(1 - t, 0) ** 5;
    return [out, Math.min(rift + split * 0.3, 1)];
  };
  /** The brink's height: a rough line with notches where crevasses cut it, and never a row of equal steps. */
  const brink = (along: number): number => {
    const plain = fall.tall(along) * (1 + 0.42 * fractal(along * 0.16, 3, 0, seed + 12, 3) - 0.22 * slumped(along) + 0.12 * facets(along * 0.55, 2, 0, seed + 14, 0.05));
    return Math.max(plain + 0.2 * fractal(along * 1.3, 9, 0, seed + 9, 3), 0.05);
  };
  const [across, rows, deep] = [Math.round(total / 0.095), 110, 26];
  const [first, start] = [into.vertexCount, into.indexCount];
  const [point, up] = [new Vector3(), new Vector3(0, 1, 0)];
  const wide = total / across;
  // The net is drawn onto the breaks, so that each of its meshes lies on one face and the edges run straight.
  const net: Array<{ along: number; high: number; top: number; inwards: number; border: number }> = [];
  for (let row = 0; row <= rows + deep; row += 1) {
    for (let column = 0; column <= across; column += 1) {
      const top = brink(column * wide);
      const inwards = Math.max(row - rows, 0) / deep;
      let [along, high] = [column * wide, top * Math.min(row / rows, 1)];
      if (row > 0 && row < rows && column > 0 && column < across) {
        const reach = Math.min(wide * 0.6, top / rows * 0.9);
        const [aside, above] = drawn(along, high, reach);
        if (Math.abs(aside - along) < reach * 1.6 && Math.abs(above - high) < reach * 1.6) [along, high] = [aside, Math.min(above, top)];
      }
      net.push({ along, high, top, inwards, border: inwards > 0 ? 1 : borderAt(along, high) });
    }
  }
  const vertex = (knot: number, owner: Owner, isStep = false): number => {
    const { along, high, top, inwards, border } = net[knot]!;
    const { at, side, way } = place(along);
    const [out, crevice] = face(along, high, top, owner);
    point.copy(at).addScaledVector(side, out - inwards ** 1.6 * 26);
    const ground = fall.lie(at.x, at.z) - 0.4;
    // Behind the brink the ice cap goes on up under its snow.
    point.y = ground + high + (inwards > 0 ? (inwards * 3.2 + 0.5 * fractal(point.x * 0.2, 1, point.z * 0.2, seed + 11, 3) * Math.min(inwards * 5, 1)) * Math.min(top / 5, 1) : 0);
    return into.vertex(point, [along, high - inwards * 26], way, up, [crevice, high / Math.max(top, 0.1), inwards, owner[0][5] * 0.65 + owner[1][5] * 0.35], [along, high, isStep ? 1 : border, inwards]);
  };
  const known = new Map<string, number>();
  const corner = (knot: number, owner: Owner): number => {
    const key = `${knot} ${owner[0][0]} ${owner[0][1]} ${owner[1][0]} ${owner[1][1]}`;
    const found = known.get(key);
    if (found !== undefined) return found;
    const made = vertex(knot, owner);
    known.set(key, made);
    return made;
  };
  const isSame = (a: Owner, b: Owner): boolean => a[0] === b[0] && a[1] === b[1];
  let below: Owner[] = [];
  for (let row = 0; row < rows + deep; row += 1) {
    const line: Owner[] = [];
    for (let column = 0; column < across; column += 1) {
      const a = row * (across + 1) + column;
      const [b, c, d] = [a + 1, a + across + 2, a + across + 1];
      const mean = (of: 'along' | 'high'): number => (net[a]![of] + net[b]![of] + net[c]![of] + net[d]![of]) / 4;
      const owner = ownerAt(mean('along'), mean('high'));
      line.push(owner);
      into.quad(corner(a, owner), corner(b, owner), corner(c, owner), corner(d, owner));
      // Where two faces meet, the step between them is a surface of its own, so that the edge stays sharp.
      const [left, under] = [line[column - 1], below[column]];
      if (left !== undefined && !isSame(left, owner)) into.quad(vertex(a, left, true), vertex(a, owner, true), vertex(d, owner, true), vertex(d, left, true));
      if (under !== undefined && !isSame(under, owner)) into.quad(vertex(a, under, true), vertex(b, under, true), vertex(b, owner, true), vertex(a, owner, true));
    }
    below = line;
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
