import { Matrix4, Vector3 } from 'three/webgpu';
import { float, mix, smoothstep, vec3 } from 'three/tsl';
import { carved, cloud, piece } from './layers';
import { Random } from './noise';
import { Sculpture, addBlock, type BlockStyle } from './shapes';
import type { SceneStage } from './stage';

const HEWN: BlockStyle = {
  bevel: 0.035, spacing: 0.013, lumps: 0.055, lumpMetres: 0.3, chips: 0.035, chipMetres: 0.12, hideBack: true, bevelSteps: 4
};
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
      addBlock(into, matrix, [run - JOINT, COURSE - JOINT, 0.4], HEWN, seed * 53 + course * 17 + Math.round(x * 10));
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

/** Great rough blocks beside a hearth, a braided rail above them and a stair below. */
export async function hall(stage: SceneStage): Promise<void> {
  const [stone, timber] = [await stage.bake('norse-hewn', 2048), await stage.bake('norse-timber', 2048)];
  stage.view({ position: [0, 1.7, 0], yaw: 0, pitch: 4.5, fov: 65 });

  const turn = -0.26;
  const side = new Matrix4().makeRotationY(turn).setPosition(1.72, -0.23, -4.85);
  const masonry = new Sculpture();
  hewnWall(masonry, side, 3.6, 10, 5);
  const back = new Matrix4().setPosition(-9.5, -0.23, -6.6);
  hewnWall(masonry, back, 11.5, 12, 9);
  const face = carved(stone, 1.5);
  const tone = piece.x.sub(0.5).mul(0.4).add(1);
  face.colour = face.colour.mul(tone).mul(smoothstep(float(-0.45), float(0.4), cloud(3.2)).mul(1.2).add(0.3)).mul(mix(vec3(1.05, 0.98, 0.94), vec3(0.96, 0.99, 1.04), piece.y)) as typeof face.colour;
  const arris = smoothstep(float(0.05), float(0.008), piece.z.add(cloud(7).mul(0.03)));
  face.colour = mix(face.colour, face.colour.mul(0.72).add(vec3(0.16, 0.14, 0.125)), arris.mul(smoothstep(float(-0.2), float(0.35), cloud(3, 17))).mul(0.6)) as typeof face.colour;
  stage.add(masonry.geometry(), face);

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
  for (let index = 0; index < 32; index += 1) {
    addBlock(wood, new Matrix4().setPosition(-9.5 + index * 0.44, -0.12, -3), [0.43, 0.08, 8], { ...BOARD, spacing: 0.2 }, 400 + index);
  }
  for (let step = 0; step < 6; step += 1) {
    const matrix = side.clone().multiply(new Matrix4().makeTranslation(0.42 + step * 0.21, 1.2 - step * 0.1, 0.5));
    addBlock(wood, matrix, [0.24, 0.1, 0.8], { ...BOARD, spacing: 0.03 }, 500 + step);
  }
  const grain = carved(timber, 1.3);
  grain.colour = grain.colour.mul(piece.x.mul(0.35).add(0.35)).mul(smoothstep(float(0.001), float(0.02), piece.z).mul(0.3).add(0.75));
  stage.add(wood.geometry(), grain);

  stage.sky('#2a2624', '#4d3d36', '#1a1715', 0.4);
  stage.lamp('#ffc4a8', 15, [1.15, 2.35, -3.35]);
  stage.lamp('#ffc098', 11, [-1.4, 2.6, -4.6]);
  stage.lamp('#ffb49c', 4, [3.4, 3.4, -2.6], false);
  stage.haze('#3a2a24', 0.02, 0.1, 3);
  stage.compose({ exposure: 1.3, shadows: [0.78, 0.98, 1], highlights: [1, 0.98, 1.02], lift: [0.004, 0.016, 0.02], contrast: 1.18, saturation: 0.95, bloom: 0.2, occlusionMetres: 0.25 });
}
