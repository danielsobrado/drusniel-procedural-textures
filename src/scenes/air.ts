import { InstancedMesh, Matrix4, Mesh, MeshBasicNodeMaterial, PlaneGeometry, Vector3 } from 'three/webgpu';
import { float, instanceIndex, smoothstep, uv, vec3 } from 'three/tsl';
import type { Float, Vec2, Vec3 } from '../surface/nodes/types';
import { cloud, drift } from './layers';
import { Random } from './noise';
import type { SceneStage, Triple } from './stage';

/** A thin sheet of blown snow or mist standing across the view, thickest along its foot. */
export function veil(stage: SceneStage, centre: Triple, width: number, height: number, colour: Triple, amount: number, seed: number): void {
  const material = new MeshBasicNodeMaterial({ transparent: true, depthWrite: false, fog: false });
  const at = uv() as unknown as Vec2;
  const streaks = cloud(1, seed, vec3(at.x.mul(width * 0.22).add(at.y.mul(height * 0.35)), at.y.mul(height * 1.1), seed * 1.7) as unknown as Vec3);
  const ends = smoothstep(float(0), float(0.2), at.x).mul(smoothstep(float(1), float(0.8), at.x));
  const body = smoothstep(float(0), float(0.16), at.y).mul(smoothstep(float(1), float(0.12), at.y));
  material.colorNode = vec3(...colour);
  material.opacityNode = smoothstep(float(-0.25), float(0.6), streaks).mul(ends).mul(body).mul(amount);
  const mesh = new Mesh(new PlaneGeometry(width, height), material);
  mesh.position.set(...centre);
  mesh.rotation.y = Math.atan2(stage.camera.position.x - centre[0], stage.camera.position.z - centre[2]);
  mesh.frustumCulled = false;
  stage.scene.add(mesh);
}

/** Hearth smoke climbing from a roof and leaning away with the wind; `lean` is how far it has gone by its top. */
export function plume(stage: SceneStage, foot: Triple, height: number, lean: number, colour: Triple, amount: number, seed: number): void {
  const material = new MeshBasicNodeMaterial({ transparent: true, depthWrite: false, fog: false });
  const at = uv() as unknown as Vec2;
  const wide = Math.abs(lean) + height * 0.9;
  const middle = at.y.pow(1.5).mul(lean / wide).add(cloud(1, seed, vec3(at.y.mul(3.2), seed, 0) as unknown as Vec3).mul(at.y).mul(0.1));
  const spread = at.y.pow(0.8).mul(0.17).add(0.012);
  const aside = at.x.sub(0.5).sub(middle).div(spread);
  const curls = cloud(1, seed + 3, vec3(at.x.mul(wide * 1.5), at.y.mul(height * 1.1), seed) as unknown as Vec3).add(cloud(3, seed + 9, vec3(at.x.mul(wide), at.y.mul(height * 0.7), seed) as unknown as Vec3).mul(0.4));
  const body = smoothstep(float(1), float(0), aside.abs().add(curls.mul(0.75)));
  material.colorNode = vec3(...colour).mul(curls.mul(0.3).add(1));
  material.opacityNode = body.mul(smoothstep(float(0), float(0.05), at.y)).mul(smoothstep(float(1), float(0.25), at.y)).mul(amount);
  const mesh = new Mesh(new PlaneGeometry(wide, height), material);
  mesh.position.set(foot[0], foot[1] + height / 2, foot[2]);
  mesh.rotation.y = Math.atan2(stage.camera.position.x - foot[0], stage.camera.position.z - foot[2]);
  mesh.frustumCulled = false;
  stage.scene.add(mesh);
}

/** Specks adrift in the air between `near` and `far` metres of the camera. */
export function flakes(stage: SceneStage, count: number, near: number, far: number, size: number, colour: Triple, seed: number): void {
  const random = new Random(seed);
  const material = new MeshBasicNodeMaterial({ transparent: true, depthWrite: false, fog: false });
  const spot = (uv() as unknown as Vec2).sub(0.5).length();
  const own = float(instanceIndex).mul(0.618).fract() as unknown as Float;
  material.colorNode = vec3(...colour);
  material.opacityNode = smoothstep(float(0.5), float(0.12), spot).mul(own.mul(0.55).add(0.15));
  const mesh = new InstancedMesh(new PlaneGeometry(1, 1), material, count);
  const [sight, side, up] = [new Vector3(), new Vector3(), new Vector3()];
  stage.camera.matrixWorld.extractBasis(side, up, sight);
  for (let index = 0; index < count; index += 1) {
    const away = near + (far - near) * random.next() ** 0.7;
    const at = stage.camera.position.clone().addScaledVector(sight, -away)
      .addScaledVector(side, random.around(1.15) * away).addScaledVector(up, random.around(0.65) * away);
    const scale = size * random.between(0.4, 1.5);
    mesh.setMatrixAt(index, new Matrix4().makeBasis(side.clone().multiplyScalar(scale * 1.25), up.clone().multiplyScalar(scale), sight.clone()).setPosition(at));
  }
  mesh.frustumCulled = false;
  stage.scene.add(mesh);
}

/** Moss as soft hummocks: its height in metres where `amount` lets it grow. */
export function hummocks(perMetre: number, seed: number, amount: Float): Float {
  const mound = cloud(perMetre, seed).mul(0.6).add(0.5).clamp(0, 1);
  const pile = drift(perMetre * 9, seed + 3).mul(0.1).add(drift(perMetre * 22, seed + 5).mul(0.07));
  return mound.add(pile).mul(amount) as unknown as Float;
}
