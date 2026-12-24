import {
  BufferAttribute, BufferGeometry, Color, DoubleSide, Euler, InstancedMesh, Matrix4, MeshStandardNodeMaterial, Quaternion, Vector3, type ColorRepresentation
} from 'three/webgpu';
import { float, instanceIndex, mix, normalViewGeometry, normalize, positionGeometry, smoothstep, vec3 } from 'three/tsl';
import type { Float, Vec3 } from '../surface/nodes/types';
import { cloud, drift } from './layers';
import { Random, fractal } from './noise';
import type { SceneStage } from './stage';
import { leafMaterial } from './undergrowth';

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
  /** Share of the way up from the foot at which trees begin. */
  treesFrom?: number;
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

/**
 * A spruce 1 metre tall for close views: tiers of drooping boughs, each a flat comb of needled twigs.
 * `laden` bends them down and lays a pad of snow along each.
 */
function spruce(seed: number, laden = false): { tree: BufferGeometry; pads: BufferGeometry | null } {
  const random = new Random(seed);
  const [heaps, faces]: [number[], number[]] = [[], []];
  const [points, normals, indices]: [number[], number[], number[]] = [[], [], []];
  const [heading, side, centre, ahead, at] = [new Vector3(), new Vector3(), new Vector3(), new Vector3(), new Vector3()];
  const point = (x: number, y: number, z: number, lift: number): number => {
    points.push(x, y, z);
    const out = Math.hypot(x, z) || 1;
    const length = Math.hypot(0.75, lift);
    normals.push(x / out * 0.75 / length, lift / length, z / out * 0.75 / length);
    return points.length / 3 - 1;
  };
  // Boughs stand in loose tiers with dark gaps between them; tiers differ in reach, and some boughs are missing.
  const each = laden ? 11 : 13;
  const boughs = each * (laden ? 27 : 25);
  const tiers = Array.from({ length: Math.ceil(boughs / each) }, () => [random.around(0.35), random.between(0.88, 1.1)] as const);
  for (let bough = 0; bough < boughs; bough += 1) {
    const tier = Math.floor(bough / each);
    const t = Math.min(Math.max((tier + 0.5 + tiers[tier]![0] + random.around(0.42)) / tiers.length, 0), 1) ** 1.12;
    if (random.next() < 0.025) continue;
    const high = 0.09 + 0.89 * t;
    const reach = (0.22 * (1 - t) ** 0.95 + 0.004) * random.between(0.7, 1.12) * tiers[tier]![1];
    const angle = bough * 2.399 + random.around(0.4);
    heading.set(Math.cos(angle), 0, Math.sin(angle));
    side.set(-heading.z, 0, heading.x);
    const sag = random.between(0.3, 0.55) * (1 - t * 0.8) * (laden ? 1.5 : 1);
    // Boughs sink under their weight and lift again at the tip.
    const spine = (u: number, into: Vector3): Vector3 => into.copy(heading).multiplyScalar(reach * u).setY(high + reach * (0.12 * u - sag * u * u * 1.5 + sag * u ** 4 * 0.8));
    // The bare stem that carries the twigs.
    let stem: readonly [number, number] | null = null;
    for (let joint = 0; joint <= 5; joint += 1) {
      spine(joint / 5, centre);
      const next = [point(centre.x, centre.y + 0.003, centre.z, 0.4), point(centre.x, centre.y - 0.004 * (1 - t * 0.6), centre.z, 0)] as const;
      if (stem !== null) indices.push(stem[0], stem[1], next[0], next[0], stem[1], next[1]);
      stem = next;
    }
    if (laden && random.next() < 0.88) {
      // Snow lies thickest past the middle of the bough and hangs over its edges in lobes.
      const [long, across] = [12, 10];
      const first = heaps.length / 3;
      const [from, to] = [random.between(0.12, 0.3), random.between(0.88, 1.03)];
      const deep = (0.005 + reach * 0.05) * random.between(0.7, 1.3);
      for (let row = 0; row <= long; row += 1) {
        const s = row / long;
        spine(from + (to - from) * s, centre);
        const round = Math.sin(Math.min(s * 0.93 + 0.035, 1) * Math.PI) ** 0.5;
        for (let column = 0; column <= across; column += 1) {
          const v = column / across * 2 - 1;
          const lobe = 1 + 0.6 * fractal(s * 4.3, bough * 1.7, v * 1.9, seed + 9, 3);
          const wide = (reach * 0.33 + 0.004) * round * lobe;
          const edge = Math.sqrt(Math.max(1 - v * v, 0));
          heaps.push(centre.x + side.x * v * wide, centre.y + 0.002 + deep * edge * round * lobe - Math.abs(v) ** 3 * wide * 0.3, centre.z + side.z * v * wide);
          if (row === long || column === across) continue;
          const a = first + row * (across + 1) + column;
          faces.push(a, a + 1, a + across + 2, a, a + across + 2, a + across + 1);
        }
      }
    }
    const pairs = Math.max(4, Math.round(reach * (laden ? 160 : 58)));
    const thick = (laden ? 0.0042 : 0.0085) * (1 - t * 0.55);
    for (let pair = 0; pair <= pairs; pair += 1) {
      const u = 0.2 + 0.8 * pair / pairs;
      spine(u, centre);
      spine(u + 0.05, ahead).sub(centre).normalize();
      const wide = reach * 0.42 * Math.sin(Math.min(u * 0.95 + 0.12, 1) * Math.PI) ** 0.7 + 0.008 * (1 - t * 0.75);
      for (const hand of pair === pairs ? [0] : [-1, 1]) {
        const twig = hand === 0 ? 0.026 * (1 - t * 0.7) : wide * random.between(0.75, 1.25) * (laden ? 0.8 : 1);
        const droop = random.between(0.2, 0.75);
        at.copy(ahead).multiplyScalar(hand === 0 ? 1 : 0.75).addScaledVector(side, hand).normalize();
        const [cx, cy, cz] = [ahead.x * thick, ahead.y * thick, ahead.z * thick];
        const root = point(centre.x, centre.y, centre.z, 0.5);
        const [mx, my, mz] = [centre.x + at.x * twig * 0.45, centre.y + at.y * twig * 0.45 - droop * twig * 0.16, centre.z + at.z * twig * 0.45];
        const left = point(mx + cx, my + cy, mz + cz, 1.1);
        const right = point(mx - cx, my - cy - 0.004, mz - cz, 0.3);
        const tip = point(centre.x + at.x * twig, centre.y + at.y * twig - droop * twig * 0.55, centre.z + at.z * twig, 0.6);
        // Needles hanging under the twig give the bough its thickness.
        const hem = point(mx, my - Math.min((laden ? 0.013 : 0.024) * (1 - t * 0.6), twig * 0.55) * random.between(0.6, 1.2), mz, -0.25);
        indices.push(root, left, tip, root, tip, right, root, hem, tip);
      }
    }
  }
  // Old wood and shade fill the middle.
  const heart = points.length / 3;
  for (let ring = 0; ring <= 9; ring += 1) {
    const t = ring / 9;
    for (let turn = 0; turn < 14; turn += 1) {
      const angle = turn / 14 * Math.PI * 2;
      const out = 0.22 * (1 - t) ** 0.95 * (ring % 2 === 0 ? 0.5 : 0.36) * 0.6 + 0.002;
      point(Math.cos(angle) * out, 0.085 + 0.88 * t, Math.sin(angle) * out, 0);
      if (ring === 9) continue;
      const [a, b] = [heart + ring * 14 + turn, heart + ring * 14 + (turn + 1) % 14];
      indices.push(a, a + 14, b, b, a + 14, b + 14);
    }
  }
  const trunk = points.length / 3;
  for (const [y, radius] of [[-0.05, 0.02], [0.98, 0.002]] as const) for (let turn = 0; turn < 8; turn += 1) point(Math.cos(turn * Math.PI / 4) * radius, y, Math.sin(turn * Math.PI / 4) * radius, 0);
  for (let turn = 0; turn < 8; turn += 1) {
    const next = (turn + 1) % 8;
    indices.push(trunk + turn, trunk + turn + 8, trunk + next, trunk + next, trunk + turn + 8, trunk + next + 8);
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(points), 3));
  geometry.setAttribute('normal', new BufferAttribute(new Float32Array(normals), 3));
  geometry.setIndex(indices);
  if (!laden) return { tree: geometry, pads: null };
  const pads = new BufferGeometry();
  pads.setAttribute('position', new BufferAttribute(new Float32Array(heaps), 3));
  pads.setIndex(faces);
  pads.computeVertexNormals();
  return { tree: geometry, pads };
}

/** Plants conifers at `places`: [x, y, z, height]. `isNear` ones have separate boughs and twigs; `through` is what sun behind them shows. */
export function plantConifers(
  stage: SceneStage, places: ReadonlyArray<readonly [number, number, number, number]>, leaf: ColorRepresentation, seed: number, casts = false, snow = 0, isNear = false, through?: ColorRepresentation
): void {
  const random = new Random(seed);
  const kinds = [0, 1, 2].map((kind) => places.filter((_, index) => index % 3 === kind));
  for (const [kind, sites] of kinds.entries()) {
    if (sites.length === 0) continue;
    const height = positionGeometry.y as unknown as Float;
    // Sun behind a spruce shines through its fringe only.
    const fringe = smoothstep(float(0.5), float(1.15), positionGeometry.xz.length().div(height.oneMinus().max(0).mul(0.22).add(0.012)));
    const material = through === undefined ? new MeshStandardNodeMaterial() : leafMaterial(vec3(0) as unknown as Vec3, linear(through).mul(fringe) as unknown as Vec3, 0.55);
    const tone = float(instanceIndex).mul(0.618).fract() as unknown as Float;
    const middle = positionGeometry.xz.length() as unknown as Float;
    let colour = linear(leaf).mul(tone.mul(0.6).add(0.65)).mul(smoothstep(float(0), float(0.15), middle).mul(0.75).add(0.35)).mul(height.mul(0.5).add(0.7)) as unknown as Vec3;
    if (snow > 0) colour = mix(colour, vec3(0.78, 0.82, 0.88), smoothstep(float(0.05), float(0.6), drift(2.3).add(drift(9, 4).mul(0.5)).add(middle.mul(1.4))).mul(snow).mul(isNear ? 0.45 : 1)) as unknown as Vec3;
    material.colorNode = colour;
    material.roughness = 0.95;
    material.side = DoubleSide;
    if (isNear) material.normalNode = normalize(normalViewGeometry) as never;
    const { tree, pads } = isNear ? spruce(seed + kind, snow > 0) : { tree: conifer(seed + kind, 14, 26), pads: null };
    const mesh = new InstancedMesh(tree, material, sites.length);
    const white = new MeshStandardNodeMaterial({ side: DoubleSide, roughness: 0.85 });
    white.colorNode = vec3(0.86, 0.89, 0.94).mul(drift(3, 8).mul(0.05).add(1));
    const load = pads === null ? null : new InstancedMesh(pads, white, sites.length);
    for (const [index, [x, y, z, tall]] of sites.entries()) {
      const turn = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), random.between(0, 6.28));
      const girth = tall * random.between(0.8, 1.4);
      const lean = new Quaternion().setFromEuler(new Euler(random.around(0.03), 0, random.around(0.03)));
      const matrix = new Matrix4().compose(new Vector3(x, y, z), lean.multiply(turn), new Vector3(girth, tall, girth));
      mesh.setMatrixAt(index, matrix);
      load?.setMatrixAt(index, matrix);
    }
    if (load !== null) {
      load.castShadow = casts;
      load.receiveShadow = true;
      load.frustumCulled = false;
      stage.scene.add(load);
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
    const { treesFrom = 0.25 } = range;
    const share = treesFrom + (1 - treesFrom) * random.next() ** 0.6;
    if (fractal(angle * 9, share * 2.4, 5, seed + 21, 3) + random.around(0.18) < 0.02) continue;
    const tall = range.treeMetres * random.between(0.55, 1.25);
    const [x, y, z] = place(angle, share);
    trees.push([x, y - tall * 0.04, z, tall]);
  }
  plantConifers(stage, trees, range.leaf, seed + 40, false, range.snow ?? 0);
}
