import { abs, atan, cos, exp, float, floor, max, min, mix, sin, smoothstep, step, vec2, vec3, vec4 } from 'three/tsl';
import { defineKernel } from '../KernelRunner';
import { mixColour, ramp } from '../nodes/colour';
import { dome, fractalNoise, gradientNoise, idHash, ridgedNoise } from '../nodes/noise';

export const WOOD_CUTS = ['face', 'end', 'seamless'] as const;

const KNOT_REACH = 2.6;

/**
 * Sawn timber as slices through a growing tree. Each board sits at its own place in its log,
 * so a board near the pith shows arches, one far from it straight grain, and an end cut rings.
 *
 * Outputs [height in metres, latewood, inside distance, identifier] and [figure tone, knot
 * mask, crack mask, joint mask].
 */
export const woodKernel = defineKernel({
  name: 'wood',
  inputs: ['cells', 'units'],
  outputs: 2,
  parameters: {
    seed: 'float', tileMetres: 'float', cut: 'float', ringWidth: 'float', ringWarp: 'float', grainScale: 'float',
    knots: 'float', knotSize: 'float', weatherRelief: 'float', fibreRelief: 'float', crackDepth: 'float',
    cracks: 'float', sawMarks: 'float', sawDepth: 'float', bevel: 'float', chip: 'float', jointDepth: 'float',
    tilt: 'float', nails: 'float', taper: 'float', endless: 'float', calm: 'float'
  },
  build({ at, input, parameter: p }) {
    const cell = input.cells(at).toVar();
    const unit = input.units(at).toVar();
    const isEnd = step(0.5, p.cut).mul(step(p.cut, 1.5)).toVar();
    const isSeamless = step(1.5, p.cut).toVar();
    const board = mix(cell.w, 0.37, isSeamless).toVar();
    const random = idHash(board, p.seed.add(179)).toVar();
    const more = idHash(board, p.seed.add(181)).toVar();
    const local = cell.xy.mul(unit.xy).toVar();
    const shifted = at.add(random.yz.mul(isSeamless.oneMinus())).toVar();
    const period = vec2(p.grainScale, p.grainScale.mul(3)).toVar();
    const sway = fractalNoise(shifted.mul(period), period, p.seed.add(191), 4, 0.45, 0).x.toVar();
    const wander = gradientNoise(shifted.mul(vec2(2, 1)), vec2(2, 1), p.seed.add(193)).x.toVar();

    // The log's pith runs beneath or beside the board and drifts along it.
    const pith = vec2(random.x.sub(0.5).mul(unit.y).mul(2.4), more.x.mul(0.09).add(0.012)).toVar();
    const across = local.y.sub(pith.x).add(wander.mul(unit.y).mul(0.5));
    // A trunk narrows upwards. An endless board swings back, so its two ends meet.
    const climb = mix(local.x, sin(at.x.add(more.z).mul(Math.PI * 2)).mul(unit.x), p.endless);
    const depth = pith.y.add(wander.mul(0.02)).add(climb.mul(more.y.sub(0.5)).mul(p.taper));
    const faceRadius = vec2(across, depth).length();
    const endCentre = local.sub(vec2(random.x, more.y).sub(0.5).mul(unit.xy).mul(1.3)).toVar();
    const angle = atan(endCentre.y, endCentre.x).toVar();
    const endRadius = endCentre.length().mul(cos(angle.mul(3).add(random.y.mul(6))).mul(0.04).add(1));
    const years = mix(faceRadius, endRadius, isEnd).div(p.ringWidth).add(sway.mul(p.ringWarp)).toVar();
    const bands = floor(p.tileMetres.div(p.ringWidth).mul(0.5));
    years.assign(mix(years, at.y.mul(bands).add(sway.add(wander.mul(1.5)).mul(p.ringWarp).mul(1.6)), isSeamless));

    // A knot is a branch: its own rings inside, and the trunk's grain parting round it.
    const knotMask = float(0).toVar();
    const knotRim = float(0).toVar();
    for (const index of [0, 1]) {
      const place = idHash(board, p.seed.add(197 + index)).toVar();
      const exists = step(place.z, p.knots).mul(isEnd.oneMinus()).mul(isSeamless.oneMinus());
      const size = p.knotSize.mul(place.x.mul(0.8).add(0.5)).toVar();
      const centre = vec2(place.x.sub(0.5).mul(1.6), place.y.sub(0.5).mul(1.1)).mul(unit.xy);
      const offset = local.sub(centre).mul(vec2(0.62, 1)).toVar();
      const distance = offset.length().add(sway.mul(size).mul(0.12)).div(size).toVar();
      const bend = exp(distance.mul(distance).mul(-1 / KNOT_REACH)).mul(exists);
      years.addAssign(bend.mul(size).div(p.ringWidth).mul(1.6));
      const core = smoothstep(1.02, 0.94, distance).mul(exists).toVar();
      years.assign(mix(years, distance.mul(5).add(place.z), core));
      knotMask.assign(max(knotMask, core));
      knotRim.assign(max(knotRim, smoothstep(0.75, 1, distance).mul(smoothstep(1.22, 1, distance)).mul(exists)));
    }

    const ring = years.fract().toVar();
    const yearTone = idHash(years.floor().mul(0.0137).fract(), p.seed.add(211)).x.toVar();
    // Growth darkens slowly through a season and stops at once in winter.
    const late = smoothstep(0.35, 0.92, ring).mul(smoothstep(1, 0.96, ring)).mul(yearTone.mul(0.5).add(0.6)).toVar();
    // Here and there the figure fades and leaves the board plain.
    late.mulAssign(mix(float(1), smoothstep(-0.35, 0.3, sway.add(wander.mul(0.6))), p.calm));

    const fibrePeriod = mix(vec2(10, 260), vec2(150, 150), isEnd).toVar();
    const fibre = fractalNoise(shifted.mul(fibrePeriod), fibrePeriod, p.seed.add(223), 3, 0.6, 0).x.toVar();
    const crackPeriod = vec2(3, 34);
    const split = ridgedNoise(shifted.mul(crackPeriod).add(vec2(0, sway.mul(0.6))), crackPeriod, p.seed.add(227), 3, 0.45).toVar();
    // Shrinkage checks run out from the pith and keep their width, so measure across them.
    const checks = floor(more.z.mul(3).add(2)).toVar();
    const spoke = abs(sin(angle.add(sway.mul(0.12)).mul(checks).mul(0.5).add(random.z.mul(6)))).div(checks.mul(0.5)).mul(endRadius);
    const radial = smoothstep(0.0022, 0.0006, spoke).mul(smoothstep(0.004, 0.02, endRadius));
    const crackField = mix(smoothstep(0.86, 0.97, split), radial, isEnd);
    const crack = crackField.mul(smoothstep(0.1, 0.4, sway.add(p.cracks))).toVar();

    const sawWave = sin(at.x.add(local.y.mul(local.y).mul(1.6)).mul(p.sawMarks).mul(Math.PI * 2).add(random.z.mul(9)));
    const saw = sawWave.mul(0.5).add(0.5).mul(fractalNoise(at.mul(6), vec2(6), p.seed.add(229), 3, 0.5, 0).x.add(0.6).clamp(0, 1));

    const jagged = fractalNoise(at.mul(vec2(20, 60)), vec2(20, 60), p.seed.add(233), 4, 0.55, 0).x;
    const inside = mix(mix(cell.z, unit.y.mul(abs(cell.y).oneMinus()), p.endless).sub(smoothstep(0, 0.6, jagged).mul(p.chip)), 1, isSeamless).toVar();
    const shoulder = dome(max(inside, 0), p.bevel).toVar();
    const gapMask = smoothstep(0.0012, 0, inside).toVar();

    const nailAt = vec2(abs(local.x).sub(unit.x.sub(0.035)), abs(local.y).sub(unit.y.mul(0.5))).length().toVar();
    const nail = smoothstep(0.0055, 0.0045, nailAt).mul(p.nails).mul(isEnd.oneMinus()).mul(isSeamless.oneMinus()).toVar();

    const surface = late.sub(0.5).mul(p.weatherRelief)
      .add(fibre.mul(p.fibreRelief))
      .sub(crack.mul(p.crackDepth))
      .sub(saw.mul(p.sawDepth))
      .add(knotMask.mul(p.weatherRelief).mul(1.2))
      .sub(knotRim.mul(p.weatherRelief))
      .add(cell.x.mul(random.y.sub(0.5)).mul(p.endless.oneMinus()).add(cell.y.mul(random.z.sub(0.5))).mul(p.tilt).mul(2).mul(isSeamless.oneMinus()))
      .sub(nail.mul(0.0008));
    const height = mix(surface.sub(p.bevel.mul(0.6)), surface, shoulder)
      .sub(gapMask.mul(p.jointDepth));
    const tone = fibre.mul(0.22).add(sway.mul(0.16)).add(random.x.sub(0.5).mul(0.7).mul(isSeamless.oneMinus())).add(yearTone.sub(0.5).mul(0.14));
    return [
      vec4(height, late, min(inside, 1), board),
      vec4(tone, knotMask.add(knotRim.mul(0.7)).min(1), max(crack, nail), gapMask)
    ];
  }
});

export const woodColourKernel = defineKernel({
  name: 'wood-colour',
  inputs: ['relief', 'figure'],
  outputs: 2,
  parameters: {
    seed: 'float', early: 'vec3', middle: 'vec3', late: 'vec3', knotColour: 'vec3', silver: 'vec3', silvering: 'float',
    contrast: 'float', roughness: 'float', polish: 'float', tint: 'vec3', tinting: 'float', glow: 'float'
  },
  build({ at, input, parameter: p }) {
    const relief = input.relief(at).toVar();
    const figure = input.figure(at).toVar();
    const position = relief.y.mul(p.contrast).add(float(1).sub(p.contrast).mul(0.5)).sub(figure.x).toVar();
    const colour = ramp(p.early, p.middle, p.late, position).toVar();
    const patches = fractalNoise(at.mul(vec2(4, 9)), vec2(4, 9), p.seed.add(239), 4, 0.55, 0).x.toVar();
    const greyed = p.silvering.mul(smoothstep(-0.6, 0.35, patches.add(figure.x.mul(0.6)))).toVar();
    colour.assign(mixColour(colour, p.silver.mul(relief.y.mul(-0.45).add(1.1)).mul(figure.x.mul(0.5).add(1)), greyed));
    colour.assign(mixColour(colour, p.tint, p.tinting.mul(relief.y)));
    colour.assign(mixColour(colour, p.knotColour, figure.y.mul(relief.y.mul(0.35).add(0.5))));
    const recess = max(figure.z, figure.w).toVar();
    colour.assign(mix(colour, colour.mul(0.16), recess.mul(0.9)));
    const roughness = mix(p.roughness, p.roughness.sub(0.42), p.polish.mul(recess.oneMinus()))
      .add(relief.y.mul(-0.07)).add(greyed.mul(0.08)).add(recess.mul(0.1));
    return [
      vec4(max(colour, vec3(0.01)), roughness),
      vec4(0, recess, relief.y.mul(p.glow), 0)
    ];
  }
});
