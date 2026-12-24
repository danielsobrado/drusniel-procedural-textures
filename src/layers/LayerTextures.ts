import { LinearMipmapLinearFilter, type RenderTarget, type Texture, type WebGPURenderer } from 'three/webgpu';
import { KernelRunner, createFieldTarget, type Kernel, type ParameterValue } from '../surface/KernelRunner';
import { mossBedKernel, mossShootsKernel } from '../surface/kernels/plants';
import { LAYER_TEXTURES } from './generated/layerConfig';
import { litterKernel, mossPackKernel, sharedNoiseKernel } from './kernels';

/** What the layers read besides the surface itself. One set serves every material of a renderer. */
export interface LayerTextures {
  /** Cloud, grit, colony, colony tone. Used by every layer. */
  readonly noise: Texture;
  /** Height, slopes, light. Bound only by materials that grow moss. */
  readonly moss: Texture;
  /** How early a leaf fell, shade, tone, height. Bound only by materials with leaf litter. */
  readonly litter: Texture;
  dispose(): void;
}

/** The moss the package's own cushion preset grows, at the density one repeat here needs. */
const MOSS = { cushionCount: 8, cushionHeight: 0.026, cushionVariation: 0.7, fibre: 0.0005, bare: 0, tuftHeight: 0.0026 } as const;
const MOSS_SHOOTS = [84, 60] as const;

function layerTarget(size: number, anisotropy: number): RenderTarget {
  const target = createFieldTarget(size, 1);
  target.texture.minFilter = LinearMipmapLinearFilter;
  target.texture.generateMipmaps = true;
  target.texture.anisotropy = anisotropy;
  return target;
}

/** Draws the layers' textures on the GPU; about 8 MB at the default size, and nothing is downloaded. */
export async function bakeLayerTextures(
  renderer: WebGPURenderer,
  options: Readonly<{ size?: number; anisotropy?: number; seed?: number }> = {}
): Promise<LayerTextures> {
  const { size, anisotropy, seed } = { ...LAYER_TEXTURES, ...options };
  const runner = new KernelRunner(renderer);
  const working: RenderTarget[] = [];
  const finished: RenderTarget[] = [];
  const draw = async (
    kernel: Kernel<never, never> | Kernel, target: RenderTarget,
    inputs: Record<string, Texture>, parameters: Record<string, ParameterValue>
  ): Promise<Texture> => {
    await runner.run(kernel as Kernel, target, inputs, parameters as never);
    return target.texture;
  };
  const work = (): RenderTarget => {
    const target = createFieldTarget(size, 1);
    working.push(target);
    return target;
  };
  const keep = (): RenderTarget => {
    const target = layerTarget(size, anisotropy);
    finished.push(target);
    return target;
  };
  const dispose = (): void => { for (const target of finished) target.dispose(); };
  try {
    const noise = await draw(sharedNoiseKernel as unknown as Kernel, keep(), {}, { seed });
    const bed = await draw(mossBedKernel as unknown as Kernel, work(), {}, { seed, ...MOSS });
    let shoots = bed;
    for (const [layer, count] of MOSS_SHOOTS.entries()) {
      shoots = await draw(mossShootsKernel as unknown as Kernel, work(), { below: shoots, bed }, {
        seed, layer: layer * 31, count, tuftHeight: MOSS.tuftHeight
      });
    }
    const moss = await draw(mossPackKernel as unknown as Kernel, keep(), { shoots }, {
      tileMetres: LAYER_TEXTURES.mossMetres, cushionHeight: MOSS.cushionHeight
    });
    const litter = await draw(litterKernel as unknown as Kernel, keep(), {}, { seed });
    return Object.freeze({ noise, moss, litter, dispose });
  } catch (error) {
    dispose();
    throw error;
  } finally {
    for (const target of working) target.dispose();
    runner.dispose();
  }
}
