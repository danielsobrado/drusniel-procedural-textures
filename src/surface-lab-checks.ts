import type { Texture, WebGPURenderer } from 'three/webgpu';
import { DataUtils } from 'three/webgpu';
import { vec2, vec4 } from 'three/tsl';
import { KernelRunner, createFieldTarget, defineKernel } from './surface/KernelRunner';
import { blurKernel, occlusionKernel } from './surface/kernels/filters';
import { fractalNoise, gradientNoise, powerCells } from './surface/nodes/noise';

const SIZE = 64;
const STEP = 1 / 256;

const derivativeKernel = defineKernel({
  name: 'check-derivative', inputs: [], parameters: {},
  build({ at }) {
    const p = at.mul(4);
    const period = vec2(4);
    const sample = gradientNoise(p, period, 7);
    const across = gradientNoise(p.add(vec2(STEP, 0)), period, 7).x.sub(gradientNoise(p.sub(vec2(STEP, 0)), period, 7).x).div(STEP * 2);
    const up = gradientNoise(p.add(vec2(0, STEP)), period, 7).x.sub(gradientNoise(p.sub(vec2(0, STEP)), period, 7).x).div(STEP * 2);
    return vec4(sample.y.sub(across), sample.z.sub(up), sample.x, 1);
  }
});

const periodKernel = defineKernel({
  name: 'check-period', inputs: [], parameters: {},
  build({ at }) {
    const fractal = (offset: number) => fractalNoise(at.add(offset).mul(3), vec2(3), 5, 5, 0.5, 0.3).x;
    const cells = (offset: number) => powerCells(at.add(offset).mul(vec2(4, 7)), vec2(4, 7), 5, 0.8, 0.4, 0.5, 0.05, 1.5);
    return vec4(fractal(0).sub(fractal(1)), cells(0).z.sub(cells(1).z), cells(0).w.sub(cells(1).w), 1);
  }
});

const constantKernel = defineKernel({
  name: 'check-constant', inputs: [], parameters: { value: 'float' },
  build: ({ parameter }) => vec4(parameter.value)
});

const orientationKernel = defineKernel({
  name: 'check-orientation', inputs: ['source'], parameters: {},
  build: ({ at, input }) => vec4(input.source(at).xy.sub(at), 0, 1)
});

const coordinateKernel = defineKernel({
  name: 'check-coordinate', inputs: [], parameters: {},
  build: ({ at }) => vec4(at, 0, 1)
});

/** Its second output is gathered in a variable, as the roof's is. */
const gatheredKernel = defineKernel({
  name: 'check-gathered', inputs: [], outputs: 2, parameters: { value: 'float' },
  build({ parameter }) {
    const gathered = vec4(0).toVar();
    gathered.assign(gathered.add(parameter.value));
    return [vec4(0), gathered];
  }
});

export interface NumericCheck {
  name: string;
  error: number;
  tolerance: number;
}

/** Compares the shared operators with results known from their definitions. */
export async function runNumericChecks(renderer: WebGPURenderer): Promise<NumericCheck[]> {
  const runner = new KernelRunner(renderer);
  const target = createFieldTarget(SIZE, 1);
  const source = createFieldTarget(SIZE, 1);
  const pair = createFieldTarget(SIZE, 2);
  const largest = async (channels: readonly number[], expected = 0, from = target, output = 0): Promise<number> => {
    const raw = await renderer.readRenderTargetPixelsAsync(from, 0, 0, SIZE, SIZE, output) as unknown as Uint16Array;
    let worst = 0;
    raw.forEach((value, index) => {
      if (channels.includes(index % 4)) worst = Math.max(worst, Math.abs(DataUtils.fromHalfFloat(value) - expected));
    });
    return worst;
  };
  const input: Texture = source.texture;
  try {
    const checks: NumericCheck[] = [];
    await runner.run(derivativeKernel, target, {}, {});
    checks.push({ name: 'gradient noise derivative matches finite differences', error: await largest([0, 1]), tolerance: 0.01 });
    await runner.run(periodKernel, target, {}, {});
    checks.push({ name: 'fractal noise and power cells repeat over the tile', error: await largest([0, 1, 2]), tolerance: 0.002 });
    await runner.run(constantKernel, source, {}, { value: 0.375 });
    await runner.run(blurKernel, target, { source: input }, { axis: [1, 0], radius: 9 });
    checks.push({ name: 'blur keeps a constant field', error: await largest([0, 1, 2, 3], 0.375), tolerance: 0.001 });
    await runner.run(occlusionKernel, target, { height: input }, { tileMetres: 1, radiusMetres: 0.1, strength: 1 });
    checks.push({ name: 'a flat surface is fully open', error: await largest([0], 1), tolerance: 0.001 });
    await runner.run(coordinateKernel, source, {}, {});
    await runner.run(orientationKernel, target, { source: input }, {});
    checks.push({ name: 'a pass reads the texel it was written to', error: await largest([0, 1]), tolerance: 0.001 });
    await runner.run(gatheredKernel, pair, {}, { value: 0.375 });
    checks.push({ name: 'a later output keeps what it gathered', error: await largest([0, 1, 2, 3], 0.375, pair, 1), tolerance: 0.001 });
    return checks;
  } finally {
    runner.dispose();
    target.dispose();
    source.dispose();
    pair.dispose();
  }
}
