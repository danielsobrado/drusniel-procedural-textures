import { Loop, abs, cos, dot, exp, float, length, max, min, mix, normalize, select, sin, vec2, vec4 } from 'three/tsl';
import { defineKernel } from '../KernelRunner';
import { forRange, type Vec4 } from '../nodes/types';

const BLUR_TAPS = 8;
const SLOPE_STEPS = 12;
const OCCLUSION_DIRECTIONS = 8;
const OCCLUSION_STEPS = 6;
const STREAK_TAPS = 24;

/** One axis of a separable Gaussian. `radius` is in texels and reaches two standard deviations. */
export const blurKernel = defineKernel({
  name: 'blur',
  inputs: ['source'],
  parameters: { axis: 'vec2', radius: 'float' },
  build({ at, texel, input, parameter }) {
    const total = vec4(0).toVar();
    const weight = float(0).toVar();
    forRange(-BLUR_TAPS, BLUR_TAPS, 'i', (i) => {
      const t = float(i).div(BLUR_TAPS).toVar();
      const gaussian = exp(t.mul(t).mul(-2)).toVar();
      total.addAssign(input.source(at.add(parameter.axis.mul(t.mul(parameter.radius).mul(texel)))).mul(gaussian));
      weight.addAssign(gaussian);
    });
    return total.div(weight);
  }
});

/** Carries a field down the slope of a guide height, keeping the lowest value met: eroded, chipped edges. */
export const slopeErodeKernel = defineKernel({
  name: 'slope-erode',
  inputs: ['source', 'guide'],
  parameters: { reach: 'float', amount: 'float' },
  build({ at, texel, input, parameter }) {
    const position = at.toVar();
    const original = input.source(at).toVar();
    const lowest = original.x.toVar();
    const stride = parameter.reach.div(SLOPE_STEPS).mul(texel);
    Loop(SLOPE_STEPS, () => {
      const gradient = vec2(
        input.guide(position.add(vec2(texel, 0))).x.sub(input.guide(position.sub(vec2(texel, 0))).x),
        input.guide(position.add(vec2(0, texel))).x.sub(input.guide(position.sub(vec2(0, texel))).x)
      ).toVar();
      position.subAssign(normalize(gradient.add(vec2(1e-6, 0))).mul(stride));
      lowest.assign(min(lowest, input.source(position).x));
    });
    return vec4(mix(original.x, lowest, parameter.amount), original.yzw);
  }
});

/** Drags each channel down the wall from where it originates, fading along `length` (tile units). */
export const streakKernel = defineKernel({
  name: 'streak',
  inputs: ['source'],
  parameters: { length: 'float' },
  build({ at, input, parameter }) {
    const total = vec4(0).toVar();
    const weight = float(0).toVar();
    Loop(STREAK_TAPS, ({ i }) => {
      const t = float(i).add(0.5).div(STREAK_TAPS).toVar();
      const fade = t.oneMinus().toVar();
      total.addAssign(input.source(at.add(vec2(0, t.mul(t).mul(parameter.length)))).mul(fade));
      weight.addAssign(fade);
    });
    return total.div(weight);
  }
});

/** Horizon-based ambient occlusion of a repeating height in metres. x is visibility in [0, 1]. */
export const occlusionKernel = defineKernel({
  name: 'occlusion',
  inputs: ['height'],
  parameters: { tileMetres: 'float', radiusMetres: 'float', strength: 'float' },
  build({ at, input, parameter }) {
    const centre = input.height(at).x.toVar();
    const occlusion = float(0).toVar();
    const reach = parameter.radiusMetres.div(parameter.tileMetres).toVar();
    forRange(0, OCCLUSION_DIRECTIONS - 1, 'd', (d) => {
      const angle = float(d).add(0.5).mul(Math.PI * 2 / OCCLUSION_DIRECTIONS).toVar();
      const direction = vec2(cos(angle), sin(angle)).toVar();
      const horizon = float(0).toVar();
      forRange(1, OCCLUSION_STEPS, 's', (s) => {
        const t = float(s).div(OCCLUSION_STEPS).toVar();
        const distance = t.mul(t).toVar();
        const rise = input.height(at.add(direction.mul(distance).mul(reach))).x.sub(centre);
        const slope = rise.div(distance.mul(parameter.radiusMetres));
        const elevation = slope.div(length(vec2(1, slope))).mul(t.mul(-0.5).add(1));
        horizon.assign(max(horizon, elevation));
      });
      occlusion.addAssign(horizon);
    });
    return vec4(max(float(1).sub(occlusion.div(OCCLUSION_DIRECTIONS).mul(parameter.strength)), 0), 0, 0, 1);
  }
});

/**
 * How far each point stands above its surroundings at a fine and a broad scale:
 * convexity in x, concavity in y, broad relief in z, all relative to `reliefMetres`.
 */
export const curvatureKernel = defineKernel({
  name: 'curvature',
  inputs: ['height', 'fine', 'broad'],
  parameters: { reliefMetres: 'float' },
  build({ at, input, parameter }) {
    const height = input.height(at).x.toVar();
    const fine = height.sub(input.fine(at).x).div(parameter.reliefMetres).toVar();
    const broad = height.sub(input.broad(at).x).div(parameter.reliefMetres).toVar();
    const signed = fine.mul(2.5).add(broad.mul(0.6)).toVar();
    return vec4(max(signed, 0).min(1), max(signed.negate(), 0).min(1), broad.mul(0.5).add(0.5).clamp(0, 1), 1) as Vec4;
  }
});

/** Edge-preserving painterly smoothing: each texel takes the mean of its least varied quadrant. */
export const painterlyKernel = defineKernel({
  name: 'painterly',
  inputs: ['source'],
  parameters: { radius: 'float' },
  build({ at, texel, input, parameter }) {
    const best = input.source(at).toVar();
    const bestVariance = float(1e6).toVar();
    for (const [x, y] of [[-1, -1], [1, -1], [-1, 1], [1, 1]] as const) {
      const mean = vec4(0).toVar();
      const square = float(0).toVar();
      forRange(0, 2, 'j', (j) => {
        forRange(0, 2, 'k', (k) => {
          const offset = vec2(float(j).mul(x), float(k).mul(y)).mul(parameter.radius.mul(0.5)).mul(texel);
          const sample = input.source(at.add(offset)).toVar();
          mean.addAssign(sample.div(9));
          square.addAssign(dot(sample.rgb, sample.rgb).div(9));
        });
      });
      const variance = abs(square.sub(dot(mean.rgb, mean.rgb))).toVar();
      const calmer = variance.lessThan(bestVariance).toVar();
      best.assign(select(calmer, mean, best));
      bestVariance.assign(min(bestVariance, variance));
    }
    return vec4(best.rgb, input.source(at).a);
  }
});
