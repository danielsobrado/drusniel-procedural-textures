import { CylinderGeometry, Matrix4, Vector3 } from 'three/webgpu';
import { float, mix, smoothstep, vec3 } from 'three/tsl';
import type { Float, Vec3 } from '../surface/nodes/types';
import { FIRE, cresset, flame } from './flame';
import { calmed, carved, cloud, drift, piece, raise, tinted, worldPosition, wrapped, type Layer } from './layers';
import { Random } from './noise';
import { Sculpture, addBlock, type BlockStyle } from './shapes';
import type { SceneStage, Triple } from './stage';

const HEWN: BlockStyle = { bevel: 0.03, spacing: 0.013, lumps: 0.03, lumpMetres: 0.45, chips: 0.035, chipMetres: 0.12, hideBack: true, bevelSteps: 4 };
const BOARD: BlockStyle = { bevel: 0.018, spacing: 0.05, lumps: 0.006, lumpMetres: 0.35, chips: 0.012, chipMetres: 0.1 };
const COURSE = 0.5;
const JOINT = 0.014;

function hewnWall(into: Sculpture, at: Matrix4, width: number, courses: number, seed: number): void {
  const random = new Random(seed);
  for (let course = 0; course < courses; course += 1) {
    let x = -random.between(0.2, 0.9);
    while (x < width) {
      const run = random.next() < 0.32 ? random.between(0.5, 0.7) : random.between(1.05, 1.35);
      const matrix = at.clone().multiply(new Matrix4().makeRotationZ(random.around(0.008)).setPosition(x + run / 2, (course + 0.5) * COURSE, random.around(0.02) - 0.2));
      // Every mason had his own hand: some faces are dressed nearly flat, others left as they broke.
      const rough = random.next();
      const jolt = (): readonly [number, number] => [random.around(0.012), random.around(0.012)];
      addBlock(into, matrix, [run - JOINT, COURSE - JOINT, 0.4], {
        ...HEWN, bevel: 0.016 + 0.024 * rough, lumps: 0.012 + 0.03 * rough, lumpMetres: random.between(0.35, 0.7), scars: 0.012 + 0.04 * rough, scarMetres: random.between(0.16, 0.34),
        chips: random.between(0.01, 0.05)
      }, seed * 53 + course * 17 + Math.round(x * 10), { corners: [jolt(), jolt(), jolt(), jolt()] });
      x += run;
    }
  }
}

/** A rail carved with two strands that pass over and under each other. */
function braidedRail(into: Sculpture, at: Matrix4, length: number, height: number, seed: number): void {
  addBlock(into, at.clone().multiply(new Matrix4().makeTranslation(length / 2, 0, 0)), [length, height, 0.1], { ...BOARD, spacing: 0.04 }, seed);
  const steps = Math.round(length * 48);
  const around = 14;
  for (const strand of [0, 1]) {
    const firstVertex = into.vertexCount;
    const firstIndex = into.indexCount;
    for (let step = 0; step <= steps; step += 1) {
      const x = step / steps * length;
      const phase = x * 3.4 + strand * Math.PI;
      const centre = new Vector3(x, Math.sin(phase) * height * 0.27, 0.058 + Math.cos(phase * 2 + strand * Math.PI) * 0.014);
      const heading = new Vector3(1, Math.cos(phase) * height * 0.27 * 3.4, 0).normalize();
      const across = new Vector3(-heading.y, heading.x, 0);
      for (let side = 0; side <= around; side += 1) {
        const angle = side / around * Math.PI * 2;
        const point = centre.clone().addScaledVector(across, Math.cos(angle) * height * 0.17);
        point.z += Math.sin(angle) * 0.03;
        into.vertex(point.applyMatrix4(at), [x + strand * 3, side / around * height * 0.9], heading.clone().transformDirection(at), across.clone().transformDirection(at),
          [0.62 + strand * 0.2, 0.5, 0.004 + Math.max(Math.sin(angle), 0) * 0.03, 0]);
      }
    }
    for (let step = 0; step < steps; step += 1) {
      for (let side = 0; side < around; side += 1) {
        const a = firstVertex + step * (around + 1) + side;
        const b = a + around + 1;
        into.quad(a, a + 1, b + 1, b);
      }
    }
    into.smooth(firstVertex, firstIndex);
  }
}

/** Grey stone that relief, soot and firelight colour differently from block to block. */
function hewnStone(face: Layer): Layer {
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

/** Great rough blocks beside a hearth, a braided rail above them and a stair below. */
export async function hall(stage: SceneStage): Promise<void> {
  const [stone, timber, loam] = [await stage.bake('norse-hewn', 2048), await stage.bake('norse-timber', 2048), await stage.bake('norse-loam', 512)];
  stage.view({ position: [0, 1.7, 0], yaw: 0, pitch: 4.5, fov: 65 });

  const turn = -0.26;
  const side = new Matrix4().makeRotationY(turn).setPosition(1.72, -0.23, -4.85);
  const masonry = new Sculpture();
  hewnWall(masonry, side, 3.6, 10, 5);
  const back = new Matrix4().setPosition(-9.5, -0.23, -6.6);
  hewnWall(masonry, back, 11.5, 12, 9);
  const face = hewnStone(carved(stone, 2));
  stage.add(masonry.geometry(), face);

  // Mortar and packing behind the faces.
  const backing = new Sculpture();
  const plain: BlockStyle = { bevel: 0.01, spacing: 0.4, lumps: 0, lumpMetres: 1, chips: 0, chipMetres: 1, bevelSteps: 1 };
  addBlock(backing, side.clone().multiply(new Matrix4().makeTranslation(1.8, 2.5, -0.25)), [3.6, 5.2, 0.4], plain, 3);
  addBlock(backing, back.clone().multiply(new Matrix4().makeTranslation(5.7, 3, -0.25)), [11.5, 6.2, 0.4], plain, 4);
  stage.add(backing.geometry(), raise(tinted(wrapped(loam, 1), mix(vec3(0.5, 0.68, 0.95), vec3(1.05, 1.45, 2.1), cloud(2, 8).add(0.5)) as unknown as Vec3), cloud(11, 4).mul(0.012) as unknown as Float));

  const wood = new Sculpture();
  const rail = side.clone().multiply(new Matrix4().makeTranslation(-0.05, 2.47, 0.08));
  braidedRail(wood, rail, 3.7, 0.24, 61);
  braidedRail(wood, new Matrix4().setPosition(-9.5, 2.4, -6.5), 11, 0.2, 62);
  for (const [x, z, thick] of [[1.98, -4.62, 0.16], [-1.6, -5.4, 0.26], [0.9, -5.6, 0.24]] as const) {
    addBlock(wood, new Matrix4().setPosition(x, 2.2, z), [thick, 5.4, thick], { ...BOARD, spacing: 0.06, bevel: 0.035, lumps: 0.015 }, Math.round(x * 100) + 900);
  }
  for (let index = 0; index < 36; index += 1) {
    const matrix = new Matrix4().makeRotationX(0.5).setPosition(-10 + index * 0.44, 4.6, -4.4);
    addBlock(wood, matrix, [0.42, 0.06, 6], { ...BOARD, spacing: 0.3 }, 300 + index);
  }
  addBlock(wood, new Matrix4().makeRotationX(0.5).setPosition(-2, 4.72, -4.4), [18, 0.05, 7], { ...BOARD, spacing: 1 }, 299);
  for (let index = 0; index < 32; index += 1) {
    addBlock(wood, new Matrix4().setPosition(-9.5 + index * 0.44, -0.12, -3), [0.43, 0.08, 8], { ...BOARD, spacing: 0.2 }, 400 + index);
  }
  for (let step = 0; step < 6; step += 1) {
    const matrix = side.clone().multiply(new Matrix4().makeTranslation(0.42 + step * 0.21, 1.2 - step * 0.1, 0.5));
    addBlock(wood, matrix, [0.24, 0.1, 0.8], { ...BOARD, spacing: 0.03 }, 500 + step);
  }
  let grain = calmed(carved(timber, 1.2), piece.y.mul(0.7).add(0.4) as unknown as Float);
  grain = tinted(grain, piece.x.mul(0.45).add(0.4).mul(cloud(1.1, 6).mul(0.5).add(0.95)) as unknown as Float);
  grain = tinted(grain, smoothstep(float(0.001), float(0.014), piece.z).mul(0.4).add(0.6) as unknown as Float);
  // Smoke has dulled what is high up.
  grain = tinted(grain, mix(vec3(1), vec3(0.4, 0.37, 0.36), smoothstep(float(2.4), float(4.6), worldPosition.y.add(cloud(1.4, 9).mul(0.8)))) as unknown as Vec3);
  grain = tinted(grain, vec3(0.72, 0.95, 1.12) as unknown as Vec3);
  grain = { ...grain, roughness: grain.roughness.add(0.14) as unknown as Float };
  stage.add(wood.geometry(), grain);

  hangingFire(stage, [1.12, 2.2, -3.4], 0.17, 3);
  hangingFire(stage, [-1.15, 2.55, -4.3], 0.2, 8);
  hangingFire(stage, [-4.3, 2.5, -5.2], 0.2, 13);
  stage.sky('#2c2b2e', '#453c39', '#1f1b1a', 0.62);
  stage.lamp('#ffcdb0', 16, [1.12, 2.45, -3.4]);
  stage.lamp('#ffc09a', 11, [-1.15, 2.85, -4.3]);
  stage.lamp('#ffba90', 9, [-4.3, 2.8, -5.0]);
  stage.lamp('#ffb49c', 3.5, [3.4, 3.0, -2.4], false);
  stage.haze('#4a352b', 0.03, 0.05, 2.5);
  stage.compose({
    exposure: 1.2, shadows: [0.9, 1, 1.05], highlights: [1.02, 0.99, 0.97], lift: [0.012, 0.016, 0.022], contrast: 1.08, saturation: 0.95, bloom: 0.24, bloomThreshold: 1.1,
    occlusionMetres: 0.25, occlusion: 0.9
  });
}

/** A basket of fire on a chain. */
function hangingFire(stage: SceneStage, at: Triple, radius: number, seed: number): void {
  cresset(stage, at, radius);
  flame(stage, [at[0], at[1] - 0.04, at[2]], radius * 3, FIRE, seed);
  flame(stage, [at[0] + radius * 0.4, at[1] - 0.04, at[2] + 0.02], radius * 2, FIRE, seed + 2);
  for (const lean of [-1, 1]) {
    const chain = new CylinderGeometry(0.008, 0.008, 2.6, 5).rotateZ(lean * 0.065).translate(at[0] + lean * radius * 0.5, at[1] + 1.3, at[2]);
    stage.add(chain, (material) => {
      material.color.set('#1a1716');
      material.roughness = 0.6;
    }, false);
  }
}
