import { Matrix4, Vector3 } from 'three/webgpu';
import { Random, fractal } from './noise';
import type { Sculpture } from './shapes';

export interface TubeStyle {
  /** Sides of the tube. */
  around: number;
  /** Unevenness of its skin, and the size of it, in metres. */
  lumps?: number;
  lumpMetres?: number;
  /** Ridges and hollows that run along it, as a share of its radius, and how many go round it. */
  flutes?: number;
  fluteCount?: number;
  /** How far the flutes turn, in radians a metre. */
  twist?: number;
  /** Height over width of its section. */
  flat?: number;
  /** Closes the far end to a point. */
  pointed?: boolean;
  /** Closes both ends with a sawn face. */
  sawn?: boolean;
  tone?: number;
}

/** A round thing that follows a path: a root, a rope, a strand of carving, a limb. */
export function addTube(into: Sculpture, path: readonly Vector3[], radius: (share: number) => number, style: TubeStyle, seed: number): void {
  const { around, lumps = 0, lumpMetres = 0.2, flutes = 0, fluteCount = 5, twist = 0, flat = 1, pointed = false, sawn = false } = style;
  const random = new Random(seed);
  const tones = [style.tone ?? random.next(), random.next()] as const;
  const [shift, slide] = [random.between(0, 9), random.between(0, 9)];
  const firstVertex = into.vertexCount;
  const firstIndex = into.indexCount;
  const weld: number[] = [];
  const heading = new Vector3();
  const side = new Vector3();
  const up = new Vector3();
  const point = new Vector3();
  const outward = new Vector3();
  const across = new Vector3();
  let travelled = 0;
  for (const [step, centre] of path.entries()) {
    const [before, after] = [path[Math.max(step - 1, 0)]!, path[Math.min(step + 1, path.length - 1)]!];
    heading.subVectors(after, before).normalize();
    if (step === 0) side.set(0, 1, 0).cross(heading).lengthSq() < 1e-3 ? side.set(1, 0, 0).cross(heading).normalize() : side.normalize();
    else {
      // Carried along from the ring before, so the skin does not twist where the path bends.
      side.addScaledVector(heading, -side.dot(heading)).normalize();
      travelled += centre.distanceTo(path[step - 1]!);
    }
    up.crossVectors(heading, side);
    const share = step / (path.length - 1);
    const girth = pointed && step === path.length - 1 ? 0.0005 : radius(share);
    for (let turn = 0; turn <= around; turn += 1) {
      const angle = turn / around * Math.PI * 2;
      outward.set(0, 0, 0).addScaledVector(side, Math.cos(angle)).addScaledVector(up, Math.sin(angle) * flat);
      const spot = point.copy(centre).addScaledVector(outward, girth);
      let swell = lumps === 0 ? 0 : lumps * fractal(spot.x / lumpMetres, spot.y / lumpMetres, spot.z / lumpMetres, seed, 4, 0.55);
      if (flutes > 0) swell += girth * flutes * Math.sin((angle + travelled * twist) * fluteCount + fractal(travelled * 1.3, seed, 0, seed + 3, 2) * 4) * (0.6 + 0.6 * fractal(travelled * 0.9, angle, 3, seed + 4, 2));
      spot.addScaledVector(outward, swell);
      across.set(0, 0, 0).addScaledVector(side, -Math.sin(angle)).addScaledVector(up, Math.cos(angle));
      into.vertex(spot, [travelled + shift, turn / around * Math.PI * 2 * radius(0) + slide], heading, across, [tones[0], tones[1], girth, swell / Math.max(girth, 1e-4)], [travelled, angle, 1, 1]);
      weld.push(step * 4096 + turn % around);
    }
  }
  for (let step = 0; step < path.length - 1; step += 1) {
    for (let turn = 0; turn < around; turn += 1) {
      const a = firstVertex + step * (around + 1) + turn;
      const d = a + around + 1;
      into.quad(a, a + 1, d + 1, d);
    }
  }
  into.smooth(firstVertex, firstIndex, weld);
  if (!sawn) return;
  // Grain runs along u, so a face whose v is the way out from its heart shows rings.
  for (const end of [0, path.length - 1]) {
    const [first, start] = [into.vertexCount, into.indexCount];
    const rim = firstVertex + end * (around + 1);
    heading.subVectors(path[end === 0 ? 0 : end]!, path[end === 0 ? 1 : end - 1]!).normalize();
    side.set(0, 1, 0).cross(heading).lengthSq() < 1e-3 ? side.set(1, 0, 0) : side.normalize();
    up.crossVectors(heading, side);
    const girth = radius(end === 0 ? 0 : 1);
    into.vertex(path[end]!, [shift, slide], side, up, [Math.min(tones[0] * 0.5 + 0.5, 1), tones[1], girth, 0], [0, 0, 1, 1]);
    for (let turn = 0; turn <= around; turn += 1) {
      point.set(...into.position(rim + turn));
      outward.copy(point).sub(path[end]!);
      into.vertex(point, [shift + turn / around * 0.05, slide + girth], side, up, [Math.min(tones[0] * 0.5 + 0.5, 1), tones[1], 0.004, 0], [girth, 0, 1, 1]);
    }
    for (let turn = 1; turn <= around; turn += 1) {
      if (end === 0) into.triangle(first, first + turn + 1, first + turn);
      else into.triangle(first, first + turn, first + turn + 1);
    }
    into.smooth(first, start);
  }
}

/** A smooth path through `points`, `steps` to each span. */
export function curve(points: ReadonlyArray<readonly [number, number, number]>, steps: number): Vector3[] {
  const at = (index: number): Vector3 => new Vector3(...points[Math.min(Math.max(index, 0), points.length - 1)]!);
  const path: Vector3[] = [];
  for (let span = 0; span < points.length - 1; span += 1) {
    const [a, b, c, d] = [at(span - 1), at(span), at(span + 1), at(span + 2)];
    for (let step = 0; step < steps; step += 1) {
      const t = step / steps;
      path.push(new Vector3()
        .addScaledVector(a, -0.5 * t + t * t - 0.5 * t ** 3).addScaledVector(b, 1 - 2.5 * t * t + 1.5 * t ** 3)
        .addScaledVector(c, 0.5 * t + 2 * t * t - 1.5 * t ** 3).addScaledVector(d, -0.5 * t * t + 0.5 * t ** 3));
    }
  }
  path.push(at(points.length - 1));
  return path;
}

export interface TurnedStyle {
  around: number;
  lumps?: number;
  lumpMetres?: number;
  /** Grooves cut down its sides: how many and how deep in metres. */
  staves?: number;
  staveDepth?: number;
  tone?: number;
}

/** A turned shape: `profile` gives [radius, height] from its foot up, spun about the matrix's y axis. */
export function addTurned(into: Sculpture, matrix: Matrix4, profile: ReadonlyArray<readonly [number, number]>, style: TurnedStyle, seed: number): void {
  const { around, lumps = 0, lumpMetres = 0.2, staves = 0, staveDepth = 0 } = style;
  const random = new Random(seed);
  const tones = [style.tone ?? random.next(), random.next()] as const;
  const slide = random.between(0, 9);
  const firstVertex = into.vertexCount;
  const firstIndex = into.indexCount;
  const weld: number[] = [];
  const up = new Vector3(0, 1, 0).transformDirection(matrix);
  const point = new Vector3();
  const across = new Vector3();
  let rise = 0;
  const widest = Math.max(...profile.map(([radius]) => radius));
  for (const [row, [radius, height]] of profile.entries()) {
    if (row > 0) rise += Math.hypot(radius - profile[row - 1]![0], height - profile[row - 1]![1]);
    for (let turn = 0; turn <= around; turn += 1) {
      const angle = turn / around * Math.PI * 2;
      const [dx, dz] = [Math.cos(angle), Math.sin(angle)];
      const lump = lumps === 0 || radius < 1e-3 ? 0 : lumps * fractal(dx * radius / lumpMetres + slide, height / lumpMetres, dz * radius / lumpMetres, seed, 4, 0.55);
      const groove = staves === 0 ? 0 : staveDepth * Math.max(0, 1 - Math.abs(((angle / (Math.PI * 2) * staves) % 1) - 0.5) * 2 * 7) * Math.min(radius / widest, 1);
      const out = Math.max(radius + lump - groove, 0);
      point.set(dx * out, height, dz * out).applyMatrix4(matrix);
      across.set(-dz, 0, dx).transformDirection(matrix);
      into.vertex(point, [rise + slide, angle * widest + slide], up, across, [tones[0], tones[1], staves === 0 ? 0.1 : Math.max(0.03 - groove * 3, 0), lump / Math.max(lumps, 1e-6)], [angle * widest, height, widest, 1]);
      weld.push(row * 4096 + turn % around);
    }
  }
  for (let row = 0; row < profile.length - 1; row += 1) {
    for (let turn = 0; turn < around; turn += 1) {
      const a = firstVertex + row * (around + 1) + turn;
      const d = a + around + 1;
      into.quad(a, d, d + 1, a + 1);
    }
  }
  into.smooth(firstVertex, firstIndex, weld);
}

/** Rounds the corners of a turned profile: each inner point becomes `steps` points within `radius` metres of it. */
export function rounded(profile: ReadonlyArray<readonly [number, number]>, radius: number, steps = 3): Array<readonly [number, number]> {
  const out: Array<readonly [number, number]> = [profile[0]!];
  for (let index = 1; index < profile.length - 1; index += 1) {
    const [a, b, c] = [profile[index - 1]!, profile[index]!, profile[index + 1]!];
    const towards = (to: readonly [number, number]): readonly [number, number] => {
      const length = Math.hypot(to[0] - b[0], to[1] - b[1]);
      const share = Math.min(radius / Math.max(length, 1e-6), 0.48);
      return [b[0] + (to[0] - b[0]) * share, b[1] + (to[1] - b[1]) * share];
    };
    const [from, to] = [towards(a), towards(c)];
    for (let step = 0; step <= steps; step += 1) {
      const t = step / steps;
      out.push([0, 1].map((axis) => (1 - t) ** 2 * from[axis]! + 2 * t * (1 - t) * b[axis]! + t * t * to[axis]!) as [number, number]);
    }
  }
  out.push(profile.at(-1)!);
  return out;
}

/** Cloth hung by its upper edge: folds gather towards the top and the hem wanders. `local` holds [across, down, width, length]. */
export function addCloth(into: Sculpture, matrix: Matrix4, width: number, length: number, folds: number, depth: number, seed: number): void {
  const [columns, rows] = [Math.ceil(width * 70), Math.ceil(length * 40)];
  const random = new Random(seed);
  const tones = [random.next(), random.next()] as const;
  const firstVertex = into.vertexCount;
  const firstIndex = into.indexCount;
  const [along, down] = [new Vector3(1, 0, 0).transformDirection(matrix), new Vector3(0, 1, 0).transformDirection(matrix)];
  const point = new Vector3();
  for (let row = 0; row <= rows; row += 1) {
    const t = row / rows;
    for (let column = 0; column <= columns; column += 1) {
      const s = column / columns;
      const wander = fractal(s * 2, t * 1.2, seed, seed, 3);
      const fold = Math.sin(s * folds * Math.PI * 2 + wander * 3 + seed) * (0.35 + 0.65 * t) + 0.35 * Math.sin(s * folds * 4.2 * Math.PI + t * 2) * t;
      const hem = fractal(s * 3, 9, seed, seed + 5, 3) * 0.04 * t;
      point.set((s - 0.5) * width * (1 - 0.07 * Math.sin(t * Math.PI)), -t * length + hem, fold * depth + wander * depth * 1.5 * t).applyMatrix4(matrix);
      into.vertex(point, [s * width, t * length], along, down, [tones[0], tones[1], Math.min(s, 1 - s) * width, fold], [s * width, t * length, width, length]);
      if (row === rows || column === columns) continue;
      const a = firstVertex + row * (columns + 1) + column;
      into.quad(a, a + columns + 1, a + columns + 2, a + 1);
    }
  }
  into.smooth(firstVertex, firstIndex);
}
