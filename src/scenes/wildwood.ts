import { BufferAttribute, BufferGeometry, DoubleSide, InstancedMesh, Matrix4, Quaternion, Vector3 } from 'three/webgpu';
import { attribute, float, instanceIndex, mix, normalViewGeometry, normalize, smoothstep, varying, vec3 } from 'three/tsl';
import type { Float, Vec3 } from '../surface/nodes/types';
import { addTube } from './forms';
import { cloud } from './layers';
import { Random, fractal } from './noise';
import type { Sculpture } from './shapes';
import type { SceneStage, Triple } from './stage';
import { leafMaterial } from './undergrowth';

export interface Trunk {
  at: Triple;
  height: number;
  /** Radius above the roots, and what share of it is left at the top. */
  girth: number;
  top: number;
  /** How far the top stands from the foot, and how crooked the way there is, in metres. */
  lean: readonly [number, number];
  crook: number;
  /** Ribs that spread into roots: how many, how far out in girths, and the height over which they fade. */
  ribs: number;
  flare: number;
  rise: number;
  /** Sharpness of the ribs; 2 is a soft swelling, 8 a plank. */
  sharp?: number;
  around: number;
  rows: number;
  /** One repeat of the bark, so that it closes round the trunk. */
  barkMetres: number;
  broken?: boolean;
}

/** Where a trunk runs, and which way each of its roots sets out. */
export interface Stem { spine: (height: number) => Vector3; ribs: ReadonlyArray<readonly [number, number]> }

/** A great trunk whose foot spreads into ribs. Bark runs along `u`, so dress it with `carved(…, isUpright)`. */
export function addTrunk(into: Sculpture, trunk: Trunk, seed: number): Stem {
  const { at, height, girth, top, lean, crook, flare, rise, sharp = 4, around, rows, barkMetres } = trunk;
  const random = new Random(seed);
  const tones = [random.next(), random.next()] as const;
  const [shift, slide] = [random.between(0, 9), random.between(0, 9)];
  const ribs = Array.from({ length: trunk.ribs }, (_, rib): readonly [number, number] => [(rib + random.around(0.34)) / trunk.ribs * Math.PI * 2, flare * random.between(0.55, 1.25)]);
  const spine = (y: number): Vector3 => {
    const t = Math.max(y, 0) / height;
    const free = Math.min(t * 4, 1);
    return new Vector3(at[0] + lean[0] * t ** 1.3 + fractal(t * 2.2, seed, 0, seed, 2) * crook * free, at[1] + y, at[2] + lean[1] * t ** 1.3 + fractal(t * 2.2, 0, seed, seed + 1, 2) * crook * free);
  };
  const wraps = Math.max(1, Math.round(girth * 2 * Math.PI / barkMetres)) * barkMetres;
  const [first, start] = [into.vertexCount, into.indexCount];
  const weld: number[] = [];
  const [point, up, across] = [new Vector3(), new Vector3(), new Vector3()];
  for (let row = 0; row <= rows; row += 1) {
    const share = row / rows;
    const y = -0.5 + (height + 0.5) * share ** 1.7;
    const centre = spine(y);
    up.copy(spine(y + 0.2)).sub(spine(y)).normalize();
    const plain = girth * (top + (1 - top) * Math.max(1 - Math.max(y, 0) / height, 0) ** 0.9);
    const spread = Math.exp(-Math.max(y, -0.2) / rise);
    for (let turn = 0; turn <= around; turn += 1) {
      const angle = turn / around * Math.PI * 2;
      let rib = 0;
      for (const [heading, reach] of ribs) rib = Math.max(rib, Math.max(Math.cos(angle - heading + fractal(y * 0.5, heading, 0, seed + 9, 2) * 0.5), 0) ** (sharp * 2) * reach);
      const [dx, dz] = [Math.cos(angle), Math.sin(angle)];
      const wave = fractal(dx * 1.7 + slide, y * 0.7 / girth, dz * 1.7, seed + 3, 4) * 0.2;
      const out = Math.max(plain * (1 + wave + 0.13 * spread) + girth * rib * spread, 0.01);
      point.set(centre.x + dx * out, centre.y, centre.z + dz * out);
      if (trunk.broken === true && share > 0.9) point.y += (share - 0.9) * 10 * girth * (0.4 + 2.4 * fractal(dx * 2.4, seed, dz * 2.4, seed + 6, 3));
      across.set(-dz, 0, dx);
      into.vertex(point, [y + shift, turn / around * wraps + slide], up, across, [tones[0], tones[1], out, wave], [y, angle, 1, 1]);
      weld.push(row * 4096 + turn % around);
      if (row === rows || turn === around) continue;
      const a = first + row * (around + 1) + turn;
      into.quad(a, a + around + 1, a + around + 2, a + 1);
    }
  }
  if (trunk.broken === true) {
    // A torn heart shows where the top has gone.
    const heart = into.vertex(spine(height - girth * 0.9), [shift, slide], up, across, [tones[0], tones[1], 0, 0]);
    const rim = first + rows * (around + 1);
    for (let turn = 0; turn < around; turn += 1) into.triangle(heart, rim + turn + 1, rim + turn);
    weld.push(-1);
  }
  into.smooth(first, start, weld);
  return { spine, ribs };
}

/** A root that crawls away over the ground from a trunk's foot, dips under it, and comes up again. */
export function addRoot(into: Sculpture, from: readonly [number, number], heading: number, length: number, girth: number, lie: (x: number, z: number) => number, seed: number): void {
  const random = new Random(seed);
  const steps = Math.max(6, Math.round(length / 0.14));
  let [x, z, way] = [from[0], from[1], heading];
  const path: Vector3[] = [];
  for (let step = 0; step <= steps; step += 1) {
    const t = step / steps;
    const dive = Math.sin(t * 9 + seed) * 0.32 * Math.min(t * 3, 1);
    path.push(new Vector3(x, lie(x, z) + girth * (1 - t) * (0.35 + dive) - girth * t * 0.5, z));
    way += random.around(0.24) + fractal(t * 3, seed, 0, seed, 2) * 0.12;
    x += Math.cos(way) * length / steps;
    z += Math.sin(way) * length / steps;
  }
  addTube(into, path, (t) => girth * (1 - t) ** 0.8 + 0.008, { around: Math.max(8, Math.round(girth * 60)), lumps: girth * 0.3, lumpMetres: girth * 1.6, flutes: 0.08, fluteCount: 3, tone: 0.5 }, seed);
}

/** Needles, twigs and hanging things: bare triangles with a tone. */
class Fronds {
  private readonly points: number[] = [];
  private readonly normals: number[] = [];
  private readonly tones: number[] = [];

  public triangle(a: Vector3, b: Vector3, c: Vector3, normal: Vector3, low: number, high: number): void {
    for (const [corner, tone] of [[a, low], [b, low], [c, high]] as const) {
      this.points.push(corner.x, corner.y, corner.z);
      this.normals.push(normal.x, normal.y, normal.z);
      this.tones.push(tone);
    }
  }

  public geometry(): BufferGeometry {
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new BufferAttribute(new Float32Array(this.points), 3));
    geometry.setAttribute('normal', new BufferAttribute(new Float32Array(this.normals), 3));
    geometry.setAttribute('tone', new BufferAttribute(new Float32Array(this.tones), 1));
    return geometry;
  }
}

/** One conifer bough a metre long, growing along +x and hanging a little: twigs either side, needles on each. */
function bough(seed: number, sag: number, twigs: number, needles: number): BufferGeometry {
  const random = new Random(seed);
  const into = new Fronds();
  const spine = (t: number): Vector3 => new Vector3(t, 0.16 * t - sag * t * t, 0.03 * Math.sin(t * 5 + seed));
  const [up, side] = [new Vector3(0, 1, 0), new Vector3(0, 0, 1)];
  for (let step = 0; step < 5; step += 1) {
    const [a, b] = [spine(step / 5), spine((step + 1) / 5)];
    const wide = 0.012 * (1 - step / 6);
    into.triangle(a.clone().addScaledVector(side, wide), a.clone().addScaledVector(side, -wide), b, up, 0, 0);
    into.triangle(a.clone().addScaledVector(up, wide), a.clone().addScaledVector(up, -wide), b, side, 0, 0);
  }
  const [way, root, tip, across, normal] = [new Vector3(), new Vector3(), new Vector3(), new Vector3(), new Vector3()];
  for (let twig = 0; twig < twigs; twig += 1) {
    const t = 0.14 + 0.86 * ((twig + random.next() * 0.8) / twigs);
    const foot = spine(t);
    const hand = twig % 2 === 0 ? 1 : -1;
    const long = (0.34 * Math.sin(Math.min(t * 0.85 + 0.16, 1) * Math.PI) ** 0.8 + 0.06) * random.between(0.65, 1.2);
    way.set(random.between(0.35, 0.85), random.around(0.12) - 0.12, hand).normalize();
    for (let needle = 0; needle < needles; needle += 1) {
      const s = (needle + 0.5) / needles;
      root.copy(foot).addScaledVector(way, long * s).setY(foot.y + way.y * long * s - sag * 0.5 * s * s * long);
      for (const lean of [-1, 1]) {
        across.set(-way.z, random.between(-0.15, 0.5), way.x).multiplyScalar(lean).normalize();
        const size = random.between(0.045, 0.075) * (1.1 - s * 0.45);
        tip.copy(root).addScaledVector(way, size * 0.8).addScaledVector(across, size * 0.75).setY(tip.y - size * 0.18);
        normal.set(across.x * 0.3, 1, across.z * 0.3).normalize();
        into.triangle(root.clone().addScaledVector(way, -0.008), root.clone().addScaledVector(way, 0.009), tip, normal, 0.3 + s * 0.3, 0.55 + s * 0.45);
      }
    }
  }
  return into.geometry();
}

/** A veil of hanging growth a metre long: strands of unlike length, frayed with side shoots. */
function veil(seed: number, strands: number): BufferGeometry {
  const random = new Random(seed);
  const into = new Fronds();
  for (let strand = 0; strand < strands; strand += 1) {
    const [x, z] = [random.around(0.16), random.around(0.09)];
    const long = random.between(0.25, 1) ** 1.2;
    const [phase, turn] = [random.between(0, 6), random.between(0, 3.14)];
    const wide = random.between(0.006, 0.014);
    const at = (t: number): Vector3 => new Vector3(x * (1 - t * 0.4) + 0.025 * Math.sin(t * 6 + phase), -long * t, z * (1 - t * 0.4) + 0.02 * Math.cos(t * 5 + phase));
    const side = new Vector3(Math.cos(turn), 0, Math.sin(turn));
    const normal = new Vector3(-side.z, 0.35, side.x).normalize();
    const steps = Math.max(3, Math.round(long * 11));
    for (let step = 0; step < steps; step += 1) {
      const [t, next] = [step / steps, (step + 1) / steps];
      const [a, b] = [at(t), at(next)];
      const [w, v] = [wide * (1 - t * 0.8), wide * (1 - next * 0.8)];
      const [left, right] = [a.clone().addScaledVector(side, -w), a.clone().addScaledVector(side, w)];
      into.triangle(left, right, b.clone().addScaledVector(side, v), normal, 1 - t, 1 - next);
      into.triangle(left, b.clone().addScaledVector(side, v), b.clone().addScaledVector(side, -v), normal, 1 - t, 1 - next);
      for (const hand of [-1, 1]) {
        const out = a.clone().addScaledVector(side, hand * random.between(0.025, 0.06) * (1.1 - t)).add(new Vector3(random.around(0.02), -random.between(0.03, 0.08), random.around(0.02)));
        into.triangle(a.clone().add(new Vector3(0, 0.012, 0)), a.clone().add(new Vector3(0, -0.012, 0)), out, normal, 1 - t, 0.7 - t * 0.7);
      }
    }
  }
  return into.geometry();
}

export interface Hung { at: Triple; heading: number; size: number; droop?: number }

export interface FrondColours { dark: Triple; light: Triple; through: Triple; strength?: number }

/** Hangs conifer boughs on trunks, or veils of growth from branches, a few kinds between them. */
export function hangFronds(stage: SceneStage, kind: 'bough' | 'fineBough' | 'veil', places: readonly Hung[], colours: FrondColours, seed: number, casts = true): void {
  const kinds = kind === 'veil' ? 4 : 3;
  const tone = varying(attribute('tone', 'float')) as unknown as Float;
  const own = float(instanceIndex).mul(0.618).fract() as unknown as Float;
  const colour = mix(vec3(...colours.dark), vec3(...colours.light), tone.mul(0.6).add(own.mul(0.35)).add(cloud(0.5, 7).mul(0.3)).clamp(0, 1)) as unknown as Vec3;
  const material = leafMaterial(colour, vec3(...colours.through).mul(tone.mul(0.7).add(0.3)) as unknown as Vec3, colours.strength ?? 1, smoothstep(float(-0.3), float(0.7), tone) as unknown as Float);
  material.normalNode = normalize(normalViewGeometry) as never;
  material.side = DoubleSide;
  for (let variant = 0; variant < kinds; variant += 1) {
    const mine = places.filter((_, index) => index % kinds === variant);
    if (mine.length === 0) continue;
    const geometry = kind === 'veil' ? veil(seed + variant, 11) : kind === 'bough' ? bough(seed + variant, 0.28 + variant * 0.12, 24, 12) : bough(seed + variant, 0.3 + variant * 0.14, 38, 26);
    const mesh = new InstancedMesh(geometry, material, mine.length);
    for (const [index, { at, heading, size, droop = 0 }] of mine.entries()) {
      const turn = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), -heading).multiply(new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), -droop));
      mesh.setMatrixAt(index, new Matrix4().compose(new Vector3(...at), turn, new Vector3(size, size, size)));
    }
    stage.put(mesh, casts);
  }
}

/** Places on a finished surface where something could take hold: vertices that `takes` accepts, drawn at random. */
export function footholds(geometry: BufferGeometry, count: number, seed: number, takes: (at: Vector3, normal: Vector3) => boolean): Array<{ at: Vector3; normal: Vector3 }> {
  const random = new Random(seed);
  const [points, normals] = [geometry.getAttribute('position'), geometry.getAttribute('normal')];
  const found: Array<{ at: Vector3; normal: Vector3 }> = [];
  for (let trial = 0; trial < count * 60 && found.length < count; trial += 1) {
    const vertex = Math.floor(random.next() * points.count);
    const at = new Vector3().fromBufferAttribute(points as BufferAttribute, vertex);
    const normal = new Vector3().fromBufferAttribute(normals as BufferAttribute, vertex);
    if (takes(at, normal)) found.push({ at, normal });
  }
  return found;
}

/** A modelled piece moved to its place, with the directions its surface runs in turned too. */
export function placed(geometry: BufferGeometry, matrix: Matrix4): BufferGeometry {
  const moved = geometry.clone().applyMatrix4(matrix);
  const way = new Vector3();
  for (const name of ['along', 'across']) {
    const held = moved.getAttribute(name);
    for (let index = 0; index < held.count; index += 1) {
      way.fromBufferAttribute(held as BufferAttribute, index).transformDirection(matrix);
      held.setXYZ(index, way.x, way.y, way.z);
    }
  }
  return moved;
}

export interface Limbs {
  /** Between which shares of the trunk they grow, and how many. */
  from: number;
  to: number;
  count: number;
  /** Length of the lowest, and how much shorter the highest is. */
  metres: number;
  shrink: number;
  /** Girth of a limb as a share of the trunk's there. */
  thick: number;
  /** How steeply they set out, and how crooked they grow. */
  climb: number;
  crook: number;
  /** Radius of the last twigs, and how long a fork is beside its parent. */
  tip?: number;
  onwards?: number;
  /** Times they fork again. */
  forks: number;
  /** Which way most of them reach, in radians; all round when left out. */
  towards?: number;
}

/** Bare crooked limbs on a trunk. Returns places along them where things could hang. */
export function addLimbs(into: Sculpture, trunk: Trunk, stem: Stem, limbs: Limbs, seed: number): Vector3[] {
  const random = new Random(seed);
  const perches: Vector3[] = [];
  let piece = 0;
  const grow = (from: Vector3, heading: Vector3, length: number, girth: number, fork: number): void => {
    const steps = Math.max(5, Math.round(length / 0.28));
    const path = [from.clone()];
    const way = heading.clone();
    for (let step = 1; step <= steps; step += 1) {
      way.add(new Vector3(random.around(limbs.crook), random.around(limbs.crook) + 0.02 * (fork === 0 ? limbs.climb * 2 : 0.5), random.around(limbs.crook))).normalize();
      path.push(path.at(-1)!.clone().addScaledVector(way, length / steps));
      if (step > steps * 0.25) perches.push(path.at(-1)!.clone());
    }
    piece += 1;
    addTube(into, path, (t) => girth * (1 - t) ** 0.75 + (limbs.tip ?? 0.006), { around: Math.max(5, Math.min(Math.round(girth * 70), 16)), lumps: girth * 0.22, lumpMetres: girth * 3, flutes: 0.06, fluteCount: 3, tone: 0.5 }, seed + piece);
    if (fork >= limbs.forks) return;
    const children = 2 + Math.floor(random.next() * 3);
    for (let child = 0; child < children; child += 1) {
      const t = 0.25 + 0.72 * (child + random.next()) / children;
      const index = Math.min(Math.round(t * steps), steps - 1);
      const ahead = path[index + 1]!.clone().sub(path[index]!).normalize();
      const side = new Vector3().crossVectors(ahead, new Vector3(random.around(0.6), 1, random.around(0.6))).normalize().multiplyScalar(child % 2 === 0 ? 1 : -1);
      const out = ahead.multiplyScalar(random.between(0.5, 0.9)).addScaledVector(side, random.between(0.5, 1)).add(new Vector3(0, random.between(-0.15, 0.5), 0)).normalize();
      grow(path[index]!, out, length * (limbs.onwards ?? 1) * random.between(0.35, 0.65) * (1.15 - t * 0.4), girth * (1 - t) ** 0.75 * random.between(0.5, 0.75) + (limbs.tip ?? 0.006) * 1.3, fork + 1);
    }
  };
  for (let limb = 0; limb < limbs.count; limb += 1) {
    const share = limbs.from + (limbs.to - limbs.from) * (limb + random.next() * 0.8) / limbs.count;
    const angle = limbs.towards === undefined ? limb * 2.4 + random.around(0.6) : limbs.towards + random.around(1.15);
    const girth = trunk.girth * (trunk.top + (1 - trunk.top) * (1 - share) ** 0.9);
    const heading = new Vector3(Math.cos(angle), limbs.climb * random.between(0.4, 1.4), Math.sin(angle)).normalize();
    grow(stem.spine(share * trunk.height), heading, limbs.metres * (1 - limbs.shrink * share) * random.between(0.65, 1.2), girth * limbs.thick * random.between(0.75, 1.15), 0);
  }
  return perches;
}
