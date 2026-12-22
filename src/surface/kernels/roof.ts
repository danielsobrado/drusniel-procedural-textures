import { abs, cos, dot, float, floor, max, min, mix, mod, select, smoothstep, sqrt, step, vec2, vec4 } from 'three/tsl';
import { defineKernel } from '../KernelRunner';
import { cellHash, dome, fractalNoise, gradientNoise, idHash } from '../nodes/noise';
import type { Float } from '../nodes/types';

export const ROOF_PROFILES = ['flat', 'pantile', 'barrel'] as const;

/**
 * Overlapping rows, up-slope along +V. Each point asks the rows that could cover it from the
 * top down, so a gap, a slipped tile or a missing one shows the course beneath it.
 *
 * Outputs the masonry cell record: [local position, distance to the exposed edge in metres,
 * identifier] and [lie of the tile in metres, up-slope distance from its tail, drip-edge
 * mask, course value].
 */
export const roofCellsKernel = defineKernel({
  name: 'roof-cells',
  inputs: [],
  outputs: 2,
  parameters: {
    seed: 'float', tileMetres: 'float', columns: 'float', courses: 'float', stagger: 'float',
    gap: 'float', widthJitter: 'float', slip: 'float', slipChance: 'float', missingChance: 'float',
    tailRound: 'float', tailRagged: 'float', thickness: 'float', profile: 'float', profileHeight: 'float'
  },
  build({ at, parameter: p }) {
    const v = at.y.mul(p.courses).toVar();
    const row = floor(v).toVar();
    const exposure = p.tileMetres.div(p.courses).toVar();
    const width = p.tileMetres.div(p.columns).toVar();
    const cell = vec4(0).toVar();
    const unit = vec4(0).toVar();
    const found = float(0).toVar();
    const ragged = fractalNoise(at.mul(vec2(46, 12)), vec2(46, 12), p.seed.add(101), 4, 0.6, 0).x.mul(p.tailRagged).toVar();

    for (const above of [1, 0, -1, -2]) {
      const course = row.add(above).toVar();
      const u = at.x.mul(p.columns).add(mod(mod(course, p.courses), 2).mul(p.stagger)).toVar();
      const edgeAt = (index: Float): Float =>
        index.add(cellHash(vec2(index, course), vec2(p.columns, p.courses), p.seed.add(103)).x.sub(0.5).mul(p.widthJitter));
      const guess = floor(u).toVar();
      const column = guess.sub(step(u, edgeAt(guess))).add(step(edgeAt(guess.add(1)), u)).toVar();
      const left = edgeAt(column).toVar();
      const right = edgeAt(column.add(1)).toVar();
      const random = cellHash(vec2(column, course), vec2(p.columns, p.courses), p.seed.add(107)).toVar();
      const more = cellHash(vec2(column, course), vec2(p.columns, p.courses), p.seed.add(109)).toVar();
      const halfWidth = right.sub(left).mul(0.5).toVar();
      const x = u.sub(left.add(right).mul(0.5)).div(halfWidth).toVar();
      const slipped = step(random.y, p.slipChance).mul(random.z).mul(0.45).add(random.z.mul(p.slip)).toVar();
      const roundness = float(1).sub(sqrt(max(x.mul(x).oneMinus(), 0))).mul(p.tailRound);
      const lean = x.mul(more.y.sub(0.5)).mul(p.slip).mul(2);
      const tail = course.sub(slipped).add(roundness).add(ragged).add(lean).toVar();
      const upslope = v.sub(tail).toVar();
      const side = abs(x).oneMinus().mul(halfWidth).mul(width).sub(p.gap.mul(0.5)).toVar();
      const present = step(p.missingChance, more.x);
      const covers = step(0, upslope).mul(step(0, side)).mul(present).mul(found.oneMinus()).toVar();

      const rise = select(
        p.profile.lessThan(0.5), float(0),
        select(p.profile.lessThan(1.5), cos(x.mul(Math.PI)).mul(0.5).add(0.5), dome(abs(x).oneMinus(), float(1)))
      ).mul(p.profileHeight);
      const lie = p.thickness.mul(course.sub(row).add(2).sub(upslope.add(tail).sub(row))).add(rise);
      const record = vec4(x, upslope.clamp(0, 1).mul(2).sub(1), min(side, upslope.mul(exposure)), random.x);
      const facts = vec4(lie, upslope, smoothstep(0.32, 0, upslope), more.z);
      cell.assign(mix(cell, record, covers));
      unit.assign(mix(unit, facts, covers));
      found.assign(max(found, covers));
    }
    return [cell, mix(vec4(p.thickness.negate(), 1, 0, 0.5), unit, found)];
  }
});

/** Adds the face of slate, fired clay or split wood to laid roof tiles. */
export const roofReliefKernel = defineKernel({
  name: 'roof-relief',
  inputs: ['cells', 'units'],
  parameters: {
    seed: 'float', bevel: 'float', chip: 'float', chipScale: 'float', tilt: 'float',
    faceRelief: 'float', faceScale: 'float', faceStretch: 'float', pits: 'float', cup: 'float', flake: 'float'
  },
  build({ at, input, parameter: p }) {
    const cell = input.cells(at).toVar();
    const unit = input.units(at).toVar();
    const random = idHash(cell.w, p.seed.add(113)).toVar();
    const shifted = at.add(random.xy).toVar();
    const breakage = fractalNoise(at.mul(p.chipScale), vec2(p.chipScale), p.seed.add(127), 4, 0.6, 0).x;
    const inside = cell.z.sub(smoothstep(0, 0.6, breakage).mul(p.chip)).toVar();
    const shoulder = dome(max(inside, 0), p.bevel).toVar();
    const period = vec2(p.faceScale.mul(p.faceStretch), p.faceScale).toVar();
    const grain = fractalNoise(shifted.mul(period), period, p.seed.add(131), 6, 0.55, 0.2).x.toVar();
    const fine = fractalNoise(at.mul(120), vec2(120), p.seed.add(137), 3, 0.6, 0).x.toVar();
    // Split stone breaks in terraces: quantise a broad field and soften the risers.
    const layers = gradientNoise(shifted.mul(p.faceScale.mul(0.5).ceil()), vec2(p.faceScale.mul(0.5).ceil()), p.seed.add(139)).x.mul(4).add(grain).toVar();
    const terrace = floor(layers).add(smoothstep(0.75, 1, layers.fract())).div(4);
    const face = grain.mul(p.faceRelief)
      .add(terrace.mul(p.flake))
      .add(cell.x.mul(random.y.sub(0.5)).add(cell.y.mul(random.z.sub(0.5))).mul(p.tilt).mul(2))
      .add(cell.x.mul(cell.x).sub(0.4).mul(random.x).mul(p.cup))
      .sub(smoothstep(0.35, 0.6, fine).mul(p.pits));
    const height = unit.x.add(face).sub(shoulder.oneMinus().mul(p.bevel).mul(0.7));
    return vec4(height, smoothstep(-0.0005, 0.0015, inside), inside, cell.w);
  }
});

/**
 * Bundled straw or reed laid down-slope in courses. Outputs [height, strand mask, tone,
 * identifier] and [traits as the finish reads them].
 */
export const thatchKernel = defineKernel({
  name: 'thatch',
  inputs: [],
  outputs: 2,
  parameters: {
    seed: 'float', strands: 'float', courses: 'float', courseDepth: 'float', strandDepth: 'float',
    bundles: 'float', bundleDepth: 'float', splay: 'float', ragged: 'float'
  },
  build({ at, parameter: p }) {
    const sway = fractalNoise(at.mul(vec2(9, 4)), vec2(9, 4), p.seed.add(149), 4, 0.5, 0).x.toVar();
    const tailNoise = fractalNoise(at.mul(vec2(60, 5)), vec2(60, 5), p.seed.add(151), 4, 0.6, 0).x;
    const course = at.y.mul(p.courses).add(tailNoise.mul(p.ragged)).toVar();
    const along = course.sub(floor(course)).toVar();
    const step0 = along.oneMinus().toVar();
    const bundle = fractalNoise(at.mul(vec2(p.bundles, p.courses)), vec2(p.bundles, p.courses), p.seed.add(157), 3, 0.5, 0).x.toVar();
    const height = float(-1).toVar();
    const tone = float(0).toVar();
    const id = float(0).toVar();
    for (const layer of [0, 1, 2, 3]) {
      const count = p.strands.mul(1 + layer * 0.25).ceil().toVar();
      const lean = gradientNoise(at.mul(vec2(30, 8)), vec2(30, 8), p.seed.add(163 + layer)).x.mul(p.splay);
      const u = at.x.mul(count).add(sway.add(lean).mul(3)).toVar();
      const column = floor(u).toVar();
      const random = cellHash(vec2(column, layer), vec2(count, 8), p.seed.add(167)).toVar();
      const pieces = p.courses.mul(3).toVar();
      const w = at.y.mul(pieces).add(random.x.mul(pieces)).toVar();
      const piece = cellHash(vec2(column, floor(w)), vec2(count, pieces), p.seed.add(173 + layer)).toVar();
      const x = u.sub(column).sub(0.5).mul(2);
      const round = sqrt(max(x.mul(x).oneMinus(), 0)).toVar();
      const rise = round.mul(0.45).add(piece.x.mul(0.55)).toVar();
      const higher = step(height, rise).toVar();
      height.assign(max(height, rise));
      tone.assign(mix(tone, piece.y.mul(0.8).add(round.mul(0.2)), higher));
      id.assign(mix(id, piece.z, higher));
    }
    const drip = smoothstep(0.25, 0, along).toVar();
    const metres = step0.mul(p.courseDepth).add(height.mul(p.strandDepth)).add(bundle.mul(p.bundleDepth))
      .sub(p.courseDepth.mul(0.5));
    return [
      vec4(metres, smoothstep(0.15, 0.55, height), tone.add(dot(vec2(bundle, sway), vec2(0.15, 0.1))), id),
      vec4(0, smoothstep(0.4, 0.05, height), 0, drip)
    ];
  }
});
