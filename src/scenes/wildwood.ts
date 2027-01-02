import { BufferAttribute, BufferGeometry, DoubleSide, InstancedMesh, type MeshSSSNodeMaterial, Matrix4, Quaternion, Vector3 } from 'three/webgpu';
import { attribute, float, mix, normalViewGeometry, normalize, smoothstep, varying, vec3 } from 'three/tsl';
import type { Float, Vec3 } from '../surface/nodes/types';
import { addTube } from '../shapes/tubes';
import { cloud } from './layers';
import { Random, fractal } from '../shapes/noise';
import type { Sculpture } from '../shapes/sculpture';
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

/** The same bough for places at hand: twigs fork into twiglets, and thin needles stand out all round each of them. */
function needledBough(seed: number, sag: number): BufferGeometry {
  const random = new Random(seed);
  const into = new Fronds();
  const up = new Vector3(0, 1, 0);
  const spine = (t: number): Vector3 => new Vector3(t, 0.16 * t - sag * t * t + 0.05 * sag * t ** 4, 0.035 * Math.sin(t * 5 + seed));
  /** A twig from `from`, sinking as it goes, needles set about it like the bristles of a brush. */
  const twig = (from: Vector3, way: Vector3, long: number, girth: number, age: number): ((s: number) => Vector3) => {
    const at = (s: number): Vector3 => from.clone().addScaledVector(way, long * s).addScaledVector(up, -0.35 * sag * s * s * long);
    const [first, second] = [new Vector3().crossVectors(way, up).normalize(), new Vector3()];
    second.crossVectors(first, way);
    for (const side of [first, second]) into.triangle(at(0).addScaledVector(side, girth), at(0).addScaledVector(side, -girth), at(1), up, 0, 0.1);
    const count = Math.round(long * 430);
    for (let needle = 0; needle < count; needle += 1) {
      const s = (needle + random.next()) / count;
      const angle = needle * 2.4 + random.around(0.5);
      const out = first.clone().multiplyScalar(Math.cos(angle)).addScaledVector(second, Math.sin(angle) * 0.8);
      const size = random.between(0.015, 0.025) * (1.15 - s * 0.4);
      const root = at(s);
      const tip = root.clone().addScaledVector(way, size * 0.75).addScaledVector(out, size);
      const across = new Vector3().crossVectors(out, way).multiplyScalar(0.0026);
      into.triangle(root.clone().add(across), root.sub(across), tip, new Vector3(out.x * 0.7, 0.55 + out.y * 0.6, out.z * 0.7).normalize(), age + s * 0.25, age + 0.25 + s * 0.35);
    }
    return at;
  };
  for (let step = 0; step < 6; step += 1) {
    const [a, b] = [spine(step / 6), spine((step + 1) / 6)];
    for (const side of [up, new Vector3(0, 0, 1)]) {
      const [w, v] = [0.009 * (1 - step / 6.5), 0.009 * (1 - (step + 1) / 6.5)];
      into.triangle(a.clone().addScaledVector(side, w), a.clone().addScaledVector(side, -w), b.clone().addScaledVector(side, v), up, 0, 0);
      into.triangle(a.clone().addScaledVector(side, -w), b.clone().addScaledVector(side, -v), b.clone().addScaledVector(side, v), up, 0, 0);
    }
  }
  for (let index = 0; index < 22; index += 1) {
    const t = index === 21 ? 0.97 : 0.2 + 0.78 * (index + random.next() * 0.9) / 21;
    const hand = index % 2 === 0 ? 1 : -1;
    const long = (0.3 * Math.sin(Math.min(t * 0.85 + 0.16, 1) * Math.PI) ** 0.8 + 0.05) * random.between(0.6, 1.25);
    const way = new Vector3(index === 21 ? 1 : random.between(0.45, 1), random.around(0.18) - 0.1, index === 21 ? 0 : hand).normalize();
    const at = twig(spine(t), way, long, 0.0035, 0.12 + t * 0.2);
    const forks = Math.round(long * 15);
    for (let fork = 0; fork < forks; fork += 1) {
      const s = 0.22 + 0.7 * (fork + random.next()) / forks;
      const turn = (fork % 2 === 0 ? 1 : -1) * random.between(0.55, 0.95);
      const out = way.clone().applyAxisAngle(up, turn).add(new Vector3(0, random.around(0.2) - 0.08, 0)).normalize();
      twig(at(s), out, long * random.between(0.25, 0.5) * (1.15 - s * 0.6), 0.002, 0.2 + t * 0.2 + s * 0.15);
    }
  }
  return into.geometry();
}

/** The crown of a tall conifer a unit high for the middle distance: every bough is a drooping feather of ragged twigs. */
function crown(seed: number, form: CrownForm): BufferGeometry {
  const { bare, girth, taper, boughs, twigs, hasTrunk } = form;
  const random = new Random(seed);
  const into = new Fronds();
  const lean = random.between(0, 6.28);
  for (let bough = 0; bough < boughs; bough += 1) {
    const t = ((bough + random.next()) / boughs) ** 1.05;
    const angle = bough * 2.4 + random.around(0.5);
    const reach = girth * (Math.sin(Math.min(t * 1.6 + 0.42, 1.571)) * (1 - t) ** taper) * random.between(0.5, 1.15) * (1 + 0.28 * Math.cos(angle - lean)) + 0.008;
    const [heading, side] = [new Vector3(Math.cos(angle), 0, Math.sin(angle)), new Vector3(-Math.sin(angle), 0, Math.cos(angle))];
    const [high, sag] = [bare + (0.985 - bare) * t, random.between(0.25, 0.6) * (1 - t * 0.7)];
    const spine = (u: number): Vector3 => heading.clone().multiplyScalar(reach * u).setY(high + reach * (0.2 * u + 0.45 * t * u - sag * u * u));
    const normal = heading.clone().multiplyScalar(0.55).setY(0.85).normalize();
    into.triangle(spine(0).setY(high + 0.002), spine(0).setY(high - 0.002), spine(0.9), normal, 0, 0.2);
    for (let twig = 0; twig < twigs; twig += 1) {
      const u = 0.12 + 0.88 * (twig + random.next() * 0.8) / twigs;
      const from = spine(u);
      const ahead = spine(u + 0.05).sub(from).normalize();
      const long = reach * (0.36 * Math.sin(Math.min(u * 0.88 + 0.14, 1) * Math.PI) ** 0.7 + 0.05) * random.between(0.6, 1.3);
      for (const hand of [-1, 1]) {
        const way = ahead.clone().multiplyScalar(random.between(0.5, 1)).addScaledVector(side, hand).setY(ahead.y * 0.6 - random.between(0.1, 0.55)).normalize();
        const wide = reach / twigs * 0.8;
        const tone = 0.2 + u * 0.35;
        into.triangle(from.clone().addScaledVector(ahead, wide), from.clone().addScaledVector(ahead, -wide), from.clone().addScaledVector(way, long), normal, tone, tone + 0.35);
        // A side shoot frays the edge.
        const fork = from.clone().addScaledVector(way, long * random.between(0.3, 0.6));
        into.triangle(fork.clone().addScaledVector(way, wide * 0.7), fork.clone().addScaledVector(way, -wide * 0.7), fork.clone().addScaledVector(ahead, long * random.between(0.25, 0.5)).add(new Vector3(0, -long * 0.12, 0)), normal, tone + 0.1, tone + 0.4);
      }
    }
  }
  if (hasTrunk) for (let turn = 0; turn < 5; turn += 1) {
    const [a, b] = [turn, turn + 1].map((step) => new Vector3(Math.cos(step * 1.257) * 0.013, -0.05, Math.sin(step * 1.257) * 0.013)) as [Vector3, Vector3];
    into.triangle(a, b, new Vector3(0, 0.97, 0), a.clone().setY(0).normalize(), -0.25, -0.25);
  }
  return into.geometry();
}

export interface CrownForm {
  /** Where the lowest boughs grow, how far they reach, and how the crown narrows, all as shares of its height. */
  bare: number;
  girth: number;
  taper: number;
  boughs: number;
  /** Twigs on either side of a bough. */
  twigs: number;
  hasTrunk: boolean;
}

/** Plants conifers of the middle distance at `places`: [x, y, z, height]. Four kinds stand mixed. */
export function plantCrowns(stage: SceneStage, places: ReadonlyArray<readonly [number, number, number, number]>, form: CrownForm, colours: FrondColours, seed: number, casts = false): void {
  const material = frondMaterial(stage, colours);
  const random = new Random(seed);
  for (let kind = 0; kind < 4; kind += 1) {
    const mine = places.filter((_, index) => index % 4 === kind);
    if (mine.length === 0) continue;
    const mesh = new InstancedMesh(crown(seed + kind, { ...form, girth: form.girth * [1, 0.78, 1.18, 0.9][kind]!, taper: form.taper * [1, 0.8, 1.15, 1.3][kind]!, bare: form.bare * [1, 1.35, 0.7, 1.1][kind]! }), material, mine.length);
    for (const [index, [x, y, z, tall]] of mine.entries()) {
      const wide = tall * random.between(0.82, 1.2);
      const turn = new Quaternion().setFromAxisAngle(new Vector3(random.around(0.04), 1, random.around(0.04)).normalize(), random.between(0, 6.28));
      mesh.setMatrixAt(index, new Matrix4().compose(new Vector3(x, y, z), turn, new Vector3(wide, tall, wide)));
    }
    stage.put(mesh, casts);
  }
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

/** A beard of soft moss a metre long: a thick skein of fine strands that part, wander and thin away to nothing. */
function beard(seed: number, strands: number): BufferGeometry {
  const random = new Random(seed);
  const into = new Fronds();
  const strand = (from: Vector3, long: number, wide: number, spread: number, age: number, forks: number): void => {
    const [phase, turn, sway] = [random.between(0, 6), random.between(0, 3.14), random.between(0.008, 0.026)];
    const [dx, dz] = [random.around(spread), random.around(spread * 0.7)];
    const at = (t: number): Vector3 => new Vector3(from.x + dx * t ** 0.6 * long + sway * Math.sin(t * long * 9 + phase) * t, from.y - long * t, from.z + dz * t ** 0.6 * long + sway * Math.cos(t * long * 7 + phase) * t);
    const side = new Vector3(Math.cos(turn), 0, Math.sin(turn));
    const normal = new Vector3(-side.z, 0.4, side.x).normalize();
    const steps = Math.max(4, Math.round(long * 10));
    // Widest a third of the way down, and drawn out to a hair.
    const girth = (t: number): number => wide * (0.35 + 0.65 * Math.min(t * 4, 1)) * Math.max((1 - t) ** 0.8, 0.2) * (1 + 0.35 * Math.sin(t * 23 + phase));
    for (let step = 0; step < steps; step += 1) {
      const [t, next] = [step / steps, (step + 1) / steps];
      const [a, b] = [at(t), at(next)];
      const [w, v] = [girth(t), girth(next)];
      const [low, high] = [age * (1 - t), age * (1 - next)];
      into.triangle(a.clone().addScaledVector(side, -w), a.clone().addScaledVector(side, w), b.clone().addScaledVector(side, v), normal, low, high);
      into.triangle(a.clone().addScaledVector(side, -w), b.clone().addScaledVector(side, v), b.clone().addScaledVector(side, -v), normal, low, high);
    }
    for (let fork = 0; fork < forks; fork += 1) {
      const t = random.between(0.12, 0.75);
      strand(at(t), long * (1 - t) * random.between(0.35, 0.85), wide * 0.55, 0.16, age * (1 - t * 0.7), 0);
    }
  };
  for (let index = 0; index < strands; index += 1) {
    const [angle, out] = [random.between(0, 6.28), random.next() ** 0.7];
    strand(new Vector3(Math.cos(angle) * out * 0.13, random.between(-0.02, 0.03), Math.sin(angle) * out * 0.07), (1.05 - out * 0.55) * random.between(0.35, 1), random.between(0.0045, 0.009), 0.05, random.between(0.55, 1), 3);
  }
  return into.geometry();
}

export interface Hung { at: Triple; heading: number; size: number; droop?: number }

export interface FrondColours { dark: Triple; light: Triple; through: Triple; strength?: number }

function frondMaterial(stage: SceneStage, colours: FrondColours): MeshSSSNodeMaterial {
  const tone = varying(attribute('tone', 'float')) as unknown as Float;
  const own = stage.lot.mul(0.618).fract() as unknown as Float;
  const colour = mix(vec3(...colours.dark), vec3(...colours.light), tone.mul(0.6).add(own.mul(0.35)).add(cloud(0.5, 7).mul(0.3)).clamp(0, 1)) as unknown as Vec3;
  const material = leafMaterial(colour, vec3(...colours.through).mul(tone.mul(0.7).add(0.3).max(0)) as unknown as Vec3, colours.strength ?? 1, smoothstep(float(-0.3), float(0.7), tone) as unknown as Float);
  material.normalNode = normalize(normalViewGeometry) as never;
  material.side = DoubleSide;
  return material;
}

/** Hangs conifer boughs on trunks, or veils of growth from branches, a few kinds between them. */
export function hangFronds(stage: SceneStage, kind: 'bough' | 'fineBough' | 'needled' | 'veil' | 'beard', places: readonly Hung[], colours: FrondColours, seed: number, casts = true): void {
  const kinds = kind === 'veil' ? 4 : kind === 'beard' ? 5 : 3;
  const material = frondMaterial(stage, colours);
  for (let variant = 0; variant < kinds; variant += 1) {
    const mine = places.filter((_, index) => index % kinds === variant);
    if (mine.length === 0) continue;
    const geometry = kind === 'veil' ? veil(seed + variant, 11) : kind === 'beard' ? beard(seed + variant, 19) : kind === 'needled' ? needledBough(seed + variant, 0.3 + variant * 0.13) : kind === 'bough' ? bough(seed + variant, 0.28 + variant * 0.12, 24, 12) : bough(seed + variant, 0.3 + variant * 0.14, 38, 26);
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
