import {
  DataTexture, HalfFloatType, LinearFilter, LinearMipmapLinearFilter, NodeMaterial, NoBlending, NoColorSpace, QuadMesh,
  RGBAFormat, RenderTarget, RepeatWrapping, SRGBColorSpace,
  UnsignedByteType, type Node, type Texture, type TextureNode, type UniformNode,
  type WebGPURenderer, Vector2, Vector3
} from 'three/webgpu';
import { Fn, float, outputStruct, struct, texture, uniform, uv } from 'three/tsl';
import type { Float, Vec2, Vec3, Vec4 } from './nodes/types';

export type ParameterValue = number | readonly [number, number] | readonly [number, number, number];

interface ParameterTypes {
  float: { node: Float; value: number };
  vec2: { node: Vec2; value: readonly [number, number] };
  vec3: { node: Vec3; value: readonly [number, number, number] };
}

export type ParameterSchema = Record<string, keyof ParameterTypes>;

export type ParameterValues<Schema extends ParameterSchema> = {
  readonly [Key in keyof Schema]: ParameterTypes[Schema[Key]]['value'];
};

/** Reads an input field at a tile coordinate. Fields repeat, so any coordinate is valid. */
export type FieldSampler = (at: Vec2) => Vec4;

export interface KernelContext<Inputs extends string, Parameters extends ParameterSchema> {
  /** This texel's coordinate on the tile, in [0, 1). V points up. */
  at: Vec2;
  /** One texel in tile coordinates. */
  texel: Float;
  input: Readonly<Record<Inputs, FieldSampler>>;
  parameter: { readonly [Key in keyof Parameters]: ParameterTypes[Parameters[Key]]['node'] };
}

/** One full-tile pass. Everything that varies between recipes is a parameter, never a branch in `build`. */
export interface Kernel<
  Inputs extends string = string,
  Parameters extends ParameterSchema = ParameterSchema
> {
  name: string;
  inputs: readonly Inputs[];
  parameters: Parameters;
  outputs: number;
  build(context: KernelContext<Inputs, Parameters>): Vec4 | readonly Vec4[];
}

export function defineKernel<
  const Inputs extends string,
  const Parameters extends ParameterSchema
>(
  kernel: Omit<Kernel<Inputs, Parameters>, 'outputs'> & { outputs?: number }
): Kernel<Inputs, Parameters> {
  return { outputs: 1, ...kernel };
}

export interface Field {
  readonly texture: Texture;
  readonly target: RenderTarget;
}

interface CompiledKernel {
  material: NodeMaterial;
  texel: UniformNode<'float', number>;
  inputs: Map<string, TextureNode>;
  parameters: Map<string, UniformNode<'float', number> | UniformNode<'vec2', Vector2> | UniformNode<'vec3', Vector3>>;
}

function placeholderTexture(): DataTexture {
  const value = new DataTexture(new Uint16Array(4), 1, 1, RGBAFormat, HalfFloatType);
  value.minFilter = LinearFilter;
  value.magFilter = LinearFilter;
  value.wrapS = RepeatWrapping;
  value.wrapT = RepeatWrapping;
  value.needsUpdate = true;
  return value;
}

/**
 * Compiles each kernel once and keeps it, so every later bake of any recipe reuses the same
 * pipelines and only uploads uniforms.
 */
export class KernelRunner {
  private readonly compiled = new Map<Kernel, CompiledKernel>();
  private readonly quad = new QuadMesh(new NodeMaterial());
  private readonly placeholder = placeholderTexture();

  public constructor(private readonly renderer: WebGPURenderer) {}

  /** How many distinct shaders have been compiled so far. */
  public get kernelCount(): number {
    return this.compiled.size;
  }

  public async run<Inputs extends string, Parameters extends ParameterSchema>(
    kernel: Kernel<Inputs, Parameters>,
    target: RenderTarget,
    inputs: Readonly<Record<Inputs, Texture>>,
    parameters: ParameterValues<Parameters>
  ): Promise<void> {
    const key = kernel as unknown as Kernel;
    let compiled = this.compiled.get(key);
    const isNew = compiled === undefined;
    if (compiled === undefined) {
      compiled = this.compile(key);
      this.compiled.set(key, compiled);
    }
    this.bind(key, compiled, target, inputs as Record<string, Texture>, parameters as Record<string, ParameterValue>);
    this.quad.material = compiled.material;
    if (isNew) await this.precompile(target);
    this.withTarget(target, () => { this.quad.render(this.renderer); });
  }

  public dispose(): void {
    for (const { material } of this.compiled.values()) material.dispose();
    this.compiled.clear();
    this.placeholder.dispose();
  }

  /**
   * Compiles off the frame. three r187's compileAsync puts the target it was called under
   * back on the renderer as it resumes, so the host's own state is restored once more after it.
   */
  private async precompile(target: RenderTarget): Promise<void> {
    const { renderer } = this;
    const hostTarget = renderer.getRenderTarget();
    const hostMrt = renderer.getMRT();
    try {
      await this.withTarget(target, () => renderer.compileAsync(this.quad, this.quad.camera));
    } finally {
      renderer.setRenderTarget(hostTarget);
      renderer.setMRT(hostMrt);
    }
  }

  private withTarget<Result>(target: RenderTarget, action: () => Result): Result {
    const { renderer } = this;
    const previousTarget = renderer.getRenderTarget();
    const previousMrt = renderer.getMRT();
    const previousAutoClear = renderer.autoClear;
    try {
      renderer.setMRT(null);
      renderer.setRenderTarget(target);
      renderer.autoClear = true;
      return action();
    } finally {
      renderer.setRenderTarget(previousTarget);
      renderer.setMRT(previousMrt);
      renderer.autoClear = previousAutoClear;
    }
  }

  private compile(kernel: Kernel): CompiledKernel {
    const inputs = new Map<string, TextureNode>();
    const parameters: CompiledKernel['parameters'] = new Map();
    const texel = uniform(1) as unknown as CompiledKernel['texel'];
    const samplers: Record<string, FieldSampler> = {};
    const parameterNodes: Record<string, unknown> = {};

    for (const name of kernel.inputs) {
      const node = texture(this.placeholder) as unknown as TextureNode;
      inputs.set(name, node);
      samplers[name] = (at) => (node.sample(at) as unknown as TextureNode).level(float(0)) as unknown as Vec4;
    }
    for (const [name, type] of Object.entries(kernel.parameters)) {
      const node = type === 'float' ? uniform(0) : type === 'vec2' ? uniform(new Vector2()) : uniform(new Vector3());
      parameters.set(name, node as never);
      parameterNodes[name] = node;
    }

    // Every output is returned. Written to properties instead, all but the first would lose what they are made of:
    // three.js drops assignments whose reader it has not met yet.
    const names = Array.from({ length: kernel.outputs }, (_, index) => `output${index}`);
    const Outputs = struct(Object.fromEntries(names.map((name) => [name, 'vec4'])));
    const result = Fn(() => {
      const built = kernel.build({
        at: uv() as Vec2,
        texel: texel as unknown as Float,
        input: samplers,
        parameter: parameterNodes as never
      });
      const outputs = (Array.isArray(built) ? built : [built]) as readonly Vec4[];
      if (outputs.length !== kernel.outputs) throw new Error(`Kernel ${kernel.name} must return ${kernel.outputs} outputs.`);
      return kernel.outputs === 1 ? outputs[0]! : Outputs(...outputs);
    })() as Vec4;
    const material = new NodeMaterial();
    material.name = `PTL ${kernel.name}`;
    material.blending = NoBlending;
    material.depthTest = false;
    material.depthWrite = false;
    material.fragmentNode = kernel.outputs === 1
      ? result
      : (outputStruct as unknown as (...members: Node[]) => Vec4)(...names.map((name) => result.get(name)));
    return { material, texel, inputs, parameters };
  }

  private bind(
    kernel: Kernel,
    compiled: CompiledKernel,
    target: RenderTarget,
    inputs: Readonly<Record<string, Texture>>,
    values: Readonly<Record<string, ParameterValue | undefined>>
  ): void {
    compiled.texel.value = 1 / target.width;
    for (const [name, node] of compiled.inputs) {
      const value = inputs[name];
      if (value === undefined) throw new Error(`Kernel ${kernel.name} needs input ${name}.`);
      node.value = value;
    }
    for (const [name, node] of compiled.parameters) {
      const value = values[name];
      if (value === undefined) throw new Error(`Kernel ${kernel.name} needs parameter ${name}.`);
      if (typeof value === 'number') node.value = value;
      else (node.value as Vector3).set(...(value as [number, number, number]));
    }
  }
}

/** A half-float working field, or several written together. */
export function createFieldTarget(size: number, outputs: number): RenderTarget {
  const target = new RenderTarget(size, size, {
    count: outputs, type: HalfFloatType, format: RGBAFormat, depthBuffer: false, generateMipmaps: false
  });
  for (const value of target.textures) {
    value.colorSpace = NoColorSpace;
    value.minFilter = LinearFilter;
    value.magFilter = LinearFilter;
    value.wrapS = RepeatWrapping;
    value.wrapT = RepeatWrapping;
  }
  return target;
}

/** Finished maps: 8 bits a channel with mipmaps, the first stored as sRGB so dark tones keep their steps. */
export function createSurfaceTarget(size: number, outputs: number, anisotropy: number): RenderTarget {
  const target = createFieldTarget(size, outputs);
  target.textures.forEach((value, index) => {
    value.type = UnsignedByteType;
    value.colorSpace = index === 0 ? SRGBColorSpace : NoColorSpace;
    value.minFilter = LinearMipmapLinearFilter;
    value.generateMipmaps = true;
    value.anisotropy = anisotropy;
  });
  return target;
}
