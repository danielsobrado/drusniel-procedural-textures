import { Box3, BufferAttribute, DoubleSide, InstancedBufferAttribute, InstancedBufferGeometry, Mesh, MeshSSSNodeMaterial, Sphere, Vector3, MeshStandardNodeMaterial } from 'three/webgpu';
import { attribute, cameraPosition, cameraViewMatrix, cos, cross, float, mix, normalize, positionLocal, sin, smoothstep, varying, vec3 } from 'three/tsl';
import type { Float, Vec3, Vec4 } from '../surface/nodes/types';
import { drift } from './layers';
import type { Random } from '../shapes/noise';
import { bunches } from './parts';
import type { SceneStage, Triple } from './stage';

export interface Blade {
  root: Triple;
  height: number;
  /** Direction it leans, in radians, and how far: 0 upright, 1 bowed right over. */
  heading: number;
  lean: number;
  width: number;
  /** 0 to 1: which of its neighbours' colours it takes. */
  tone: number;
}

export interface GrassColours {
  root: Triple;
  middle: Triple;
  tip: Triple;
  dry: Triple;
  dryness: number;
  /** Sunlight coming through the blade. */
  glow: number;
  /** Colour that sun behind a blade shines through it with; left out, blades are opaque. */
  through?: Triple;
  /** Half the least width a blade is drawn with, as a share of its distance, so that one seen edge-on does not break up into dots. */
  hairline?: number;
  /** Segments in a blade; left out, seven. Three will do for grass that is some way off. */
  rows?: number;
}

const ROWS = 7;
/** Among thousands of blades one that strays does not show: what it strays counts for so much less. */
const LENIENCE = 0.5;

/** The blade all others are bent from, and simpler versions of it: without its crease, then with fewer and fewer segments. `gap` is the longest of those. */
function straight(rows: number): { points: BufferAttribute; indices: number[]; versions: Array<{ first: number; count: number; gap: number }> } {
  const points: number[] = [];
  const indices: number[] = [];
  for (let row = 0; row <= rows; row += 1) points.push(-1, row / rows, 0, 0, row / rows, 0, 1, row / rows, 0);
  for (let row = 0; row < rows; row += 1) {
    for (const side of [0, 1]) {
      const a = row * 3 + side;
      indices.push(a, a + 1, a + 4, a, a + 4, a + 3);
    }
  }
  const versions = [{ first: 0, count: indices.length, gap: 0 }];
  for (const segments of [rows, Math.ceil(rows / 2), 2]) {
    if (segments > rows || (versions.length > 1 && segments * 6 >= versions.at(-1)!.count)) continue;
    const first = indices.length;
    const stops = Array.from({ length: segments + 1 }, (_, stop) => Math.round(stop / segments * rows));
    let gap = 0;
    for (let stop = 0; stop < segments; stop += 1) {
      const [a, d] = [stops[stop]! * 3, stops[stop + 1]! * 3];
      gap = Math.max(gap, (d - a) / 3 / rows);
      indices.push(a, a + 2, d + 2, a, d + 2, d);
    }
    versions.push({ first, count: indices.length - first, gap });
  }
  return { points: new BufferAttribute(new Float32Array(points), 3), indices, versions };
}

function sheaf(blades: readonly Blade[], rows: number): InstancedBufferGeometry {
  const geometry = new InstancedBufferGeometry();
  const { points, indices, versions } = straight(rows);
  geometry.setAttribute('position', points);
  geometry.setIndex(indices);
  const roots = new Float32Array(blades.length * 4);
  const forms = new Float32Array(blades.length * 4);
  blades.forEach((blade, index) => {
    roots.set([...blade.root, blade.height], index * 4);
    forms.set([blade.heading, blade.lean, blade.width, blade.tone], index * 4);
  });
  geometry.setAttribute('root', new InstancedBufferAttribute(roots, 4));
  geometry.setAttribute('form', new InstancedBufferAttribute(forms, 4));
  geometry.instanceCount = blades.length;
  // Blades are bent in the shader, so their bounds are worked out from their roots.
  const bounds = new Box3();
  const root = new Vector3();
  for (const blade of blades) bounds.expandByPoint(root.set(...blade.root));
  // A blade bows as the square of its length, which says how far a straight segment strays from it.
  // Four in five blades are no larger than the one it is reckoned for.
  const usual = (sizes: Float64Array): number => sizes.sort()[Math.floor(sizes.length * 0.8)] ?? 0;
  const [bow, crease] = [usual(Float64Array.from(blades, ({ lean, height }) => lean * height)), usual(Float64Array.from(blades, ({ width }) => width * 0.45))];
  geometry.userData.levels = versions.map(({ first, count, gap }) => ({ first, count, error: gap === 0 ? 0 : Math.max(crease, bow * gap * gap / 4) * LENIENCE }));
  geometry.boundingBox = bounds.clone();
  geometry.boundingSphere = bounds.expandByScalar(1).getBoundingSphere(new Sphere());
  return geometry;
}

/** Places strewn all round `centre` out to `far` metres, thinning with distance: [x, z, metres away]. */
export function* strewn(random: Random, count: number, [cx, cz]: readonly [number, number], near: number, far: number, thinning = 1): Generator<readonly [number, number, number]> {
  for (let index = 0; index < count; index += 1) {
    const [angle, away] = [random.between(0, Math.PI * 2), near + (far - near) * random.next() ** thinning];
    yield [cx + Math.cos(angle) * away, cz + Math.sin(angle) * away, away];
  }
}

/** Separate curved, tapering, creased blades, bent in the vertex shader. Grass that lies all round `about` is split into parts, so that what is out of sight costs nothing. */
export function plantGrass(stage: SceneStage, blades: readonly Blade[], colours: GrassColours, casts = true, about?: readonly [number, number]): void {
  const parts = new Map<number, Blade[]>();
  const weight = (colours.rows ?? ROWS) * 4;
  if (about === undefined && blades.length * weight > stage.most) {
    for (const [part, bunch] of bunches(Float32Array.from(blades.flatMap(({ root }) => root)), blades.length, weight, stage.most).entries()) parts.set(part, Array.from(bunch, (index) => blades[index]!));
  } else for (const blade of blades) {
    const [dx, dz] = about === undefined ? [0, 0] : [blade.root[0] - about[0], blade.root[2] - about[1]];
    const away = Math.hypot(dx, dz);
    const part = about === undefined ? 0 : Math.floor((Math.atan2(dz, dx) / Math.PI + 1) * 7.999) + 16 * (away < 4 ? 0 : away < 10 ? 1 : away < 26 ? 2 : 3);
    const bunch = parts.get(part);
    if (bunch === undefined) parts.set(part, [blade]);
    else bunch.push(blade);
  }
  const dress = (material: MeshStandardNodeMaterial): void => {
    const base = attribute('root', 'vec4') as unknown as Vec4;
    const form = attribute('form', 'vec4') as unknown as Vec4;
    const t = positionLocal.y as unknown as Float;
    const side = positionLocal.x as unknown as Float;
    const towards = vec3(cos(form.x), 0, sin(form.x));
    const across = vec3(sin(form.x).negate(), 0, cos(form.x));
    const reach = form.y.mul(base.w);
    const width = form.z.mul(float(1).sub(t.pow(1.7))).mul(smoothstep(float(-0.25), float(0.3), t));
    material.positionNode = base.xyz
      .add(towards.mul(reach.mul(t).mul(t)))
      .add(vec3(0, 1, 0).mul(base.w.mul(t.sub(form.y.mul(form.y).mul(0.42).mul(t).mul(t)))))
      .add(across.mul(side.mul(width)))
      .add(towards.mul(side.abs().mul(width).mul(0.45)));
    const climb = normalize(towards.mul(reach.mul(t).mul(2)).add(vec3(0, 1, 0).mul(base.w)));
    if (colours.hairline !== undefined) {
      const middle = base.xyz.add(towards.mul(reach.mul(t).mul(t))).add(vec3(0, 1, 0).mul(base.w.mul(t.sub(form.y.mul(form.y).mul(0.42).mul(t).mul(t)))));
      const sight = cameraPosition.sub(middle);
      const sideways = normalize(cross(climb, sight));
      const least = sight.length().mul(colours.hairline).mul(smoothstep(float(1), float(0.93), t));
      material.positionNode = (material.positionNode as unknown as Vec3).add(sideways.mul(side).mul(least).mul(sideways.dot(across).greaterThanEqual(0).select(float(1), float(-1))));
    }
    const face = normalize(cross(across, climb)).add(across.mul(side).mul(0.55));
    const upright = varying(normalize(face.mul(0.75).add(vec3(0, 0.8, 0)))) as unknown as Vec3;
    material.normalNode = normalize(cameraViewMatrix.transformDirection(normalize(upright))) as never;
    const along = varying(t) as unknown as Float;
    const tone = varying(form.w) as unknown as Float;
    const patch = drift(0.55, 3).mul(0.5).add(0.5);
    const green = mix(vec3(...colours.middle), vec3(...colours.tip), smoothstep(float(0.35), float(1), along.add(tone.mul(0.5).sub(0.25))));
    const live = mix(vec3(...colours.root), green, smoothstep(float(0), float(0.55), along)).mul(tone.mul(0.5).add(0.72));
    const parched = smoothstep(float(1 - colours.dryness), float(1.05 - colours.dryness * 0.6), tone.mul(0.7).add(patch.mul(0.5)));
    const colour = mix(live, vec3(...colours.dry).mul(along.mul(0.75).add(0.3)), parched) as unknown as Vec3;
    material.colorNode = colour;
    material.emissiveNode = colour.mul(along.mul(0.8).add(0.2).mul(colours.glow));
    material.aoNode = smoothstep(float(-0.1), float(0.6), along).mul(0.6).add(0.4);
    material.roughness = 0.62;
    material.side = DoubleSide;
  };
  const thin = colours.through === undefined ? new MeshStandardNodeMaterial() : new MeshSSSNodeMaterial();
  dress(thin);
  for (const bunch of parts.values()) stage.put(new Mesh(sheaf(bunch, colours.rows ?? ROWS), thin), casts);
  if (!(thin instanceof MeshSSSNodeMaterial) || colours.through === undefined) return;
  thin.thicknessColorNode = vec3(...colours.through).mul(smoothstep(float(0), float(0.8), varying(positionLocal.y as unknown as Float))) as never;
  thin.thicknessDistortionNode = float(0.2) as never;
  thin.thicknessAmbientNode = float(0.06) as never;
  thin.thicknessAttenuationNode = float(1) as never;
  thin.thicknessPowerNode = float(3) as never;
  thin.thicknessScaleNode = float(1.6) as never;
}
