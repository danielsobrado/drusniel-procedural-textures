import { Color, type MeshStandardNodeMaterial, type Node, type UniformNode } from 'three/webgpu';
import { float, mix, uniform, vec3 } from 'three/tsl';
import type { Float, Vec2, Vec3 } from '../surface/nodes/types';
import { LAYERS } from './catalogue/index';
import { LAYER_DEFAULTS, LAYER_SETS } from './generated/layerConfig';
import type { SurfaceInputs } from './inputs';
import type { Dressing, LayerBuilder, LayerId, Settings } from './Layer';
import type { LayerTextures } from './LayerTextures';
import { Site, tilt, type LayerPlacement } from './Site';

/** A setting is a value, which becomes a uniform, or the host's own node: a mask, a per-instance attribute. */
export type LayerSetting<Value> = (Value extends number ? number : string) | Node;

export type LayerUse<Id extends LayerId = LayerId> = {
  [Key in Id]: { layer: Key } & { readonly [Name in keyof (typeof LAYER_DEFAULTS)[Key]]?: LayerSetting<(typeof LAYER_DEFAULTS)[Key][Name]> };
}[Id];

export type LayerSetId = keyof typeof LAYER_SETS;
export const LAYER_IDS = Object.freeze(Object.keys(LAYER_DEFAULTS)) as readonly LayerId[];
export const LAYER_SET_IDS = Object.freeze(Object.keys(LAYER_SETS)) as readonly LayerSetId[];

/** A named stack from the package's configuration, free to change. */
export function layerSet(id: string): LayerUse[] {
  const set = LAYER_SETS[id as LayerSetId];
  if (set === undefined) throw new Error(`Unknown layer set: ${id}.`);
  return structuredClone(set.layers) as unknown as LayerUse[];
}

export type LayerUniform = UniformNode<'float', number> | UniformNode<'color', Color>;
export type LayerUniforms = {
  readonly [Id in LayerId]?: {
    readonly [Name in keyof (typeof LAYER_DEFAULTS)[Id]]?: (typeof LAYER_DEFAULTS)[Id][Name] extends number
      ? UniformNode<'float', number> : UniformNode<'color', Color>;
  };
};

export interface DressOptions extends LayerPlacement {
  /** Laid in this order, each at most once. */
  layers: readonly LayerUse[];
  textures: LayerTextures;
}

export interface DressedSurface {
  /** Linear albedo. */
  color: Vec3;
  roughness: Float;
  metalness: Float;
  ambientOcclusion: Float;
  /** Unit view-space normal, as `normalNode` takes it. */
  normal: Vec3;
  /** Share of a pixel each layer covers, for a host's own effects: footsteps, footprints, sound. */
  coverage: Readonly<Partial<Record<LayerId, Float>>>;
  /** Every setting that was given as a value. Changing one never recompiles. */
  uniforms: LayerUniforms;
  /** Sets the nodes a standard or physical material is lit by. */
  applyTo<Material extends MeshStandardNodeMaterial>(material: Material): Material;
}

const HEX_COLOUR = /^#[0-9a-f]{6}$/iu;
const isNode = (value: unknown): value is Node => (value as Node | null)?.isNode === true;

function settingsOf(use: LayerUse): { nodes: Record<string, Node>; uniforms: Record<string, LayerUniform> } {
  const { layer, ...given } = use as LayerUse & Record<string, unknown>;
  const defaults = LAYER_DEFAULTS[layer] as Readonly<Record<string, number | string>> | undefined;
  if (defaults === undefined) throw new Error(`Unknown surface layer: ${String(layer)}.`);
  const nodes: Record<string, Node> = {};
  const uniforms: Record<string, LayerUniform> = {};
  for (const name of Object.keys(given)) {
    if (!(name in defaults)) throw new Error(`Surface layer ${layer} has no setting ${name}.`);
  }
  for (const [name, fallback] of Object.entries(defaults)) {
    const value = (given as Record<string, unknown>)[name] ?? fallback;
    if (isNode(value)) {
      nodes[name] = typeof fallback === 'number' ? float(value as never) : vec3(value as never);
      continue;
    }
    if (typeof fallback === 'number' ? !Number.isFinite(value) : !HEX_COLOUR.test(String(value))) {
      throw new Error(`Surface layer ${layer} ${name} does not accept ${String(value)}.`);
    }
    const made = (typeof value === 'number' ? uniform(value) : uniform(new Color(value as string))) as unknown as LayerUniform;
    uniforms[name] = made;
    nodes[name] = typeof fallback === 'number' ? made : vec3(made as never);
  }
  return { nodes, uniforms };
}

/** How dark the shade under a thick rim is, on the light that reaches it from all round and on all of it. */
const SKIRT_OCCLUSION = 0.55;
const SKIRT_SHADE = 0.35;

/**
 * Lays coverings over a surface, in order, and returns what a material needs to show the result.
 * A layer that is not in `layers` adds nothing to the shader.
 */
export function dressSurface(base: SurfaceInputs, { layers, textures, ...place }: DressOptions): DressedSurface {
  const site = new Site(base, place, textures);
  const coverage: Partial<Record<LayerId, Float>> = {};
  const uniforms: Partial<Record<LayerId, Record<string, LayerUniform>>> = {};
  let top: Dressing = {
    color: vec3(base.color).toVar() as unknown as Vec3,
    roughness: (base.roughness ?? float(1)) as Float,
    metalness: (base.metalness ?? float(0)) as Float,
    ambientOcclusion: (base.ambientOcclusion ?? float(1)) as Float,
    slope: site.slope
  };
  let thickness: Float | null = null;

  for (const use of layers) {
    if (coverage[use.layer] !== undefined) throw new Error(`Surface layer ${use.layer} is laid twice.`);
    const settings = settingsOf(use);
    const build = LAYERS[use.layer] as unknown as LayerBuilder<LayerId>;
    const over = build(site, settings.nodes as unknown as Settings<LayerId>, top);
    const cover = over.cover.toVar() as Float;
    const lay = <Kind extends Float | Vec2 | Vec3>(below: Kind, above: Kind | undefined): Kind =>
      above === undefined ? below : mix(below as Float, above as Float, cover).toVar() as unknown as Kind;
    let { color, ambientOcclusion } = top;
    if (over.skirt !== undefined) {
      const shade = over.skirt.mul(cover.oneMinus()).toVar();
      color = color.mul(shade.mul(SKIRT_SHADE).oneMinus()) as Vec3;
      ambientOcclusion = ambientOcclusion.mul(shade.mul(SKIRT_OCCLUSION).oneMinus()) as Float;
    }
    top = {
      color: lay(color, over.color),
      roughness: lay(top.roughness, over.roughness),
      metalness: lay(top.metalness, over.metalness),
      ambientOcclusion: lay(ambientOcclusion, over.ambientOcclusion),
      slope: lay(top.slope, over.slope)
    };
    if (over.thickness !== undefined) {
      const added = over.thickness.mul(cover);
      thickness = (thickness === null ? added : thickness.mul(cover.oneMinus()).add(added)) as Float;
    }
    coverage[use.layer] = cover;
    uniforms[use.layer] = settings.uniforms;
  }

  let slope = top.slope;
  if (thickness !== null) {
    slope = slope.add(site.rim(thickness.toVar() as Float)) as Vec2;
  }
  const normal = tilt(site.normal, slope);
  const { color, roughness, metalness, ambientOcclusion } = top;
  return Object.freeze({
    color, roughness, metalness, ambientOcclusion, normal, coverage, uniforms: uniforms as LayerUniforms,
    applyTo<Material extends MeshStandardNodeMaterial>(material: Material): Material {
      material.colorNode = color;
      material.roughnessNode = roughness;
      material.metalnessNode = metalness;
      material.aoNode = ambientOcclusion;
      material.normalNode = normal;
      material.needsUpdate = true;
      return material;
    }
  });
}
