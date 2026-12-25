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

/** A column of smoke that leans on the wind: lit from beneath by what feeds it, and torn wide and thin at the top. */
export function smoke(stage: SceneStage, at: Triple, high: number, wide: number, lean: number, lit: Triple, dark: Triple, amount: number, seed: number): void {
  const material = new MeshBasicNodeMaterial({ transparent: true, depthWrite: false, fog: false });
  const spot = uv() as unknown as Vec2;
  const rise = spot.y;
  const aside = spot.x.sub(0.5).mul(2).add(0.55).sub(rise.pow(1.35).mul(1.1)).mul(lean < 0 ? -1 : 1);
  const drift = stage.clock.mul(0.035);
  const curl = cloud(1, seed, vec3(aside.mul(wide * 0.1), rise.mul(high * 0.11).sub(drift), seed) as unknown as Vec3);
  const fine = cloud(1, seed + 7, vec3(aside.mul(wide * 0.3), rise.mul(high * 0.3).sub(drift.mul(1.7)), seed + 3) as unknown as Vec3);
  const girth = rise.pow(0.8).mul(0.38).add(0.07);
  const body = float(1).sub(aside.add(curl.mul(rise).mul(0.55)).abs().div(girth)).add(curl.mul(0.5)).add(fine.mul(0.35));
  // Billows turned downwards catch the glow; it dies away as they climb.
  const under = smoothstep(float(0.35), float(-0.35), curl.add(fine.mul(0.8))).mul(smoothstep(float(0.6), float(0), rise));
  material.colorNode = vec3(...dark).mul(curl.mul(0.5).add(1)).add(vec3(...lit).mul(under.mul(0.75).add(smoothstep(float(0.22), float(0), rise).mul(0.6))));
  material.opacityNode = smoothstep(float(0.02), float(0.75), body).mul(smoothstep(float(1), float(0.55), rise)).mul(smoothstep(float(0), float(0.06), rise)).mul(smoothstep(float(1), float(0.85), spot.x.sub(0.5).mul(2).abs())).mul(amount);
  // Its foot, not its middle, stands on the place it rises from.
  const mesh = new Mesh(new PlaneGeometry(wide, high).translate(wide * 0.275, 0, 0), material);
  if (lean < 0) mesh.scale.x = -1;
  material.side = 2;
  mesh.position.set(at[0], at[1] + high / 2, at[2]);
  mesh.renderOrder = 700;
  stage.face(mesh);
}
