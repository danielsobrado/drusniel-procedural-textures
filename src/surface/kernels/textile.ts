import { abs, asin, cos, floor, fract, max, min, mix, mod, sin, smoothstep, sqrt, step, vec2, vec3, vec4 } from 'three/tsl';
import { defineKernel } from '../KernelRunner';
import { mixColour, ramp } from '../nodes/colour';
import { cellHash, fractalNoise } from '../nodes/noise';

export const WEAVES = ['plain', 'twill'] as const;
/** Threads after which each weave repeats. `threads` must be a whole number of them. */
export const WEAVE_REPEATS = [2, 4] as const;

const TAU = Math.PI * 2;

/** Cloth on the loom: [height in metres, seam mask, warp on top, thread tone]. */
export const weaveKernel = defineKernel({
  name: 'weave',
  inputs: [],
  parameters: {
    seed: 'float', threads: 'float', repeat: 'float', threadDepth: 'float', slack: 'float', twist: 'float',
    nap: 'float', folds: 'float', foldScale: 'float', seams: 'float', seamHeight: 'float'
  },
  build({ at, parameter: p }) {
    const slack = vec2(
      fractalNoise(at.mul(9), vec2(9), p.seed.add(829), 4, 0.55, 0).x,
      fractalNoise(at.mul(9), vec2(9), p.seed.add(839), 4, 0.55, 0).x
    ).toVar();
    const grid = at.mul(p.threads).add(slack.mul(p.slack)).toVar();
    const thread = floor(grid).toVar();
    const across = fract(grid).sub(0.5).mul(2).toVar();
    // Warp and weft are the same wave in turn, so one is always up where the other is down.
    const warpRise = cos(grid.y.add(thread.x).div(p.repeat).mul(TAU)).toVar();
    const weftRise = cos(grid.x.add(thread.y).div(p.repeat).mul(TAU)).negate().toVar();
    const yarn = cellHash(vec2(thread.x, 1), vec2(p.threads, 4), p.seed.add(853)).x.toVar();
    const pick = cellHash(vec2(thread.y, 2), vec2(p.threads, 4), p.seed.add(857)).x.toVar();
    const roundWarp = sqrt(max(across.x.mul(across.x).oneMinus(), 0)).toVar();
    const roundWeft = sqrt(max(across.y.mul(across.y).oneMinus(), 0)).toVar();
    const warpTop = roundWarp.mul(yarn.mul(0.3).add(0.75)).add(warpRise.mul(0.42)).toVar();
    const weftTop = roundWeft.mul(pick.mul(0.3).add(0.75)).add(weftRise.mul(0.42)).toVar();
    const isWarp = step(weftTop, warpTop).toVar();
    const twist = mix(sin(grid.x.mul(1.4).add(across.y).mul(TAU)), sin(grid.y.mul(1.4).add(across.x).mul(TAU)), isWarp).toVar();
    const nap = fractalNoise(at.mul(vec2(140, 140)), vec2(140, 140), p.seed.add(859), 3, 0.65, 0).x.toVar();
    const foldPeriod = vec2(p.foldScale, p.foldScale.mul(2)).toVar();
    const fold = fractalNoise(at.add(slack.mul(0.03)).mul(foldPeriod), foldPeriod, p.seed.add(863), 4, 0.45, 0.6).x.toVar();
    // Two rows of stitches either side of a doubled edge.
    const seamAt = at.y.mul(p.seams).toVar();
    const seam = abs(fract(seamAt.add(0.5)).sub(0.5)).div(max(p.seams, 1)).toVar();
    const hem = smoothstep(0.022, 0.019, seam).mul(step(0.5, p.seams)).toVar();
    const stitchAt = fract(at.x.mul(p.threads).div(4)).toVar();
    const stitch = smoothstep(0.0032, 0.0014, abs(seam.sub(0.015))).mul(smoothstep(0.12, 0.2, stitchAt)).mul(smoothstep(0.88, 0.8, stitchAt)).mul(hem).toVar();
    const height = max(warpTop, weftTop).sub(0.8).add(twist.mul(p.twist)).mul(p.threadDepth)
      .add(nap.mul(p.nap)).add(fold.mul(p.folds)).add(hem.sub(stitch.mul(0.35)).mul(p.seamHeight));
    return vec4(height, stitch, isWarp, mix(pick, yarn, isWarp).mul(0.7).add(max(warpTop, weftTop).mul(0.3)));
  }
});

/** Dyed stripes and stepped lozenges, coloured thread by thread as a weaver must. */
export const clothColourKernel = defineKernel({
  name: 'cloth-colour',
  inputs: ['weave', 'broad'],
  outputs: 2,
  parameters: {
    seed: 'float', threads: 'float', reliefMetres: 'float', stripes: 'float', stripeShare: 'float', pinstripe: 'float',
    ground: 'vec3', stripe: 'vec3', trim: 'vec3', motif: 'float', motifColumns: 'float', motifRows: 'float', motifRings: 'float',
    weft: 'vec3', weftMix: 'float', fading: 'float', fadeColour: 'vec3', stains: 'float', stainColour: 'vec3', roughness: 'float'
  },
  build({ at, input, parameter: p }) {
    const weave = input.weave(at).toVar();
    const cloud = fractalNoise(at.mul(4), vec2(4), p.seed.add(877), 6, 0.55, 0).x.toVar();
    const speck = fractalNoise(at.mul(120), vec2(120), p.seed.add(881), 3, 0.65, 0).x.toVar();
    const place = floor(at.mul(p.threads)).add(0.5).div(p.threads).toVar();
    const band = fract(place.x.mul(p.stripes)).toVar();
    const inStripe = step(band, p.stripeShare).mul(step(0.5, p.stripes)).toVar();
    const edge = min(abs(band.sub(p.stripeShare)), min(band, band.oneMinus())).div(max(p.stripes, 1)).toVar();
    const pin = step(abs(edge.sub(p.pinstripe.mul(1.6))), p.pinstripe.mul(0.5)).mul(step(0.0001, p.pinstripe)).mul(step(0.5, p.stripes));
    const colour = mix(p.ground, p.stripe, inStripe).toVar();
    // Nested diamonds. Whole threads change colour, so their sides climb in steps.
    const diamond = abs(fract(place.x.mul(p.motifColumns)).sub(0.5)).add(abs(fract(place.y.mul(p.motifRows)).sub(0.5))).toVar();
    const ring = mod(floor(diamond.mul(p.motifRings).mul(2)), 2).toVar();
    const inner = step(diamond, 0.24).toVar();
    colour.assign(mix(colour, mix(p.trim, p.stripe, inner), ring.mul(p.motif)));
    colour.assign(mix(colour, p.trim, pin));
    colour.assign(mixColour(colour, p.weft, weave.z.oneMinus().mul(p.weftMix)));
    colour.mulAssign(weave.w.mul(0.55).add(speck.mul(0.16)).add(0.62));
    const standing = weave.x.sub(input.broad(at).x).div(p.reliefMetres);
    colour.assign(mixColour(colour, p.fadeColour, smoothstep(-0.2, 0.55, cloud.add(standing.mul(0.5)).add(speck.mul(0.1))).mul(p.fading)));
    colour.assign(mixColour(colour, p.stainColour, smoothstep(0.1, 0.5, cloud.negate().add(speck.mul(0.12))).mul(p.stains)));
    colour.assign(mix(colour, p.trim.mul(0.9), weave.y.mul(0.8)));
    return [vec4(max(colour, vec3(0.01)), p.roughness.add(speck.mul(0.05))), vec4(0, weave.y.mul(0.4), 0, 0)];
  }
});

/**
 * Laid ropes lying side by side along U: strands wind round each rope and yarns round each strand.
 * [height in metres, gap mask, groove depth, rope and strand tone].
 */
export const ropeKernel = defineKernel({
  name: 'rope',
  inputs: [],
  parameters: {
    seed: 'float', tileMetres: 'float', ropes: 'float', strands: 'float', turns: 'float', yarns: 'float',
    strandDepth: 'float', yarnDepth: 'float', wander: 'float', frayDepth: 'float', gap: 'float'
  },
  build({ at, parameter: p }) {
    const drift = fractalNoise(at.mul(vec2(3, 2)), vec2(3, 2), p.seed.add(883), 3, 0.5, 0).x.toVar();
    const v = at.y.mul(p.ropes).add(drift.mul(p.wander)).toVar();
    const rope = floor(v).toVar();
    const random = cellHash(vec2(rope, 3), vec2(p.ropes, 8), p.seed.add(887)).toVar();
    const reach = fract(v).sub(0.5).mul(2).div(p.gap.oneMinus()).toVar();
    const y = reach.clamp(-0.999, 0.999).toVar();
    const angle = asin(y).div(Math.PI).toVar();
    const round = sqrt(max(y.mul(y).oneMinus(), 0)).toVar();
    // The strands show half their winding on the side that faces out.
    const winding = at.x.mul(p.turns).mul(p.strands).add(angle.mul(p.strands).mul(0.5)).add(random.x.mul(7)).toVar();
    const strand = fract(winding).sub(0.5).mul(2).toVar();
    const strandRound = sqrt(max(strand.mul(strand).oneMinus(), 0)).toVar();
    const strandId = cellHash(vec2(floor(winding), rope), vec2(p.turns.mul(p.strands), p.ropes), p.seed.add(907)).toVar();
    // Yarns turn against the strand, which is what holds a rope together.
    const yarnPhase = at.x.mul(p.turns).mul(p.strands).mul(p.yarns).sub(strand.mul(p.yarns).mul(0.42)).add(angle.mul(p.yarns)).toVar();
    const yarn = abs(fract(yarnPhase).sub(0.5)).mul(2).oneMinus().toVar();
    const fibre = fractalNoise(at.mul(vec2(60, 180)), vec2(60, 180), p.seed.add(911), 4, 0.6, 0).x.toVar();
    const radius = p.tileMetres.div(p.ropes).mul(0.5).toVar();
    const inside = smoothstep(1.02, 0.97, abs(reach)).toVar();
    const height = mix(radius.mul(-0.75), round.sub(0.7).mul(radius).add(random.y.sub(0.5).mul(radius).mul(0.25))
      .add(strandRound.sub(0.7).mul(p.strandDepth).mul(round.mul(0.7).add(0.3)))
      .add(smoothstep(0, 0.6, yarn).mul(p.yarnDepth).mul(strandRound))
      .add(fibre.mul(p.frayDepth)), inside);
    const groove = strandRound.mul(0.7).add(smoothstep(0, 0.5, yarn).mul(0.3)).toVar();
    return vec4(height, inside.oneMinus(), groove, strandId.x.mul(0.35).add(random.z.mul(0.4)).add(fibre.mul(0.25)).add(0.12));
  }
});

export const ropeColourKernel = defineKernel({
  name: 'rope-colour',
  inputs: ['rope'],
  outputs: 2,
  parameters: {
    seed: 'float', dark: 'vec3', middle: 'vec3', light: 'vec3', deep: 'vec3', tar: 'float', tarColour: 'vec3', roughness: 'float'
  },
  build({ at, input, parameter: p }) {
    const rope = input.rope(at).toVar();
    const cloud = fractalNoise(at.mul(5), vec2(5), p.seed.add(919), 5, 0.55, 0).x.toVar();
    const hair = fractalNoise(at.mul(vec2(40, 160)), vec2(40, 160), p.seed.add(929), 3, 0.6, 0).x.toVar();
    const colour = ramp(p.dark, p.middle, p.light, rope.w.add(cloud.mul(0.22)).add(hair.mul(0.18)).add(rope.z.sub(0.7).mul(0.3))).toVar();
    const tarred = smoothstep(0, 0.35, cloud.add(hair.mul(0.1)).add(p.tar).sub(0.5)).mul(step(0.0001, p.tar)).toVar();
    colour.assign(mixColour(colour, p.tarColour, tarred.mul(0.85)));
    colour.assign(mixColour(p.deep, colour, smoothstep(0.1, 0.75, rope.z).mul(rope.y.oneMinus())));
    return [vec4(max(colour, vec3(0.01)), p.roughness.sub(tarred.mul(0.25))), vec4(0, rope.y, 0, 0)];
  }
});
