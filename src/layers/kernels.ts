import { abs, cos, exp, float, floor, max, mix, sin, smoothstep, sqrt, step, vec2, vec4 } from 'three/tsl';
import { defineKernel } from '../surface/KernelRunner';
import { cellHash, fractalNoise } from '../surface/nodes/noise';
import { forRange, type Float, type Vec2 } from '../surface/nodes/types';

/** Cloud octaves start this many features across the tile, grit octaves this many. */
const CLOUD = 4;
const GRIT = 24;
/** Growth colonies of two sizes, as cells across the tile. */
const COLONIES = [7, 19] as const;
/** Turns noise of the spread measured below into a value spread evenly over [0, 1]. */
const CLOUD_GAIN = 7.6;
const GRIT_GAIN = 6.6;
const LEAVES = 9;

const even = (value: Float, gain: number): Float => float(1).div(exp(value.mul(-gain)).add(1));

/**
 * The noise every layer shares. [cloud, grit, colony, colony tone].
 *
 * Cloud and grit are spread evenly over [0, 1], so a threshold covers about its own share of
 * the area. Colony is how long ago a separate round growth reached the texel: thresholds
 * below 1 first give scattered specks, then larger and more numerous crusts.
 */
export const sharedNoiseKernel = defineKernel({
  name: 'layer-noise',
  inputs: [],
  parameters: { seed: 'float' },
  build({ at, parameter: { seed } }) {
    const bend = vec2(
      fractalNoise(at.mul(5), vec2(5), seed.add(11), 4, 0.5, 0).x,
      fractalNoise(at.mul(5), vec2(5), seed.add(23), 4, 0.5, 0).x
    ).toVar();
    const cloud = fractalNoise(at.mul(CLOUD).add(bend.mul(0.5)), vec2(CLOUD), seed.add(37), 7, 0.56, 0).x;
    const grit = fractalNoise(at.mul(GRIT), vec2(GRIT), seed.add(53), 4, 0.62, 0).x.toVar();
    const fine = fractalNoise(at.mul(GRIT * 2), vec2(GRIT * 2), seed.add(59), 3, 0.6, 0).x.toVar();
    const oldest = float(0).toVar();
    const tone = float(0).toVar();
    COLONIES.forEach((count, size) => {
      const p = at.mul(count).add(bend.mul(count * 0.02)).toVar();
      const origin = floor(p).toVar();
      forRange(-1, 1, `y${size}`, (y) => {
        forRange(-1, 1, `x${size}`, (x) => {
          const cell = origin.add(vec2(float(x), float(y))).toVar();
          const random = cellHash(cell, vec2(count), seed.add(71 + size)).toVar();
          const more = cellHash(cell, vec2(count), seed.add(83 + size)).toVar();
          const offset = p.sub(cell.add(0.5).add(random.xy.sub(0.5).mul(0.9))).toVar();
          const turn = offset.y.atan(offset.x);
          const lobes = cos(turn.mul(3).add(random.z.mul(6.283))).mul(0.06).add(cos(turn.mul(5).add(more.y.mul(6.283))).mul(0.05));
          const reach = offset.length().mul(lobes.add(1)).add(grit.mul(0.1)).add(fine.mul(0.07));
          const age = random.z.mul(size === 0 ? 1 : 0.72).sub(reach.div(0.95)).toVar();
          tone.assign(mix(tone, more.x, step(oldest, age)));
          oldest.assign(max(oldest, age));
        });
      });
    });
    return vec4(even(cloud, CLOUD_GAIN), even(grit, GRIT_GAIN), oldest.clamp(0, 1), tone);
  }
});

/** Packs grown moss for a single fetch: [height in [0, 1], slope in u, slope in v, light and tone]. */
export const mossPackKernel = defineKernel({
  name: 'layer-moss-pack',
  inputs: ['shoots'],
  parameters: { tileMetres: 'float', cushionHeight: 'float' },
  build({ at, texel, input, parameter: p }) {
    const span = texel.mul(p.tileMetres).mul(2);
    const at4 = (x: number, y: number): Float => input.shoots(at.add(vec2(texel.mul(x), texel.mul(y)))).x;
    const shoots = input.shoots(at).toVar();
    return vec4(
      shoots.x.div(p.cushionHeight).add(0.5).clamp(0, 1),
      at4(1, 0).sub(at4(-1, 0)).div(span),
      at4(0, 1).sub(at4(0, -1)).div(span),
      shoots.y.mul(shoots.w).mul(0.8).add(shoots.z.mul(0.2))
    );
  }
});

/**
 * Leaves thrown down one by one. [how early this leaf fell, 0 for none; shade; tone; height].
 * The earliest leaf at a texel wins, so letting more fall never moves those already there.
 */
export const litterKernel = defineKernel({
  name: 'layer-litter',
  inputs: [],
  parameters: { seed: 'float' },
  build({ at, parameter: { seed } }) {
    const result = vec4(0).toVar();
    for (const pass of [0, 1, 2, 3]) {
      const count = LEAVES + pass * 2;
      const p = at.mul(count).toVar();
      const origin = floor(p).toVar();
      forRange(-1, 1, `y${pass}`, (y) => {
        forRange(-1, 1, `x${pass}`, (x) => {
          const cell = origin.add(vec2(float(x), float(y))).toVar();
          const random = cellHash(cell, vec2(count), seed.add(101 + pass)).toVar();
          const more = cellHash(cell, vec2(count), seed.add(131 + pass)).toVar();
          const offset = p.sub(cell.add(0.5).add(random.xy.sub(0.5))).toVar();
          const angle = more.x.mul(6.283).toVar();
          const c = cos(angle).toVar();
          const s = sin(angle).toVar();
          const size = more.y.mul(0.22).add(0.4).toVar();
          const local = (vec2(offset.x.mul(c).add(offset.y.mul(s)), offset.y.mul(c).sub(offset.x.mul(s))) as Vec2).div(size).toVar();
          const along = local.x.toVar();
          const across = local.y.sub(along.mul(along).mul(more.z.sub(0.5)).mul(0.5)).toVar();
          const saw = abs(along.mul(9).fract().sub(0.5)).mul(0.05);
          const half = sqrt(along.mul(along).oneMinus().max(0)).mul(along.mul(0.3).oneMinus()).mul(along.mul(along).oneMinus().max(0))
            .mul(more.z.mul(0.16).add(0.4)).sub(saw).toVar();
          const inside = half.sub(abs(across)).toVar();
          const stalk = step(abs(across), 0.025).mul(step(along, -0.8)).mul(step(-1.2, along));
          const covered = max(step(0, inside), stalk).toVar();
          const midrib = smoothstep(0.045, 0.012, abs(across));
          const vein = smoothstep(0.16, 0.03, abs(abs(across).mul(1.1).sub(along).mul(5).fract().sub(0.5)));
          const curl = abs(across).div(max(half, 0.05)).clamp(0, 1).toVar();
          const shade = float(0.62).add(midrib.mul(0.3)).add(vein.mul(0.1)).sub(smoothstep(0.75, 1, curl).mul(0.25)).add(across.mul(c).mul(0.5));
          const height = curl.mul(curl).mul(0.45).add(random.z.mul(0.3)).add(along.mul(more.y.sub(0.5)).mul(0.5)).add(0.2).sub(midrib.mul(0.08));
          const born = random.z.mul(0.92).add(0.08).mul(covered).toVar();
          result.assign(mix(result, vec4(born, shade.clamp(0, 1), more.x.mul(7.31).fract(), height.clamp(0, 1)), step(result.x, born).mul(covered)));
        });
      });
    }
    return result;
  }
});
