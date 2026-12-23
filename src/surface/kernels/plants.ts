import { abs, cos, dot, float, floor, fract, max, mix, pow, sin, smoothstep, sqrt, step, vec2, vec3, vec4 } from 'three/tsl';
import { defineKernel } from '../KernelRunner';
import { mixColour, ramp } from '../nodes/colour';
import { cellHash, fractalNoise, powerCells } from '../nodes/noise';
import { forRange, type Float } from '../nodes/types';

/** How sharply neighbouring moss cushions merge. Low values melt them together. */
const CUSHION_BLEND = 5;
const SHOOT_LEAVES = 7;

/**
 * The ground moss grows on: hummocks that overlap and melt into each other. They must not be
 * cells of a partition, whose shared straight borders read as paving.
 * [height in metres, cover, tone, 0 for no shoots yet].
 */
export const mossBedKernel = defineKernel({
  name: 'moss-bed',
  inputs: [],
  parameters: {
    seed: 'float', cushionCount: 'float', cushionHeight: 'float', cushionVariation: 'float', fibre: 'float', bare: 'float'
  },
  build({ at, parameter: p }) {
    const sway = vec2(
      fractalNoise(at.mul(6), vec2(6), p.seed.add(577), 4, 0.5, 0).x,
      fractalNoise(at.mul(6), vec2(6), p.seed.add(587), 4, 0.5, 0).x
    ).toVar();
    const lattice = at.mul(p.cushionCount).add(sway.mul(0.45)).toVar();
    const origin = floor(lattice).toVar();
    const total = float(0).toVar();
    const toned = float(0).toVar();
    forRange(-1, 1, 'y', (y) => {
      forRange(-1, 1, 'x', (x) => {
        const cell = origin.add(vec2(float(x), float(y))).toVar();
        const random = cellHash(cell, vec2(p.cushionCount), p.seed.add(593)).toVar();
        const more = cellHash(cell, vec2(p.cushionCount), p.seed.add(599)).toVar();
        const offset = lattice.sub(cell.add(0.5).add(random.xy.sub(0.5).mul(0.8))).toVar();
        // Neighbours two cells away are never visited, so no cushion may reach past 1.1.
        const radius = more.x.mul(p.cushionVariation).mul(-0.4).add(1.05);
        const rise = dot(offset, offset).div(radius.mul(radius)).oneMinus().max(0).toVar();
        const weight = pow(rise.mul(more.y.mul(p.cushionVariation).oneMinus()), float(CUSHION_BLEND)).toVar();
        total.addAssign(weight);
        toned.addAssign(weight.mul(random.z));
      });
    });
    const swell = pow(total, float(1 / CUSHION_BLEND)).min(1).toVar();
    const patches = fractalNoise(at.mul(4), vec2(4), p.seed.add(601), 5, 0.55, 0).x.toVar();
    const fibre = fractalNoise(at.mul(120), vec2(120), p.seed.add(607), 3, 0.65, 0).x.toVar();
    const growth = swell.mul(0.5).add(patches.mul(0.6)).add(0.2).sub(p.bare.mul(1.5));
    const cover = mix(1, smoothstep(-0.12, 0.12, growth), step(0.0001, p.bare)).toVar();
    const height = swell.sub(0.5).mul(p.cushionHeight).add(fibre.mul(p.fibre));
    return vec4(height, cover, toned.div(max(total, 1e-5)), 0);
  }
});

/**
 * Lays one size of leafy shoot over what is already there; run it once per size. Whatever
 * stands higher wins, so shoots overlap, and one is either whole or absent at a bare patch.
 * [height in metres, light caught by the leaves, tone, cover].
 */
export const mossShootsKernel = defineKernel({
  name: 'moss-shoots',
  inputs: ['below', 'bed'],
  parameters: { seed: 'float', layer: 'float', count: 'float', tuftHeight: 'float' },
  build({ at, input, parameter: p }) {
    const lattice = at.mul(p.count).toVar();
    const origin = floor(lattice).toVar();
    const result = input.below(at).toVar();
    forRange(-1, 1, 'y', (y) => {
      forRange(-1, 1, 'x', (x) => {
        const cell = origin.add(vec2(float(x), float(y))).toVar();
        const random = cellHash(cell, vec2(p.count), p.seed.add(p.layer).add(613)).toVar();
        const more = cellHash(cell, vec2(p.count), p.seed.add(p.layer).add(617)).toVar();
        const centre = cell.add(0.5).add(random.xy.sub(0.5).mul(0.9)).toVar();
        const offset = lattice.sub(centre).toVar();
        const radius = more.x.mul(0.35).add(0.7).toVar();
        const reach = offset.length().div(radius).toVar();
        const turn = offset.y.atan(offset.x).div(Math.PI * 2).add(more.y).mul(SHOOT_LEAVES).toVar();
        // Each whorl is a ring of leaves that narrow to a point; the inner one stands higher.
        const whorl = (scale: number, shift: number): Float => {
          const along = reach.div(scale).toVar();
          return along.mul(along).oneMinus().sub(abs(fract(turn.add(shift)).sub(0.5)).mul(2).mul(along.min(1)));
        };
        const outer = whorl(1, 0).toVar();
        const inner = whorl(0.55, 0.5).toVar();
        const crown = smoothstep(0, 0.35, inner).toVar();
        const blade = smoothstep(0, 0.45, outer).toVar();
        const bed = input.bed(centre.div(p.count)).toVar();
        const covered = step(0.02, outer).mul(step(random.z, bed.y)).toVar();
        const lean = dot(offset, more.yz.sub(0.5));
        const top = bed.x.add(p.tuftHeight.mul(blade.mul(0.4).add(crown.mul(0.35)).add(lean.mul(0.5)).add(more.z.mul(0.5)))).toVar();
        const shade = blade.mul(0.35).add(crown.mul(0.4)).add(more.z.mul(0.25));
        result.assign(mix(result, vec4(top, shade, random.x, 1), covered.mul(step(result.x, top))));
      });
    });
    return result;
  }
});

export const mossColourKernel = defineKernel({
  name: 'moss-colour',
  inputs: ['shoots', 'bed'],
  outputs: 2,
  parameters: {
    seed: 'float', cushionHeight: 'float',
    dark: 'vec3', middle: 'vec3', light: 'vec3', dry: 'vec3', dryness: 'float', soil: 'vec3', roughness: 'float'
  },
  build({ at, input, parameter: p }) {
    const bed = input.bed(at).toVar();
    const shoots = input.shoots(at).toVar();
    const cloud = fractalNoise(at.mul(5), vec2(5), p.seed.add(619), 5, 0.55, 0).x.toVar();
    const swell = bed.x.div(max(p.cushionHeight, 1e-4)).add(0.5).clamp(0, 1);
    const lit = shoots.y.mul(shoots.w).toVar();
    const colour = ramp(p.dark, p.middle, p.light, lit.mul(0.6)
      .add(shoots.z.sub(0.5).mul(0.16)).add(bed.z.sub(0.5).mul(0.2)).add(swell.sub(0.5).mul(0.35)).add(cloud.mul(0.15)).add(0.14)).toVar();
    const parched = smoothstep(0.05, 0.6, cloud.add(shoots.z.sub(0.5).mul(0.5)));
    colour.assign(mixColour(colour, p.dry, parched.mul(p.dryness).mul(lit.add(0.5)).mul(2)));
    const growing = max(shoots.w, bed.y).toVar();
    colour.assign(mix(p.soil.mul(cloud.mul(0.3).add(1)), colour, growing));
    return [vec4(max(colour, vec3(0.01)), p.roughness), vec4(0, growing.oneMinus(), 0, 0)];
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
