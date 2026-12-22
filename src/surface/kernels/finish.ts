import { dot, max, mix, normalize, smoothstep, step, vec2, vec3, vec4 } from 'three/tsl';
import { defineKernel } from '../KernelRunner';
import { mixColour } from '../nodes/colour';
import { cellHash, fractalNoise, powerCells } from '../nodes/noise';

/** Where dirt, runoff and growth start, before they are spread over the surface. */
export const weatherSeedKernel = defineKernel({
  name: 'weather-seed',
  inputs: ['curvature', 'traits'],
  parameters: { seed: 'float' },
  build({ at, input, parameter }) {
    const curvature = input.curvature(at).toVar();
    const patches = fractalNoise(at.mul(vec2(14, 5)), vec2(14, 5), parameter.seed.add(301), 4, 0.55, 0).x;
    const source = smoothstep(0.02, 0.45, curvature.y.add(input.traits(at).w.mul(0.6)));
    return vec4(source.mul(smoothstep(-0.15, 0.5, patches)), curvature.y, 0, 1);
  }
});

/**
 * The shared weathering chain and channel packing.
 *
 * Inputs: `material` is linear albedo and roughness; `traits` is metalness, joint or gap
 * mask, sparkle or glow mask and drip-edge mask. Weathering here is intrinsic age. Snow,
 * moss and wetness are only offered as affinities, because the host decides where they lie.
 */
export const finishKernel = defineKernel({
  name: 'finish',
  inputs: ['height', 'material', 'traits', 'occlusion', 'curvature', 'streaks'],
  outputs: 4,
  parameters: {
    seed: 'float', tileMetres: 'float', reliefMetres: 'float', normalStrength: 'float',
    edgeWear: 'float', edgeColour: 'vec3', edgeRoughness: 'float',
    dirt: 'float', dirtColour: 'vec3',
    streak: 'float', streakColour: 'vec3',
    bloom: 'float', bloomColour: 'vec3',
    lichen: 'float', lichenColour: 'vec3', lichenAccent: 'vec3', lichenScale: 'float',
    fade: 'float', exposure: 'float', porosity: 'float'
  },
  build({ at, texel, input, parameter: p }) {
    const height = input.height(at).x.toVar();
    const material = input.material(at).toVar();
    const traits = input.traits(at).toVar();
    const curvature = input.curvature(at).toVar();
    const occlusion = input.occlusion(at).x.toVar();
    const colour = material.rgb.toVar();
    const roughness = material.a.toVar();

    const span = texel.mul(p.tileMetres).mul(2);
    const slope = vec2(
      input.height(at.add(vec2(texel, 0))).x.sub(input.height(at.sub(vec2(texel, 0))).x),
      input.height(at.add(vec2(0, texel))).x.sub(input.height(at.sub(vec2(0, texel))).x)
    ).div(span).mul(p.normalStrength).toVar();
    const normal = normalize(vec3(slope.negate(), 1)).toVar();

    const patches = fractalNoise(at.mul(5), vec2(5), p.seed.add(311), 5, 0.55, 0).x.toVar();
    const grit = fractalNoise(at.mul(48), vec2(48), p.seed.add(331), 3, 0.6, 0).x.toVar();

    const worn = smoothstep(0.22, 0.75, curvature.x.add(grit.mul(0.16)).add(patches.mul(0.12))).mul(p.edgeWear).toVar();
    colour.assign(mixColour(colour, p.edgeColour, worn.mul(0.7)));
    roughness.addAssign(worn.mul(p.edgeRoughness));

    const cavity = max(curvature.y, occlusion.oneMinus().mul(1.2)).clamp(0, 1).toVar();
    const dirt = smoothstep(0.08, 0.8, cavity.add(patches.mul(0.22)).add(grit.mul(0.08))).mul(p.dirt).clamp(0, 1).toVar();
    colour.assign(mixColour(colour, p.dirtColour, dirt.mul(0.8)));
    roughness.addAssign(dirt.mul(0.12));

    const runoff = smoothstep(0.03, 0.34, input.streaks(at).x).mul(p.streak).mul(patches.mul(0.5).add(0.75)).clamp(0, 1).toVar();
    colour.assign(mixColour(colour, p.streakColour, runoff.mul(0.65)));
    roughness.addAssign(runoff.mul(0.06));

    const salts = smoothstep(0.12, 0.62, patches.add(traits.y.mul(0.3)).add(grit.mul(0.22))).mul(p.bloom).toVar();
    colour.assign(mixColour(colour, p.bloomColour, salts.mul(0.6)));
    roughness.addAssign(salts.mul(0.08));

    const lichenPosition = at.mul(p.lichenScale).add(vec2(grit, patches).mul(0.14)).toVar();
    const colony = powerCells(lichenPosition, vec2(p.lichenScale), p.seed.add(353), 0.9, 0, 0, 0.05, 1).toVar();
    const kind = cellHash(vec2(colony.w.mul(4096).floor(), 3), vec2(4096), p.seed.add(359)).toVar();
    const reach = kind.x.mul(0.34).add(0.06).toVar();
    const radius = colony.xy.length().add(grit.mul(0.06)).toVar();
    const present = step(kind.y, p.lichen.mul(smoothstep(-0.35, 0.35, patches))).toVar();
    const thallus = smoothstep(reach, reach.mul(0.8), radius).mul(present).mul(traits.y.oneMinus().mul(0.7).add(0.3)).toVar();
    const rim = smoothstep(reach.mul(0.55), reach, radius);
    const lichenColour = mixColour(mixColour(p.lichenColour, p.lichenAccent, step(0.72, kind.z)), vec3(0.62, 0.63, 0.55), rim.mul(0.45));
    colour.assign(mixColour(colour, lichenColour, thallus.mul(grit.mul(0.25).add(0.7))));
    roughness.assign(mix(roughness, 0.94, thallus));

    const luminance = dot(colour, vec3(0.2126, 0.7152, 0.0722));
    colour.assign(mixColour(colour, vec3(luminance), p.fade).mul(p.exposure));

    const relief = height.div(p.reliefMetres.mul(2)).add(0.5).clamp(0, 1).toVar();
    const upward = normal.y.mul(0.5).add(0.5);
    const moss = cavity.mul(0.7).add(traits.w.mul(0.5)).add(upward.sub(0.5).max(0)).mul(patches.mul(0.5).add(0.8)).clamp(0, 1);
    const wet = p.porosity.mul(cavity.mul(0.5).add(0.6)).clamp(0, 1);

    return [
      vec4(colour.clamp(0.012, 0.92), relief),
      vec4(normal.mul(0.5).add(0.5), 1),
      vec4(occlusion, roughness.clamp(0.045, 1), traits.x.clamp(0, 1), relief),
      vec4(moss, wet, traits.z, traits.w)
    ];
  }
});
