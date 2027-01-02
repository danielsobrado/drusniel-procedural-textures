import { Vector3 } from 'three/webgpu';
import { Random, facets, fractal, noise, smoothstep as step } from '../shapes/noise';
import type { Sculpture } from '../shapes/sculpture';

export interface Rib {
  /** Its middle line, from the head that sat against the spine to its free end. */
  path: readonly Vector3[];
  /** Half the breadth of its flat at the thickest, and what share is left at the free end. */
  breadth: number;
  end: number;
  /** Half its thickness as a share of its breadth. */
  flat: number;
  /** How far its flat is turned about the middle line at the head, and how much further by the end, in radians. */
  turn: readonly [number, number];
  /** Whether it has a knuckled head at its start, and whether its far end was snapped off. */
  headed: boolean;
  snapped: boolean;
  around: number;
}

/** A great flat rib: a ridge along its back, a groove along its belly, long drying cracks, and a torn hollow end. `piece` carries [tone, crack, share along, 1 inside a break and less where its skin is chipped or eaten]. */
export function addRib(into: Sculpture, rib: Rib, seed: number): void {
  const { path, breadth, end, flat, turn, headed, snapped, around } = rib;
  const tone = new Random(seed).next();
  const place = seed * 1.71;
  const reaches = [0];
  for (let index = 1; index < path.length; index += 1) reaches.push(reaches[index - 1]! + path[index]!.distanceTo(path[index - 1]!));
  const total = reaches.at(-1)!;
  // An arch lies near one plane; the flat of the bone is measured from that plane's normal.
  const plane = new Vector3();
  for (let index = 1; index + 1 < path.length; index += 1) plane.add(path[index]!.clone().sub(path[index - 1]!).cross(path[index + 1]!.clone().sub(path[index]!)));
  if (plane.lengthSq() < 1e-6) plane.set(0, 0, 1);
  plane.normalize();
  const [way, broad, thick, across, point] = [new Vector3(), new Vector3(), new Vector3(), new Vector3(), new Vector3()];
  const [first, start] = [into.vertexCount, into.indexCount];
  const weld: number[] = [];
  const inner = 7;
  const rows = path.length - 1;
  const bump = (s: number, at: number, wide: number): number => Math.exp(-(((s / breadth - at) / wide) ** 2));
  const outline = (angle: number, s: number, t: number): readonly [number, number, number, number] => {
    const [c, d] = [Math.cos(angle), Math.sin(angle)];
    // A rounded head, a neck, then a knuckle to one side before the blade begins.
    const knuckle = headed ? 0.5 * bump(s, 0.7, 0.75) - 0.2 * bump(s, 2.3, 0.8) + 0.45 * bump(s, 4.2, 0.9) * Math.max(c, 0) : 0;
    const dome = headed ? Math.sqrt(1 - (1 - Math.min(s / (breadth * 0.75), 1)) ** 2) : 1;
    const wide = breadth * (1 - (1 - end) * t ** 0.8) * (1 + knuckle) * Math.max(dome, 0.02);
    const deep = wide * (flat + (headed ? 0.42 * Math.exp(-s / (breadth * 2.6)) : 0));
    const x = Math.sign(c) * Math.abs(c) ** 0.8 * wide;
    const y = Math.sign(d) * Math.abs(d) ** 0.85 * deep + deep * (0.42 * Math.max(d, 0) ** 6 + 0.5 * Math.max(-d, 0) ** 5) * (1 - 0.5 * t);
    const plainHead = headed ? step(0.4, 1.8, s / breadth) : 1;
    const lump = fractal(c * 1.2 + place, s * 0.55, d * 1.2, seed + 1, 3) * 0.13 + facets(c * 2 + place, s * 0.9, d * 2, seed + 2, 0.2) * 0.05 * plainHead;
    // Cracks run with the grain for a metre or two, then stop.
    const grain = noise(c * 2.6 + place, s * 0.16 + 0.12 * fractal(s * 1.3, 1, 0, seed + 3, 2), d * 2.6, seed + 4);
    const crack = Math.exp(-((grain / 0.045) ** 2)) * step(-0.05, 0.25, noise(c * 1.3, s * 0.4, d * 1.3 + place, seed + 5)) * plainHead;
    // Its thin edges have been chipped, and near the ground the weather has eaten it in hollows.
    const edge = step(0.6, 0.97, Math.abs(c));
    const chip = edge * step(0.12, 0.4, fractal(Math.sign(c) * 3 + place, s * 1.5, 0, seed + 9, 3)) * plainHead;
    const eaten = step(3.4, 0.6, s) * step(-0.05, 0.45, fractal(c * 2.2 + place, s * 1.7, d * 2.2, seed + 10, 3));
    const size = 1 + lump - crack * 0.085 - eaten * 0.12;
    return [x * size * (1 - chip * 0.13), y * size, crack, Math.max(chip * 0.65, eaten * 0.4)];
  };
  for (let row = 0; row <= rows + inner; row += 1) {
    const held = Math.min(row, rows);
    const inside = Math.max(row - rows, 0) / inner;
    const s = reaches[held]!;
    const t = s / total;
    way.subVectors(path[Math.min(held + 1, rows)]!, path[Math.max(held - 1, 0)]!).normalize();
    broad.copy(plane).addScaledVector(way, -plane.dot(way)).normalize().applyAxisAngle(way, turn[0] + turn[1] * t);
    thick.crossVectors(broad, way).normalize();
    for (let column = 0; column <= around; column += 1) {
      const angle = column / around * Math.PI * 2;
      const [x, y, crack, raw] = outline(angle, s, t);
      point.copy(path[held]!).addScaledVector(broad, x * (1 - inside)).addScaledVector(thick, y * (1 - inside));
      if (snapped) {
        // It broke in splinters round a hollow of rotted marrow.
        const [c, d] = [Math.cos(angle), Math.sin(angle)];
        const jag = (facets(c * 2.4, seed, d * 2.4, seed + 6, 0.02) * 1.5 + noise(c * 5, seed, d * 5, seed + 7) * 0.5) * breadth * 0.8;
        point.addScaledVector(way, jag * step(total - breadth * 2.4, total, s) * (1 - inside) - (inside > 0 ? breadth * (0.5 * inside ** 0.5 + 0.12 * noise(x * 9, y * 9, inside * 7, seed + 8)) : 0));
      } else point.addScaledVector(way, breadth * 0.12 * inside);
      across.copy(broad).multiplyScalar(-Math.sin(angle)).addScaledVector(thick, Math.cos(angle)).normalize();
      into.vertex(point, [s, angle * breadth * 0.85 + place], way, across, [tone, crack, t, Math.max(raw, snapped ? step(0, 0.2, inside) : 0)], [s, angle, total, inside]);
      weld.push(row === rows + inner ? -1 : row * 4096 + column % around);
      if (row === rows + inner || column === around) continue;
      const a = first + row * (around + 1) + column;
      into.quad(a, a + around + 1, a + around + 2, a + 1);
    }
  }
  const heart = into.vertex(path[0]!, [0, 0], way, across, [tone, 0, 0, 0]);
  weld.push(-2);
  for (let column = 0; column < around; column += 1) into.triangle(heart, first + column, first + column + 1);
  into.smooth(first, start, weld);
}
