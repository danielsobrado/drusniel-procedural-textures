import type { Node } from 'three/webgpu';
import {
  Loop, abs, cos, dot, exp, float, floor, fract, int, length, log, max, min, mod, select, sin,
  sqrt, step, uint, uvec3, vec2, vec3, vec4
} from 'three/tsl';
import { foldHighBits, forRange, shaderFunction, type Float, type Vec2, type Vec3, type Vec4 } from './types';

const UINT_TO_UNIT = 1 / 4294967296;
/** Brings 2D unit-gradient noise from its analytic range of +-sqrt(1/2) to about +-1. */
const GRADIENT_NORMALIZATION = Math.SQRT2;
const TAU = Math.PI * 2;
const FAR = 1e6;

/** PCG3D (Jarzynski and Olano, 2020): integer arithmetic only, so every GPU returns the same bits. */
const pcg3d = shaderFunction<[Node<'uvec3'>], Node<'uvec3'>>('pcg3d', 'uvec3', [['v', 'uvec3']], (v) => {
  const x = v.mul(uint(1664525)).add(uint(1013904223)).toVar();
  const mixLanes = (): void => {
    x.x.addAssign(x.y.mul(x.z));
    x.y.addAssign(x.z.mul(x.x));
    x.z.addAssign(x.x.mul(x.y));
  };
  mixLanes();
  x.assign(foldHighBits(x, 16));
  mixLanes();
  return x;
});

/** Three decorrelated values in [0, 1) for a lattice cell that repeats every `period` cells. */
export const cellHash = shaderFunction<[Vec2, Vec2, Float], Vec3>(
  'cell_hash', 'vec3', [['cell', 'vec2'], ['period', 'vec2'], ['seed', 'float']],
  (cell, period, seed) => {
    // Cells and periods are whole, so the half keeps an inexact division from missing the wrap.
    const wrapped = cell.sub(period.mul(floor(cell.add(0.5).div(period))));
    return vec3(pcg3d(uvec3(uint(wrapped.x), uint(wrapped.y), uint(seed)))).mul(UINT_TO_UNIT);
  }
);

/** Three decorrelated values derived from an element's own [0, 1) identifier. */
export const idHash = shaderFunction<[Float, Float], Vec3>(
  'id_hash', 'vec3', [['id', 'float'], ['seed', 'float']],
  (id, seed) => vec3(pcg3d(uvec3(uint(id.mul(65535)), uint(seed), uint(7919)))).mul(UINT_TO_UNIT)
);

/** An identifier that a half-float field stores exactly, so every GPU hashes it alike. */
export function storedId(random: Float): Float {
  return floor(random.mul(1000)).add(8).div(1024);
}

/**
 * The sum of two [0, 1) values, wrapped into [0, 1). `fract` of such a sum of hashes came back
 * as zero on WebGL2 (seen through ANGLE on Windows), so every element got the same identifier.
 */
export function wrappedSum(a: Float, b: Float): Float {
  const sum = a.add(b).toVar();
  return sum.sub(step(1, sum));
}

/** Periodic gradient noise: x is the value in about [-1, 1], yz its analytic derivative. */
export const gradientNoise = shaderFunction<[Vec2, Vec2, Float], Vec3>(
  'gradient_noise', 'vec3', [['p', 'vec2'], ['period', 'vec2'], ['seed', 'float']],
  (p, period, seed) => {
    const cell = floor(p).toVar();
    const f = fract(p).toVar();
    const u = f.mul(f).mul(f).mul(f.mul(f.mul(6).sub(15)).add(10)).toVar();
    const du = f.mul(f).mul(f.mul(f.sub(2)).add(1)).mul(30).toVar();
    const corner = (x: number, y: number): { gradient: Vec2; value: Float } => {
      const angle = cellHash(cell.add(vec2(x, y)), period, seed).x.mul(TAU).toVar();
      const gradient = vec2(cos(angle), sin(angle)).toVar();
      return { gradient, value: dot(gradient, f.sub(vec2(x, y))).toVar() };
    };
    const a = corner(0, 0);
    const b = corner(1, 0);
    const c = corner(0, 1);
    const d = corner(1, 1);
    const k1 = b.value.sub(a.value).toVar();
    const k2 = c.value.sub(a.value).toVar();
    const k3 = a.value.sub(b.value).sub(c.value).add(d.value).toVar();
    const value = a.value.add(k1.mul(u.x)).add(k2.mul(u.y)).add(k3.mul(u.x).mul(u.y));
    const slope = a.gradient
      .add(b.gradient.sub(a.gradient).mul(u.x))
      .add(c.gradient.sub(a.gradient).mul(u.y))
      .add(a.gradient.sub(b.gradient).sub(c.gradient).add(d.gradient).mul(u.x).mul(u.y))
      .add(du.mul(vec2(k1.add(k3.mul(u.y)), k2.add(k3.mul(u.x)))));
    return vec3(value, slope).mul(GRADIENT_NORMALIZATION);
  }
);

/**
 * Periodic fractal noise. Lacunarity is exactly two so every octave closes over the tile.
 * `damping` attenuates octaves where the running slope is already steep, which leaves smooth
 * valleys and detailed crests. x is the value in about [-1, 1], yz the summed derivative.
 */
export const fractalNoise = shaderFunction<[Vec2, Vec2, Float, Float, Float, Float], Vec3>(
  'fractal_noise', 'vec3',
  [['p', 'vec2'], ['period', 'vec2'], ['seed', 'float'], ['octaves', 'float'], ['gain', 'float'], ['damping', 'float']],
  (p, period, seed, octaves, gain, damping) => {
    const total = vec3(0).toVar();
    const slope = vec2(0).toVar();
    const amplitude = float(1).toVar();
    const weight = float(0).toVar();
    const frequency = float(1).toVar();
    Loop({ start: int(0), end: int(octaves), type: 'int' }, ({ i }) => {
      const sample = gradientNoise(p.mul(frequency), period.mul(frequency), seed.add(float(i))).toVar();
      slope.addAssign(sample.yz.mul(amplitude));
      const attenuation = amplitude.div(damping.mul(dot(slope, slope)).add(1)).toVar();
      total.addAssign(vec3(sample.x, sample.yz.mul(frequency)).mul(attenuation));
      weight.addAssign(amplitude);
      amplitude.mulAssign(gain);
      frequency.mulAssign(2);
    });
    return total.div(max(weight, 1e-4));
  }
);

/** Periodic ridged multifractal in [0, 1]: sharp crests, each octave gated by the last. */
export const ridgedNoise = shaderFunction<[Vec2, Vec2, Float, Float, Float], Float>(
  'ridged_noise', 'float',
  [['p', 'vec2'], ['period', 'vec2'], ['seed', 'float'], ['octaves', 'float'], ['gain', 'float']],
  (p, period, seed, octaves, gain) => {
    const total = float(0).toVar();
    const amplitude = float(1).toVar();
    const weight = float(0).toVar();
    const gate = float(1).toVar();
    const frequency = float(1).toVar();
    Loop({ start: int(0), end: int(octaves), type: 'int' }, ({ i }) => {
      const crest = float(1).sub(abs(gradientNoise(p.mul(frequency), period.mul(frequency), seed.add(float(i))).x)).toVar();
      crest.mulAssign(crest);
      total.addAssign(crest.mul(amplitude).mul(gate));
      weight.addAssign(amplitude);
      gate.assign(crest.clamp(0, 1));
      amplitude.mulAssign(gain);
      frequency.mulAssign(2);
    });
    return total.div(max(weight, 1e-4));
  }
);

/**
 * Periodic power (weighted Voronoi) diagram.
 *
 * Returns the offset from the owning site (xy), the distance to the cell's border with its
 * corners rounded by `rounding` (z), and the cell's identifier (w). Lengths
 * are in cell heights. `aspect` is a cell's width over its height.
 * `sizeVariation` gives sites unequal weights, so cells differ in size but still share
 * straight edges; `stagger` shifts alternate rows, which reads as rough coursing.
 */
export const powerCells = shaderFunction<[Vec2, Vec2, Float, Float, Float, Float, Float, Float], Vec4>(
  'power_cells', 'vec4',
  [
    ['p', 'vec2'], ['period', 'vec2'], ['seed', 'float'], ['jitter', 'float'],
    ['sizeVariation', 'float'], ['stagger', 'float'], ['rounding', 'float'], ['aspect', 'float']
  ],
  (p, period, seed, jitter, sizeVariation, stagger, rounding, aspect) => {
    const origin = floor(p).toVar();
    const nearest = vec4(0, 0, FAR, 0).toVar();
    const nearestWeight = float(0).toVar();
    const nearestCell = vec2(0).toVar();
    const site = (cell: Vec2): { offset: Vec2; weight: Float; random: Vec3 } => {
      const random = cellHash(cell, period, seed).toVar();
      const shift = mod(mod(cell.y, period.y), 2).mul(stagger);
      const position = cell.add(0.5).add(random.xy.sub(0.5).mul(jitter)).add(vec2(shift, 0));
      return { offset: position.sub(p).mul(vec2(aspect, 1)).toVar(), weight: random.z.sub(0.5).mul(sizeVariation).toVar(), random };
    };
    forRange(-2, 2, 'y', (y) => {
      forRange(-2, 2, 'x', (x) => {
        const cell = origin.add(vec2(float(x), float(y))).toVar();
        const candidate = site(cell);
        const power = dot(candidate.offset, candidate.offset).sub(candidate.weight).toVar();
        const closer = power.lessThan(nearest.z).toVar();
        nearestWeight.assign(select(closer, candidate.weight, nearestWeight));
        nearestCell.assign(select(closer, cell, nearestCell));
        nearest.assign(select(closer, vec4(candidate.offset, power, candidate.random.x), nearest));
      });
    });
    const border = float(0).toVar();
    const sharpness = float(1).div(max(rounding, 1e-3)).toVar();
    forRange(-2, 2, 'y', (y) => {
      forRange(-2, 2, 'x', (x) => {
        const candidate = site(nearestCell.add(vec2(float(x), float(y))));
        const between = candidate.offset.sub(nearest.xy).toVar();
        const span = length(between).toVar();
        const distance = dot(candidate.offset, candidate.offset).sub(candidate.weight)
          .sub(dot(nearest.xy, nearest.xy)).add(nearestWeight)
          .div(max(span, 1e-4).mul(2));
        border.addAssign(select(span.greaterThan(1e-3), exp(distance.negate().mul(sharpness).min(40)), float(0)));
      });
    });
    return vec4(nearest.xy.negate(), log(max(border, 1e-12)).div(sharpness).negate().add(rounding.mul(0.7)), nearest.w);
  }
);

/** Distance from `p` to segment `a`-`b`; x is the distance, y the position along it in [0, 1]. */
export function segmentDistance(p: Vec2, a: Vec2, b: Vec2): Vec2 {
  const along = b.sub(a);
  const t = dot(p.sub(a), along).div(max(dot(along, along), 1e-8)).clamp(0, 1);
  return vec2(length(p.sub(a).sub(along.mul(t))), t);
}

/** Signed distance to a rounded box, negative inside. */
export function roundedBox(p: Vec2, halfSize: Vec2, radius: Float): Float {
  const q = abs(p).sub(halfSize).add(radius);
  return length(max(q, vec2(0))).add(min(max(q.x, q.y), 0)).sub(radius);
}

export function smoothMinimum(a: Float, b: Float, blend: Float): Float {
  const h = max(blend.sub(abs(a.sub(b))), 0).div(max(blend, 1e-4));
  return min(a, b).sub(h.mul(h).mul(blend).mul(0.25));
}

export function dome(distanceInside: Float, width: Float): Float {
  const t = distanceInside.div(max(width, 1e-5)).clamp(0, 1).oneMinus();
  return sqrt(max(t.mul(t).oneMinus(), 0));
}
