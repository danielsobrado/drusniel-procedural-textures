import { Matrix4, Vector3 } from 'three/webgpu';
import { float, mix, smoothstep, vec3 } from 'three/tsl';
import { flame, type FlameColours } from './flame';
import { addTube, addTurned } from '../shapes/tubes';
import { cloud } from './layers';
import type { Sculpture } from '../shapes/sculpture';
import type { SceneStage, Triple } from './stage';

export const CANDLE: FlameColours = { core: [4.5, 3.1, 1.5], body: [3.2, 1.3, 0.28], edge: [0.9, 0.16, 0.02] };

/** A tallow candle, its wick alight. Its wax goes into `wax`. */
export function candle(stage: SceneStage, wax: Sculpture, at: Triple, tall: number, seed: number, girth = 0.022): void {
  addTurned(wax, new Matrix4().setPosition(...at), [
    [girth * 1.7, 0], [girth * 1.3, 0.008], [girth, 0.03], [girth * 0.97, tall * 0.7], [girth * 1.04, tall - 0.01], [girth * 0.8, tall], [0, tall - 0.004]
  ], { around: 14, lumps: 0.005, lumpMetres: 0.03 }, seed);
  flame(stage, [at[0], at[1] + tall - 0.002, at[2]], 0.085, CANDLE, seed);
}

export function addWax(stage: SceneStage, wax: Sculpture): void {
  stage.add(wax.geometry(), (material) => {
    material.colorNode = vec3(0.62, 0.5, 0.33);
    material.roughness = 0.5;
    material.emissiveNode = vec3(0.25, 0.1, 0.025);
  }, false);
}

/** Hammered iron, brown where it has flaked. */
export function addIron(stage: SceneStage, iron: Sculpture): void {
  stage.add(iron.geometry(), (material) => {
    const flaked = smoothstep(float(-0.2), float(0.5), cloud(13, 5));
    material.colorNode = mix(vec3(0.075, 0.07, 0.07), vec3(0.13, 0.075, 0.045), flaked);
    material.roughnessNode = flaked.mul(0.35).add(0.38);
    material.metalnessNode = flaked.mul(-0.5).add(0.85);
  });
}

/** Forged links from one point to another. */
export function chain(into: Sculpture, from: Triple, to: Triple, link: number, seed: number): void {
  const [a, b] = [new Vector3(...from), new Vector3(...to)];
  const way = b.clone().sub(a);
  const count = Math.round(way.length() / (link * 1.35));
  const down = way.clone().normalize();
  const side = new Vector3(0, 0, 1).cross(down).normalize();
  const front = down.clone().cross(side);
  for (let index = 0; index < count; index += 1) {
    const centre = a.clone().addScaledVector(way, (index + 0.5) / count);
    const flat = index % 2 === 0 ? side : front;
    const path = Array.from({ length: 13 }, (_, step) => {
      const angle = step / 12 * Math.PI * 2;
      return centre.clone().addScaledVector(down, Math.cos(angle) * link * 0.92).addScaledVector(flat, Math.sin(angle) * link * 0.5);
    });
    addTube(into, path, () => link * 0.15, { around: 6 }, seed);
  }
}
