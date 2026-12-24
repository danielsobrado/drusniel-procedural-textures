import { abs, length, max, mix, smoothstep, step, vec2, vec3, vec4 } from 'three/tsl';
import { defineKernel } from '../KernelRunner';
import { mixColour, ramp } from '../nodes/colour';
import { fractalNoise } from '../nodes/noise';

/**
 * Where moss has taken hold of a rock, and how deep: hollows, ledges and patches between.
 * [height in metres, cover, tone, 0], the bed that `mossShootsKernel` plants.
 */
export const growthBedKernel = defineKernel({
  name: 'growth-bed',
  inputs: ['height', 'broad'],
  parameters: {
    seed: 'float', tileMetres: 'float', reliefMetres: 'float', growth: 'float', growthPatch: 'float', growthDepth: 'float', growthUpward: 'float'
  },
  build({ at, texel, input, parameter: p }) {
    const height = input.height(at).x.toVar();
    const broad = input.broad(at).x.toVar();
    const standing = height.sub(broad).div(p.reliefMetres).toVar();
    const reach = texel.mul(5).toVar();
    const rise = input.broad(at.sub(vec2(0, reach))).x.sub(input.broad(at.add(vec2(0, reach))).x).div(reach.mul(2).mul(p.tileMetres));
    const upward = rise.div(length(vec2(1, rise)));
    const patch = fractalNoise(at.mul(p.growthPatch), vec2(p.growthPatch), p.seed.add(1619), 6, 0.55, 0).x.toVar();
    const cushion = abs(fractalNoise(at.mul(p.growthPatch.mul(4)), vec2(p.growthPatch.mul(4)), p.seed.add(1621), 3, 0.45, 0).x).toVar();
    const field = patch.sub(standing.mul(0.7)).add(upward.mul(p.growthUpward)).add(p.growth.mul(2)).sub(1).toVar();
    const cover = smoothstep(-0.05, 0.12, field).toVar();
    const thick = smoothstep(-0.05, 0.45, field).toVar();
    return vec4(height.add(thick.mul(cushion.mul(0.9).add(0.55)).mul(p.growthDepth)), cover, patch.mul(0.4).add(cushion.mul(1.3)), 0);
  }
});

/** Colours the planted shoots and leaves the rock between them as it was. */
export const growthColourKernel = defineKernel({
  name: 'growth-colour',
  inputs: ['material', 'traits', 'shoots', 'bed'],
  outputs: 3,
  parameters: { seed: 'float', growthDark: 'vec3', growthMiddle: 'vec3', growthLight: 'vec3', growthDry: 'vec3', growthDryness: 'float' },
  build({ at, input, parameter: p }) {
    const material = input.material(at).toVar();
    const shoots = input.shoots(at).toVar();
    const bed = input.bed(at).toVar();
    const cloud = fractalNoise(at.mul(6), vec2(6), p.seed.add(1627), 5, 0.55, 0).x.toVar();
    const lit = shoots.y.mul(shoots.w).toVar();
    const colour = ramp(p.growthDark, p.growthMiddle, p.growthLight, lit.mul(0.6).add(shoots.z.sub(0.5).mul(0.16)).add(bed.z.sub(0.3).mul(0.4)).add(cloud.mul(0.15)).add(0.12)).toVar();
    colour.assign(mixColour(colour, p.growthDry, smoothstep(0, 0.5, cloud.add(shoots.z.sub(0.5).mul(0.6))).mul(p.growthDryness).mul(lit.add(0.4))));
    const grown = max(shoots.w, smoothstep(0.55, 0.95, bed.y)).toVar();
    return [
      vec4(shoots.x, 0, 0, 0),
      vec4(mix(material.rgb.mul(mix(1, 0.6, bed.y.mul(step(0.001, bed.y)))), max(colour, vec3(0.01)), grown), mix(material.a, 0.95, grown)),
      input.traits(at).mul(vec4(grown.oneMinus(), grown.oneMinus(), grown.oneMinus(), 1))
    ];
  }
});
