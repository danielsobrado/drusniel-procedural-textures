import { Mesh, MeshBasicNodeMaterial, PlaneGeometry } from 'three/webgpu';
import { float, smoothstep, uv, vec3 } from 'three/tsl';
import type { Vec2, Vec3 } from '../surface/nodes/types';
import { cloud } from './layers';
import type { SceneStage, Triple } from './stage';

/** A bank of thin mist that hangs in the air, drawn out along the wind and torn at its edges. */
export function wisp(stage: SceneStage, at: Triple, wide: number, high: number, colour: Triple, amount: number, seed: number): void {
  const material = new MeshBasicNodeMaterial({ transparent: true, depthWrite: false, fog: false });
  const spot = uv() as unknown as Vec2;
  const [x, y] = [spot.x.sub(0.5).mul(2), spot.y.sub(0.42).mul(2)];
  const drift = stage.clock.mul(0.02);
  const torn = cloud(1, seed, vec3(x.mul(wide * 0.13).add(drift), y.mul(high * 0.42), seed) as unknown as Vec3);
  const fine = cloud(1, seed + 5, vec3(x.mul(wide * 0.42).add(drift.mul(2)), y.mul(high * 1.1), seed + 2) as unknown as Vec3);
  const body = float(1).sub(x.mul(x)).sub(y.mul(y).mul(1.5)).add(torn.mul(0.95)).add(fine.mul(0.35));
  material.colorNode = vec3(...colour).mul(torn.mul(0.25).add(1));
  material.opacityNode = smoothstep(float(0.15), float(1.25), body).mul(smoothstep(float(1), float(0.6), x.abs())).mul(smoothstep(float(0), float(0.25), spot.y)).mul(smoothstep(float(1), float(0.7), spot.y)).mul(amount);
  const mesh = new Mesh(new PlaneGeometry(wide, high), material);
  mesh.position.set(...at);
  mesh.renderOrder = 800;
  stage.face(mesh);
}
