import {
  BufferAttribute, BufferGeometry, InstancedMesh, Matrix4, MeshStandardNodeMaterial, Quaternion, Vector3
} from 'three/webgpu';
import { attribute, float, mix, normalViewGeometry, normalize, positionGeometry, smoothstep, varying, vec3 } from 'three/tsl';
import type { Float, Vec3 } from '../surface/nodes/types';
import type { Plain } from './detail';
import { addTube } from './forms';
import { cloud, drift, wear, worldPosition, type Layer } from './layers';
import { Random, fractal } from './noise';
import { Sculpture } from './shapes';
import type { SceneStage, Triple } from './stage';
import { leafMaterial } from './undergrowth';

const UP = new Vector3(0, 1, 0);

export interface TreeForm {
  /** Height of the bare trunk and its girth above the roots, in metres. */
  trunk: number;
  girth: number;
  /** Which way the trunk leans, in metres by its top. */
  lean: readonly [number, number];
  /** Great limbs, boughs on each, twigs on each of those, and their lengths. */
  limbs: number;
  boughs: number;
  twigs: number;
  limbMetres: number;
  boughMetres: number;
  twigMetres: number;
  /** Share of the trunk, from its top, that bears limbs; the lower ones reach further. */
  crown?: number;
  /** How crooked the wood grows. */
  gnarl: number;
  /** Leaves in one spray, how far a spray reaches, and the length of a leaf. */
  leaves: number;
  spray: number;
  leafMetres: number;
  /** Sides of the trunk; finer wood has fewer. */
  around: number;
  roots: number;
  /** Leaf also fills the crown along its boughs, in flatter layers of uneven size, so that it closes to one mass with no bare arm in it. */
  isMassed?: boolean;
  /** A second stem that parts from the trunk at this share of its height, heading `towards` (radians), and grows this long. */
  fork?: { at: number; towards: number; metres: number };
  /** Which way (radians) the crown reaches further, and by what share; it is as much shorter on the other side. */
  lopsided?: readonly [number, number];
}

export interface Tree {
  wood: BufferGeometry;
  leaves: BufferGeometry;
}

/** Grows a broadleaf tree at the origin: a crooked trunk, spreading limbs, and sprays of separate leaves on the twigs. */
export function growTree(form: TreeForm, seed: number): Tree {
  const random = new Random(seed);
  const wood = new Sculpture();
  const sprays: Array<{ at: Vector3; reach: number; heading: Vector3; full?: number }> = [];
  const strewing = new Random(seed + 501);
  let piece = 0;

  /** Walks out one branch; each step turns a little, climbs towards the light, no steeper than `steepest`, and sags with its own length. */
  const walk = (from: Vector3, heading: Vector3, length: number, steps: number, crook: number, climb: number, steepest = 9): Vector3[] => {
    const path = [from.clone()];
    const way = heading.clone();
    for (let step = 1; step <= steps; step += 1) {
      way.x += random.around(crook);
      way.y += random.around(crook * 0.7) + climb;
      way.z += random.around(crook);
      way.normalize();
      if (way.y > steepest) way.setY(steepest).normalize();
      path.push(path.at(-1)!.clone().addScaledVector(way, length / steps));
    }
    return path;
  };
  const headingAt = (path: readonly Vector3[], index: number): Vector3 => path[Math.min(index + 1, path.length - 1)]!.clone().sub(path[Math.max(index - 1, 0)]!).normalize();
  const branch = (path: readonly Vector3[], thick: number, thin: number, around: number, flutes: number): void => {
    addTube(wood, path, (share) => thin + (thick - thin) * (1 - share) ** 0.85, { around, lumps: thick * 0.16, lumpMetres: 0.18 + thick * 0.5, flutes, fluteCount: 4, twist: 0.5, tone: 0.5 }, seed + 31 + piece);
    piece += 1;
  };
  /** A new heading that forks off `along`, turned `spin` about it and opened by `open`. */
  const fork = (along: Vector3, spin: number, open: number): Vector3 => {
    const side = new Vector3().crossVectors(along, Math.abs(along.y) > 0.9 ? new Vector3(1, 0, 0) : UP).normalize();
    side.applyAxisAngle(along, spin);
    return along.clone().multiplyScalar(Math.cos(open)).addScaledVector(side, Math.sin(open)).normalize();
  };

  const bole: Vector3[] = [];
  const rings = Math.max(8, Math.round(form.trunk * 9));
  for (let ring = 0; ring <= rings; ring += 1) {
    const t = ring / rings;
    bole.push(new Vector3(
      form.lean[0] * t ** 1.4 + fractal(t * 1.3, 1, 0, seed, 2) * form.gnarl * form.girth * 0.9 * Math.min(t * 2, 1),
      -0.25 + (form.trunk + 0.25) * t,
      form.lean[1] * t ** 1.4 + fractal(t * 1.3, 2, 0, seed + 1, 2) * form.gnarl * form.girth * 0.9 * Math.min(t * 2, 1)
    ));
  }
  addTube(wood, bole, (share) => form.girth * (0.8 + 0.55 * Math.exp(-share * 7) + 0.28 * Math.max(share - 0.7, 0) / 0.3), {
    around: form.around, lumps: form.girth * 0.2, lumpMetres: form.girth * 0.9, flutes: 0.12 * form.gnarl, fluteCount: 5, twist: 0.55, tone: 0.5
  }, seed + 7);
  for (let root = 0; root < form.roots; root += 1) {
    const angle = (root + random.around(0.3)) / form.roots * Math.PI * 2;
    const reach = form.girth * random.between(2, 3.6);
    const path = [0, 0.16, 0.34, 0.55, 0.78, 1].map((t) => new Vector3(
      Math.cos(angle + t * random.around(0.35)) * (form.girth * 0.35 + reach * t), form.girth * 0.95 * (1 - t) ** 2.6 - 0.02 - t * t * form.girth * 0.55, Math.sin(angle + t * random.around(0.35)) * (form.girth * 0.35 + reach * t)
    ));
    branch(path, form.girth * 0.42, form.girth * 0.05, Math.max(8, Math.round(form.around / 3)), 0.06);
  }

  /** A tuft beside one place on a branch, as thick with leaf as it is wide. */
  const fill = (path: readonly Vector3[], stop: number): void => {
    const size = strewing.between(0.95, 1.45);
    sprays.push({ at: path[stop]!.clone().add(new Vector3(strewing.around(0.3), strewing.between(-0.1, 0.3), strewing.around(0.3))), reach: form.spray * size, heading: headingAt(path, Math.min(stop, path.length - 1)), full: size ** 2 });
  };

  const crotch = bole.at(-1)!;
  const isUneven = form.lopsided !== undefined || form.fork !== undefined;
  let second: Vector3[] | null = null;
  if (form.fork !== undefined) {
    const { at, towards, metres } = form.fork;
    second = walk(bole[Math.round(rings * at)]!, new Vector3(Math.cos(towards) * 0.62, 1, Math.sin(towards) * 0.62).normalize(), metres, 9, 0.12 * form.gnarl, 0.03);
    branch(second, form.girth * 0.78, form.girth * 0.5, form.around, 0.08);
  }
  for (let limb = 0; limb < form.limbs; limb += 1) {
    const isLeader = limb === 0;
    const angle = (limb + random.around(0.28)) / form.limbs * Math.PI * 2;
    const rise = isLeader ? 1.1 : random.between(0.22, 0.75);
    const stem = second !== null && limb % 2 === 1 ? second : bole;
    const from = stem[stem.length - 1 - (isLeader ? 0 : Math.floor(random.next() * (stem.length - 1) * (form.crown ?? 0.22)))]!.clone();
    if (form.crown === undefined) from.lerp(stem.at(-1)!, 0.3);
    const heading = new Vector3(Math.cos(angle), rise, Math.sin(angle)).normalize();
    const length = form.limbMetres * random.between(0.78, 1.2) * (isLeader ? form.isMassed === true ? 0.5 : 0.68 : 1) * (form.lopsided === undefined ? 1 : 1 + form.lopsided[1] * Math.cos(angle - form.lopsided[0]));
    const path = walk(from, heading, length, 11, 0.2 * form.gnarl, isLeader ? 0.02 : 0.035, form.isMassed === true && !isLeader ? 0.55 : 9);
    const thick = form.girth * random.between(0.42, 0.58);
    branch(path, thick, thick * (isUneven ? 0.1 : 0.3), Math.max(7, Math.round(form.around / 2.4)), 0.05);
    if (form.isMassed === true) for (const stop of [7, 9, 11]) fill(path, stop);
    // An uneven crown has limbs that reach beyond their boughs: they still end in leaf.
    if (isUneven) for (const stop of [8, 10, 11]) sprays.push({ at: path[stop]!.clone(), reach: form.spray * 1.15, heading: headingAt(path, stop) });
    for (let bough = 0; bough < form.boughs; bough += 1) {
      const t = 0.28 + 0.72 * (bough + random.next() * 0.7) / form.boughs;
      const index = Math.min(Math.round(t * 11), 11);
      const out = fork(headingAt(path, index), bough * 2.4 + random.around(0.5), random.between(0.55, 1.05));
      out.y = Math.abs(out.y) * 0.75 + 0.06;
      const reach = form.boughMetres * random.between(0.7, 1.2) * (1.15 - t * 0.4);
      const arm = walk(path[index]!, out.normalize(), reach, 7, 0.24 * form.gnarl, 0.015, form.isMassed === true ? 0.45 : 9);
      branch(arm, thick * 0.34, thick * 0.09, Math.max(5, Math.round(form.around / 5)), 0);
      for (let twig = 0; twig < form.twigs; twig += 1) {
        const share = 0.25 + 0.75 * (twig + random.next()) / form.twigs;
        const at = Math.min(Math.round(share * 7), 7);
        const way = fork(headingAt(arm, at), twig * 2.4 + random.around(0.7), random.between(0.4, 1.1));
        const spike = walk(arm[at]!, way, form.twigMetres * random.between(0.6, 1.2), 4, 0.25 * form.gnarl, -0.02);
        if (form.around > 12) branch(spike, thick * 0.08, thick * 0.025, 4, 0);
        for (const stop of [2, 4]) {
          const reach = form.spray * random.between(0.75, 1.25);
          const size = form.isMassed === true ? strewing.between(0.88, 1.3) : 1;
          sprays.push({ at: spike[stop]!.clone(), reach: reach * size * (form.isMassed === true && stop === 4 ? 0.78 : 1), heading: headingAt(spike, stop), full: form.isMassed === true ? size ** 2 * (stop === 4 ? 1.6 : 1) : 1 });
        }
      }
      sprays.push({ at: arm.at(-1)!.clone(), reach: form.spray * (form.isMassed === true ? 0.85 : 1), heading: headingAt(arm, 7), full: form.isMassed === true ? 2.1 : 1 });
      if (form.isMassed === true) for (const stop of [3, 5]) fill(arm, stop);
    }
  }

  if (form.isMassed === true) {
    // Tufts that lie a stride apart have others between them, so the crown closes over its gaps.
    const grown = sprays.length;
    for (let tries = 0, set = 0; tries < 40000 && set < grown * 0.3; tries += 1) {
      const [one, other] = [sprays[Math.floor(strewing.next() * grown)]!, sprays[Math.floor(strewing.next() * grown)]!];
      const apart = one.at.distanceTo(other.at);
      if (apart < form.spray * 2 || apart > form.spray * 7) continue;
      const at = one.at.clone().lerp(other.at, strewing.between(0.35, 0.65));
      at.y += apart * strewing.between(0, 0.14);
      if (at.y < crotch.y + form.spray * 1.5) continue;
      const size = strewing.between(0.95, 1.35);
      sprays.push({ at, reach: form.spray * size, heading: one.heading.clone().add(other.heading).normalize(), full: size ** 2 });
      set += 1;
    }
  }

  // The crown's own middle and size, to tell its sunlit skin from its shady inside.
  const middle = new Vector3();
  for (const { at } of sprays) middle.add(at);
  middle.divideScalar(sprays.length);
  const span = new Vector3(0.1, 0.1, 0.1);
  for (const { at } of sprays) span.max(at.clone().sub(middle).set(Math.abs(at.x - middle.x), Math.abs(at.y - middle.y), Math.abs(at.z - middle.z)));
  span.addScalar(form.spray);

  const leavesOf = (spray: { full?: number }): number => Math.round(form.leaves * (spray.full ?? 1));
  const count = sprays.reduce((sum, spray) => sum + leavesOf(spray), 0);
  const positions = new Float32Array(count * 6 * 3);
  const normals = new Float32Array(count * 6 * 3);
  const tints = new Float32Array(count * 6 * 3);
  const indices = new Uint32Array(count * 12);
  const plain = new Uint32Array(count * 6);
  const [centre, along, across, face, spot, outward] = [new Vector3(), new Vector3(), new Vector3(), new Vector3(), new Vector3(), new Vector3()];
  let leaf = 0;
  for (const spray of sprays) {
    const own = random.next();
    for (let index = 0; index < leavesOf(spray); index += 1) {
      const [u, v] = [random.between(-1, 1), random.between(0, Math.PI * 2)];
      const ring = Math.sqrt(1 - u * u);
      const away = spray.reach * (form.isMassed === true ? 0.2 + 0.72 * random.next() ** 0.65 : 0.25 + 0.75 * random.next() ** 0.6);
      outward.set(ring * Math.cos(v), u * (form.isMassed === true ? 0.66 : 0.72), ring * Math.sin(v));
      centre.copy(spray.at).addScaledVector(outward, away).addScaledVector(spray.heading, away * 0.25);
      // Leaves point outwards and hang a little, their faces to the sky.
      along.copy(outward).addScaledVector(spray.heading, 0.5).add(new Vector3(random.around(0.6), random.around(0.4) - 0.35, random.around(0.6))).normalize();
      face.copy(UP).add(new Vector3(random.around(0.9), 0, random.around(0.9))).addScaledVector(outward, 0.5);
      across.crossVectors(face, along).normalize();
      face.crossVectors(along, across).normalize();
      const long = form.leafMetres * random.between(0.65, 1.2);
      const deep = Math.min(Math.hypot((centre.x - middle.x) / span.x, (centre.y - middle.y) / span.y, (centre.z - middle.z) / span.z), 1);
      outward.multiplyScalar(form.isMassed === true ? 0.42 : 0.55).add(spot.copy(centre).sub(middle).divide(span)).normalize();
      const first = leaf * 6;
      const tone = own * 0.55 + random.next() * 0.45;
      for (const [corner, [out, wide, lift]] of ([[-0.5, 0, 0], [-0.15, -0.27, 0.07], [-0.15, 0.27, 0.07], [0.2, -0.24, 0.05], [0.2, 0.24, 0.05], [0.52, 0, -0.09]] as const).entries()) {
        spot.copy(centre).addScaledVector(along, out * long).addScaledVector(across, wide * long).addScaledVector(face, lift * long);
        const at = first + corner;
        positions.set([spot.x, spot.y, spot.z], at * 3);
        // Shading follows the clump more than the single leaf, which is what makes masses read.
        normals.set([outward.x * 0.65 + face.x * 0.5, outward.y * 0.65 + face.y * 0.5, outward.z * 0.65 + face.z * 0.5], at * 3);
        tints.set([tone, away / spray.reach, deep], at * 3);
      }
      indices.set([0, 2, 1, 1, 2, 4, 1, 4, 3, 3, 4, 5].map((corner) => first + corner), leaf * 12);
      plain.set([0, 4, 1, 1, 4, 5].map((corner) => first + corner), leaf * 6);
      leaf += 1;
    }
  }
  const leaves = new BufferGeometry();
  leaves.setAttribute('position', new BufferAttribute(positions, 3));
  leaves.setAttribute('normal', new BufferAttribute(normals, 3));
  leaves.setAttribute('tint', new BufferAttribute(tints, 3));
  leaves.setIndex(new BufferAttribute(indices, 1));
  // Two triangles make three quarters of a leaf, and lie flat where the whole one bends.
  leaves.userData.plain = { index: plain, grown: 1.16, stray: form.leafMetres * 0.1 } satisfies Plain;
  return { wood: wood.geometry(), leaves };
}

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
