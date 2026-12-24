import { BufferAttribute, DoubleSide, InstancedBufferAttribute, InstancedBufferGeometry, Mesh, MeshSSSNodeMaterial, type MeshStandardNodeMaterial } from 'three/webgpu';
import { attribute, cameraViewMatrix, cos, cross, float, mix, normalize, positionLocal, sin, smoothstep, varying, vec3 } from 'three/tsl';
import type { Float, Vec3, Vec4 } from '../surface/nodes/types';
import { drift } from './layers';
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
}

const ROWS = 7;

/** Separate curved, tapering, creased blades, bent in the vertex shader. */
export function plantGrass(stage: SceneStage, blades: readonly Blade[], colours: GrassColours, casts = true): void {
  const geometry = new InstancedBufferGeometry();
  const points: number[] = [];
  const indices: number[] = [];
  for (let row = 0; row <= ROWS; row += 1) points.push(-1, row / ROWS, 0, 0, row / ROWS, 0, 1, row / ROWS, 0);
  for (let row = 0; row < ROWS; row += 1) {
    for (const side of [0, 1]) {
      const a = row * 3 + side;
      indices.push(a, a + 1, a + 4, a, a + 4, a + 3);
    }
  }
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(points), 3));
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

  const dress = (material: MeshStandardNodeMaterial): void => {
    const root = attribute('root', 'vec4') as unknown as Vec4;
    const form = attribute('form', 'vec4') as unknown as Vec4;
    const t = positionLocal.y as unknown as Float;
    const side = positionLocal.x as unknown as Float;
    const towards = vec3(cos(form.x), 0, sin(form.x));
    const across = vec3(sin(form.x).negate(), 0, cos(form.x));
    const reach = form.y.mul(root.w);
    const width = form.z.mul(float(1).sub(t.pow(1.7))).mul(smoothstep(float(-0.25), float(0.3), t));
    material.positionNode = root.xyz
      .add(towards.mul(reach.mul(t).mul(t)))
      .add(vec3(0, 1, 0).mul(root.w.mul(t.sub(form.y.mul(form.y).mul(0.42).mul(t).mul(t)))))
      .add(across.mul(side.mul(width)))
      .add(towards.mul(side.abs().mul(width).mul(0.45)));
    const climb = normalize(towards.mul(reach.mul(t).mul(2)).add(vec3(0, 1, 0).mul(root.w)));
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
  if (colours.through === undefined) {
    stage.add(geometry, dress, casts);
    return;
  }
  const thin = new MeshSSSNodeMaterial();
  dress(thin);
  thin.thicknessColorNode = vec3(...colours.through).mul(smoothstep(float(0), float(0.8), varying(positionLocal.y as unknown as Float))) as never;
  thin.thicknessDistortionNode = float(0.2) as never;
  thin.thicknessAmbientNode = float(0.06) as never;
  thin.thicknessAttenuationNode = float(1) as never;
  thin.thicknessPowerNode = float(3) as never;
  thin.thicknessScaleNode = float(1.6) as never;
  stage.put(new Mesh(geometry, thin), casts);
}
