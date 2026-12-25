import { Matrix4, Vector3 } from 'three/webgpu';
import { Random, facets, fractal, smoothstep as step } from './noise';
import type { Point, Sculpture } from './shapes';

export interface Crag {
  /** Width and depth across its foot, and its height, in metres. */
  size: Point;
  /** Sides of its section. */
  sides: number;
  /** Share of its girth it has lost by the top. */
  taper: number;
  /** How far its top slopes, in metres up for each metre along x and z. */
  cut: readonly [number, number];
  /** Depth of the breaks in its faces, and their size. */
  rough: number;
  roughMetres: number;
  /** Spacing of vertices. */
  spacing: number;
  /** Rounds its upright corners by this share of a side. */
  round?: number;
}

/** A splinter of rock or ice: an irregular prism with flat broken sides and a slanting top, standing on the matrix's xz plane. */
export function addCrag(into: Sculpture, matrix: Matrix4, crag: Crag, seed: number): void {
  const { size: [wide, tall, deep], sides, taper, cut, rough, roughMetres, spacing } = crag;
  const random = new Random(seed);
  const tones = [random.next(), random.next()] as const;
  const slide = random.between(0, 9);
  const corners = Array.from({ length: sides }, (_, side): readonly [number, number] => {
    const angle = (side + random.around(0.36)) / sides * Math.PI * 2;
    const out = random.between(0.78, 1.08) / 2;
    return [Math.cos(angle) * out * wide, Math.sin(angle) * out * deep];
  });
  const point = new Vector3();
  const [along, across] = [new Vector3(), new Vector3(0, 1, 0).transformDirection(matrix)];
  const place = seed * 3.17;
  /** Where a point of the plain prism lies once broken; the same place always moves the same way, so faces stay joined. */
  const broken = (x: number, y: number, z: number): Vector3 => {
    const out = Math.hypot(x, z) || 1;
    const chip = facets(x / roughMetres + place, y / roughMetres * 0.6, z / roughMetres, seed, 0.06) * rough + fractal(x / roughMetres * 3, y / roughMetres * 3 + place, z / roughMetres * 3, seed + 5, 3) * rough * 0.3;
    return point.set(x + x / out * chip, y + chip * 0.4, z + z / out * chip);
  };
  const summit = (x: number, z: number): number => Math.max(tall + cut[0] * x + cut[1] * z, tall * 0.08);
  const rows = Math.max(2, Math.round(tall / spacing));
  const rim: Array<readonly [number, number, number]> = [];
  for (let side = 0; side < sides; side += 1) {
    const [a, b] = [corners[side]!, corners[(side + 1) % sides]!];
    const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const columns = Math.max(2, Math.round(length / spacing));
    along.set(a[0] - b[0], 0, a[1] - b[1]).normalize().transformDirection(matrix);
    const [first, start] = [into.vertexCount, into.indexCount];
    for (let row = 0; row <= rows; row += 1) {
      const t = row / rows;
      const girth = 1 - taper * t;
      for (let column = 0; column <= columns; column += 1) {
        const s = column / columns;
        const [x, z] = [(a[0] + (b[0] - a[0]) * s) * girth, (a[1] + (b[1] - a[1]) * s) * girth];
        const y = summit(x, z) * t;
        broken(x, y, z).applyMatrix4(matrix);
        if (row === rows && column < columns) rim.push([x, y, z]);
        into.vertex(point, [side * 1.37 + slide - s * length, y + slide], along, across, [tones[0], tones[1], Math.min(Math.min(s, 1 - s) * length, (1 - t) * tall), 0], [s * length, y, length, tall]);
        if (row === rows || column === columns) continue;
        const at = first + row * (columns + 1) + column;
        into.quad(at, at + columns + 1, at + columns + 2, at + 1);
      }
    }
    into.smooth(first, start);
  }
  const rings = Math.max(2, Math.round(Math.min(wide, deep) * (1 - taper) / 2 / spacing));
  const [first, start] = [into.vertexCount, into.indexCount];
  along.set(1, 0, 0).transformDirection(matrix);
  const back = new Vector3(0, 0, -1).transformDirection(matrix);
  for (let ring = 0; ring <= rings; ring += 1) {
    const share = 1 - ring / rings;
    for (const [step, [px, , pz]] of rim.entries()) {
      const [x, z] = [px * share, pz * share];
      broken(x, summit(x, z), z).applyMatrix4(matrix);
      into.vertex(point, [x + slide, slide - z], along, back, [tones[0], tones[1], Math.hypot(px, pz) * (1 - share), 1], [x, z, wide, deep]);
      if (ring === rings) continue;
      const next = (step + 1) % rim.length;
      const at = first + ring * rim.length;
      into.quad(at + step, at + rim.length + step, at + rim.length + next, at + next);
    }
  }
  into.smooth(first, start);
}

/** A sheaf of splinters that lean on each other: the tallest in the middle, broken ones about its foot. */
export function addSheaf(into: Sculpture, at: Point, reach: number, tall: number, count: number, lean: readonly [number, number], spacing: number, seed: number, rough = 0.09): void {
  const random = new Random(seed);
  for (let index = 0; index < count; index += 1) {
    const share = index / Math.max(count - 1, 1);
    const angle = index * 2.4 + random.around(0.5);
    const out = reach * share ** 0.75 * random.between(0.7, 1.1);
    const height = tall * (1 - share * 0.82) * random.between(0.75, 1.12);
    const girth = Math.max(reach * random.between(0.5, 0.95) * (1 - share * 0.45), 0.2);
    const matrix = new Matrix4().makeRotationZ(-lean[0] * random.between(0.6, 1.4) + random.around(0.07))
      .multiply(new Matrix4().makeRotationX(lean[1] * random.between(0.6, 1.4) + random.around(0.07)))
      .multiply(new Matrix4().makeRotationY(random.between(0, 0.9) + (index % 2) * 0.4))
      .setPosition(at[0] + Math.cos(angle) * out, at[1] - height * 0.06, at[2] + Math.sin(angle) * out);
    addCrag(into, matrix, {
      size: [girth, height, girth * random.between(0.35, 0.75)], sides: 5 + Math.floor(random.next() * 3), taper: random.between(0.12, 0.5), cut: [random.around(1.5), random.around(1.2)],
      rough: rough * Math.min(girth, 2.5), roughMetres: Math.max(girth * 0.5, 0.25), spacing: Math.max(spacing, height / 90)
    }, seed * 13 + index);
  }
}

/** How far out a weathered rock lies along a unit direction: broken planes, scarred again and rubbed at the summit. */
export function rockForm(seed: number, planes = 11, scars = 0.06, least = 0.66): (direction: Point) => number {
  const random = new Random(seed);
  const faces = Array.from({ length: planes }, () => {
    const direction = new Vector3(random.around(1), random.around(0.7), random.around(1)).normalize();
    return [direction, random.between(least, 0.95)] as const;
  });
  const place = seed * 1.31;
  return ([x, y, z]) => {
    let reach = 0.96;
    for (const [face, distance] of faces) {
      const facing = face.x * x + face.y * y + face.z * z + fractal(x * 1.4 + place, y * 1.4, z * 1.4, seed, 2) * 0.05;
      if (facing > 0) reach = Math.min(reach, distance / facing);
    }
    const calm = 1 - 0.8 * Math.max(Math.abs(y) - 0.6, 0) / 0.4;
    return reach + (facets(x * 2.6 + place, y * 1.9, z * 2.6, seed + 1, 0.05) * scars + facets(x * 6.5, y * 5 + place, z * 6.5, seed + 2, 0.06) * scars * 0.35) * calm + fractal(x * 7, y * 7 + place, z * 7, seed + 3, 4) * 0.014;
  };
}

/** How far out a raised slab of `size` lies along a unit direction: split flat sides, a top broken off aslant, chipped arrises and a few deep fractures. Breaks are measured in metres, so a tall stone is not scarred in stretched streaks. `isEven` keeps them as shallow at the top of a very tall one as at its sides. */
export function slabForm(seed: number, size: Point, sides = 6, isEven = false): (direction: Point) => number {
  const random = new Random(seed);
  const [sx, sy, sz] = size;
  const least = Math.min(sx, sy, sz);
  const faces = Array.from({ length: sides + 3 }, (_, face) => {
    const angle = (face + random.around(0.3)) / sides * Math.PI * 2;
    if (face < sides) return [new Vector3(Math.cos(angle), random.between(-0.02, 0.16), Math.sin(angle)).normalize(), random.between(0.66, 0.86)] as const;
    // Two or three breaks make the top, none of them level.
    const turn = random.between(0, Math.PI * 2);
    return [new Vector3(Math.cos(turn) * random.between(0.25, 0.75), 0.8, Math.sin(turn) * random.between(0.25, 0.75)).normalize(), random.between(0.66, 0.84)] as const;
  });
  const cracks = Array.from({ length: 4 }, (_, crack) => [new Vector3(random.around(0.7), crack % 2 === 0 ? random.between(0.5, 0.9) : random.around(0.3), random.around(0.8)).normalize(), random.between(-0.5, 0.6) * sy * 0.7, random.between(0.03, 0.065)] as const);
  const place = seed * 1.93;
  const metres = new Vector3();
  return ([x, y, z]) => {
    let [reach, second] = [0.98 / (Math.abs(x) ** 5 + Math.abs(y) ** 5 + Math.abs(z) ** 5) ** 0.2, 9];
    for (const [normal, distance] of faces) {
      const facing = normal.x * x + normal.y * y + normal.z * z;
      if (facing <= 0.02) continue;
      const cut = distance / facing;
      if (cut < reach) [reach, second] = [cut, reach];
      else second = Math.min(second, cut);
    }
    // On a peak everything that breaks it is larger too.
    const grow = isEven ? Math.max(least / 1.1, 1) : 1;
    metres.set(x * sx, y * sy, z * sz).multiplyScalar(reach / grow);
    const { x: mx, y: my, z: mz } = metres;
    // Arrises have been knocked off here and there, never along their whole length.
    const arris = Math.max(1 - (second - reach) * least / grow / 0.24, 0);
    const chips = arris * Math.max(0.35 + fractal(mx * 1.5 + place, my * 1.5, mz * 1.5, seed + 1, 3) * 1.6, 0) * 0.16;
    const planes = facets(mx * 0.62 + place, my * 0.5, mz * 0.62, seed + 2, 0.02) * 0.17 + facets(mx * 2.1, my * 1.8 + place, mz * 2.1, seed + 3, 0.03) * 0.055;
    let split = 0;
    for (const [normal, at, wide] of cracks) {
      const off = normal.dot(metres) - at + 0.16 * fractal(mx * 0.9, my * 0.9, mz * 0.9 + place, seed + 4, 3);
      split = Math.max(split, Math.exp(-((off / wide) ** 2)) * step(-0.25, 0.2, fractal(mx * 0.5 + at, my * 0.5, mz * 0.5, seed + 5, 2)));
    }
    const span = isEven ? Math.hypot(x * sx, y * sy, z * sz) : least;
    return reach + (planes + fractal(mx * 5, my * 5, mz * 5 + place, seed + 6, 3) * 0.018 - chips - split * 0.15) * grow * (isEven ? 1.9 : 1) / span;
  };
}
