import type { RenderTarget, Texture } from 'three/webgpu';
import {
  KernelRunner, createFieldTarget, type Kernel, type ParameterSchema, type ParameterValue, type ParameterValues
} from './KernelRunner';
import { blurKernel } from './kernels/filters';
import type { ResolvedSurfaceRecipe } from './SurfaceRecipe';

/** The working set of one bake: runs passes and owns every intermediate until the bake ends. */
export class SurfaceStage {
  private readonly targets: RenderTarget[] = [];

  public constructor(
    private readonly runner: KernelRunner,
    public readonly size: number,
    public readonly recipe: ResolvedSurfaceRecipe,
    private readonly checkpoint: () => void
  ) {}

  /** Runs a kernel whose parameters all come from the recipe's shape, except those given here. */
  public async pass<Inputs extends string, Schema extends ParameterSchema>(
    kernel: Kernel<Inputs, Schema>,
    inputs: Readonly<Record<Inputs, Texture>>,
    explicit: Partial<ParameterValues<Schema>> = {},
    source: ResolvedSurfaceRecipe['shape'] = this.recipe.shape
  ): Promise<Texture[]> {
    const target = createFieldTarget(this.size, kernel.outputs);
    this.targets.push(target);
    await this.passInto(kernel, target, inputs, explicit, source);
    return target.textures;
  }

  public async passInto<Inputs extends string, Schema extends ParameterSchema>(
    kernel: Kernel<Inputs, Schema>,
    target: RenderTarget,
    inputs: Readonly<Record<Inputs, Texture>>,
    explicit: Partial<ParameterValues<Schema>> = {},
    source: ResolvedSurfaceRecipe['shape'] = this.recipe.shape
  ): Promise<void> {
    this.checkpoint();
    const values = Object.fromEntries(Object.keys(kernel.parameters).map((name) => {
      const common = name === 'seed' ? this.recipe.seed : name === 'tileMetres' ? this.recipe.tileMetres : undefined;
      return [name, (explicit as Record<string, ParameterValue | undefined>)[name] ?? common ?? source[name]];
    })) as unknown as ParameterValues<Schema>;
    await this.runner.run(kernel, target, inputs, values);
  }

  public async one<Inputs extends string, Schema extends ParameterSchema>(
    kernel: Kernel<Inputs, Schema>,
    inputs: Readonly<Record<Inputs, Texture>>,
    explicit: Partial<ParameterValues<Schema>> = {}
  ): Promise<Texture> {
    return (await this.pass(kernel, inputs, explicit))[0]!;
  }

  /** Gaussian blur with a radius in metres. */
  public async blur(source: Texture, radiusMetres: number): Promise<Texture> {
    const radius = radiusMetres / this.recipe.tileMetres * this.size;
    const across = await this.one(blurKernel, { source }, { axis: [1, 0], radius });
    return this.one(blurKernel, { source: across }, { axis: [0, 1], radius });
  }

  public number(name: string): number {
    const value = this.recipe.shape[name];
    if (typeof value !== 'number') throw new Error(`Surface family ${this.recipe.family} needs a numeric ${name}.`);
    return value;
  }

  public choice(name: string, options: readonly string[]): number {
    const index = options.indexOf(String(this.recipe.shape[name]));
    if (index < 0) {
      throw new Error(`Surface family ${this.recipe.family} ${name} must be one of ${options.join(', ')}.`);
    }
    return index;
  }

  public dispose(): void {
    for (const target of this.targets) target.dispose();
    this.targets.length = 0;
  }
}

/** What a family hands to the shared finish. */
export interface SurfaceFields {
  /** x is height in metres. */
  height: Texture;
  /** Linear albedo and roughness. */
  material: Texture;
  /** Metalness, joint mask, sparkle or glow mask, drip-edge mask. */
  traits: Texture;
}

export type SurfaceFamily = (stage: SurfaceStage) => Promise<SurfaceFields>;

/** Names the three textures of a pass that hands back height, material and traits. */
export function surfaceFields([height, material, traits]: readonly Texture[]): SurfaceFields {
  return { height: height!, material: material!, traits: traits! };
}
