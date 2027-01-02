import { InstancedMesh, Matrix4, MeshStandardNodeMaterial, Quaternion, Vector3 } from 'three/webgpu';
import { attribute, float, mix, normalViewGeometry, normalize, positionGeometry, smoothstep, varying, vec3 } from 'three/tsl';
import type { Float, Vec3 } from '../surface/nodes/types';
import { cloud, drift, wear, worldPosition, type Layer } from './layers';
import type { Tree } from '../shapes/tree';
import type { SceneStage, Triple } from './stage';
import { leafMaterial } from './undergrowth';

const UP = new Vector3(0, 1, 0);

export interface Foliage {
  /** Leaves in the shade of the crown, on its skin, and with the sun behind them. */
  dark: Triple;
  light: Triple;
  through: Triple;
  strength?: number;
  /** Birch has white bark. */
  isBirch?: boolean;
  /** Plain bark is furrowed, and greener towards the ground. */
  isFurrowed?: boolean;
}

/** Stands one tree in many places: [x, y, z, scale, turn]. Its bark is a layer, or a plain dark brown for distant trees. */
export function plantTrees(stage: SceneStage, tree: Tree, places: ReadonlyArray<readonly [number, number, number, number, number]>, foliage: Foliage, bark: Layer | null, casts = true): void {
  const tint = varying(attribute('tint', 'vec3')) as unknown as Vec3;
  const own = places.length > 1 ? stage.lot.mul(0.618).fract() as unknown as Float : float(0.5) as unknown as Float;
  const open = smoothstep(float(0.25), float(0.95), tint.z).mul(0.75).add(tint.y.mul(0.35)).clamp(0, 1).toVar();
  const colour = mix(vec3(...foliage.dark), vec3(...foliage.light), open.mul(0.5).add(tint.x.mul(0.4)).add(own.sub(0.5).mul(0.35)).add(cloud(0.6, 9).mul(0.15)).clamp(0, 1)) as unknown as Vec3;
  const material = leafMaterial(colour, vec3(...foliage.through) as unknown as Vec3, foliage.strength ?? 1.6, open.mul(0.8).add(0.2) as unknown as Float);
  material.normalNode = normalize(normalViewGeometry) as never;
  const wooden = new MeshStandardNodeMaterial();
  if (bark !== null) wear(wooden, bark);
  else {
    const dull = vec3(0.075, 0.058, 0.043).mul(cloud(3, 5).mul(0.4).add(1));
    // Birch: chalk white, barred with dark scars, black at the foot and on the thin limbs.
    const bars = smoothstep(float(0.12), float(0.3), drift(1, 7, worldPosition.mul(vec3(3, 17, 3)) as unknown as Vec3));
    const pale = mix(vec3(0.42, 0.4, 0.36), vec3(0.05, 0.045, 0.04), bars.max(smoothstep(float(0.75), float(0.25), positionGeometry.y.add(cloud(3, 9).mul(0.4)))).max(smoothstep(float(3), float(4.6), positionGeometry.y)));
    const furrows = smoothstep(float(-0.3), float(0.35), drift(1, 11, worldPosition.mul(vec3(9, 1.5, 9)) as unknown as Vec3));
    // They run up the trunk only; on a limb that lies level they would be rings.
    const upright = smoothstep(float(1.1), float(0.45), positionGeometry.xz.length());
    const furrowed = mix(dull.mul(upright.mul(-0.5).add(1.1)), mix(vec3(0.15, 0.12, 0.09), vec3(0.075, 0.1, 0.035), smoothstep(float(1.5), float(0.1), positionGeometry.y.add(cloud(1.4, 13).mul(0.9)))), furrows.mul(upright.mul(0.65).add(0.35)));
    wooden.colorNode = foliage.isBirch === true ? pale : foliage.isFurrowed === true ? furrowed : dull;
    wooden.roughness = 0.95;
  }
  const [crowns, woods] = [new InstancedMesh(tree.leaves, material, places.length), new InstancedMesh(tree.wood, wooden, places.length)];
  for (const [index, [x, y, z, scale, turn]] of places.entries()) {
    const matrix = new Matrix4().compose(new Vector3(x, y, z), new Quaternion().setFromAxisAngle(UP, turn), new Vector3(scale, scale, scale));
    crowns.setMatrixAt(index, matrix);
    woods.setMatrixAt(index, matrix);
  }
  stage.put(crowns, casts);
  stage.put(woods, casts);
}
