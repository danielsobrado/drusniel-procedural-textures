import { abs, floor, fract, max, mix, sin, smoothstep, step, vec2, vec3, vec4 } from 'three/tsl';
import { defineKernel } from '../KernelRunner';
import { mixColour, ramp } from '../nodes/colour';
import { cellHash, fractalNoise, gradientNoise, idHash, powerCells, ridgedNoise } from '../nodes/noise';
import type { Float } from '../nodes/types';

/**
 * Natural rock: a mass, split into beds and jointed blocks. Outputs [height in metres, bed
 * value, fracture mask, block tone].
 */
export const rockReliefKernel = defineKernel({
  name: 'rock-relief',
  inputs: [],
  parameters: {
    seed: 'float', massScale: 'float', massRelief: 'float', massDamping: 'float', ridgeRelief: 'float',
    layers: 'float', layerRelief: 'float', layerBend: 'float', laminae: 'float',
    fractures: 'float', fractureScale: 'float', fractureWidth: 'float', fractureShift: 'float', fractureStretch: 'float',
    grainRelief: 'float', grainScale: 'float', pits: 'float', pitScale: 'float'
  },
  build({ at, parameter: p }) {
    const period = vec2(p.massScale);
    const warp = vec2(
      fractalNoise(at.mul(4), vec2(4), p.seed.add(251), 4, 0.5, 0).x,
      fractalNoise(at.mul(4), vec2(4), p.seed.add(257), 4, 0.5, 0).x
    ).toVar();
    const mass = fractalNoise(at.add(warp.mul(0.03)).mul(period), period, p.seed.add(263), 8, 0.54, p.massDamping).x.toVar();
    const ridge = ridgedNoise(at.add(warp.mul(0.05)).mul(period.mul(2)), period.mul(2), p.seed.add(269), 6, 0.5).toVar();

    const bedding = at.y.mul(p.layers).add(warp.x.mul(p.layerBend)).add(mass.mul(p.layerBend).mul(0.4)).toVar();
    const bed = floor(bedding).toVar();
    const within = fract(bedding).toVar();
    const bedValue = (index: Float): Float => cellHash(vec2(index, 1), vec2(p.layers, 4), p.seed.add(271)).x;
    const here = bedValue(bed).toVar();
    // Hard beds stand proud with a crisp upper lip; soft ones fall back beneath them.
    const ledge = mix(here, bedValue(bed.add(1)), smoothstep(0.88, 1, within)).add(within.mul(0.25)).toVar();
    const tilt = cellHash(vec2(bed, 2), vec2(p.layers, 4), p.seed.add(277)).y.sub(0.5).mul(10).floor();
    const lamina = sin(within.mul(18).add(at.x.mul(tilt).mul(Math.PI * 2)).add(warp.y.mul(3))).toVar();

    const crackNoise = fractalNoise(at.mul(26), vec2(26), p.seed.add(283), 4, 0.6, 0).x.toVar();
    const blocks = vec2(p.fractureScale, p.fractureScale.mul(p.fractureStretch)).toVar();
    const block = powerCells(
      at.add(warp.mul(0.035)).add(vec2(crackNoise, crackNoise.negate()).mul(0.003)).mul(blocks), blocks, p.seed.add(281), 1, 0.6, 0.5, 0.02, p.fractureStretch
    ).toVar();
    // Most joints stay closed; only some run open, and those pinch out along their length.
    const open = smoothstep(-0.05, 0.4, warp.x.sub(warp.y).add(crackNoise.mul(0.08))).toVar();
    const crack = smoothstep(p.fractureWidth.mul(open.mul(0.7).add(0.3)), 0, block.z.add(crackNoise.mul(p.fractureWidth).mul(0.2))).mul(open).mul(p.fractures).toVar();
    const blockRandom = idHash(block.w, p.seed.add(293)).toVar();

    // A closed joint must not show: blocks differ in height and tone only across open ones,
    // or every rock face reads as paving.
    const parted = mix(smoothstep(0, 0.4, block.z), 1, open).toVar();
    const shift = blockRandom.x.sub(0.5).add(block.x.mul(blockRandom.y.sub(0.5))).add(block.y.mul(blockRandom.z.sub(0.5)));

    const hollow = powerCells(at.add(warp.mul(0.02)).mul(p.pitScale), vec2(p.pitScale), p.seed.add(311), 1, 0, 0.5, 0.05, 1).toVar();
    const hollowRandom = idHash(hollow.w, p.seed.add(313)).toVar();
    const pit = smoothstep(hollowRandom.y.mul(0.3).add(0.15), 0.05, hollow.xy.length().add(crackNoise.mul(0.12)))
      .mul(hollowRandom.x.mul(hollowRandom.x)).mul(smoothstep(-0.3, 0.3, warp.y));

    const grain = fractalNoise(at.mul(p.grainScale), vec2(p.grainScale), p.seed.add(307), 4, 0.65, 0).x.toVar();
    const height = mass.mul(p.massRelief)
      .add(ridge.sub(0.5).mul(p.ridgeRelief))
      .add(ledge.sub(0.6).mul(p.layerRelief))
      .add(lamina.mul(p.laminae))
      .add(shift.mul(parted).mul(p.fractureShift))
      .sub(pit.mul(p.pits))
      .add(grain.mul(p.grainRelief));
    return vec4(height, here.add(lamina.mul(0.09)), crack, blockRandom.x.sub(0.5).mul(parted).add(0.5));
  }
});

/** Opens the fractures. Runs after erosion, which would drag copies of each narrow crack downhill. */
export const rockCarveKernel = defineKernel({
  name: 'rock-carve',
  inputs: ['relief'],
  parameters: { fractureDepth: 'float' },
  build({ at, input, parameter: p }) {
    const relief = input.relief(at).toVar();
    return vec4(relief.x.sub(relief.z.mul(p.fractureDepth)), relief.yzw);
  }
});

export const rockColourKernel = defineKernel({
  name: 'rock-colour',
  inputs: ['relief', 'broad'],
  outputs: 2,
  parameters: {
    seed: 'float', reliefMetres: 'float', dark: 'vec3', middle: 'vec3', light: 'vec3',
    layerTint: 'vec3', layerTinting: 'float', stain: 'vec3', staining: 'float',
    crystals: 'float', crystalScale: 'float', crystalPale: 'vec3', crystalWarm: 'vec3', crystalDark: 'vec3',
    veins: 'float', veinScale: 'float', veinColour: 'vec3', veinGlow: 'float', roughness: 'float'
  },
  build({ at, input, parameter: p }) {
    const relief = input.relief(at).toVar();
    const cloud = fractalNoise(at.mul(5), vec2(5), p.seed.add(317), 6, 0.58, 0).x.toVar();
    const speck = fractalNoise(at.mul(80), vec2(80), p.seed.add(331), 3, 0.65, 0).x.toVar();
    const standing = relief.x.sub(input.broad(at).x).div(p.reliefMetres).toVar();
    const value = cloud.mul(0.42).add(speck.mul(0.14)).add(relief.w.sub(0.5).mul(0.3)).add(standing.mul(0.6))
      .add(relief.y.sub(0.5).mul(p.layerTinting).mul(0.6)).add(0.5);
    const colour = ramp(p.dark, p.middle, p.light, value).toVar();
    const roughness = p.roughness.add(speck.mul(0.07)).toVar();
    colour.assign(mixColour(colour, p.layerTint, smoothstep(0.35, 0.8, relief.y).mul(p.layerTinting)));
    colour.assign(mixColour(colour, p.stain, smoothstep(-0.05, 0.6, cloud.negate().add(relief.w.oneMinus().mul(0.3))).mul(p.staining)));

    const crystal = powerCells(at.mul(p.crystalScale), vec2(p.crystalScale), p.seed.add(337), 1, 0.5, 0.5, 0.02, 1).toVar();
    const phase = idHash(crystal.w, p.seed.add(347)).toVar();
    const mica = step(0.86, phase.x).toVar();
    const mineral = mix(mix(p.crystalPale, p.crystalWarm, step(0.5, phase.x)), p.crystalDark, mica).mul(phase.y.mul(0.35).add(0.8));
    const crystalline = p.crystals.mul(smoothstep(-0.02, 0.1, crystal.z).mul(0.35).add(0.65)).toVar();
    colour.assign(mixColour(colour, mineral, crystalline));
    roughness.subAssign(mica.mul(p.crystals).mul(0.4));

    const veinPeriod = vec2(p.veinScale);
    const wander = fractalNoise(at.mul(veinPeriod), veinPeriod, p.seed.add(349), 6, 0.52, 0).toVar();
    // Dividing by the slope keeps a vein one width where the field runs flat.
    const vein = smoothstep(0.022, 0.003, abs(wander.x).div(max(wander.yz.length(), 0.35))).add(smoothstep(0.02, 0, abs(gradientNoise(at.mul(veinPeriod.mul(3)).add(wander.x.mul(0.9)), veinPeriod.mul(3), p.seed.add(353)).x)).mul(0.5))
      .mul(smoothstep(-0.3, 0.3, cloud)).clamp(0, 1).toVar();
    colour.assign(mixColour(colour, p.veinColour, vein.mul(p.veins)));
    roughness.subAssign(vein.mul(p.veins).mul(0.25));

    colour.assign(mix(colour, colour.mul(0.35), relief.z.mul(0.8)));
    const glint = mica.mul(p.crystals).mul(step(0.5, phase.z));
    return [
      vec4(max(colour, vec3(0.01)), roughness),
      vec4(0, relief.z, max(glint.mul(0.6), vein.mul(p.veinGlow)), 0)
    ];
  }
});
