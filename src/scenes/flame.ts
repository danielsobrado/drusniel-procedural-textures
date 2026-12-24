import { AdditiveBlending, CylinderGeometry, Mesh, MeshBasicNodeMaterial, PlaneGeometry, TorusGeometry, type BufferGeometry } from 'three/webgpu';
import { float, mix, smoothstep, uv, vec3 } from 'three/tsl';
import type { Float, Vec2, Vec3 } from '../surface/nodes/types';
import { cloud, drift } from './layers';
import type { SceneStage, Triple } from './stage';

export interface FlameColours { core: Triple; body: Triple; edge: Triple }
export const FIRE: FlameColours = { core: [9, 5.2, 1.9], body: [4.2, 1.35, 0.22], edge: [1.4, 0.18, 0.02] };
export const COLD_FIRE: FlameColours = { core: [3, 7, 9], body: [0.35, 2.4, 4.6], edge: [0.04, 0.5, 1.5] };

/** A tongue of fire facing the camera, its foot at `at`. */
export function flame(stage: SceneStage, at: Triple, height: number, colours: FlameColours, seed: number): void {
  const material = new MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: AdditiveBlending, fog: false });
  const spot = uv() as unknown as Vec2;
  const t = spot.y;
  const churn = vec3(spot.x.mul(2.2), t.mul(1.7).add(seed), seed * 3.1) as unknown as Vec3;
  const aside = spot.x.sub(0.5).mul(2).add(drift(1.6, seed, churn).mul(t).mul(0.75));
  const tongue = cloud(2.2, seed + 5, vec3(spot.x.mul(3.4), t.mul(1.5), seed) as unknown as Vec3).mul(0.4);
  // Widest a third of the way up, licking to a point.
  const girth = smoothstep(float(-0.12), float(0.24), t).mul(float(1).sub(t).max(0).pow(0.8)).mul(0.72);
  const depth = girth.add(tongue.mul(t.mul(1.1).add(0.12))).sub(aside.abs()).toVar() as unknown as Float;
  const heat = smoothstep(float(0), float(0.42), depth.mul(float(1.25).sub(t)));
  const colour = mix(vec3(...colours.edge), vec3(...colours.body), smoothstep(float(0.02), float(0.35), heat));
  material.colorNode = mix(colour, vec3(...colours.core), smoothstep(float(0.35), float(0.95), heat)).mul(smoothstep(float(0), float(0.12), depth));
  const mesh = new Mesh(new PlaneGeometry(height * 0.8, height), material);
  mesh.position.set(at[0], at[1] + height * 0.45, at[2]);
  mesh.rotation.y = Math.atan2(stage.camera.position.x - at[0], stage.camera.position.z - at[2]);
  mesh.frustumCulled = false;
  stage.scene.add(mesh);
}

/** An iron basket of coals: hoops, bars and a dish, `radius` across its rim. */
export function cresset(stage: SceneStage, at: Triple, radius: number): void {
  const iron = (geometry: BufferGeometry, x: number, y: number, z: number, lay: number): void => {
    geometry.rotateX(lay).translate(at[0] + x, at[1] + y, at[2] + z);
    stage.add(geometry, (material) => {
      material.colorNode = mix(vec3(0.02, 0.019, 0.02), vec3(0.09, 0.055, 0.035), smoothstep(float(-0.2), float(0.5), cloud(18)));
      material.roughness = 0.6;
      material.metalness = 0.5;
    }, false);
  };
  iron(new TorusGeometry(radius, radius * 0.07, 8, 28), 0, 0, 0, Math.PI / 2);
  iron(new TorusGeometry(radius * 0.72, radius * 0.06, 8, 28), 0, -radius * 0.62, 0, Math.PI / 2);
  iron(new CylinderGeometry(radius * 0.7, radius * 0.4, radius * 0.2, 16), 0, -radius * 0.66, 0, 0);
  for (let bar = 0; bar < 8; bar += 1) {
    const angle = bar / 8 * Math.PI * 2;
    iron(new CylinderGeometry(radius * 0.05, radius * 0.05, radius * 0.72, 6), Math.cos(angle) * radius * 0.88, -radius * 0.3, Math.sin(angle) * radius * 0.88, 0);
  }
}
