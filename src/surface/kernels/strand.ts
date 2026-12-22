import { max, vec2, vec3, vec4 } from 'three/tsl';
import { defineKernel } from '../KernelRunner';
import { mixColour, ramp } from '../nodes/colour';
import { fractalNoise } from '../nodes/noise';

/** Colours straw, needles or blades: `strands` is [height, coverage, tone, identifier]. */
export const strandColourKernel = defineKernel({
  name: 'strand-colour',
  inputs: ['strands'],
  parameters: {
    seed: 'float', dark: 'vec3', middle: 'vec3', light: 'vec3', deep: 'vec3',
    patchColour: 'vec3', patches: 'float', roughness: 'float'
  },
  build({ at, input, parameter: p }) {
    const strand = input.strands(at).toVar();
    const patches = fractalNoise(at.mul(4), vec2(4), p.seed.add(241), 5, 0.55, 0).x.toVar();
    const colour = ramp(p.dark, p.middle, p.light, strand.z.add(patches.mul(0.18))).toVar();
    colour.assign(mixColour(colour, p.patchColour, patches.add(0.35).clamp(0, 1).mul(p.patches)));
    colour.assign(mixColour(p.deep, colour, strand.y.mul(0.85).add(0.15)));
    return vec4(max(colour, vec3(0.01)), p.roughness.add(strand.w.sub(0.5).mul(0.12)));
  }
});
