import { Matrix4, Vector3 } from 'three/webgpu';
import { BEAM, timberBetween } from './carpentry';
import { addTube, addTurned } from '../shapes/tubes';
import type { Yard } from './homestead';
import type { Sculpture } from '../shapes/sculpture';
import type { Triple } from './stage';

const STRAKES = 6;
const LAP = 0.02;

/** Half length and half beam of the boat, in metres. */
export const BOAT = { long: 2.55, beam: 0.8 } as const;

/** A point of the hull: `t` runs from stern to prow in [-1, 1], `u` from keel to gunwale. */
function hull(t: number, u: number, side: number, out: number): Vector3 {
  const end = Math.abs(t);
  const beam = BOAT.beam * (1 - end ** 2.3) ** 1.1;
  const sheer = 0.6 + 0.5 * end ** 3.4 + (t > 0 ? 0.12 * t ** 6 : 0);
  const keel = 0.34 * end ** 5;
  const angle = u * Math.PI / 2;
  const point = new Vector3(side * beam * Math.sin(angle) ** 0.82, keel + (sheer - keel) * (0.32 * u + 0.68 * (1 - Math.cos(angle))), t * (BOAT.long - 0.16 * (1 - u) ** 2 * end));
  return point.add(new Vector3(side * Math.sin(angle * 0.8 + 0.25), -Math.cos(angle * 0.8 + 0.25), 0).multiplyScalar(out * (1 - end ** 8)));
}

/** A clinker-built rowing boat, its keel along the matrix's z and its prow towards +z. Planks go into `planks`, which is seen from both sides. */
export function buildBoat(planks: Sculpture, yard: Yard, matrix: Matrix4, seed: number): void {
  const steps = 44;
  const [along, across] = [new Vector3(0, 0, 1).transformDirection(matrix), new Vector3(0, 1, 0).transformDirection(matrix)];
  for (const side of [-1, 1]) {
    for (let strake = 0; strake < STRAKES; strake += 1) {
      const [low, high] = [strake / STRAKES, Math.min((strake + 1.14) / STRAKES, 1)];
      const [first, start] = [planks.vertexCount, planks.indexCount];
      const tone = (strake * 0.37 + (side > 0 ? 0.21 : 0.6) + seed * 0.13) % 1;
      for (let step = 0; step <= steps; step += 1) {
        const t = step / steps * 2 - 1;
        // Its lower edge laps over the strake beneath, and has a thickness of its own.
        for (const [v, out] of [[0, -0.002], [0, LAP], [0.5, LAP * 0.55], [1, 0]] as const) {
          const point = hull(t, low + (high - low) * v, side, out).applyMatrix4(matrix);
          planks.vertex(point, [t * BOAT.long + strake * 1.7, v * 0.2 + strake * 0.4], along, across, [tone, (tone * 5.3) % 1, 0.012 + 0.1 * v * (1 - v) * 4, 0], [t * BOAT.long, v, 1, 1]);
        }
      }
      for (let step = 0; step < steps; step += 1) {
        for (let row = 0; row < 3; row += 1) {
          const a = first + step * 4 + row;
          if (side > 0) planks.quad(a, a + 1, a + 5, a + 4);
          else planks.quad(a, a + 4, a + 5, a + 1);
        }
      }
      planks.smooth(first, start);
    }
    const rail = Array.from({ length: 40 }, (_, step) => hull(step / 39 * 2 - 1, 1, side, 0.012).applyMatrix4(matrix));
    addTube(yard.wood, rail, () => 0.032, { around: 8, flat: 1.2 }, seed + side);
    // Rivets in rows along every lap.
    for (let strake = 1; strake < STRAKES; strake += 1) {
      for (let rivet = 1; rivet < 26; rivet += 1) {
        const at = hull(rivet / 26 * 1.9 - 0.95, (strake + 0.07) / STRAKES, side, LAP + 0.001);
        const facing = new Matrix4().makeRotationZ(-side * Math.PI / 2 * (0.45 + strake * 0.09)).setPosition(at);
        addTurned(yard.iron, matrix.clone().multiply(facing), [[0.011, 0], [0.008, 0.005], [0, 0.006]], { around: 6 }, 5);
      }
    }
  }
  for (const rib of [-0.72, -0.48, -0.24, 0, 0.24, 0.48, 0.72]) {
    const path = Array.from({ length: 19 }, (_, step) => {
      const u = step / 9 - 1;
      return hull(rib, Math.abs(u) * 0.97, Math.sign(u) || 1, -0.02).applyMatrix4(matrix);
    });
    addTube(yard.wood, path, () => 0.024, { around: 6 }, seed + 20 + rib * 9);
  }
  // Keel and stems in one sweep; the prow carries on up into a plain curl.
  const spine = Array.from({ length: 34 }, (_, step) => hull(step / 33 * 2 - 1, 0, 1, 0).setX(0).add(new Vector3(0, -0.035, 0)));
  for (const [end, point] of spine.entries()) if (end < 3 || end > 30) point.y += 0.02;
  const [stern, prow] = [spine[0]!, spine.at(-1)!];
  const curl = Array.from({ length: 16 }, (_, step) => {
    // It coils back over the bow, tighter as it goes.
    const angle = step / 15 * 5.4;
    const radius = 0.125 * (1 - step / 15 * 0.68);
    return new Vector3(0, prow.y + 0.98 + Math.sin(angle) * radius, prow.z - 0.075 + Math.cos(angle) * radius);
  });
  const path = [new Vector3(0, stern.y + 0.95, stern.z - 0.16), new Vector3(0, stern.y + 0.5, stern.z - 0.12), ...spine, new Vector3(0, prow.y + 0.35, prow.z + 0.05), new Vector3(0, prow.y + 0.72, prow.z + 0.06), ...curl];
  addTube(yard.wood, path.map((point) => point.applyMatrix4(matrix)), (share) => share > 0.78 ? 0.056 - (share - 0.78) * 0.13 : 0.056, { around: 10, lumps: 0.004, lumpMetres: 0.1, flat: 1 }, seed + 40);

  const spot = (x: number, y: number, z: number): Triple => {
    const point = new Vector3(x, y, z).applyMatrix4(matrix);
    return [point.x, point.y, point.z];
  };
  for (const [z, half] of [[-1.35, 0.6], [-0.1, 0.77], [1.2, 0.64]] as const) timberBetween(yard.wood, spot(-half, 0.42, z), spot(half, 0.42, z), 0.24, 0.035, seed + 50, { ...BEAM, spacing: 0.05, bevel: 0.01 });
  for (const [x, turn] of [[0.18, 0.05], [-0.12, -0.04]] as const) {
    const shaft = [-1.75, -0.5, 0.8, 1.35].map((z) => new Vector3(x + turn * z, 0.475 + z * 0.012, z).applyMatrix4(matrix));
    addTube(yard.wood, shaft, () => 0.021, { around: 8 }, seed + 60);
    timberBetween(yard.wood, spot(x + turn * 1.3, 0.49, 1.3), spot(x + turn * 1.95, 0.5, 1.95), 0.13, 0.022, seed + 61, { ...BEAM, spacing: 0.05, bevel: 0.009 });
  }
}
