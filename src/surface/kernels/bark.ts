import { abs, exp, floor, length, max, mix, smoothstep, step, vec2, vec3, vec4 } from 'three/tsl';
import { defineKernel } from '../KernelRunner';
import { mixColour, ramp } from '../nodes/colour';
import { cellHash, fractalNoise } from '../nodes/noise';

/**
 * Standing bark, the trunk running along V. Furrows follow the zero lines of a stretched field,
 * so ridges join and part as they do on a tree; cell borders would read as crazy paving.
 *
 * [height in metres, furrow mask, scale level in 0..1, lenticel mask].
 */
export const barkReliefKernel = defineKernel({
  name: 'bark-relief',
  inputs: [],
  parameters: {
    seed: 'float', columns: 'float', rows: 'float', wander: 'float', furrowDepth: 'float', furrowWidth: 'float', furrowShare: 'float',
    swell: 'float', crossCuts: 'float', crossDepth: 'float', crossRows: 'float',
    flakes: 'float', flakeDepth: 'float', flakeColumns: 'float', flakeRows: 'float',
    fibreRelief: 'float', fibreCount: 'float', lenticels: 'float', lenticelRows: 'float'
  },
  build({ at, parameter: p }) {
    const period = vec2(p.columns, p.rows).toVar();
    const warp = vec2(
      fractalNoise(at.mul(vec2(8, 5)), vec2(8, 5), p.seed.add(701), 5, 0.55, 0).x,
      fractalNoise(at.mul(vec2(8, 5)), vec2(8, 5), p.seed.add(709), 5, 0.55, 0).x
    ).toVar();
    const q = at.add(warp.mul(vec2(0.035, 0.05)).mul(p.wander)).toVar();
    const squash = vec2(1, p.rows.div(p.columns)).toVar();
    // Value over slope is roughly the distance to the zero line, in furrow spacings.
    const main = fractalNoise(q.mul(period), period, p.seed.add(719), 3, 0.45, 0).toVar();
    const away = abs(main.x).div(max(length(main.yz.mul(squash)), 0.5)).toVar();
    const minor = fractalNoise(q.mul(period.mul(2)), period.mul(2), p.seed.add(727), 3, 0.5, 0).toVar();
    const awayMinor = abs(minor.x).div(max(length(minor.yz.mul(squash)), 0.5)).toVar();
    // Smooth-barked trees only split here and there.
    const split = smoothstep(-0.12, 0.12, warp.x.add(p.furrowShare).sub(0.5)).toVar();
    const gape = p.furrowWidth.mul(warp.y.mul(0.9).add(1).max(0.3)).toVar();
    const branch = smoothstep(gape.mul(0.6), gape.mul(0.1), awayMinor).mul(smoothstep(-0.05, 0.3, warp.x.add(0.1))).toVar();
    const furrow = max(smoothstep(gape, gape.mul(0.25), away), branch.mul(0.75)).mul(split).toVar();
    const ridge = exp(away.mul(-7)).oneMinus().mul(exp(awayMinor.mul(-9)).oneMinus().mul(0.4).add(0.6)).mul(split).add(split.oneMinus()).toVar();

    const crossPeriod = vec2(p.columns, p.crossRows).toVar();
    const cut = fractalNoise(q.mul(crossPeriod), crossPeriod, p.seed.add(733), 3, 0.5, 0).toVar();
    const awayCut = abs(cut.x).div(max(length(cut.yz.mul(vec2(p.columns.div(p.crossRows), 1))), 0.5));
    const cross = smoothstep(0.1, 0.025, awayCut).mul(smoothstep(-0.2, 0.25, warp.y.add(p.crossCuts.sub(0.5)))).mul(step(0.0001, p.crossCuts)).toVar();

    // Scales lie in sheets: each contour of the field is the broken edge of one.
    const flakePeriod = vec2(p.flakeColumns, p.flakeRows).toVar();
    const sheet = fractalNoise(q.mul(flakePeriod), flakePeriod, p.seed.add(739), 5, 0.52, 0).x;
    const levels = sheet.mul(0.5).add(0.5).mul(p.flakes).add(ridge.mul(1.2)).toVar();
    const terrace = floor(levels).add(smoothstep(0.72, 1, levels.fract())).div(p.flakes.add(1.2)).toVar();

    const fibrePeriod = vec2(p.fibreCount, p.fibreCount.div(10).ceil()).toVar();
    const fibre = fractalNoise(q.mul(fibrePeriod), fibrePeriod, p.seed.add(743), 4, 0.6, 0).x.toVar();

    // Breathing pores: short level dashes, each cell holding at most one.
    const poreGrid = vec2(p.lenticelRows.mul(0.25).ceil(), p.lenticelRows).toVar();
    const poreRow = floor(q.y.mul(poreGrid.y)).toVar();
    const poreAt = q.mul(poreGrid).add(vec2(cellHash(vec2(poreRow, 5), vec2(poreGrid.y, 8), p.seed.add(749)).x, 0)).toVar();
    const poreCell = floor(poreAt).toVar();
    const pore = cellHash(poreCell, poreGrid, p.seed.add(751)).toVar();
    const poreOffset = poreAt.sub(poreCell).sub(0.5).sub(vec2(pore.x.sub(0.5).mul(0.3), pore.y.sub(0.5).mul(0.4))).toVar();
    const poreReach = length(poreOffset.div(vec2(pore.x.mul(0.26).add(0.08), pore.y.mul(0.12).add(0.1))));
    const lenticel = smoothstep(1, 0.7, poreReach).mul(step(pore.z, p.lenticels)).toVar();

    const height = ridge.sub(0.6).mul(p.furrowDepth)
      .add(warp.x.mul(p.swell))
      .sub(furrow.mul(p.furrowDepth).mul(0.45))
      .add(terrace.sub(0.5).mul(p.flakeDepth))
      .sub(cross.mul(p.crossDepth).mul(furrow.oneMinus()))
      .add(fibre.mul(p.fibreRelief))
      .add(lenticel.mul(p.fibreRelief).mul(1.5));
    return vec4(height, max(furrow, cross.mul(0.7)), terrace, lenticel);
  }
});

export const barkColourKernel = defineKernel({
  name: 'bark-colour',
  inputs: ['relief', 'broad'],
  outputs: 2,
  parameters: {
    seed: 'float', reliefMetres: 'float', dark: 'vec3', middle: 'vec3', light: 'vec3', inner: 'vec3', innerShare: 'float',
    furrowColour: 'vec3', lenticelColour: 'vec3', ember: 'float', emberColour: 'vec3', roughness: 'float', furrowRoughness: 'float'
  },
  build({ at, input, parameter: p }) {
    const relief = input.relief(at).toVar();
    const standing = relief.x.sub(input.broad(at).x).div(p.reliefMetres).toVar();
    const cloud = fractalNoise(at.mul(vec2(6, 4)), vec2(6, 4), p.seed.add(757), 5, 0.55, 0).x.toVar();
    const speck = fractalNoise(at.mul(vec2(110, 40)), vec2(110, 40), p.seed.add(761), 3, 0.65, 0).x.toVar();
    const blotch = fractalNoise(at.mul(vec2(22, 12)), vec2(22, 12), p.seed.add(769), 4, 0.55, 0).x.toVar();
    const colour = ramp(p.dark, p.middle, p.light, standing.mul(0.9).add(blotch.mul(0.35)).add(cloud.mul(0.25)).add(speck.mul(0.22)).add(0.48)).toVar();
    // Where a scale has dropped off, the young bark beneath still has its colour.
    const fresh = smoothstep(0.62, 0.3, relief.z.add(blotch.mul(0.35)).add(p.innerShare.oneMinus().mul(0.5))).mul(step(0.0001, p.innerShare)).toVar();
    colour.assign(mixColour(colour, p.inner.mul(speck.mul(0.3).add(1)), fresh.mul(0.85)));
    colour.assign(mixColour(colour, p.lenticelColour, relief.w.mul(0.9)));
    colour.assign(mixColour(colour, p.furrowColour, relief.y.mul(0.9)));
    const heat = relief.y.mul(smoothstep(0.05, 0.4, cloud.add(speck.mul(0.15)).add(p.ember.mul(0.5)).sub(0.1))).mul(step(0.0001, p.ember)).toVar();
    colour.assign(mixColour(colour, p.emberColour, heat));
    const roughness = mix(p.roughness, p.furrowRoughness, relief.y).add(speck.mul(0.08)).add(fresh.mul(0.05));
    return [
      vec4(max(colour, vec3(0.01)), roughness),
      vec4(0, relief.y, heat, 0)
    ];
  }
});

