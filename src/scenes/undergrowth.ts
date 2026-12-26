import { BufferAttribute, BufferGeometry, DoubleSide, InstancedMesh, Matrix4, MeshSSSNodeMaterial, Quaternion, Vector3 } from 'three/webgpu';
import { attribute, cameraViewMatrix, float, mix, normalWorldGeometry, normalize, positionGeometry, smoothstep, varying, vec3 } from 'three/tsl';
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
    const pairs = 17;
    for (let pair = 0; pair <= pairs; pair += 1) {
      const t = 0.16 + 0.84 * pair / pairs;
      const centre = spine(t);
      const ahead = spine(t + 0.03).sub(centre).normalize();
      if (pair < pairs) {
        // The stalk.
        const next = spine(t + 0.84 / pairs);
        leaves.face(leaves.point(centre.clone().addScaledVector(side, 0.0022), 0, 0.1), leaves.point(centre.clone().addScaledVector(side, -0.0022), 0, 0.1), leaves.point(next, 0, 0.1));
      }
      // Broad at the foot and narrowing to the tip, with daylight between one leaflet and the next.
      const length = (0.2 * Math.min(1, 0.62 + (t - 0.16) * 3) * (1 - ((t - 0.16) / 0.86) ** 1.5) ** 0.85 + 0.012) * random.between(0.8, 1.14);
      for (const hand of [-1, 1]) {
        const away = side.clone().multiplyScalar(hand).addScaledVector(ahead, 0.38 + random.around(0.14)).addScaledVector(UP, -0.02 + random.around(0.24)).normalize();
        const [sink, shade] = [random.between(0.12, 0.6), random.around(0.22)];
        const rib = (s: number): Vector3 => centre.clone().addScaledVector(away, length * s).addScaledVector(UP, -length * sink * s * s);
        const lobes = Math.max(3, Math.round(length * 84));
        const across = new Vector3().crossVectors(away, UP).normalize();
        for (let lobe = 0; lobe < lobes; lobe += 1) {
          const [s, end] = [lobe / lobes, (lobe + 1.1) / lobes];
          const long = 0.0245 * (1 - s) ** 0.6 * Math.min(length * 9, 1) + 0.0025;
          const [a, b] = [leaves.point(rib(s), tone, t * 0.32 - 0.18 + shade), leaves.point(rib(Math.min(end, 1)), tone, t * 0.32 - 0.18 + shade)];
          for (const edge of [-1, 1]) leaves.face(a, b, leaves.point(rib(Math.min(s + 0.75 / lobes, 1)).addScaledVector(across, edge * long).addScaledVector(UP, -long * 0.6), tone, 0.6 + t * 0.6 + shade));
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

export type PlantKind = 'fern' | 'bracken' | 'herb' | 'daisy' | 'bell' | 'cabbage' | 'leek' | 'bean';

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
  const own = stage.lot.mul(0.618).fract() as unknown as Float;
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
  if (kind === 'cabbage') {
    // A pale rib, and a bloom of wax in patches.
    const rib = smoothstep(float(0.35), float(0.85), tint.x);
    const wax = smoothstep(float(-0.2), float(0.5), cloud(9, 13));
    colour = mix(mix(colour, colour.mul(vec3(0.85, 1, 1.25)), wax.mul(0.6)), vec3(0.36, 0.43, 0.24), rib.mul(0.55)) as unknown as Vec3;
  }
  const material = leafMaterial(colour, through, colours.strength ?? 1.4, shade);
  const upward = normalize(normalWorldGeometry.mul(normalWorldGeometry.y.sign()).add(vec3(0, 0.7, 0)));
  material.normalNode = normalize(cameraViewMatrix.transformDirection(upward)) as never;
  const geometry = kind === 'fern' ? fern(seed) : kind === 'bracken' ? bracken(seed) : kind === 'herb' ? herb(seed) : kind === 'cabbage' ? cabbage(seed) : kind === 'leek' ? leek(seed) : kind === 'bean' ? bean(seed) : kind === 'daisy' ? flower(9, 0.12) : flower(5, 0.1);
  const mesh = new InstancedMesh(geometry, material, plants.length);
  for (const [index, { at, size, turn, tilt = [0, 0] }] of plants.entries()) {
    const lean = new Quaternion().setFromUnitVectors(UP, new Vector3(tilt[0], 1, tilt[1]).normalize());
    const spin = new Quaternion().setFromAxisAngle(UP, turn);
    const wide = isFlower ? head * (0.8 + 0.4 * ((index * 0.618) % 1)) : size;
    mesh.setMatrixAt(index, new Matrix4().compose(new Vector3(...at), lean.multiply(spin), new Vector3(wide, size, wide)));
  }
  stage.put(mesh);
}

/** A cabbage a unit across: loose outer leaves lying open round a tight head. */
function cabbage(seed: number): BufferGeometry {
  const random = new Random(seed);
  const leaves = new Leaves();
  // Some have hearted up and some still stand open; the outer leaves are the worse for slugs and weather.
  const [count, open, twist] = [Math.round(random.between(18, 25)), random.between(0.8, 1.25), random.between(2.1, 2.6)];
  for (let leaf = 0; leaf < count; leaf += 1) {
    const ring = leaf / (count - 1);
    const heading = leaf * twist + random.around(0.4);
    const [out, side] = [new Vector3(Math.cos(heading), 0, Math.sin(heading)), new Vector3(-Math.sin(heading), 0, Math.cos(heading))];
    const [long, tone] = [(0.52 * (1 + random.around(0.2) * (1 - ring)) - 0.24 * ring) * (1 + (open - 1) * (1 - ring)), random.next()];
    const eaten = ring < 0.55 ? random.between(0.05, 0.3) : 0.03;
    // Outer leaves arch out and down; the innermost close over the heart.
    const steep = (0.35 + random.around(0.22) * (1 - ring)) + 1.5 * ring;
    const wave = random.between(0, 6);
    let before: number[] | null = null;
    for (let row = 0; row <= 10; row += 1) {
      const t = row / 10;
      const middle = out.clone().multiplyScalar(long * (0.06 + t * (1 - 0.62 * ring) - 0.36 * ring * t * t)).addScaledVector(UP, 0.05 + long * (steep * t * 0.85 - (0.75 - 0.35 * ring) * t * t));
      const wide = long * 0.62 * Math.sin(Math.min(t * 0.86 + 0.12, 1) * Math.PI) ** 0.6;
      const line = Array.from({ length: 13 }, (_, column) => {
        const s = column / 6 - 1;
        const frill = (Math.sin(s * 7 + t * 9 + wave) * 0.028 + Math.sin(s * 15 - t * 13 + wave * 3) * 0.012) * (Math.abs(s) * 0.7 + t * t);
        // Veins sink, the blade between them blisters, and the rim is torn.
        const blister = 0.011 * Math.sin((Math.abs(s) * 1.6 - t) * 21) * (1 - ring * 0.5) * Math.min(Math.abs(s) * 3, 1);
        const rim = 1 - eaten * Math.max(Math.sin(t * 17 + wave * 5 + (s > 0 ? 2 : 0)), 0) * Math.abs(s) ** 3;
        return leaves.point(middle.clone().addScaledVector(side, s * wide * rim).addScaledVector(UP, s * s * wide * (0.32 + 0.3 * ring) + frill + blister).addScaledVector(out, -s * s * wide * 0.3 * ring), tone * 0.5 + (column === 6 ? 0.9 : column % 3 === 0 ? 0.25 : 0), Math.max(Math.abs(s) * 0.8, t) * (1 - ring * 0.35));
      });
      if (before !== null) for (let column = 0; column < 12; column += 1) leaves.face(before[column]!, before[column + 1]!, line[column + 1]!, line[column]!);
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

/** A bean plant a unit tall, wound round a pole that stands at the origin. */
function bean(seed: number): BufferGeometry {
  const random = new Random(seed);
  const leaves = new Leaves();
  for (let stalk = 0; stalk < 46; stalk += 1) {
    const high = ((stalk + random.next()) / 46) ** 0.85;
    const heading = stalk * 2.4 + random.around(0.4);
    const reach = random.between(0.05, 0.15) * (1.2 - high * 0.6);
    const base = new Vector3(Math.cos(heading) * reach, high, Math.sin(heading) * reach);
    const tone = random.next();
    for (const turn of [-1.15, 0, 1.15]) {
      const [out, side] = [new Vector3(Math.cos(heading + turn), -0.35, Math.sin(heading + turn)), new Vector3(-Math.sin(heading + turn), 0, Math.cos(heading + turn))];
      const long = random.between(0.055, 0.085) * (1.15 - high * 0.45);
      const [root, tip] = [leaves.point(base, tone, high), leaves.point(base.clone().addScaledVector(out, long), tone, 1)];
      const rib = leaves.point(base.clone().addScaledVector(out, long * 0.42).addScaledVector(UP, -long * 0.1), tone, high);
      for (const hand of [-1, 1]) {
        const edge = leaves.point(base.clone().addScaledVector(out, long * 0.36).addScaledVector(side, hand * long * 0.42).addScaledVector(UP, long * 0.08), tone, high);
        leaves.face(root, edge, rib);
        leaves.face(rib, edge, tip);
      }
    }
  }
  return leaves.geometry();
}
