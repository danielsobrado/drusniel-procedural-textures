import { Vector3, type Matrix4 } from 'three';
import type { Sculpture } from './sculpture';
import { addTube, addTurned, curve } from './tubes';

/** A basket woven of split willow. */
export function basket(yard: { straw: Sculpture; dark: Sculpture }, matrix: Matrix4, radius: number, tall: number, seed: number, { around = 5, steps = 72, rod = 0.018 } = {}): void {
  const rows = Math.round(tall / rod);
  for (let row = 0; row < rows; row += 1) {
    const t = row / (rows - 1);
    const out = radius * (0.72 + 0.28 * Math.sin(t * 2.1));
    const path = Array.from({ length: steps + 1 }, (_, step) => {
      const angle = step / steps * Math.PI * 2;
      const weave = Math.sin(angle * 9 + (row % 2) * Math.PI) * 0.013;
      return new Vector3(Math.cos(angle) * (out + weave), t * tall, Math.sin(angle) * (out + weave)).applyMatrix4(matrix);
    });
    addTube(yard.straw, path, () => row === rows - 1 ? rod : rod * 0.58, { around, tone: 0.1 + 0.45 * ((row * 0.37) % 1) }, seed + row);
  }
  for (let stake = 0; stake < 18; stake += 1) {
    const angle = (stake + 0.5) / 18 * Math.PI * 2;
    addTube(yard.straw, [0, 0.35, 0.7, 1.06].map((t) => {
      const out = radius * (0.72 + 0.28 * Math.sin(t * 2.1));
      return new Vector3(Math.cos(angle) * out, t * tall, Math.sin(angle) * out).applyMatrix4(matrix);
    }), () => 0.0095, { around, tone: 0.2 }, seed + 90 + stake);
  }
  const handle = curve([[-radius * 0.95, tall * 0.9, 0], [-radius * 0.72, tall + radius * 0.75, 0], [0, tall + radius * 1.1, 0], [radius * 0.72, tall + radius * 0.75, 0], [radius * 0.95, tall * 0.9, 0]], 8);
  for (const phase of [0, 2.1, 4.2]) addTube(yard.straw, handle.map((point, step) => point.clone().add(new Vector3(Math.cos(step * 0.6 + phase) * 0.009, 0, Math.sin(step * 0.6 + phase) * 0.012)).applyMatrix4(matrix)), () => 0.0095, { around, tone: 0.25 }, seed + 120);
  addTurned(yard.dark, matrix, [[0, tall * 0.35], [radius * 0.85, tall * 0.4]], { around: 20 }, seed);
}
