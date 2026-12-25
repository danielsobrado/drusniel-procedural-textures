import { abs, cos, floor, max, mix, pow, sin, smoothstep, step, vec2, vec3, vec4 } from 'three/tsl';
import { defineKernel } from '../KernelRunner';
import { mixColour, ramp } from '../nodes/colour';
import { cellHash, fractalNoise, idHash, storedId, wrappedSum } from '../nodes/noise';
import { forRange } from '../nodes/types';

/** What blades grow from: tussocky soil or skin. [height in metres, cover, lie of the blades, 0],
 * then the same ground as `bladesKernel` reads what lies below it. */
export const bladeBedKernel = defineKernel({
  name: 'blade-bed',
  inputs: [],
  outputs: 2,
  parameters: { seed: 'float', tussockScale: 'float', tussockHeight: 'float', bare: 'float', swayScale: 'float' },
  build({ at, parameter: p }) {
    const mound = fractalNoise(at.mul(p.tussockScale), vec2(p.tussockScale), p.seed.add(773), 5, 0.45, 0.4).x.toVar();
    const lie = fractalNoise(at.mul(p.swayScale), vec2(p.swayScale), p.seed.add(787), 3, 0.5, 0).x;
    const patches = fractalNoise(at.mul(7), vec2(7), p.seed.add(797), 4, 0.55, 0).x;
    const cover = mix(1, smoothstep(-0.2, 0.25, patches.add(mound.mul(0.6)).add(0.45).sub(p.bare.mul(1.4))), step(0.0001, p.bare));
    const height = mound.mul(p.tussockHeight).toVar();
    return [vec4(height, cover, lie, 0), vec4(height, 0, 0, 0)];
  }
});

/**
 * Lays one size of blade, hair or frond over what is already there; run it once per size.
 * Whatever stands higher wins. [height in metres, place along the blade, roundness, identifier].
 */
export const bladesKernel = defineKernel({
  name: 'blades',
  inputs: ['below', 'bed'],
  parameters: {
    seed: 'float', layer: 'float', count: 'float',
    bladeLength: 'float', bladeWidth: 'float', bladeHeight: 'float', bladeBlunt: 'float',
    lean: 'float', leanSpread: 'float', leanSway: 'float', curl: 'float', ruffle: 'float'
  },
  build({ at, input, parameter: p }) {
    const lattice = at.mul(p.count).toVar();
    const origin = floor(lattice).toVar();
    const result = input.below(at).toVar();
    // Roots two cells away are the furthest visited, so a blade may reach 1.5 cells at most.
    forRange(-2, 2, 'y', (y) => {
      forRange(-2, 2, 'x', (x) => {
        const cell = origin.add(vec2(x.toFloat(), y.toFloat())).toVar();
        for (const twin of [0, 1]) {
          const random = cellHash(cell, vec2(p.count), p.seed.add(p.layer).add(twin * 5 + 809)).toVar();
          const more = cellHash(cell, vec2(p.count), p.seed.add(p.layer).add(twin * 5 + 811)).toVar();
          const root = cell.add(random.xy).toVar();
          const bed = input.bed(root.div(p.count)).toVar();
          const angle = p.lean.add(bed.z.mul(p.leanSway)).add(random.z.sub(0.5).mul(p.leanSpread)).mul(Math.PI * 2).toVar();
          const heading = vec2(cos(angle), sin(angle)).toVar();
          const offset = lattice.sub(root).toVar();
          const span = p.bladeLength.mul(more.x.mul(0.4).add(0.6)).toVar();
          const s = offset.dot(heading).div(span).toVar();
          const t = offset.y.mul(heading.x).sub(offset.x.mul(heading.y));
          const wave = sin(s.mul(19).add(more.z.mul(6))).mul(p.ruffle).toVar();
          const spine = s.mul(s).mul(more.y.sub(0.5)).mul(p.curl).mul(span).add(wave.mul(p.bladeWidth).mul(0.3));
          const tip = s.clamp(0, 1).oneMinus().toVar();
          const outline = mix(pow(tip, 0.75), pow(tip, 0.3), p.bladeBlunt).mul(smoothstep(-0.02, 0.12, s).mul(0.6).add(0.4));
          const width = p.bladeWidth.mul(outline).mul(wave.mul(0.25).add(1)).toVar();
          const side = t.sub(spine).div(max(width, 1e-4)).toVar();
          const round = side.mul(side).oneMinus().max(0).toVar();
          const covered = step(0, s).mul(step(s, 1)).mul(step(abs(side), 1)).mul(step(wrappedSum(random.x, more.y), bed.y));
          // A blade climbs from its root and bows over under its own weight.
          const arch = s.mul(s.mul(-0.55).add(1.3));
          const top = bed.x.add(p.bladeHeight.mul(arch.mul(0.45).add(more.z.mul(0.65)).add(round.mul(0.12))
            .add(side.mul(wave).mul(0.18)))).toVar();
          result.assign(mix(result, vec4(top, s.mul(0.9).add(0.1), round, storedId(wrappedSum(more.x, random.z))),
            covered.mul(step(result.x, top))));
        }
      });
    });
    return result;
  }
});

export const bladeColourKernel = defineKernel({
  name: 'blade-colour',
  inputs: ['blades', 'bed'],
  outputs: 2,
  parameters: {
    seed: 'float', bladeHeight: 'float', dark: 'vec3', middle: 'vec3', light: 'vec3',
    accent: 'vec3', accentShare: 'float', patchColour: 'vec3', patches: 'float', soil: 'vec3', midrib: 'float',
    depthShade: 'float', roughness: 'float'
  },
  build({ at, input, parameter: p }) {
    const blade = input.blades(at).toVar();
    const bed = input.bed(at).toVar();
    const random = idHash(blade.w, p.seed.add(821)).toVar();
    const cloud = fractalNoise(at.mul(4), vec2(4), p.seed.add(823), 5, 0.55, 0).x.toVar();
    const speck = fractalNoise(at.mul(90), vec2(90), p.seed.add(827), 3, 0.6, 0).x.toVar();
    const grown = step(0.05, blade.y).toVar();
    const standing = blade.x.sub(bed.x).div(p.bladeHeight).clamp(0, 1.2).toVar();
    const colour = ramp(p.dark, p.middle, p.light, blade.y.mul(0.34).add(random.x.mul(0.36)).add(cloud.mul(0.2)).add(blade.z.mul(0.14)).add(speck.mul(0.06)).add(0.02)).toVar();
    colour.assign(mixColour(colour, p.patchColour, smoothstep(0, 0.5, cloud.add(random.z.sub(0.5).mul(0.35))).mul(p.patches)));
    colour.assign(mixColour(colour, p.accent, step(random.y, p.accentShare).mul(0.8)));
    colour.assign(mix(colour, colour.mul(1.5), smoothstep(0.75, 1, blade.z).mul(p.midrib)));
    // Low blades sit in the shade of the ones above them.
    colour.mulAssign(mix(1, smoothstep(0, 0.85, standing).mul(0.7).add(0.3), p.depthShade));
    colour.assign(mix(p.soil.mul(cloud.mul(0.4).add(speck.mul(0.3)).add(1)), colour, grown));
    return [vec4(max(colour, vec3(0.01)), p.roughness.add(random.z.sub(0.5).mul(0.1)).add(grown.oneMinus().mul(0.1))), vec4(0, grown.oneMinus(), 0, 0)];
  }
});
