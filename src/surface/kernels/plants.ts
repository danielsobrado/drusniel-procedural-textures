import { abs, cos, float, floor, fract, max, mix, pow, sin, smoothstep, sqrt, step, vec2, vec3, vec4 } from 'three/tsl';
import { defineKernel } from '../KernelRunner';
import { mixColour, ramp } from '../nodes/colour';
import { cellHash, dome, fractalNoise, idHash, powerCells } from '../nodes/noise';

/** Moss cushions made of tufts. [height in metres, cover, tuft, cushion identifier]. */
export const mossReliefKernel = defineKernel({
  name: 'moss-relief',
  inputs: [],
  parameters: {
    seed: 'float', cushionCount: 'float', cushionHeight: 'float', cushionVariation: 'float',
    tuftCount: 'float', tuftHeight: 'float', fibre: 'float', bare: 'float'
  },
  build({ at, parameter: p }) {
    const sway = fractalNoise(at.mul(6), vec2(6), p.seed.add(577), 4, 0.5, 0).toVar();
    const cushion = powerCells(at.mul(p.cushionCount).add(sway.x.mul(0.4)), vec2(p.cushionCount), p.seed.add(587), 1, p.cushionVariation, 0.5, 0.09, 1).toVar();
    const random = idHash(cushion.w, p.seed.add(593)).toVar();
    const swell = dome(cushion.z, float(0.5)).mul(random.x.mul(0.6).add(0.4)).toVar();
    const tuft = powerCells(at.mul(p.tuftCount).add(sway.x.mul(1.5)), vec2(p.tuftCount), p.seed.add(599), 1, 0.5, 0.5, 0.12, 1).toVar();
    const tuftRandom = idHash(tuft.w, p.seed.add(601)).toVar();
    const rays = cos(tuft.y.atan(tuft.x).mul(7).add(tuftRandom.x.mul(6))).mul(0.5).add(0.5);
    const star = smoothstep(0.62, 0, tuft.xy.length()).mul(rays.mul(0.45).add(0.55)).mul(tuftRandom.y.mul(0.5).add(0.5)).toVar();
    const fibre = fractalNoise(at.mul(120), vec2(120), p.seed.add(607), 3, 0.65, 0).x.toVar();
    const cover = mix(1, smoothstep(0, 0.16, swell.add(sway.x.mul(0.2)).sub(p.bare)), step(0.0001, p.bare)).toVar();
    const height = swell.sub(0.45).mul(p.cushionHeight)
      .add(star.mul(p.tuftHeight).add(fibre.mul(p.fibre)).mul(cover))
      .sub(cover.oneMinus().mul(p.cushionHeight).mul(0.25));
    return vec4(height, cover, star.add(fibre.mul(0.12)), cushion.w);
  }
});

export const mossColourKernel = defineKernel({
  name: 'moss-colour',
  inputs: ['relief'],
  outputs: 2,
  parameters: {
    seed: 'float', dark: 'vec3', middle: 'vec3', light: 'vec3', dry: 'vec3', dryness: 'float', soil: 'vec3', roughness: 'float'
  },
  build({ at, input, parameter: p }) {
    const relief = input.relief(at).toVar();
    const random = idHash(relief.w, p.seed.add(613)).toVar();
    const cloud = fractalNoise(at.mul(5), vec2(5), p.seed.add(617), 5, 0.55, 0).x.toVar();
    const colour = ramp(p.dark, p.middle, p.light, relief.z.mul(0.85).add(random.y.sub(0.5).mul(0.25)).add(cloud.mul(0.2)).add(0.08)).toVar();
    colour.assign(mixColour(colour, p.dry, smoothstep(0.1, 0.6, cloud.add(random.z.sub(0.5).mul(0.6))).mul(p.dryness).mul(relief.z.add(0.5)).mul(2)));
    colour.assign(mix(p.soil.mul(cloud.mul(0.3).add(1)), colour, relief.y));
    return [vec4(max(colour, vec3(0.01)), p.roughness), vec4(0, relief.y.oneMinus(), 0, 0)];
  }
});

/**
 * A sheet of separate leaves, tips up, each with its own proportions. Outputs height, then
 * albedo and roughness, then traits: vein mask in y, translucency in z, cutout in w.
 */
export const leafKernel = defineKernel({
  name: 'leaf',
  inputs: [],
  outputs: 3,
  parameters: {
    seed: 'float', sheet: 'float', length: 'float', width: 'float', belly: 'float', tip: 'float',
    lobes: 'float', lobeDepth: 'float', teeth: 'float', toothDepth: 'float',
    veins: 'float', veinSweep: 'float', veinRelief: 'float', bulge: 'float', netScale: 'float', curlRelief: 'float',
    dark: 'vec3', middle: 'vec3', light: 'vec3', veinColour: 'vec3',
    age: 'float', ageColour: 'vec3', ageEdge: 'vec3', roughness: 'float'
  },
  build({ at, parameter: p }) {
    const scaled = at.mul(p.sheet).toVar();
    const slot = floor(scaled).toVar();
    const random = cellHash(slot, vec2(p.sheet), p.seed.add(619)).toVar();
    const more = cellHash(slot, vec2(p.sheet), p.seed.add(631)).toVar();
    const local = fract(scaled).sub(0.5).toVar();
    const size = p.length.mul(random.x.mul(0.14).add(0.86)).toVar();
    const along = local.y.div(size).add(0.5).toVar();
    const bend = along.sub(0.5).mul(along.sub(0.5)).mul(random.y.sub(0.5)).mul(0.24).toVar();
    const x = local.x.sub(bend).toVar();
    const blade = along.sub(0.12).div(0.88).toVar();
    const t = blade.clamp(0, 1).toVar();

    // The outline rises to its widest at `belly` and closes on a tip of chosen sharpness.
    const base = pow(sin(pow(t, float(0.6931).div(p.belly.log().negate())).mul(Math.PI)).max(0), p.tip.mul(0.5).mul(t).add(0.55));
    const lobe = cos(t.mul(p.lobes).add(0.5).mul(Math.PI * 2)).mul(0.5).add(0.5).mul(p.lobeDepth).mul(smoothstep(1, 0.75, t));
    const saw = fract(t.mul(p.teeth)).oneMinus().mul(p.toothDepth);
    const halfWidth = base.mul(p.width.mul(more.x.mul(0.16).add(0.92))).mul(0.5).mul(lobe.oneMinus()).add(saw.mul(base)).toVar();
    const inside = halfWidth.sub(abs(x)).toVar();
    const lamina = smoothstep(-0.0015, 0.0015, inside).mul(step(0, blade)).mul(step(blade, 1)).toVar();
    const stalk = smoothstep(0.0095, 0.0065, abs(x)).mul(step(0, along)).mul(step(along, 0.2)).toVar();
    const cutout = max(lamina, stalk).toVar();

    const side = step(0, x).mul(2).sub(1);
    const reach = abs(x).div(max(p.width.mul(0.5), 0.01)).toVar();
    const midrib = smoothstep(t.mul(-0.007).add(0.0095), t.mul(-0.005).add(0.006), abs(x)).toVar();
    const sweep = t.sub(reach.mul(p.veinSweep).mul(reach.mul(0.35).oneMinus()).mul(0.42)).mul(p.veins).add(side.mul(0.12)).toVar();
    const lateral = abs(fract(sweep).sub(0.5)).toVar();
    const secondary = smoothstep(reach.mul(-0.035).add(0.075), reach.mul(-0.02).add(0.035), lateral).mul(smoothstep(1.06, 0.8, reach)).toVar();
    const net = powerCells(at.mul(p.netScale), vec2(p.netScale), p.seed.add(641), 1, 0.4, 0.5, 0.02, 1).toVar();
    const tertiary = smoothstep(0.07, 0.015, net.z).toVar();
    const vein = max(midrib, max(secondary.mul(0.75), tertiary.mul(0.22))).mul(lamina).toVar();

    const pillow = sqrt(lateral.mul(2).clamp(0, 1)).mul(smoothstep(0, 0.05, abs(x))).toVar();
    const waves = fractalNoise(at.mul(6), vec2(6), p.seed.add(643), 4, 0.5, 0).x.toVar();
    const height = pillow.mul(p.bulge).sub(vein.mul(p.veinRelief)).add(waves.mul(p.curlRelief))
      .add(reach.mul(reach).mul(p.curlRelief)).add(stalk.mul(lamina.oneMinus()).mul(p.bulge)).mul(cutout);

    const blotch = fractalNoise(at.mul(11).add(random.xy.mul(5)), vec2(11), p.seed.add(647), 5, 0.6, 0).x.toVar();
    const colour = ramp(p.dark, p.middle, p.light, blotch.mul(0.3).add(pillow.mul(0.22)).add(random.z.mul(0.34)).add(0.16)).toVar();
    const edge = smoothstep(0.05, 0, inside).toVar();
    const withering = smoothstep(0.75, 0.15, inside.mul(6).sub(blotch.mul(0.6)).add(p.age.oneMinus()).add(more.y.mul(0.3))).mul(p.age).toVar();
    colour.assign(mixColour(colour, p.ageColour, withering));
    colour.assign(mixColour(colour, p.ageEdge, edge.mul(withering)));
    const spot = smoothstep(0.4, 0.55, blotch.add(more.z.mul(0.2))).mul(p.age);
    colour.assign(mixColour(colour, p.ageEdge, spot.mul(0.8)));
    colour.assign(mixColour(colour, p.veinColour, vein.mul(0.65)));
    colour.assign(mix(colour, p.veinColour, stalk.mul(lamina.oneMinus())));
    const translucency = vein.mul(-0.6).add(1).mul(withering.mul(-0.35).add(1)).mul(lamina);
    return [
      vec4(height, 0, 0, 0),
      vec4(max(colour, vec3(0.01)), p.roughness.add(blotch.mul(0.06)).add(vein.mul(0.08))),
      vec4(0, vein, translucency, cutout)
    ];
  }
});
