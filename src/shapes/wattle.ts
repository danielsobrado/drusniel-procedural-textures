import { Vector3 } from 'three';
import { Random, fractal } from './noise';
import type { Point, Sculpture } from './sculpture';
import { addTube, curve } from './tubes';

/** Upright stakes with rods woven between them, along a path over the ground. Every length sags and leans in its own way. */
export function wattle(yard: { wood: Sculpture }, path: ReadonlyArray<readonly [number, number]>, lie: (x: number, z: number) => number, tall: number, coarse: number, seed: number): void {
  const random = new Random(seed);
  const line = curve(path.map(([x, z]): Point => [x, 0, z]), 40);
  const along: number[] = [0];
  for (let index = 1; index < line.length; index += 1) along.push(along[index - 1]! + line[index]!.distanceTo(line[index - 1]!));
  const total = along.at(-1)!;
  const spot = (metres: number): Vector3 => {
    let index = 1;
    while (index < line.length - 1 && along[index]! < metres) index += 1;
    return line[index - 1]!.clone().lerp(line[index]!, Math.min((metres - along[index - 1]!) / Math.max(along[index]! - along[index - 1]!, 1e-6), 1));
  };
  const pitch = 0.42;
  const stakes = Math.round(total / pitch);
  const leans = Array.from({ length: stakes + 1 }, () => [random.around(0.05), random.around(0.05)] as const);
  const [heading, side] = [new Vector3(), new Vector3()];
  for (let stake = 0; stake <= stakes; stake += 1) {
    const foot = spot(stake / stakes * total);
    const y = lie(foot.x, foot.z);
    const high = tall * random.between(1, 1.25);
    addTube(yard.wood, [-0.2, 0.3, 0.7, 1].map((t) => new Vector3(foot.x + leans[stake]![0] * Math.max(t, 0), y + high * t, foot.z + leans[stake]![1] * Math.max(t, 0))), (t) => 0.027 * (1 - t * 0.25), { around: coarse > 1 ? 6 : 9, lumps: 0.006, lumpMetres: 0.08 }, seed + stake);
  }
  const rods = Math.round(tall / 0.052);
  for (let rod = 0; rod < rods; rod += 1) {
    const share = (rod + 0.5) / rods;
    let from = -random.between(0, 1.5);
    while (from < total) {
      const to = Math.min(from + random.between(2.2, 4.2), total);
      const start = Math.max(from, 0);
      // The top rods have broken away here and there.
      if (!(share > 0.72 && fractal(start * 0.4, share * 2, 0, seed, 2) > 0.22) && to - start > 0.3) {
        const steps = Math.ceil((to - start) / (0.07 * coarse));
        const thick = random.between(0.012, 0.021);
        const rods3 = Array.from({ length: steps + 1 }, (_, step) => {
          const metres = start + (to - start) * step / steps;
          const at = spot(metres);
          heading.copy(spot(Math.min(metres + 0.1, total))).sub(spot(Math.max(metres - 0.1, 0))).normalize();
          side.set(-heading.z, 0, heading.x);
          const weave = Math.sin(metres / (total / stakes) * Math.PI + (rod % 2) * Math.PI) * 0.032;
          const sag = fractal(metres * 0.5, rod * 0.13, 0, seed + 5, 2) * 0.05;
          // Between two stakes a rod passes smoothly from the lean of one to that of the next.
          const stake = metres / total * stakes;
          const [near, next] = [leans[Math.min(Math.floor(stake), stakes)]!, leans[Math.min(Math.floor(stake) + 1, stakes)]!];
          const lean = [0, 1].map((axis) => near[axis]! + (next[axis]! - near[axis]!) * (stake % 1)) as [number, number];
          return at.clone().setY(lie(at.x, at.z) + 0.04 + share * tall * 0.95 + sag).addScaledVector(side, weave).add(new Vector3(lean[0] * share, 0, lean[1] * share));
        });
        addTube(yard.wood, rods3, (t) => thick * (1 - t * 0.35), { around: coarse > 1 ? 4 : 6, tone: random.next() }, seed + 400 + rod);
      }
      from = to - random.between(-0.05, 0.3);
    }
  }
}
