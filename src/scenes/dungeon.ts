import { Matrix4 } from 'three/webgpu';
import { float, mix, smoothstep, vec3 } from 'three/tsl';
import { carved, cloud, mixLayers, piece, type Layer } from './layers';
import { Random } from './noise';
import { Sculpture, addBlock, layAshlar, terrain, type BlockStyle } from './shapes';
import type { SceneStage } from './stage';

const STYLE: BlockStyle = {
  bevel: 0.03, spacing: 0.014, lumps: 0.007, lumpMetres: 0.22, chips: 0.024, chipMetres: 0.07, hideBack: true, bevelSteps: 4
};
const JOINT = 0.02;

/** Builds a wall of ashlar whose face looks along the matrix's +z, its lower left corner at the origin. */
function wall(into: Sculpture, at: Matrix4, width: number, height: number, course: number, length: number, seed: number, splits: number, trim: boolean, depth = 0.3): void {
  const random = new Random(seed);
  for (const [index, stone] of layAshlar(width, height, course, length, seed, splits).entries()) {
    let { x, width: run } = stone;
    if (trim) {
      run = Math.min(x + run, width) - Math.max(x, 0);
      x = Math.max(x, 0);
      if (run < 0.07) continue;
    }
    const stands = random.around(0.014);
    const matrix = at.clone().multiply(new Matrix4().makeRotationZ(random.around(0.004)).setPosition(x + run / 2, stone.y + stone.height / 2, stands - depth / 2));
    addBlock(into, matrix, [run - JOINT, stone.height - JOINT, depth], STYLE, seed * 31 + index);
  }
}

export function dressedStone(face: Layer): Layer {
  const tone = piece.x.sub(0.5).mul(0.6).add(0.62);
  const blotch = cloud(2.6).mul(0.35).add(1);
  const body: Layer = {
    ...face,
    colour: face.colour.mul(tone).mul(blotch).mul(mix(vec3(0.94, 0.98, 1.05), vec3(1.05, 1, 0.93), piece.y)) as Layer['colour'],
    roughness: face.roughness.add(blotch.sub(1).mul(0.25))
  };
  // Arrises rubbed pale and smooth, in broken strokes rather than a drawn outline.
  const ragged = piece.z.add(cloud(9).mul(0.014)).add(face.height.sub(0.5).mul(0.03));
  const rubbed = smoothstep(float(0.034), float(0.012), ragged).mul(smoothstep(float(-0.35), float(0.25), cloud(3.3, 21)));
  return mixLayers(body, { ...body, colour: body.colour.mul(0.7).add(vec3(0.42, 0.45, 0.47)), roughness: float(0.34) as Layer['roughness'] }, rubbed);
}

/** A crypt wall and buttress in cold brazier light, with torchlight catching the far arrises. */
export async function dungeon(stage: SceneStage): Promise<void> {
  const [stone, loam] = [await stage.bake('norse-ashlar', 2048), await stage.bake('norse-loam', 1024)];
  stage.view({ position: [0, 1.25, 0], yaw: 0, pitch: 9.6, fov: 65 });

  const masonry = new Sculpture();
  const place = (x: number, y: number, z: number, turn = 0): Matrix4 => new Matrix4().makeRotationY(turn).setPosition(x, y, z);
  wall(masonry, place(-6.4, -1.05, -4.35), 3.8, 6.4, 0.37, 0.62, 14, 0.5, false);
  // The buttress's stones run right through, so its arris is one solid corner.
  wall(masonry, place(-2.92, -1.05, -3.75), 1.24, 6.4, 0.4, 0.85, 26, 0.4, true, 1.6);
  wall(masonry, place(-1.7, -1.05, -5.3), 3.6, 6.4, 0.42, 0.9, 41, 0.3, false);
  wall(masonry, place(1.75, -1.05, -5.3, -Math.PI / 2), 5.5, 6.4, 0.42, 0.8, 53, 0.35, false);
  const face = dressedStone(carved(stone, 1.25));
  stage.add(masonry.geometry(), face);
  stage.add(terrain({ x: [-7, 3], z: [-6, 1] }, 10, 8, () => -1), (material) => { material.color.set('#0a0c0f'); });
  // The mortar and the dark behind it.
  const backing = new Sculpture();
  const flat: BlockStyle = { bevel: 0.01, spacing: 1, lumps: 0, lumpMetres: 1, chips: 0, chipMetres: 1, bevelSteps: 1 };
  for (const [x, z, w, d] of [[-4.5, -4.62, 4, 0.4], [-2.3, -4.6, 1.16, 1.6], [0, -5.55, 4, 0.4], [2.05, -2.6, 0.4, 5.6]] as const) {
    addBlock(backing, place(x, 2.5, z), [w, 5.6, d], flat, 3);
  }
  const mortar = carved(loam, 1);
  mortar.colour = mortar.colour.mul(0.5);
  stage.add(backing.geometry(), mortar);

  stage.sky('#2a6c98', '#1c4258', '#0a1216', 0.5);
  stage.lamp('#8fd0ee', 22, [-2.2, 3.5, -2.85]);
  stage.lamp('#8fd0ea', 9, [-5.2, 3.2, -2.4], false);
  stage.lamp('#8cc8dc', 5, [-4.6, 0.6, -2.2], false);
  stage.lamp('#ffb48c', 9, [-0.35, 0.9, -2.9]);
  stage.haze('#123c52', 0.02, 0, 2);
  stage.compose({ exposure: 0.95, shadows: [0.62, 1, 1.02], highlights: [0.98, 1, 1.03], lift: [0, 0.014, 0.026], contrast: 1.14, saturation: 1.05, bloom: 0.3, bloomThreshold: 0.7, occlusionMetres: 0.18, occlusion: 0.95 });
}
