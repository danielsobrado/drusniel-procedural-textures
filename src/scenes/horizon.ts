import {
  BufferAttribute, BufferGeometry, Color, DoubleSide, Euler, InstancedMesh, Matrix4, MeshStandardNodeMaterial, Quaternion, Vector3, type ColorRepresentation
} from 'three/webgpu';
import { attribute, float, instanceIndex, mix, normalViewGeometry, normalize, positionGeometry, smoothstep, varying, vec3 } from 'three/tsl';
import type { Float, Vec3 } from '../surface/nodes/types';
import { cloud, drift } from './layers';
import { Random, fractal, smoothstep as smooth } from './noise';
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
  /** Lets far trees differ much more in height, build and lean; left out, they are of three plain kinds. */
  isMixed?: boolean;
  /** Share of the way up from the foot at which trees begin. */
  treesFrom?: number;
}

const RADIAL = 40;

/** A conifer 1 metre tall: ragged skirts of drooping branches, narrowing to a spire. */
function conifer(seed: number, tiers: number, spikes: number, build: { girth: number; taper: number; bare: number; torn: number } = { girth: 0.21, taper: 0.8, bare: 0.14, torn: 0 }): BufferGeometry {
  const random = new Random(seed);
  const points: number[] = [];
  const indices: number[] = [];
  for (let tier = 0; tier < tiers; tier += 1) {
    const t = tier / (tiers - 1);
    const reach = build.girth * (1 - t) ** build.taper * random.between(0.72, 1.18) * (1 - build.torn * Math.max(Math.sin(tier * 2.3 + seed), 0)) + 0.004;
    const [skirt, thick] = [build.bare + t * (0.97 - build.bare), 0.03 + (1.1 / tiers) * (1 - t * 0.55)];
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

/** Far trees that grew up differently: full, spire-thin, broad and old, storm-torn, bare-legged, half dead. */
const BUILDS = [
  { tiers: 14, girth: 0.21, taper: 0.8, bare: 0.12, torn: 0.1 }, { tiers: 17, girth: 0.12, taper: 0.7, bare: 0.06, torn: 0.2 }, { tiers: 11, girth: 0.3, taper: 1.05, bare: 0.08, torn: 0.15 },
  { tiers: 13, girth: 0.2, taper: 0.55, bare: 0.2, torn: 0.7 }, { tiers: 9, girth: 0.17, taper: 0.6, bare: 0.42, torn: 0.35 }, { tiers: 12, girth: 0.085, taper: 0.5, bare: 0.18, torn: 0.8 }
] as const;

/** How one spruce differs from its neighbours. All lengths are shares of its height. */
interface Habit {
  /** Reach of the lowest boughs, and how the crown narrows: below 1 it keeps its girth, above 1 it is a spire. */
  girth: number;
  taper: number;
  /** Height of the lowest bough. */
  bare: number;
  /** Boughs, and how far they hang. */
  boughs: number;
  hang: number;
  /** How much one side outgrows the other, and how many boughs the wind has had. */
  lopsided: number;
  lost: number;
  /** Share of its boughs that carry snow, when there is any. */
  load: number;
}

const HABITS: readonly Habit[] = [
  { girth: 0.215, taper: 0.95, bare: 0.07, boughs: 1, hang: 1, lopsided: 0.12, lost: 0.03, load: 0.62 }, { girth: 0.165, taper: 0.8, bare: 0.16, boughs: 0.8, hang: 1.5, lopsided: 0.35, lost: 0.16, load: 0.45 },
  { girth: 0.27, taper: 1.2, bare: 0.04, boughs: 1.05, hang: 0.7, lopsided: 0.2, lost: 0.05, load: 0.8 }, { girth: 0.19, taper: 0.62, bare: 0.22, boughs: 0.92, hang: 1.25, lopsided: 0.5, lost: 0.17, load: 0.38 },
  { girth: 0.24, taper: 0.75, bare: 0.1, boughs: 0.95, hang: 1.2, lopsided: 0.62, lost: 0.12, load: 0.7 }, { girth: 0.145, taper: 1.05, bare: 0.05, boughs: 0.85, hang: 1.7, lopsided: 0.15, lost: 0.08, load: 0.5 }
];

/**
 * A spruce 1 metre tall for close views: whorls of drooping boughs, each carrying twigs set about with needles.
 * `laden` bends them down and lays snow along bough and twig. `fine` is how many needles it is worth drawing: 1 for a tree at hand, 0.3 for one across a meadow.
 */
function spruce(seed: number, habit: Habit, laden: boolean, fine: number): { tree: BufferGeometry; pads: BufferGeometry | null } {
  const random = new Random(seed);
  const [heaps, faces]: [number[], number[]] = [[], []];
  const [points, normals, tints, indices]: [number[], number[], number[], number[]] = [[], [], [], []];
  const [heading, side, centre, ahead, twig, across, spot, tip] = Array.from({ length: 8 }, () => new Vector3()) as [Vector3, Vector3, Vector3, Vector3, Vector3, Vector3, Vector3, Vector3];
  /** `lift` turns its shading to the sky; `fresh` is how far out it grows: 0 old wood, 1 this year's tip. */
  const point = (x: number, y: number, z: number, lift: number, fresh: number): number => {
    points.push(x, y, z);
    const out = Math.hypot(x, z) || 1;
    const length = Math.hypot(0.75, lift);
    normals.push(x / out * 0.75 / length, lift / length, z / out * 0.75 / length);
    tints.push(fresh);
    return points.length / 3 - 1;
  };
  /** A low ridge of snow along a path; `wide` and `deep` at each share of its length. */
  const heap = (path: (share: number, into: Vector3) => Vector3, sideways: Vector3, rows: number, columns: number, wide: number, deep: number, salt: number): void => {
    const first = heaps.length / 3;
    for (let row = 0; row <= rows; row += 1) {
      const s = row / rows;
      path(s, spot);
      const round = Math.sin(Math.min(s * 0.94 + 0.03, 1) * Math.PI) ** 0.45;
      for (let column = 0; column <= columns; column += 1) {
        const v = column / columns * 2 - 1;
        const lobe = 1 + 0.75 * fractal(s * rows * 0.45, salt * 1.7, v * 1.6, seed + 9, 3);
        const [w, d] = [wide * round * lobe, deep * round * lobe * Math.sqrt(Math.max(1 - v * v, 0))];
        heaps.push(spot.x + sideways.x * v * w, spot.y + d - v * v * w * 0.25, spot.z + sideways.z * v * w);
        if (row === rows || column === columns) continue;
        const a = first + row * (columns + 1) + column;
        faces.push(a, a + 1, a + columns + 2, a, a + columns + 2, a + columns + 1);
      }
    }
  };
  const boughs = Math.round((fine > 0.6 ? 420 : 290) * habit.boughs);
  const whorl = 11;
  const whorls = Array.from({ length: Math.ceil(boughs / whorl) }, () => [random.around(0.35), random.between(0.84, 1.12)] as const);
  const lean = random.between(0, 6.28);
  for (let bough = 0; bough < boughs; bough += 1) {
    const ring = Math.floor(bough / whorl);
    const t = Math.min(Math.max((ring + 0.5 + whorls[ring]![0] + random.around(0.4)) / whorls.length, 0), 1) ** 1.08;
    const angle = bough * 2.399 + random.around(0.4);
    if (random.next() < habit.lost * (1.4 - t)) continue;
    const high = habit.bare + (0.985 - habit.bare) * t;
    const reach = (habit.girth * (1 - t) ** habit.taper * (1 + habit.lopsided * Math.cos(angle - lean) * (1 - t)) + 0.006) * random.between(0.68, 1.12) * whorls[ring]![1];
    heading.set(Math.cos(angle), 0, Math.sin(angle));
    side.set(-heading.z, 0, heading.x);
    const sag = random.between(0.3, 0.55) * habit.hang * (1 - t * 0.85) * (laden ? 1.35 : 1);
    // Boughs sink under their weight and lift again at the tip.
    const spine = (u: number, into: Vector3): Vector3 => into.copy(heading).multiplyScalar(reach * u).setY(high + reach * (0.12 * u + 0.5 * t * u - sag * u * u * 1.5 + sag * u ** 4 * 0.8));
    let stem: readonly [number, number] | null = null;
    for (let joint = 0; joint <= 5; joint += 1) {
      spine(joint / 5, centre);
      const next = [point(centre.x, centre.y + 0.002, centre.z, 0.4, 0), point(centre.x, centre.y - 0.003 * (1 - t * 0.6), centre.z, 0, 0)] as const;
      if (stem !== null) indices.push(stem[0], stem[1], next[0], next[0], stem[1], next[1]);
      stem = next;
    }
    // Snow lies thickest to windward, and has slid from a bough here and there.
    const isCapped = laden && random.next() < habit.load * (1 + 0.45 * Math.cos(angle - lean + 2));
    if (isCapped) {
      const [from, to] = [random.between(0.1, 0.25), random.between(0.86, 0.98)];
      heap((s, into) => spine(from + (to - from) * s, into), side, fine > 0.6 ? 14 : 8, fine > 0.6 ? 6 : 4, reach * 0.13 + 0.003, (0.004 + reach * 0.045) * random.between(0.7, 1.3), bough);
    }
    const pairs = Math.max(3, Math.round(reach * (fine > 0.6 ? 150 : fine < 0.4 ? 46 : 66)));
    for (let pair = 0; pair <= pairs; pair += 1) {
      const u = 0.16 + 0.84 * Math.min((pair + (pair === pairs ? 0 : random.around(0.45))) / pairs, 1);
      spine(u, centre);
      spine(Math.min(u + 0.05, 1.05), ahead).sub(centre).normalize();
      const wide = reach * 0.52 * Math.sin(Math.min(u * 0.9 + 0.14, 1) * Math.PI) ** 0.7 + 0.008 * (1 - t * 0.6);
      for (const hand of pair === pairs ? [0] : [-1, 1]) {
        const long = hand === 0 ? 0.02 * (1 - t * 0.6) : wide * (fine > 0.6 ? 0.45 + 0.75 * random.next() ** 2 : random.between(0.7, 1.25));
        const droop = random.between(0.15, 0.7) * habit.hang;
        twig.copy(ahead).multiplyScalar(hand === 0 ? 1 : random.between(0.55, 1.45)).addScaledVector(side, hand).normalize();
        across.set(-twig.z, 0, twig.x).normalize();
        const [ox, oy, oz] = [centre.x, centre.y, centre.z];
        const along = (s: number, into: Vector3): Vector3 => into.set(ox + twig.x * long * s, oy + (twig.y - droop * 0.6 * s) * long * s, oz + twig.z * long * s);
        const needles = Math.max(3, Math.round(long * (fine > 0.6 ? 270 : fine < 0.4 ? 62 : 105)));
        const [needle, thick] = fine > 0.6 ? [0.0078, 0.0013] : fine < 0.4 ? [0.0145, 0.0042] : [0.0115, 0.0033];
        const fresh = 0.25 + 0.4 * u;
        // The twig itself, from the bough to its last needle.
        const [stalk, end] = [[-1, 1].map((edge) => point(ox + ahead.x * edge * 0.0008, oy, oz + ahead.z * edge * 0.0008, 0.3, fresh * 0.4)), along(0.95, tip)];
        const middle = along(0.5, spot);
        const bend = [-1, 1].map((edge) => point(middle.x + ahead.x * edge * 0.0007, middle.y, middle.z + ahead.z * edge * 0.0007, 0.3, fresh * 0.4));
        indices.push(stalk[0]!, stalk[1]!, bend[0]!, bend[0]!, stalk[1]!, bend[1]!, bend[0]!, bend[1]!, point(end.x, end.y, end.z, 0.3, fresh * 0.5));
        for (let index = 0; index <= needles; index += 1) {
          const s = index / needles;
          along(s, spot);
          // One row either side, and a third that stands up or hangs beneath and gives the twig its body.
          for (const row of index === needles ? [0] : [-1, 1, 2]) {
            const [out, up] = row === 2 ? [random.around(0.35), index % 3 === 0 ? 0.75 : -0.7] : [row, random.between(-0.15, 0.4)];
            const size = needle * random.between(0.75, 1.2) * (1 - s * 0.35);
            tip.copy(twig).multiplyScalar(row === 0 ? 1 : 0.75).addScaledVector(across, out).setY(tip.y + up).normalize().multiplyScalar(size).add(spot);
            const [bx, bz] = row === 2 || row === 0 ? [across.x * thick, across.z * thick] : [twig.x * thick, twig.z * thick];
            const tone = Math.min(fresh + s * 0.35, 1);
            indices.push(point(spot.x - bx, spot.y, spot.z - bz, 0.7 + up, tone * 0.6), point(spot.x + bx, spot.y, spot.z + bz, 0.7 + up, tone * 0.6), point(tip.x, tip.y, tip.z, 0.9 + up, tone));
          }
        }
        if (isCapped && hand !== 0 && long > 0.01 && random.next() < (fine > 0.6 ? 0.75 : 0.6)) {
          const [far, lift] = [random.between(0.35, 0.72), needle * 0.2];
          heap((s, into) => along(0.05 + far * s, into).setY(into.y + lift), across, fine > 0.6 ? 6 : 4, fine > 0.6 ? 4 : 2, needle * random.between(0.55, 1.05), needle * random.between(0.35, 0.8), bough * 40 + pair * 2 + hand);
        }
      }
    }
  }
  // Old wood and shade fill the middle.
  const heart = points.length / 3;
  for (let ring = 0; ring <= 9; ring += 1) {
    const t = ring / 9;
    for (let turn = 0; turn < 14; turn += 1) {
      const angle = turn / 14 * Math.PI * 2;
      const out = habit.girth * (1 - t) ** habit.taper * (ring % 2 === 0 ? 0.075 : 0.045) + 0.002;
      point(Math.cos(angle) * out, habit.bare + (0.96 - habit.bare) * t, Math.sin(angle) * out, 0, 0);
      if (ring === 9) continue;
      const [a, b] = [heart + ring * 14 + turn, heart + ring * 14 + (turn + 1) % 14];
      indices.push(a, a + 14, b, b, a + 14, b + 14);
    }
  }
  const trunk = points.length / 3;
  for (const [y, radius] of [[-0.05, 0.017], [0.99, 0.0015]] as const) for (let turn = 0; turn < 8; turn += 1) point(Math.cos(turn * Math.PI / 4) * radius, y, Math.sin(turn * Math.PI / 4) * radius, 0, -1);
  for (let turn = 0; turn < 8; turn += 1) {
    const next = (turn + 1) % 8;
    indices.push(trunk + turn, trunk + turn + 8, trunk + next, trunk + next, trunk + turn + 8, trunk + next + 8);
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(points), 3));
  geometry.setAttribute('normal', new BufferAttribute(new Float32Array(normals), 3));
  geometry.setAttribute('fresh', new BufferAttribute(new Float32Array(tints), 1));
  geometry.setIndex(indices);
  if (!laden) return { tree: geometry, pads: null };
  const pads = new BufferGeometry();
  pads.setAttribute('position', new BufferAttribute(new Float32Array(heaps), 3));
  pads.setIndex(faces);
  pads.computeVertexNormals();
  return { tree: geometry, pads };
}

/** How deep in the shade of `trees` a place lies, for ground beyond the reach of the sun's shadow map. Each tree is [x, y, z, height]. */
export function shadeOf(trees: ReadonlyArray<readonly [number, number, number, number]>, sun: readonly [number, number, number], girth = 0.19): (x: number, z: number) => number {
  const flat = Math.hypot(sun[0], sun[2]);
  const [ax, az] = [-sun[0] / flat, -sun[2] / flat];
  return (x, z) => {
    let deepest = 0;
    for (const [tx, , tz, tall] of trees) {
      const [along, aside] = [(x - tx) * ax + (z - tz) * az, Math.abs((z - tz) * ax - (x - tx) * az)];
      const [long, wide] = [Math.min(tall * flat / sun[1], tall * 3), tall * girth];
      if (along < -wide || along > long || aside > wide * 1.3) continue;
      const half = along < 0 ? Math.sqrt(Math.max(wide * wide - along * along, 0)) : wide * (1 - along / long) + 0.05;
      const ragged = fractal(x * 1.3, 0, z * 1.3, 33, 2) * 0.5;
      deepest = Math.max(deepest, smooth(half * 1.25, half * 0.65, aside + ragged * half) * smooth(long, long * 0.5, along));
    }
    return deepest;
  };
}

/** Plants conifers at `places`: [x, y, z, height]. `isNear` ones have separate boughs and twigs; `through` is what sun behind them shows; `fine` as for a spruce. */
export function plantConifers(
  stage: SceneStage, places: ReadonlyArray<readonly [number, number, number, number]>, leaf: ColorRepresentation, seed: number, casts = false, snow = 0, isNear = false, through?: ColorRepresentation, fine = 0.5, isMixed = false
): void {
  const random = new Random(seed);
  const count = isNear ? Math.min(HABITS.length, places.length) : isMixed ? BUILDS.length : 3;
  const kinds = Array.from({ length: count }, (_, kind) => places.filter((_place, index) => index % count === kind));
  for (const [kind, sites] of kinds.entries()) {
    if (sites.length === 0) continue;
    const height = positionGeometry.y as unknown as Float;
    // Sun behind a spruce shines through its fringe only.
    const fringe = smoothstep(float(0.5), float(1.15), positionGeometry.xz.length().div(height.oneMinus().max(0).mul(0.22).add(0.012)));
    const material = through === undefined ? new MeshStandardNodeMaterial() : leafMaterial(vec3(0) as unknown as Vec3, linear(through).mul(fringe) as unknown as Vec3, 0.55);
    const tone = float(instanceIndex).mul(0.618).fract() as unknown as Float;
    const middle = positionGeometry.xz.length() as unknown as Float;
    let colour = linear(leaf).mul(tone.mul(0.6).add(0.65)).mul(smoothstep(float(0), float(isNear ? 0.1 : 0.15), middle).mul(isNear ? 0.5 : 0.75).add(isNear ? 0.6 : 0.35)).mul(height.mul(0.5).add(0.7)) as unknown as Vec3;
    const fresh = (isNear ? varying(attribute('fresh', 'float')) : float(1)) as unknown as Float;
    // This year's growth is paler and yellower than the old.
    if (isNear) colour = colour.mul(mix(vec3(0.6, 0.62, 0.66), vec3(1.5, 1.4, 1.05), fresh.max(0))) as unknown as Vec3;
    if (snow > 0) colour = mix(colour, vec3(0.78, 0.82, 0.88), smoothstep(float(0.05), float(0.6), drift(2.3).add(drift(9, 4).mul(0.5)).add(middle.mul(1.4))).mul(snow).mul(isNear ? 0.22 : 1)) as unknown as Vec3;
    if (isNear) colour = mix(vec3(0.13, 0.1, 0.075).mul(drift(9, 7).mul(0.6).add(1)), colour, smoothstep(float(-0.6), float(-0.1), fresh)) as unknown as Vec3;
    material.colorNode = colour;
    material.roughness = 0.95;
    material.side = DoubleSide;
    if (isNear) material.normalNode = normalize(normalViewGeometry) as never;
    const { tree, pads } = isNear ? spruce(seed + kind, HABITS[(kind + seed) % HABITS.length]!, snow > 0, fine) : { tree: isMixed ? conifer(seed + kind, BUILDS[kind]!.tiers, 24, BUILDS[kind]) : conifer(seed + kind, 14, 26), pads: null };
    const mesh = new InstancedMesh(tree, material, sites.length);
    const white = new MeshStandardNodeMaterial({ side: DoubleSide, roughness: 0.85 });
    white.colorNode = vec3(0.72, 0.76, 0.82).mul(drift(3, 8).mul(0.05).add(1));
    const load = pads === null ? null : new InstancedMesh(pads, white, sites.length);
    for (const [index, [x, y, z, tall]] of sites.entries()) {
      const turn = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), random.between(0, 6.28));
      const girth = tall * (isNear ? random.between(0.82, 1.32) : random.between(0.8, 1.4));
      const lean = new Quaternion().setFromEuler(new Euler(random.around(0.045), 0, random.around(0.045)));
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

/** A range of hills standing on the horizon all the way round, with a ragged line of conifers along it. `from` and `to` bound the part the opening view sees. */
export function raiseHills(stage: SceneStage, range: Range): void {
  const { near, far, foot, rise, hills, from, to, seed } = range;
  const { x: cx, z: cz } = stage.camera.position;
  const [start, end] = [from * Math.PI / 180, to * Math.PI / 180];
  const round = Math.PI * 2;
  const shape = (angle: number, share: number): number => {
    const turn = angle / round / hills;
    const crest = 0.55 + 0.75 * fractal(turn, share * 0.7, 0, seed, 5, 0.48);
    return foot + rise * crest * Math.sin(Math.min(share, 1) * Math.PI / 2) + rise * 0.05 * fractal(turn * 9, share * 5, 0, seed + 3, 3);
  };
  /** Past `from` the hills run on behind the viewer, and over their last stretch grow into those at `to`. */
  const height = (angle: number, share: number): number => {
    const joined = smooth(end + round - 0.7, end + round, angle);
    return joined === 0 ? shape(angle, share) : shape(angle, share) * (1 - joined) + shape(angle - round, share) * joined;
  };
  const place = (angle: number, share: number): readonly [number, number, number] => {
    const away = near + (far - near) * share;
    return [cx - Math.sin(angle) * away, height(angle, share), cz - Math.cos(angle) * away];
  };
  const clad = (material: MeshStandardNodeMaterial): void => {
    material.colorNode = mix(linear(range.low), linear(range.high), smoothstep(float(-0.35), float(0.4), cloud(2.4 / near, 9).add(cloud(16 / near, 3).mul(0.35))));
    material.roughness = 1;
    material.side = DoubleSide;
  };
  const raise = (first: number, last: number, count: number, salt: number): void => {
    const columns = Math.ceil(Math.abs(last - first) * 180 / Math.PI * 4);
    const points = new Float32Array((columns + 1) * (RADIAL + 1) * 3);
    const indices: number[] = [];
    for (let row = 0; row <= RADIAL; row += 1) {
      for (let column = 0; column <= columns; column += 1) {
        points.set(place(first + (last - first) * column / columns, row / RADIAL), (row * (columns + 1) + column) * 3);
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
    stage.add(geometry, clad, false);

    const random = new Random(seed + 11 + salt);
    const trees: Array<readonly [number, number, number, number]> = [];
    for (let index = 0; index < count * 4 && trees.length < count; index += 1) {
      const angle = first + (last - first) * random.next();
      const { treesFrom = 0.25 } = range;
      const share = treesFrom + (1 - treesFrom) * random.next() ** 0.6;
      if (fractal(angle * 9, share * 2.4, 5, seed + 21, 3) + random.around(range.isMixed === true ? 0.1 : 0.18) < 0.02) continue;
      const tall = range.treeMetres * (range.isMixed === true ? 0.22 + 1.35 * random.next() ** 1.5 + 0.5 * fractal(angle * 14, share * 4, 2, seed + 23, 2) : random.between(0.55, 1.25));
      if (tall < 0.8) continue;
      const [x, y, z] = place(angle, share);
      trees.push([x, y - tall * 0.04, z, tall]);
    }
    plantConifers(stage, trees, range.leaf, seed + 40 + salt, false, range.snow ?? 0, false, undefined, 0.5, range.isMixed);
  };
  raise(start, end, range.trees, 0);
  // Behind, in parts, so that those out of sight cost nothing.
  const [parts, rest] = [3, end + round - start];
  for (let part = 0; part < parts; part += 1) raise(start + rest * (part + 1) / parts, start + rest * part / parts, Math.round(range.trees * 0.75 * rest / parts / (start - end)), 100 + part);
}
