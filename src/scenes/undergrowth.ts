import { BufferAttribute, BufferGeometry, DoubleSide, InstancedMesh, Matrix4, MeshSSSNodeMaterial, Quaternion, Vector3 } from 'three/webgpu';
import { attribute, cameraViewMatrix, float, instanceIndex, mix, normalWorldGeometry, normalize, positionGeometry, smoothstep, varying, vec3 } from 'three/tsl';
import type { Float, Vec3, Vec4 } from '../surface/nodes/types';
import { cloud } from './layers';
import { Random } from './noise';
import type { SceneStage, Triple } from './stage';

/** A leaf's material: lit from either side, and glowing with the sun behind it. */
export function leafMaterial(colour: Vec3, through: Vec3, strength: number, occlusion: Float = float(1) as unknown as Float): MeshSSSNodeMaterial {
  const material = new MeshSSSNodeMaterial();
  material.colorNode = colour;
  material.roughness = 0.75;
  material.side = DoubleSide;
  material.aoNode = occlusion;
  material.thicknessColorNode = through.mul(occlusion) as never;
  material.thicknessDistortionNode = float(0.25) as never;
  material.thicknessAmbientNode = float(0.12) as never;
  material.thicknessAttenuationNode = float(1) as never;
  material.thicknessPowerNode = float(2.5) as never;
  material.thicknessScaleNode = float(strength) as never;
  return material;
}

/** Collects bare triangles with a tint: [tone, how far out from the stem]. */
class Leaves {
  private readonly points: number[] = [];
  private readonly tints: number[] = [];
  private readonly indices: number[] = [];

  public point(at: Vector3, tone: number, out: number): number {
    this.points.push(at.x, at.y, at.z);
    this.tints.push(tone, out);
    return this.points.length / 3 - 1;
  }

  public face(...corners: readonly number[]): void {
    for (let index = 1; index < corners.length - 1; index += 1) this.indices.push(corners[0]!, corners[index]!, corners[index + 1]!);
  }

  public geometry(): BufferGeometry {
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new BufferAttribute(new Float32Array(this.points), 3));
    geometry.setAttribute('tint', new BufferAttribute(new Float32Array(this.tints), 2));
    geometry.setIndex(this.indices);
    geometry.computeVertexNormals();
    return geometry;
  }
}

const UP = new Vector3(0, 1, 0);

/** A fern half a metre tall: arching fronds, each a double row of tapering leaflets. */
function fern(seed: number): BufferGeometry {
  const random = new Random(seed);
  const leaves = new Leaves();
  const fronds = 9;
  for (let frond = 0; frond < fronds; frond += 1) {
    const heading = (frond + random.around(0.3)) / fronds * Math.PI * 2;
    const [reach, rise, tone] = [random.between(0.36, 0.62), random.between(0.32, 0.6), random.next()];
    const out = new Vector3(Math.cos(heading), 0, Math.sin(heading));
    const side = new Vector3(-out.z, 0, out.x);
    const spine = (t: number): Vector3 => out.clone().multiplyScalar(reach * t).addScaledVector(UP, rise * (1.9 * t - 1.45 * t * t));
    const pairs = 19;
    for (let pair = 1; pair <= pairs; pair += 1) {
      const t = pair / pairs;
      const centre = spine(t);
      const ahead = spine(Math.min(t + 0.03, 1.03)).sub(centre).normalize();
      const length = 0.135 * Math.sin(Math.min(t * 1.15 + 0.12, 1) * Math.PI) ** 0.8 + 0.012;
      for (const hand of [-1, 1]) {
        const away = side.clone().multiplyScalar(hand).addScaledVector(ahead, 0.42).addScaledVector(UP, -0.12).normalize();
        const root = leaves.point(centre, tone, t);
        const bulge = centre.clone().addScaledVector(away, length * 0.4);
        const wide = 0.021;
        const a = leaves.point(bulge.clone().addScaledVector(ahead, wide * 0.62), tone, t);
        const b = leaves.point(bulge.clone().addScaledVector(ahead, -wide * 0.62), tone, t);
        const tip = leaves.point(centre.clone().addScaledVector(away, length).addScaledVector(UP, -length * 0.22), tone, t);
        leaves.face(root, a, tip, b);
      }
    }
  }
  return leaves.geometry();
}

/** Bracken for places at hand, half a metre tall: every leaflet is itself cut into lobes. */
function bracken(seed: number): BufferGeometry {
  const random = new Random(seed);
  const leaves = new Leaves();
  const fronds = 8;
  for (let frond = 0; frond < fronds; frond += 1) {
    const heading = (frond + random.around(0.4)) / fronds * Math.PI * 2;
    const [reach, rise, tone, curl] = [random.between(0.32, 0.66), random.between(0.28, 0.62), random.next(), random.around(0.3)];
    const out = new Vector3(Math.cos(heading), 0, Math.sin(heading));
    const side = new Vector3(-out.z, 0, out.x);
    const spine = (t: number): Vector3 => out.clone().multiplyScalar(reach * t).addScaledVector(side, curl * reach * t * t).addScaledVector(UP, rise * (1.9 * t - 1.45 * t * t));
    const pairs = 21;
    for (let pair = 0; pair <= pairs; pair += 1) {
      const t = 0.16 + 0.84 * pair / pairs;
      const centre = spine(t);
      const ahead = spine(t + 0.03).sub(centre).normalize();
      if (pair < pairs) {
        // The stalk.
        const next = spine(t + 0.84 / pairs);
        leaves.face(leaves.point(centre.clone().addScaledVector(side, 0.0022), 0, 0.1), leaves.point(centre.clone().addScaledVector(side, -0.0022), 0, 0.1), leaves.point(next, 0, 0.1));
      }
      const length = (0.17 * Math.sin(Math.min((t - 0.1) * 0.92 + 0.16, 1) * Math.PI) ** 0.75 + 0.01) * random.between(0.85, 1.1);
      for (const hand of [-1, 1]) {
        const away = side.clone().multiplyScalar(hand).addScaledVector(ahead, 0.38 + random.around(0.1)).addScaledVector(UP, -0.1 + random.around(0.12)).normalize();
        const rib = (s: number): Vector3 => centre.clone().addScaledVector(away, length * s).addScaledVector(UP, -length * 0.3 * s * s);
        const lobes = Math.max(2, Math.round(length * 74));
        const across = new Vector3().crossVectors(away, UP).normalize();
        for (let lobe = 0; lobe < lobes; lobe += 1) {
          const [s, end] = [lobe / lobes, (lobe + 1.35) / lobes];
          const long = 0.024 * (1 - s) ** 0.75 + 0.003;
          const [a, b] = [leaves.point(rib(s), tone, t * 0.35 - 0.1), leaves.point(rib(Math.min(end, 1)), tone, t * 0.35 - 0.1)];
          for (const edge of [-1, 1]) leaves.face(a, b, leaves.point(rib(Math.min(s + 0.75 / lobes, 1)).addScaledVector(across, edge * long).addScaledVector(UP, -long * 0.5), tone, 0.55 + t * 0.6));
        }
      }
    }
  }
  return leaves.geometry();
}

/** A tuft of broad low leaves. */
function herb(seed: number): BufferGeometry {
  const random = new Random(seed);
  const leaves = new Leaves();
  for (let leaf = 0; leaf < 15; leaf += 1) {
    const heading = leaf * 2.4 + random.around(0.4);
    const [length, tone, steep] = [random.between(0.1, 0.24), random.next(), random.between(0.35, 1.2)];
    const out = new Vector3(Math.cos(heading), 0, Math.sin(heading));
    const side = new Vector3(-out.z, 0, out.x);
    const spine = (t: number): Vector3 => out.clone().multiplyScalar(length * t).addScaledVector(UP, length * (steep * t - 0.75 * t * t));
    let before: readonly number[] | null = null;
    for (const [t, wide] of [[0, 0.06], [0.3, 0.17], [0.6, 0.24], [0.85, 0.15], [1, 0.01]] as const) {
      const centre = spine(t);
      const row = [-1, 0, 1].map((hand) => leaves.point(centre.clone().addScaledVector(side, hand * wide * length).addScaledVector(UP, Math.abs(hand) * wide * length * 0.5), tone, t));
      if (before !== null) for (const column of [0, 1]) leaves.face(before[column]!, before[column + 1]!, row[column + 1]!, row[column]!);
      before = row;
    }
  }
  return leaves.geometry();
}

/** A flower head a unit across facing up, on a stem a unit tall. The tint's second part is 1 on petals, 0 on the eye, 2 on the stem. */
function flower(petals: number, cup: number): BufferGeometry {
  const leaves = new Leaves();
  const rim = (angle: number, out: number, high: number): Vector3 => new Vector3(Math.cos(angle) * out, 1 + high, Math.sin(angle) * out);
  const eye = leaves.point(new Vector3(0, 1.03, 0), 0, 0);
  const ring = Array.from({ length: 6 }, (_, index) => leaves.point(rim(index / 6 * Math.PI * 2, 0.15, 0.0), 0, 0));
  for (let index = 0; index < 6; index += 1) leaves.face(eye, ring[(index + 1) % 6]!, ring[index]!);
  for (let petal = 0; petal < petals; petal += 1) {
    const angle = petal / petals * Math.PI * 2;
    const half = Math.PI / petals * 0.86;
    const [a, b, c, d, e] = [
      rim(angle, 0.1, -0.01), rim(angle - half * 0.8, 0.34, cup * 0.12), rim(angle - half * 0.5, 0.5, cup * 0.3), rim(angle + half * 0.5, 0.5, cup * 0.3), rim(angle + half * 0.8, 0.34, cup * 0.12)
    ].map((at) => leaves.point(at, petal / petals, 1));
    leaves.face(a!, e!, d!, c!, b!);
  }
  const stem = [-0.03, 0.03].flatMap((x) => [leaves.point(new Vector3(x, 0, 0), 0, 2), leaves.point(new Vector3(x, 1, 0), 0, 2)]);
  leaves.face(stem[0]!, stem[2]!, stem[3]!, stem[1]!);
  return leaves.geometry();
}

export type PlantKind = 'fern' | 'bracken' | 'herb' | 'daisy' | 'bell' | CabbageKind | 'leek' | 'bean';

export interface Plant { at: Triple; size: number; turn: number; tilt?: readonly [number, number] }

export interface PlantColours {
  dark: Triple;
  light: Triple;
  through: Triple;
  /** Petals of a flower, and its eye. */
  petal?: Triple;
  eye?: Triple;
  strength?: number;
}

/** Plants many small things at once. A flower's `size` is its height; its head is a sixth of that, or `head` metres. */
export function plantUndergrowth(stage: SceneStage, kind: PlantKind, plants: readonly Plant[], colours: PlantColours, seed: number, head = 0.035): void {
  const own = float(instanceIndex).mul(0.618).fract() as unknown as Float;
  const tint = varying(attribute('tint', 'vec2')) as unknown as Vec4;
  const isFlower = kind === 'daisy' || kind === 'bell';
  let colour = mix(vec3(...colours.dark), vec3(...colours.light), tint.y.mul(0.55).add(own.mul(0.3)).add(tint.x.min(0.6).mul(0.25)).add(cloud(1.7, 7).mul(0.2)).clamp(0, 1)) as unknown as Vec3;
  let through = vec3(...colours.through) as unknown as Vec3;
  let shade = smoothstep(float(-0.15), float(0.35), positionGeometry.y).mul(0.75).add(0.25) as unknown as Float;
  if (isFlower) {
    const isStem = smoothstep(float(1.4), float(1.6), tint.y);
    const petal = mix(vec3(...(colours.eye ?? [0.5, 0.3, 0.03])), vec3(...(colours.petal ?? [0.8, 0.8, 0.75])), smoothstep(float(0.2), float(0.8), tint.y));
    colour = mix(petal, vec3(...colours.dark), isStem) as unknown as Vec3;
    through = mix(petal, vec3(...colours.through), isStem) as unknown as Vec3;
    shade = float(1) as unknown as Float;
  }
  if (kind in HABITS) {
    // A pale rib, and a bloom of wax in patches.
    const rib = smoothstep(float(0.35), float(0.85), tint.x);
    const wax = smoothstep(float(-0.2), float(0.5), cloud(9, 13));
    colour = mix(mix(colour, colour.mul(vec3(0.85, 1, 1.25)), wax.mul(0.6)), vec3(0.36, 0.43, 0.24), rib.mul(0.55)) as unknown as Vec3;
  }
  const material = leafMaterial(colour, through, colours.strength ?? 1.4, shade);
  const upward = normalize(normalWorldGeometry.mul(normalWorldGeometry.y.sign()).add(vec3(0, 0.7, 0)));
  material.normalNode = normalize(cameraViewMatrix.transformDirection(upward)) as never;
  const geometry = kind === 'fern' ? fern(seed) : kind === 'bracken' ? bracken(seed) : kind === 'herb' ? herb(seed) : kind in HABITS ? cabbage(seed, HABITS[kind as CabbageKind]) : kind === 'leek' ? leek(seed) : kind === 'bean' ? bean(seed) : kind === 'daisy' ? flower(9, 0.12) : flower(5, 0.1);
  const mesh = new InstancedMesh(geometry, material, plants.length);
  for (const [index, { at, size, turn, tilt = [0, 0] }] of plants.entries()) {
    const lean = new Quaternion().setFromUnitVectors(UP, new Vector3(tilt[0], 1, tilt[1]).normalize());
    const spin = new Quaternion().setFromAxisAngle(UP, turn);
    const wide = isFlower ? head * (0.8 + 0.4 * ((index * 0.618) % 1)) : size;
    mesh.setMatrixAt(index, new Matrix4().compose(new Vector3(...at), lean.multiply(spin), new Vector3(wide, size, wide)));
  }
  stage.put(mesh);
}

interface Habit {
  /** Loose leaves, how widely they lie open, and how far the inner ones close, 0 to 1. */
  leaves: number;
  open: number;
  closing: number;
  /** Radius of its head as a share of its width; 0 has not hearted yet. */
  heart: number;
  /** How much of its leaves slugs have had. */
  eaten: number;
  /** How limply the outer leaves hang. */
  limp: number;
}

/** Cabbages at every age: a young rosette, one closing, a hard white head, an old one in rags, and one that never throve. */
const HABITS = {
  rosette: { leaves: 11, open: 1.05, closing: 0.25, heart: 0, eaten: 0.1, limp: 0.1 },
  cabbage: { leaves: 19, open: 1, closing: 0.8, heart: 0.13, eaten: 0.3, limp: 0.1 },
  hearted: { leaves: 17, open: 0.98, closing: 0.42, heart: 0.215, eaten: 0.3, limp: 0.15 },
  ragged: { leaves: 16, open: 1.08, closing: 0.45, heart: 0.14, eaten: 0.75, limp: 0.35 },
  stunted: { leaves: 10, open: 0.88, closing: 0.6, heart: 0, eaten: 0.55, limp: 0.35 }
} as const satisfies Record<string, Habit>;

export type CabbageKind = keyof typeof HABITS;

/** A cabbage a unit across: loose outer leaves lying open round what it has made of a head. */
function cabbage(seed: number, habit: Habit): BufferGeometry {
  const random = new Random(seed);
  const leaves = new Leaves();
  const twist = random.between(2.1, 2.6);
  const [rows, columns] = [18, 12];
  for (let leaf = 0; leaf < habit.leaves; leaf += 1) {
    const ring = leaf / (habit.leaves - 1) * habit.closing;
    const heading = leaf * twist + random.around(0.4);
    const [out, side] = [new Vector3(Math.cos(heading), 0, Math.sin(heading)), new Vector3(-Math.sin(heading), 0, Math.cos(heading))];
    const [long, tone] = [(0.52 * (1 + random.around(0.22) * (1 - ring)) - 0.24 * ring) * (1 + (habit.open - 1) * (1 - ring)), random.next()];
    const steep = 0.42 + random.around(0.24) * (1 - ring) + 1.5 * ring - habit.limp * 0.22 * (1 - ring);
    const fall = 0.62 - 0.3 * ring + habit.limp * 0.45 * (1 - ring) * random.between(0.5, 1.3);
    const wave = random.between(0, 6);
    // Mouthfuls out of the rim: which side, how far along, how long and how deep.
    const bites = Array.from({ length: Math.round(habit.eaten * random.between(1, 7) * (1 - ring * 0.7)) }, () => [random.next() < 0.5 ? -1 : 1, random.between(0.25, 1), random.between(0.045, 0.13), random.between(0.2, 0.75)] as const);
    let before: number[] | null = null;
    for (let row = 0; row <= rows; row += 1) {
      const t = row / rows;
      const middle = out.clone().multiplyScalar(long * (0.06 + t * (1 - 0.62 * ring) - 0.36 * ring * t * t)).addScaledVector(UP, 0.05 + long * (steep * t * 0.9 - fall * t * t));
      // A stalk at first, then a broad round blade.
      const wide = long * (0.1 + 0.56 * Math.sin(Math.min(Math.max(t * 1.02 - 0.14, 0) + 0.06, 0.985) * Math.PI) ** 0.55 * Math.min(t * 5, 1));
      const line = Array.from({ length: columns + 1 }, (_, column) => {
        const s = column / columns * 2 - 1;
        const frill = (Math.sin(s * 7 + t * 9 + wave) * 0.028 + Math.sin(s * 15 - t * 13 + wave * 3) * 0.014) * (Math.abs(s) * 0.7 + t * t);
        const blister = 0.01 * Math.sin((Math.abs(s) * 1.6 - t) * 21) * (1 - ring * 0.5) * Math.min(Math.abs(s) * 3, 1);
        let rim = 1 - 0.06 * Math.max(Math.sin(t * 17 + wave * 5 + (s > 0 ? 2 : 0)), 0) * Math.abs(s) ** 3;
        for (const [hand, along, length, deep] of bites) if (hand * s > 0) rim *= 1 - deep * Math.sqrt(Math.max(1 - ((t - along) / length) ** 2, 0)) * Math.min(Math.abs(s) * 1.4, 1);
        return leaves.point(middle.clone().addScaledVector(side, s * wide * rim).addScaledVector(UP, Math.abs(s * rim) ** 2 * wide * (0.34 + 0.3 * ring) + frill + blister).addScaledVector(out, -s * s * wide * 0.3 * ring), tone * 0.5 + (column === columns / 2 ? 0.9 : column % 3 === 0 ? 0.25 : 0), Math.max(Math.abs(s) * 0.8, t) * (1 - ring * 0.35));
      });
      if (before !== null) for (let column = 0; column < columns; column += 1) leaves.face(before[column]!, before[column + 1]!, line[column + 1]!, line[column]!);
      before = line;
    }
  }
  // The head: a few great leaves folded one over another from different sides, the lip of each standing off a little.
  const wraps = habit.heart === 0 ? 0 : 6;
  const lean = new Vector3(random.around(0.2), 1, random.around(0.2)).normalize();
  for (let wrap = 0; wrap < wraps; wrap += 1) {
    const heading = wrap * 2.2 + random.around(0.5);
    const [spread, over, tone, wave] = [random.between(1.25, 1.75), wrap < 2 ? random.between(0.5, 0.8) : random.between(-0.35, 0.65), random.next(), random.between(0, 6)];
    const shell = habit.heart * (0.86 + 0.05 * wrap);
    let before: number[] | null = null;
    for (let row = 0; row <= 18; row += 1) {
      const t = row / 18;
      const line = Array.from({ length: 23 }, (_, column) => {
        const s = column / 11 - 1;
        // From under the head up its side and over the crown; the tip is round, so the sides stop short of it.
        const polar = 2.3 - (2.3 + over) * t * (1 - 0.3 * s * s);
        const lip = Math.max(Math.abs(s) ** 5, t ** 6 * 0.8);
        const veins = Math.sin((t * 1.25 - Math.abs(s) * 0.95) * 22);
        const radius = shell * (1 + lip * (0.2 + 0.09 * Math.sin(s * 8 + t * 10 + wave)) - 0.014 * veins * Math.min(Math.abs(s) * 4, 1) + 0.035 * Math.sin(s * 3 + t * 5 + wave));
        const round = heading + s * spread * (0.55 + 0.45 * Math.sin(Math.min(t + 0.12, 1) * Math.PI)) + 0.25 * t;
        const flat = Math.sin(polar);
        const at = new Vector3(Math.cos(round) * flat * radius, Math.cos(polar) * radius * 0.78, Math.sin(round) * flat * radius);
        at.addScaledVector(lean, 0.075 + habit.heart * 0.5);
        const rib = Math.abs(s) < 0.05 ? 0.72 * (1 - t * 0.7) : veins > 0.86 ? 0.5 : 0;
        return leaves.point(at, tone * 0.3 + rib, 0.5 + 0.4 * lip + 0.15 * t);
      });
      if (before !== null) for (let column = 0; column < 22; column += 1) leaves.face(before[column]!, before[column + 1]!, line[column + 1]!, line[column]!);
      before = line;
    }
  }
  return leaves.geometry();
}

/** A leek or an onion top half a metre tall: a fan of long folded straps. */
function leek(seed: number): BufferGeometry {
  const random = new Random(seed);
  const leaves = new Leaves();
  for (let leaf = 0; leaf < 9; leaf += 1) {
    const heading = (leaf % 2) * Math.PI + random.around(0.75);
    const [out, side] = [new Vector3(Math.cos(heading), 0, Math.sin(heading)), new Vector3(-Math.sin(heading), 0, Math.cos(heading))];
    const [tall, bow, tone] = [random.between(0.34, 0.6), random.between(0.1, 0.42), random.next()];
    let before: number[] | null = null;
    for (let row = 0; row <= 7; row += 1) {
      const t = row / 7;
      const middle = out.clone().multiplyScalar(bow * t * t).addScaledVector(UP, tall * (t - bow * 1.1 * t ** 3));
      const wide = 0.021 * (1 - t ** 2.4) + 0.001;
      const line = [-1, 0, 1].map((s) => leaves.point(middle.clone().addScaledVector(side, s * wide).addScaledVector(out, -Math.abs(s) * wide * 0.7), tone * 0.6, t));
      if (before !== null) for (const column of [0, 1]) leaves.face(before[column]!, before[column + 1]!, line[column + 1]!, line[column]!);
      before = line;
    }
  }
  return leaves.geometry();
}

/** A bean plant a unit tall, wound round a pole that stands at the origin: a twining stem, a stalk to every leaf, and pods. */
function bean(seed: number): BufferGeometry {
  const random = new Random(seed);
  const leaves = new Leaves();
  const [turns, start] = [random.between(5, 7), random.between(0, 6.28)];
  const stem = (t: number): Vector3 => {
    const angle = start + t * turns * Math.PI * 2;
    const from = 0.019 + 0.045 * Math.max(0.06 - t, 0) / 0.06;
    return new Vector3(Math.cos(angle) * from, t, Math.sin(angle) * from);
  };
  /** A thin round stalk, three-sided, from one place to another. */
  const stalk = (path: readonly Vector3[], thick: (t: number) => number, tone: number): void => {
    let before: number[] | null = null;
    for (const [index, at] of path.entries()) {
      const ahead = path[Math.min(index + 1, path.length - 1)]!.clone().sub(path[Math.max(index - 1, 0)]!).normalize();
      const over = new Vector3(0.31, 0.2, -0.93).cross(ahead).normalize();
      const across = new Vector3().crossVectors(ahead, over);
      const girth = thick(index / (path.length - 1));
      const ring = [0, 1, 2].map((corner) => leaves.point(at.clone().addScaledVector(over, Math.cos(corner * 2.094) * girth).addScaledVector(across, Math.sin(corner * 2.094) * girth), tone, 0.12));
      if (before !== null) for (let corner = 0; corner < 3; corner += 1) leaves.face(before[corner]!, before[(corner + 1) % 3]!, ring[(corner + 1) % 3]!, ring[corner]!);
      before = ring;
    }
  };
  stalk(Array.from({ length: 78 }, (_, index) => stem(index / 77)), (t) => 0.0042 - t * 0.0024, 0.3);
  const count = 86;
  for (let index = 0; index < count; index += 1) {
    const high = ((index + random.next()) / count) ** 0.85 * 0.99;
    const root = stem(high);
    // Each leaf stands out from the side of the pole its stem is on.
    const heading = Math.atan2(root.z, root.x) + random.around(0.9);
    const out = new Vector3(Math.cos(heading), 0, Math.sin(heading));
    const reach = random.between(0.03, 0.135) * (1.25 - high * 0.6);
    const base = root.clone().addScaledVector(out, reach).addScaledVector(UP, reach * random.between(0.15, 0.65));
    stalk([root, root.clone().lerp(base, 0.5).addScaledVector(UP, reach * 0.16), base], (t) => 0.0013 - t * 0.0004, 0.45);
    const tone = random.next();
    const long = random.between(0.028, 0.047) * (1.2 - high * 0.4);
    const droop = random.between(0.25, 0.75);
    for (const turn of [-1.25, 0, 1.25]) {
      const ahead = new Vector3(Math.cos(heading + turn), -droop, Math.sin(heading + turn));
      const side = new Vector3(-Math.sin(heading + turn), 0, Math.cos(heading + turn));
      // The middle leaflet stands off on a longer stalk than its fellows.
      const from = base.clone().addScaledVector(ahead, turn === 0 ? long * 0.3 : long * 0.06);
      let before: number[] = [leaves.point(from, tone, 0.35)];
      if (turn === 0) leaves.face(leaves.point(base.clone().addScaledVector(side, 0.0014), 0.4, 0.12), leaves.point(base.clone().addScaledVector(side, -0.0014), 0.4, 0.12), before[0]!);
      for (const [t, wide] of [[0.2, 0.34], [0.45, 0.38], [0.75, 0.2]] as const) {
        const rib = from.clone().addScaledVector(ahead, long * t).addScaledVector(UP, -long * t * t * 0.35);
        const row = [-1, 0, 1].map((hand) => leaves.point(rib.clone().addScaledVector(side, hand * wide * long).addScaledVector(UP, Math.abs(hand) * long * 0.1), tone, 0.35 + t * 0.45 + Math.abs(hand) * 0.2));
        if (before.length === 1) leaves.face(before[0]!, row[0]!, row[1]!, row[2]!);
        else for (const column of [0, 1]) leaves.face(before[column]!, before[column + 1]!, row[column + 1]!, row[column]!);
        before = row;
      }
      const tip = leaves.point(from.clone().addScaledVector(ahead, long).addScaledVector(UP, -long * 0.35), tone, 1);
      leaves.face(before[0]!, before[1]!, tip);
      leaves.face(before[1]!, before[2]!, tip);
    }
    if (index % 9 !== 1 || high > 0.85) continue;
    // Pods hang in twos from the same joints.
    for (const hand of [-1, 1]) {
      const top = root.clone().addScaledVector(out, 0.018).add(new Vector3(-out.z * hand * 0.012, -0.006, out.x * hand * 0.012));
      const hang = random.between(0.055, 0.095);
      stalk([root, top, top.clone().addScaledVector(UP, -hang * 0.5).addScaledVector(out, 0.007), top.clone().addScaledVector(UP, -hang)], (t) => t < 0.1 ? 0.001 : 0.0052 * Math.sin(Math.min(t * 0.9 + 0.08, 1) * Math.PI) ** 0.7 + 0.0006, 1);
    }
  }
  return leaves.geometry();
}
