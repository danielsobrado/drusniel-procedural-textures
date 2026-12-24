import type { RenderTarget, Texture, WebGPURenderer } from 'three/webgpu';
import { KernelRunner, createSurfaceTarget } from './KernelRunner';
import { SurfaceStage, surfaceFields } from './SurfaceStage';
import { resolveSurfaceRecipe, type SurfaceRecipe } from './SurfaceRecipe';
import { SURFACE_FAMILY_BUILDERS } from './families/index';
import { coatKernel } from './kernels/dress';
import { curvatureKernel, occlusionKernel, painterlyKernel, streakKernel } from './kernels/filters';
import { finishKernel, weatherSeedKernel } from './kernels/finish';

export interface SurfaceBakeOptions {
  /** Texels along each edge. */
  size?: number;
  anisotropy?: number;
  /** Called before each pass; throw from it to cancel the bake. */
  checkpoint?: () => void;
}

/** A finished, mipmapped, repeating surface on the GPU, 8 bits a channel. */
export interface BakedSurface {
  tileMetres: number;
  /** Height range in metres that the packed relief spans. */
  heightRange: number;
  /** Albedo, sRGB encoded; relief in alpha. */
  color: Texture;
  /** Tangent-space normal, packed to [0, 1]. */
  normal: Texture;
  /** Occlusion, roughness, metalness, relief. */
  arm: Texture;
  /** Moss affinity, water affinity, sparkle, glow or translucency, drip edge or leaf cutout. */
  masks: Texture;
  /** Whether the masks' fourth channel is a cutout rather than a drip edge. */
  cutout: boolean;
  /** Linear colour of the light given off where the masks' third channel is set; black for none. */
  glowColour: readonly [number, number, number];
  dispose(): void;
}

const DEFAULT_SIZE = 512;
const MIN_SIZE = 16;
const MAX_SIZE = 4096;

function assertSize(size: number): void {
  if (!Number.isInteger(size) || size < MIN_SIZE || size > MAX_SIZE) {
    throw new Error(`Surface size must be an integer between ${MIN_SIZE} and ${MAX_SIZE}.`);
  }
}

/**
 * Bakes surface recipes through small reusable passes.
 *
 * Shaders depend only on the family, never on a recipe's values, so the first bake of a
 * family pays for its pipelines and later ones only for their pixels. Bakes run one at a time.
 */
export class SurfaceBaker {
  private readonly runner: KernelRunner;
  private tail: Promise<unknown> = Promise.resolve();
  private disposed = false;

  public constructor(renderer: WebGPURenderer) {
    this.runner = new KernelRunner(renderer);
  }

  public get kernelCount(): number {
    return this.runner.kernelCount;
  }

  public bake(recipe: Readonly<SurfaceRecipe>, options: Readonly<SurfaceBakeOptions> = {}): Promise<BakedSurface> {
    const size = options.size ?? DEFAULT_SIZE;
    assertSize(size);
    const resolved = resolveSurfaceRecipe(recipe);
    const checkpoint = (): void => {
      if (this.disposed) throw new Error('Surface baker has been disposed.');
      options.checkpoint?.();
    };
    const bake = this.tail.then(async () => {
      checkpoint();
      const stage = new SurfaceStage(this.runner, size, resolved, checkpoint);
      const target = createSurfaceTarget(size, finishKernel.outputs, options.anisotropy ?? 1);
      try {
        return await this.finish(stage, target);
      } catch (error) {
        target.dispose();
        throw error;
      } finally {
        stage.dispose();
      }
    });
    this.tail = bake.catch(() => undefined);
    return bake;
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    void this.tail.then(() => { this.runner.dispose(); });
  }

  private async finish(stage: SurfaceStage, target: RenderTarget): Promise<BakedSurface> {
    const { recipe } = stage;
    const reliefMetres = stage.number('reliefMetres');
    const weather = <Name extends string>(name: Name): number => {
      const value = recipe.weather[name];
      if (typeof value !== 'number') throw new Error(`Surface weather needs a numeric ${name}.`);
      return value;
    };
    let fields = await SURFACE_FAMILY_BUILDERS[recipe.family](stage);
    if (weather('coat') > 0) {
      const settled = await stage.blur(fields.height, weather('broadMetres'));
      fields = surfaceFields(await stage.pass(coatKernel, { ...fields, broad: settled }, { reliefMetres }, recipe.weather));
    }
    const { height, material, traits } = fields;

    const fine = await stage.blur(height, weather('fineMetres'));
    const broad = await stage.blur(height, weather('broadMetres'));
    const curvature = await stage.one(curvatureKernel, { height, fine, broad }, { reliefMetres });
    const occlusion = await stage.one(occlusionKernel, { height }, {
      radiusMetres: weather('occlusionMetres'), strength: weather('occlusionStrength')
    });
    const seeds = await stage.one(weatherSeedKernel, { curvature, traits });
    const streaks = await stage.one(streakKernel, { source: seeds }, {
      length: weather('streakMetres') / recipe.tileMetres
    });
    const painted = await stage.one(painterlyKernel, { source: material }, { radius: weather('painterlyTexels') });
    await stage.passInto(
      finishKernel, target, { height, material: painted, traits, occlusion, curvature, streaks },
      { reliefMetres }, recipe.weather
    );
    const [color, normal, arm, masks] = target.textures as [Texture, Texture, Texture, Texture];
    return {
      tileMetres: recipe.tileMetres,
      heightRange: reliefMetres * 2,
      color, normal, arm, masks,
      cutout: recipe.family === 'leaf',
      glowColour: recipe.weather.glowColour as readonly [number, number, number],
      dispose: () => { target.dispose(); }
    };
  }
}
