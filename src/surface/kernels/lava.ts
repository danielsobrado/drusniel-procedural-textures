import { abs, cos, max, mix, sin, smoothstep, step, vec2, vec3, vec4 } from 'three/tsl';
import { defineKernel } from '../KernelRunner';
import { mixColour, ramp } from '../nodes/colour';
import { fractalNoise, idHash, powerCells, ridgedNoise } from '../nodes/noise';

export const LAVA_FORMS = ['crust', 'flow'] as const;

/**
 * A skin that has set over something still soft: wrinkled into ropes, blistered, and torn open.
 * [height in metres, tear mask, heat in the tear, tone].
 */
export const lavaCrustKernel = defineKernel({
  name: 'lava-crust',
  inputs: [],
  parameters: {
    seed: 'float', plateScale: 'float', plateBend: 'float', plateRelief: 'float', tears: 'float', tearWidth: 'float', tearDepth: 'float',
    ropes: 'float', ropeRelief: 'float', blisters: 'float', blisterScale: 'float', clinker: 'float', clinkerScale: 'float'
  },
  build({ at, parameter: p }) {
    const warp = vec2(
      fractalNoise(at.mul(4), vec2(4), p.seed.add(937), 6, 0.55, 0).x,
      fractalNoise(at.mul(4), vec2(4), p.seed.add(941), 6, 0.55, 0).x
    ).toVar();
    const broad = fractalNoise(at.mul(3), vec2(3), p.seed.add(947), 4, 0.5, 0).x.toVar();
    const ragged = fractalNoise(at.mul(36), vec2(36), p.seed.add(953), 4, 0.6, 0).x.toVar();
    const q = at.add(warp.mul(p.plateBend)).toVar();
    const plate = powerCells(q.mul(p.plateScale), vec2(p.plateScale), p.seed.add(967), 1, 0.9, 0.5, 0.03, 1).toVar();
    const random = idHash(plate.w, p.seed.add(971)).toVar();
    const shard = powerCells(q.mul(p.plateScale.mul(3)), vec2(p.plateScale.mul(3)), p.seed.add(977), 1, 0.9, 0.5, 0.03, 1).toVar();

    // Tears open where the flow below still moves and close up elsewhere, so no outline is whole.
    const strain = smoothstep(-0.35, 0.4, broad.add(warp.x.mul(0.5))).toVar();
    const gape = p.tearWidth.mul(strain.mul(warp.y.mul(0.8).add(1)).add(0.06).max(0.04)).toVar();
    const wide = smoothstep(gape, gape.mul(0.35), plate.z.add(ragged.mul(gape).mul(0.5)));
    const narrow = smoothstep(gape.mul(1.3), gape.mul(0.3), shard.z.add(ragged.mul(gape).mul(0.7)))
      .mul(smoothstep(0.02, 0.4, warp.y.add(broad.mul(0.8)))).mul(0.85);
    const tear = max(wide, narrow).mul(p.tears).clamp(0, 1).toVar();

    // The skin bunches in front of whatever slowed it, each stretch in its own direction.
    const heading = random.x.mul(Math.PI * 2).add(broad.mul(1.5)).toVar();
    const pulled = plate.x.mul(cos(heading)).add(plate.y.mul(sin(heading))).add(plate.x.mul(plate.x).add(plate.y.mul(plate.y)).mul(0.7)).add(warp.x.mul(0.35));
    const wrinkle = abs(sin(pulled.mul(p.ropes).mul(Math.PI))).toVar();
    const ropy = smoothstep(0.2, 0.6, random.y.add(broad.mul(0.4))).mul(smoothstep(0, 0.25, plate.z)).toVar();
    const rope = wrinkle.mul(wrinkle).oneMinus().mul(ropy).toVar();

    const blister = powerCells(at.add(warp.mul(0.02)).mul(p.blisterScale), vec2(p.blisterScale), p.seed.add(983), 1, 0, 0.5, 0.05, 1).toVar();
    const blisterRandom = idHash(blister.w, p.seed.add(991)).toVar();
    const reach = blister.xy.length().div(blisterRandom.y.mul(0.32).add(0.08)).toVar();
    const swell = smoothstep(1, 0, reach).mul(step(blisterRandom.x, p.blisters)).toVar();
    const burst = smoothstep(0.55, 0.35, reach).mul(step(blisterRandom.x, p.blisters.mul(0.5))).toVar();

    const rubble = fractalNoise(at.mul(p.clinkerScale), vec2(p.clinkerScale), p.seed.add(997), 5, 0.62, 0).x.toVar();
    const crown = smoothstep(0, 0.4, plate.z).toVar();
    const height = crown.sub(0.6).add(random.z.sub(0.5).mul(0.6)).mul(p.plateRelief)
      .add(broad.mul(p.plateRelief).mul(0.6))
      .add(rope.sub(0.4).mul(p.ropeRelief))
      .add(swell.sub(burst.mul(1.4)).mul(p.ropeRelief).mul(0.8))
      .add(rubble.mul(p.clinker))
      .sub(tear.mul(p.tearDepth));
    const heat = strain.mul(0.75).add(tear.mul(0.35)).add(ragged.mul(0.25)).clamp(0, 1);
    return vec4(height, tear, heat, random.y.mul(0.3).add(rope.mul(0.25)).add(rubble.mul(0.3)).add(0.25));
  }
});

/** Running lava: hot filaments drawn out along V, with rafts of torn skin riding on them. */
export const lavaFlowKernel = defineKernel({
  name: 'lava-flow',
  inputs: [],
  parameters: {
    seed: 'float', flowColumns: 'float', flowRows: 'float', plateBend: 'float', plateRelief: 'float', tears: 'float',
    ropeRelief: 'float', clinker: 'float', clinkerScale: 'float'
  },
  build({ at, parameter: p }) {
    const warp = vec2(
      fractalNoise(at.mul(3), vec2(3), p.seed.add(1009), 4, 0.5, 0).x,
      fractalNoise(at.mul(3), vec2(3), p.seed.add(1013), 4, 0.5, 0).x
    ).toVar();
    const period = vec2(p.flowColumns, p.flowRows).toVar();
    const q = at.add(warp.mul(p.plateBend)).toVar();
    const curl = fractalNoise(q.mul(period), period, p.seed.add(1019), 4, 0.5, 0).toVar();
    const drawn = q.add(vec2(curl.x, 0).mul(0.05)).toVar();
    const strands = ridgedNoise(drawn.mul(period.mul(vec2(3, 1))), period.mul(vec2(3, 1)), p.seed.add(1021), 5, 0.6).toVar();
    const skin = fractalNoise(drawn.mul(period.mul(vec2(2, 2))), period.mul(vec2(2, 2)), p.seed.add(1031), 6, 0.58, 0).x.toVar();
    const rubble = fractalNoise(at.mul(p.clinkerScale), vec2(p.clinkerScale), p.seed.add(1033), 4, 0.62, 0).x.toVar();
    const raft = smoothstep(-0.06, 0.12, skin.add(curl.x.mul(0.5)).add(rubble.mul(0.12)).sub(p.tears.sub(0.5))).toVar();
    const hot = raft.oneMinus().toVar();
    const heat = strands.mul(0.95).add(curl.x.mul(0.35)).add(skin.mul(-0.5)).add(0.08).clamp(0, 1).toVar();
    // Skin that has just torn still glows at its thin edges.
    const thin = smoothstep(0.98, 0.3, raft).toVar();
    const height = raft.mul(p.plateRelief).add(rubble.mul(raft).mul(p.clinker))
      .add(strands.mul(p.ropeRelief)).add(curl.x.mul(p.plateRelief));
    return vec4(height, max(hot, thin.mul(0.8)), heat, rubble.mul(0.35).add(skin.mul(0.4)).add(0.2));
  }
});

export const lavaColourKernel = defineKernel({
  name: 'lava-colour',
  inputs: ['relief', 'broad'],
  outputs: 2,
  parameters: {
    seed: 'float', reliefMetres: 'float', dark: 'vec3', middle: 'vec3', light: 'vec3',
    hotDark: 'vec3', hotMiddle: 'vec3', hotLight: 'vec3', glow: 'float', dust: 'float', dustColour: 'vec3',
    roughness: 'float', tearRoughness: 'float', sheen: 'float'
  },
  build({ at, input, parameter: p }) {
    const relief = input.relief(at).toVar();
    const standing = relief.x.sub(input.broad(at).x).div(p.reliefMetres).toVar();
    const cloud = fractalNoise(at.mul(5), vec2(5), p.seed.add(1039), 5, 0.55, 0).x.toVar();
    const speck = fractalNoise(at.mul(96), vec2(96), p.seed.add(1049), 3, 0.65, 0).x.toVar();
    const colour = ramp(p.dark, p.middle, p.light, relief.w.add(standing.mul(0.6)).add(cloud.mul(0.25)).add(speck.mul(0.16))).toVar();
    const dusted = smoothstep(0.05, 0.6, cloud.add(speck.mul(0.35)).sub(standing.mul(0.7))).mul(p.dust).toVar();
    colour.assign(mixColour(colour, p.dustColour, dusted));
    const hot = ramp(p.hotDark, p.hotMiddle, p.hotLight, relief.z).toVar();
    colour.assign(mix(colour, hot, relief.y));
    // Rock beside a tear is warmed through before it glows.
    const roughness = mix(p.roughness.sub(p.sheen.mul(smoothstep(-0.2, 0.4, cloud))).add(speck.mul(0.08)).add(dusted.mul(0.3)), p.tearRoughness, relief.y);
    const glow = relief.y.mul(relief.z.mul(relief.z).mul(0.85).add(relief.z.mul(0.15))).mul(p.glow).toVar();
    return [vec4(max(colour, vec3(0.01)), roughness), vec4(0, relief.y.mul(p.glow.oneMinus().max(0)), glow, 0)];
  }
});
