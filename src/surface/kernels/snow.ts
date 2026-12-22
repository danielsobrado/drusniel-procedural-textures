import { abs, float, max, mix, smoothstep, sqrt, step, vec2, vec4 } from 'three/tsl';
import { defineKernel } from '../KernelRunner';
import { mixColour, ramp } from '../nodes/colour';
import { fractalNoise, gradientNoise, idHash, powerCells } from '../nodes/noise';

/** Lying snow. [height in metres, crust mask, grain, crack mask]. */
export const snowReliefKernel = defineKernel({
  name: 'snow-relief',
  inputs: [],
  parameters: {
    seed: 'float', drift: 'float', driftScale: 'float', ridges: 'float', ridgeCount: 'float', ridgeStretch: 'float',
    grain: 'float', grainScale: 'float', crust: 'float', crustScale: 'float', crustCrack: 'float', pits: 'float'
  },
  build({ at, parameter: p }) {
    const drift = fractalNoise(at.mul(p.driftScale), vec2(p.driftScale), p.seed.add(449), 5, 0.42, 0.6).toVar();
    const windPeriod = vec2(p.ridgeCount, p.ridgeCount.mul(p.ridgeStretch)).toVar();
    const wind = gradientNoise(at.mul(windPeriod).add(vec2(drift.x.mul(1.4), 0)), windPeriod, p.seed.add(457)).x
      .add(gradientNoise(at.mul(windPeriod.mul(2)).add(drift.x), windPeriod.mul(2), p.seed.add(461)).x.mul(0.45)).toVar();
    // Sastrugi are undercut on the windward side: steepen one flank of each ridge.
    const crest = smoothstep(-0.1, 0.18, wind).mul(float(1).sub(wind.clamp(0, 1).mul(0.6))).toVar();
    const plates = powerCells(at.add(drift.yz.mul(0.004)).mul(p.crustScale), vec2(p.crustScale), p.seed.add(463), 0.9, 0.5, 0.5, 0.03, 1).toVar();
    const plate = idHash(plates.w, p.seed.add(467)).toVar();
    const crustMask = p.crust.mul(smoothstep(-0.25, 0.25, drift.x.add(plate.x.sub(0.5).mul(0.5)))).toVar();
    const crack = smoothstep(0.035, 0.008, plates.z).mul(crustMask).toVar();
    const flakes = powerCells(at.mul(p.grainScale), vec2(p.grainScale), p.seed.add(479), 1, 0.6, 0.5, 0.1, 1).toVar();
    const grain = smoothstep(0, 0.4, flakes.z).mul(idHash(flakes.w, p.seed.add(487)).x).toVar();
    const melt = smoothstep(0.1, 0.55, fractalNoise(at.mul(16), vec2(16), p.seed.add(491), 3, 0.5, 0).x).toVar();
    const height = drift.x.mul(p.drift)
      .add(crest.sub(0.5).mul(p.ridges))
      .add(grain.mul(p.grain).mul(crustMask.mul(-0.7).add(1)))
      .add(plate.y.sub(0.5).mul(crustMask).mul(p.crustCrack))
      .sub(crack.mul(p.crustCrack))
      .sub(melt.mul(p.pits));
    return vec4(height, crustMask, grain, crack.add(melt.mul(step(0.0001, p.pits)).mul(0.5)).min(1));
  }
});

export const snowColourKernel = defineKernel({
  name: 'snow-colour',
  inputs: ['relief', 'broad'],
  outputs: 2,
  parameters: {
    seed: 'float', reliefMetres: 'float', shade: 'vec3', body: 'vec3', crest: 'vec3',
    glint: 'float', glintScale: 'float', roughness: 'float', crustRoughness: 'float'
  },
  build({ at, input, parameter: p }) {
    const relief = input.relief(at).toVar();
    const standing = relief.x.sub(input.broad(at).x).div(p.reliefMetres).toVar();
    const colour = ramp(p.shade, p.body, p.crest, standing.mul(2.2).add(relief.z.mul(0.2)).add(0.45).sub(relief.w.mul(0.4)));
    const flake = powerCells(at.mul(p.glintScale), vec2(p.glintScale), p.seed.add(499), 1, 0, 0.5, 0.02, 1).toVar();
    const facing = idHash(flake.w, p.seed.add(503)).toVar();
    const glint = step(facing.x, p.glint).mul(smoothstep(0.32, 0.1, flake.xy.length())).toVar();
    const roughness = mix(p.roughness, p.crustRoughness, relief.y).add(relief.z.mul(0.05)).sub(glint.mul(0.45));
    return [vec4(colour, roughness), vec4(0, relief.w, glint.mul(facing.y.mul(0.5).add(0.5)), 0)];
  }
});

/** Lake or glacier ice with buried fractures and bubbles. Outputs height, then material, then traits. */
export const iceKernel = defineKernel({
  name: 'ice',
  inputs: [],
  outputs: 3,
  parameters: {
    seed: 'float', swell: 'float', swellScale: 'float', cracks: 'float', crackScale: 'float', crackDepth: 'float',
    bubbles: 'float', bubbleScale: 'float', frost: 'float', deep: 'vec3', body: 'vec3', pale: 'vec3',
    frostColour: 'vec3', roughness: 'float', frostRoughness: 'float'
  },
  build({ at, parameter: p }) {
    const swell = fractalNoise(at.mul(p.swellScale), vec2(p.swellScale), p.seed.add(509), 5, 0.45, 0.3).toVar();
    const cloud = fractalNoise(at.mul(5), vec2(5), p.seed.add(521), 6, 0.55, 0).x.toVar();
    const lines = float(0).toVar();
    const haze = float(0).toVar();
    for (const [index, scale] of [1, 2, 3].entries()) {
      const period = p.crackScale.mul(scale).toVar();
      const bend = fractalNoise(at.mul(9), vec2(9), p.seed.add(523 + index), 4, 0.5, 0).x;
      const cell = powerCells(at.mul(period).add(vec2(cloud.mul(0.35), bend.mul(0.2))), vec2(period), p.seed.add(541 + index), 0.95, 0.5, 0.5, 0.01, 1);
      const depth = 1 / scale;
      lines.assign(max(lines, smoothstep(0.022 * scale, 0.003, abs(cell.z)).mul(depth)));
      haze.assign(max(haze, smoothstep(0.24, 0, cell.z).mul(depth).mul(0.55)));
    }
    lines.mulAssign(p.cracks.mul(cloud.mul(0.5).add(0.8)));
    haze.mulAssign(p.cracks);
    const bubble = powerCells(at.mul(p.bubbleScale), vec2(p.bubbleScale), p.seed.add(557), 1, 0, 0.5, 0.02, 1).toVar();
    const bubbleRandom = idHash(bubble.w, p.seed.add(563)).toVar();
    const radius = bubbleRandom.y.mul(bubbleRandom.y).mul(0.36).add(0.05);
    const distance = bubble.xy.length().div(radius).toVar();
    const shell = smoothstep(1.05, 0.9, distance).mul(sqrt(distance.clamp(0, 1)).mul(0.7).add(0.3))
      .mul(step(bubbleRandom.x, p.bubbles.mul(smoothstep(-0.1, 0.4, cloud)))).toVar();
    const frost = p.frost.mul(smoothstep(-0.05, 0.45, cloud.add(fractalNoise(at.mul(40), vec2(40), p.seed.add(569), 4, 0.65, 0).x.mul(0.5)))).toVar();
    const colour = ramp(p.deep, p.body, p.pale, cloud.mul(0.4).add(swell.x.mul(0.2)).add(0.35).add(haze.mul(0.5))).toVar();
    colour.assign(mixColour(colour, p.pale, max(lines, shell.mul(0.65))));
    colour.assign(mixColour(colour, p.frostColour, frost));
    return [
      vec4(swell.x.mul(p.swell).sub(lines.mul(p.crackDepth)).add(frost.mul(0.0006)), 0, 0, 0),
      vec4(colour, mix(p.roughness, p.frostRoughness, frost).add(lines.mul(0.2))),
      vec4(0, lines.mul(0.4), frost.mul(0.15), 0)
    ];
  }
});
