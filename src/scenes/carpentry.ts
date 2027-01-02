import { Matrix4, Vector3 } from 'three/webgpu';
import { float, mix, smoothstep, vec3 } from 'three/tsl';
import type { Float, Vec3 } from '../surface/nodes/types';
import { addTube, addTurned, rounded } from '../shapes/tubes';
import { calmed, cloud, drift, piece, raise, tinted, worldPosition, type Layer } from './layers';
import { Random } from '../shapes/noise';
import { addBlock, type BlockStyle, type Sculpture } from '../shapes/sculpture';
import type { Triple } from './stage';

export const HEWN: BlockStyle = { bevel: 0.03, spacing: 0.02, lumps: 0.03, lumpMetres: 0.45, chips: 0.035, chipMetres: 0.12, hideBack: true, bevelSteps: 3 };
export const BEAM: BlockStyle = { bevel: 0.03, spacing: 0.06, lumps: 0.014, lumpMetres: 0.5, chips: 0.02, chipMetres: 0.14, bevelSteps: 3 };
export const BOARD: BlockStyle = { bevel: 0.012, spacing: 0.09, lumps: 0.006, lumpMetres: 0.35, chips: 0.012, chipMetres: 0.1, bevelSteps: 2 };
export const PLAIN: BlockStyle = { bevel: 0.01, spacing: 0.6, lumps: 0, lumpMetres: 1, chips: 0, chipMetres: 1, bevelSteps: 1 };
export const JOINT = 0.014;
export const moved = (x: number, y: number, z: number): Matrix4 => new Matrix4().setPosition(x, y, z);
export const turned = (x: number, y: number, z: number, yaw: number): Matrix4 => new Matrix4().makeRotationY(yaw).setPosition(x, y, z);

/** Coursed blocks facing the matrix's +z. `open` leaves out a mouth, or trims a stone's run. */
export function hewnWall(into: Sculpture, at: Matrix4, width: number, courses: number, course: number, seed: number, spacing: (x: number) => number, open?: (x: number, y: number) => boolean): void {
  const random = new Random(seed);
  for (let row = 0; row < courses; row += 1) {
    let x = -random.between(0, 0.5);
    while (x < width) {
      let run = (random.next() < 0.32 ? random.between(0.42, 0.62) : random.between(0.75, 1.15)) * course / 0.45;
      const from = Math.max(x, 0);
      x += run;
      run = Math.min(x, width) - from;
      if (run < 0.12 || open?.(from + run / 2, (row + 0.5) * course) === true) continue;
      const matrix = at.clone().multiply(new Matrix4().makeRotationZ(random.around(0.008)).setPosition(from + run / 2, (row + 0.5) * course, random.around(0.022) - 0.2));
      // Every mason had his own hand: some faces are dressed nearly flat, others left as they broke.
      const rough = random.next();
      const jolt = (): readonly [number, number] => [random.around(0.012), random.around(0.012)];
      addBlock(into, matrix, [run - JOINT, course - JOINT, 0.4], {
        ...HEWN, spacing: spacing(from + run / 2), bevel: 0.016 + 0.024 * rough, lumps: 0.012 + 0.03 * rough, lumpMetres: random.between(0.35, 0.7), scars: 0.012 + 0.04 * rough,
        scarMetres: random.between(0.16, 0.34), chips: random.between(0.01, 0.05)
      }, seed * 53 + row * 17 + Math.round(from * 10), { corners: [jolt(), jolt(), jolt(), jolt()] });
    }
  }
}

/** Two strands that pass over and under each other along a beam's face. The matrix's x runs along it, z out of it. */
export function braid(into: Sculpture, at: Matrix4, length: number, height: number, seed: number, fine = 26): void {
  for (const strand of [0, 1]) {
    const path: Vector3[] = [];
    const steps = Math.round(length * fine);
    for (let step = 0; step <= steps; step += 1) {
      const x = step / steps * length;
      const phase = x * 1.35 / height + strand * Math.PI;
      path.push(new Vector3(x, Math.sin(phase) * height * 0.31, Math.cos(phase * 2 + strand * Math.PI) * height * 0.07).applyMatrix4(at));
    }
    addTube(into, path, () => height * 0.185, { around: 10, flat: 0.72, tone: 0.75 + strand * 0.15 }, seed + strand);
  }
}

/** A squared timber between two points, standing on its narrow side. */
export function timberBetween(into: Sculpture, from: Triple, to: Triple, thick: number, deep: number, seed: number, style = BEAM): void {
  const [a, b] = [new Vector3(...from), new Vector3(...to)];
  const along = b.clone().sub(a);
  const length = along.length();
  along.normalize();
  const side = Math.abs(along.y) > 0.98 ? new Vector3(1, 0, 0) : new Vector3(0, 1, 0).cross(along).normalize();
  const up = along.clone().cross(side);
  const matrix = new Matrix4().makeBasis(along, up, side.negate().multiplyScalar(-1)).setPosition(a.add(b).multiplyScalar(0.5));
  addBlock(into, matrix, [length, deep, thick], style, seed);
}

/** Grey stone that relief, soot and firelight colour differently from block to block. */
export function hewnStone(face: Layer): Layer {
  const [own, other] = [piece.x, piece.y];
  const third = own.mul(5.7).add(other.mul(2.9)).fract().toVar() as unknown as Float;
  let body = calmed(face, other.mul(0.8).add(0.35) as unknown as Float);
  body = tinted(body, own.mul(0.5).add(0.72) as unknown as Float);
  body = tinted(body, mix(vec3(0.76, 0.95, 1.18), vec3(0.94, 1, 1.06), third) as unknown as Vec3);
  // Coarse in one block, fine in the next, and hardly there in a third.
  const own3 = worldPosition.mul(own.mul(17).add(5)).add(third.mul(30)) as unknown as Vec3;
  const pocks = drift(1, 3, own3).add(drift(2.3, 5, own3).mul(0.5)).toVar();
  body = raise(body, pocks.mul(other.mul(other)).mul(0.011).div(own.mul(1.6).add(0.6)) as unknown as Float);
  // What stands proud is rubbed and catches light; what lies back holds soot.
  const proud = smoothstep(float(-0.55), float(0.4), piece.w.add(cloud(9, 2).mul(0.16)));
  body = tinted(body, mix(vec3(0.34, 0.33, 0.34), vec3(1.2, 1.19, 1.17), proud) as unknown as Vec3);
  const soot = smoothstep(float(-0.15), float(0.55), cloud(0.7, 11).add(worldPosition.y.sub(2.3).mul(0.28)).add(cloud(3, 13).mul(0.25)));
  body = tinted(body, mix(vec3(1), vec3(0.34, 0.32, 0.33), soot.mul(0.8)) as unknown as Vec3);
  const salts = smoothstep(float(0.2), float(0.62), cloud(1.5, 23).add(cloud(8, 25).mul(0.35))).mul(0.4);
  body = { ...body, colour: mix(body.colour, vec3(0.5, 0.49, 0.45), salts) as unknown as Vec3 };
  // Grit and hairline breaks keep the surface hard where it is calm.
  const grit = drift(120, 41).mul(0.6).add(drift(260, 43).mul(0.5)).mul(smoothstep(float(-0.15), float(0.4), cloud(2.1, 45).add(third.sub(0.5).mul(0.7))));
  body = raise(tinted(body, grit.mul(0.2).add(1) as unknown as Float), grit.mul(0.0011) as unknown as Float);
  const rust = smoothstep(float(0.18), float(0.6), cloud(1.9, 33)).mul(0.5);
  body = tinted(body, mix(vec3(1), vec3(1.06, 0.9, 0.76), rust) as unknown as Vec3);
  const arris = smoothstep(float(0.03), float(0.006), piece.z.add(cloud(9).mul(0.022))).mul(smoothstep(float(-0.05), float(0.4), cloud(2.7, 17).add(own.mul(0.4).sub(0.2))));
  body = { ...body, colour: mix(body.colour, body.colour.mul(0.8).add(vec3(0.13, 0.125, 0.118)), arris.mul(0.7)) as unknown as Vec3 };
  return tinted(body, smoothstep(float(-0.004), float(0.014), piece.z.add(drift(20, 5).mul(0.006))).mul(0.6).add(0.4) as unknown as Float);
}

/** Dark oak, each piece its own shade, rubbed pale along its arrises and grey with smoke high up. */
export function hallTimber(face: Layer): Layer {
  let grain = calmed(face, piece.y.mul(0.7).add(0.5) as unknown as Float);
  grain = tinted(grain, piece.x.mul(0.5).add(0.42).mul(cloud(1.1, 6).mul(0.45).add(0.95)) as unknown as Float);
  grain = tinted(grain, smoothstep(float(0.001), float(0.014), piece.z).mul(0.5).add(0.5) as unknown as Float);
  const arris = smoothstep(float(0.035), float(0.012), piece.z.add(drift(9, 3).mul(0.012))).mul(smoothstep(float(-0.1), float(0.3), cloud(2.1, 19)));
  grain = tinted(grain, arris.mul(0.45).add(1) as unknown as Float);
  grain = tinted(grain, mix(vec3(1), vec3(0.6, 0.57, 0.56), smoothstep(float(2.7), float(5.4), worldPosition.y.add(cloud(1.4, 9).mul(0.8)))) as unknown as Vec3);
  grain = tinted(grain, vec3(0.78, 0.94, 1.04) as unknown as Vec3);
  return { ...grain, roughness: grain.roughness.add(0.08) as unknown as Float };
}

/** A round board shield seen from its front, which faces the matrix's +z. */
export function shield(boards: Sculpture, iron: Sculpture, at: Matrix4, radius: number, seed: number): void {
  const tipped = at.clone().multiply(new Matrix4().makeRotationX(Math.PI / 2));
  addTurned(boards, tipped, rounded([[0, 0.03], [radius * 0.5, 0.024], [radius, 0], [radius, -0.018], [0, -0.012]].reverse() as Array<[number, number]>, 0.006, 2).concat(), { around: 72 }, seed);
  addTurned(iron, tipped, [[radius * 0.965, 0.012], [radius * 1.02, 0.012], [radius * 1.035, 0], [radius * 1.02, -0.024], [radius * 0.95, -0.024]].reverse() as Array<[number, number]>, { around: 72, lumps: 0.003, lumpMetres: 0.05 }, seed + 1);
  addTurned(iron, tipped, [[radius * 0.3, 0.018], [radius * 0.29, 0.034], [radius * 0.2, 0.038], [radius * 0.18, 0.06], [radius * 0.1, 0.09], [0, 0.1]], { around: 32, lumps: 0.002, lumpMetres: 0.04 }, seed + 2);
}

export function barrel(kit: { wood: Sculpture; iron: Sculpture }, at: Triple, tall: number, seed: number, lay = false): void {
  const matrix = lay ? new Matrix4().makeRotationX(Math.PI / 2).setPosition(...at) : moved(...at);
  const girth = tall * 0.36;
  const profile = Array.from({ length: 13 }, (_, step): readonly [number, number] => {
    const t = step / 12;
    return [girth * (0.8 + 0.2 * Math.sin(t * Math.PI)), t * tall];
  });
  addTurned(kit.wood, matrix, [[0, 0.04], [girth * 0.74, 0.04], [girth * 0.76, 0], ...profile, [girth * 0.74, tall], [girth * 0.73, tall - 0.04], [0, tall - 0.04]], { around: 96, staves: 15, staveDepth: 0.008, lumps: 0.006, lumpMetres: 0.2 }, seed);
  for (const t of [0.1, 0.3, 0.7, 0.9]) {
    const out = girth * (0.8 + 0.2 * Math.sin(t * Math.PI)) + 0.006;
    addTurned(kit.iron, matrix, [[out - 0.01, t * tall - 0.022], [out + 0.002, t * tall - 0.022], [out + 0.002, t * tall + 0.022], [out - 0.01, t * tall + 0.022]], { around: 48 }, seed + 1);
  }
}
