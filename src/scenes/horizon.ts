import {
  BufferAttribute, BufferGeometry, Color, DoubleSide, InstancedMesh, Matrix4, MeshStandardNodeMaterial, Quaternion, Vector3, type ColorRepresentation
} from 'three/webgpu';
import { float, instanceIndex, mix, positionGeometry, smoothstep, vec3 } from 'three/tsl';
import type { Float, Vec3 } from '../surface/nodes/types';
import { cloud, drift } from './layers';
import { Random, fractal } from './noise';
import type { SceneStage } from './stage';

function linear(colour: ColorRepresentation): Vec3 {
  const { r, g, b } = new Color(colour);
  return vec3(r, g, b) as unknown as Vec3;
}

export interface Range {
  /** Metres from the camera to the range's near foot and to its crest. */
  near: number;
  far: number;
  /** Height of the foot, and how far crests rise above it. */
  foot: number;
  rise: number;
  /** Width of one hill as a share of a turn round the horizon. */
  hills: number;
  /** Directions covered, in degrees left of -z. */
  from: number;
  to: number;
  low: ColorRepresentation;
  high: ColorRepresentation;
  trees: number;
  treeMetres: number;
  leaf: ColorRepresentation;
  seed: number;
  /** How white the trees are. */
  snow?: number;
}

const RADIAL = 40;

/** A conifer 1 metre tall: ragged skirts of drooping branches, narrowing to a spire. */
function conifer(seed: number, tiers: number, spikes: number): BufferGeometry {
  const random = new Random(seed);
  const points: number[] = [];
  const indices: number[] = [];
  for (let tier = 0; tier < tiers; tier += 1) {
    const t = tier / (tiers - 1);
    const reach = 0.21 * (1 - t) ** 0.8 * random.between(0.72, 1.18) + 0.004;
    const [skirt, thick] = [0.14 + t * 0.83, 0.03 + (1.1 / tiers) * (1 - t * 0.55)];
    const centre = points.length / 3;
    points.push(random.around(0.006), Math.min(skirt + thick, 1), random.around(0.006));
    const turn = random.between(0, 6);
    for (let spike = 0; spike < spikes; spike += 1) {
      const angle = turn + (spike + random.around(0.4)) / spikes * Math.PI * 2;
      // Long boughs with gaps between them, and a frayed hem.
      const bough = 0.72 + 0.28 * Math.sin(angle * 5 + tier * 1.9);
      const out = reach * bough * (spike % 2 === 0 ? random.between(0.8, 1.25) : random.between(0.45, 0.75));
      points.push(Math.cos(angle) * out, skirt - out * random.between(0.12, 0.5), Math.sin(angle) * out);
      indices.push(centre, centre + 1 + (spike + 1) % spikes, centre + 1 + spike);
    }
  }
  const trunk = points.length / 3;
  for (const y of [-0.05, 0.5]) for (let side = 0; side < 5; side += 1) points.push(Math.cos(side * 1.257) * 0.014, y, Math.sin(side * 1.257) * 0.014);
  for (let side = 0; side < 5; side += 1) {
    const next = (side + 1) % 5;
    indices.push(trunk + side, trunk + side + 5, trunk + next, trunk + next, trunk + side + 5, trunk + next + 5);
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(points), 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

/** Plants conifers at `places`: [x, y, z, height]. */
export function plantConifers(
  stage: SceneStage, places: ReadonlyArray<readonly [number, number, number, number]>, leaf: ColorRepresentation, seed: number, casts = false, snow = 0, isNear = false
): void {
  const random = new Random(seed);
  const kinds = [0, 1, 2].map((kind) => places.filter((_, index) => index % 3 === kind));
  for (const [kind, sites] of kinds.entries()) {
    if (sites.length === 0) continue;
    const material = new MeshStandardNodeMaterial();
    const height = positionGeometry.y as unknown as Float;
    const tone = float(instanceIndex).mul(0.618).fract() as unknown as Float;
    const middle = positionGeometry.xz.length() as unknown as Float;
    let colour = linear(leaf).mul(tone.mul(0.6).add(0.65)).mul(smoothstep(float(0), float(0.15), middle).mul(0.75).add(0.35)).mul(height.mul(0.5).add(0.7)) as unknown as Vec3;
    if (snow > 0) colour = mix(colour, vec3(0.78, 0.82, 0.88), smoothstep(float(-0.15), float(0.35), drift(2.3).add(drift(9, 4).mul(0.5)).add(middle.mul(1.4))).mul(snow)) as unknown as Vec3;
    material.colorNode = colour;
    material.roughness = 0.95;
    material.side = DoubleSide;
    const mesh = new InstancedMesh(isNear ? conifer(seed + kind, 34, 64) : conifer(seed + kind, 14, 26), material, sites.length);
    for (const [index, [x, y, z, tall]] of sites.entries()) {
      const turn = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), random.between(0, 6.28));
      const girth = tall * random.between(0.85, 1.35);
      mesh.setMatrixAt(index, new Matrix4().compose(new Vector3(x, y, z), turn, new Vector3(girth, tall, girth)));
    }
    mesh.castShadow = casts;
    mesh.receiveShadow = true;
    mesh.frustumCulled = false;
    stage.scene.add(mesh);
  }
}

/** A range of hills standing on the horizon, with a ragged line of conifers along it. */
export function raiseHills(stage: SceneStage, range: Range): void {
  const { near, far, foot, rise, hills, from, to, seed } = range;
  const { x: cx, z: cz } = stage.camera.position;
  const height = (angle: number, share: number): number => {
    const turn = angle / (Math.PI * 2) / hills;
    const crest = 0.55 + 0.75 * fractal(turn, share * 0.7, 0, seed, 5, 0.48);
    return foot + rise * crest * Math.sin(Math.min(share, 1) * Math.PI / 2) + rise * 0.05 * fractal(turn * 9, share * 5, 0, seed + 3, 3);
  };
  const place = (angle: number, share: number): readonly [number, number, number] => {
    const away = near + (far - near) * share;
    return [cx - Math.sin(angle) * away, height(angle, share), cz - Math.cos(angle) * away];
  };
  const [start, end] = [from * Math.PI / 180, to * Math.PI / 180];
  const columns = Math.ceil(Math.abs(to - from) * 4);
  const points = new Float32Array((columns + 1) * (RADIAL + 1) * 3);
  const indices: number[] = [];
  for (let row = 0; row <= RADIAL; row += 1) {
    for (let column = 0; column <= columns; column += 1) {
      points.set(place(start + (end - start) * column / columns, row / RADIAL), (row * (columns + 1) + column) * 3);
      if (row === RADIAL || column === columns) continue;
      const a = row * (columns + 1) + column;
      const d = a + columns + 1;
      indices.push(a, a + 1, d + 1, a, d + 1, d);
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(points, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  stage.add(geometry, (material) => {
    material.colorNode = mix(linear(range.low), linear(range.high), smoothstep(float(-0.35), float(0.4), cloud(2.4 / near, 9).add(cloud(16 / near, 3).mul(0.35))));
    material.roughness = 1;
    material.side = DoubleSide;
  }, false);

  const random = new Random(seed + 11);
  const trees: Array<readonly [number, number, number, number]> = [];
  for (let index = 0; index < range.trees * 4 && trees.length < range.trees; index += 1) {
    const angle = start + (end - start) * random.next();
    const share = 0.25 + 0.75 * random.next() ** 0.6;
    if (fractal(angle * 9, share * 2.4, 5, seed + 21, 3) + random.around(0.18) < 0.02) continue;
    const tall = range.treeMetres * random.between(0.55, 1.25);
    const [x, y, z] = place(angle, share);
    trees.push([x, y - tall * 0.04, z, tall]);
  }
  plantConifers(stage, trees, range.leaf, seed + 40, false, range.snow ?? 0);
}
