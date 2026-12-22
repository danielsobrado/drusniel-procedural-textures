import { abs, floor, max, mix, mod, select, smoothstep, step, vec2, vec3, vec4 } from 'three/tsl';
import { defineKernel } from '../KernelRunner';
import { mixColour, ramp } from '../nodes/colour';
import { cellHash, dome, fractalNoise, gradientNoise, idHash, powerCells, roundedBox } from '../nodes/noise';
import type { Float, Vec2 } from '../nodes/types';

export const MASONRY_BONDS = ['stretcher', 'english', 'flemish', 'header', 'stack', 'random'] as const;

const FLEMISH_STRETCHER_SHARE = 2 / 3;

function wobbled(at: Vec2, seed: Float, amount: Float): Vec2 {
  const period = vec2(7);
  const x = gradientNoise(at.mul(period), period, seed.add(11)).x;
  const y = gradientNoise(at.mul(period), period, seed.add(13)).x;
  return at.add(vec2(x, y).mul(amount));
}

/**
 * Coursed units. Every layout yields the same cell record, so later passes need not know
 * the bond: [local position in -1..1, distance to the unit's edge in metres, identifier]
 * and [half width, half height in metres, drip-edge mask, course value].
 */
export const coursedCellsKernel = defineKernel({
  name: 'coursed-cells',
  inputs: [],
  outputs: 2,
  parameters: {
    seed: 'float', tileMetres: 'float', columns: 'float', courses: 'float', bond: 'float', joint: 'float', corner: 'float',
    lengthJitter: 'float', courseJitter: 'float', wobble: 'float'
  },
  build({ at, parameter: p }) {
    const position = wobbled(at, p.seed, p.wobble.div(p.tileMetres)).toVar();
    const courseEdge = (index: Float): Float =>
      index.add(cellHash(vec2(index, 5), vec2(p.courses, 64), p.seed.add(17)).x.sub(0.5).mul(p.courseJitter));
    const v = position.y.mul(p.courses).toVar();
    const guess = floor(v).toVar();
    const row = guess
      .sub(step(v, courseEdge(guess)))
      .add(step(courseEdge(guess.add(1)), v)).toVar();
    const bottom = courseEdge(row).toVar();
    const top = courseEdge(row.add(1)).toVar();
    const rowRandom = cellHash(vec2(row, 9), vec2(p.courses, 64), p.seed.add(19)).toVar();
    const odd = mod(mod(row, p.courses), 2).toVar();

    const isBond = (index: number): Float => step(abs(p.bond.sub(index)), 0.5);
    const headerRow = max(isBond(3), isBond(1).mul(odd)).toVar();
    const flemish = isBond(2).toVar();
    const random = isBond(5).toVar();
    const count = p.columns.mul(headerRow.add(1)).toVar();
    const offset = mix(odd.mul(0.5).mul(isBond(4).oneMinus()), rowRandom.x, random).toVar();
    const u = position.x.mul(count).add(offset).toVar();
    const jitter = p.lengthJitter.mul(random).toVar();
    const unitEdge = (index: Float): Float =>
      index.add(cellHash(vec2(index, row), vec2(count, p.courses), p.seed.add(23)).x.sub(0.5).mul(jitter));
    const guessColumn = floor(u).toVar();
    const column = guessColumn
      .sub(step(u, unitEdge(guessColumn)))
      .add(step(unitEdge(guessColumn.add(1)), u)).toVar();
    const left = unitEdge(column).toVar();
    const right = unitEdge(column.add(1)).toVar();
    const split = left.add(FLEMISH_STRETCHER_SHARE).toVar();
    const second = flemish.mul(step(split, u)).toVar();
    right.assign(select(flemish.greaterThan(0.5).and(second.lessThan(0.5)), split, right));
    left.assign(select(second.greaterThan(0.5), split, left));

    const metres = vec2(p.tileMetres.div(count), p.tileMetres.div(p.courses)).toVar();
    const halfSize = vec2(right.sub(left), top.sub(bottom)).mul(0.5).mul(metres).sub(p.joint.mul(0.5)).toVar();
    const local = vec2(u.sub(left.add(right).mul(0.5)), v.sub(bottom.add(top).mul(0.5))).mul(metres).toVar();
    const edge = roundedBox(local, halfSize, p.corner).negate();
    const id = cellHash(vec2(column.mul(2).add(second), row), vec2(count.mul(2), p.courses), p.seed.add(29)).x;
    return [
      vec4(local.div(halfSize), edge, id),
      vec4(halfSize, 0, rowRandom.y)
    ];
  }
});

/** Uncoursed stones from a power diagram, in the same cell record as `coursedCellsKernel`. */
export const rubbleCellsKernel = defineKernel({
  name: 'rubble-cells',
  inputs: [],
  outputs: 2,
  parameters: {
    seed: 'float', tileMetres: 'float', columns: 'float', courses: 'float', joint: 'float', corner: 'float',
    jitter: 'float', sizeVariation: 'float', wobble: 'float'
  },
  build({ at, parameter: p }) {
    const period = vec2(p.columns, p.courses).toVar();
    const position = wobbled(at, p.seed, p.wobble.div(p.tileMetres));
    const height = p.tileMetres.div(p.courses).toVar();
    const cell = powerCells(
      position.mul(period), period, p.seed.add(37), p.jitter, p.sizeVariation, 0.5,
      p.corner.div(height), p.courses.div(p.columns)
    ).toVar();
    const halfSize = vec2(p.courses.div(p.columns), 1).mul(height).mul(0.5).toVar();
    return [
      vec4(cell.xy.mul(2).div(vec2(p.courses.div(p.columns), 1)), cell.z.mul(height).sub(p.joint.mul(0.5)), cell.w),
      vec4(halfSize, 0, 0.5)
    ];
  }
});

/** Relief of laid units in metres: [height, unit mask, distance inside the worn edge, identifier]. */
export const unitReliefKernel = defineKernel({
  name: 'unit-relief',
  inputs: ['cells', 'units'],
  parameters: {
    seed: 'float', tileMetres: 'float', bevel: 'float', chip: 'float', chipScale: 'float', proud: 'float', tilt: 'float',
    faceRelief: 'float', faceScale: 'float', pits: 'float', crown: 'float', jointDepth: 'float', jointRelief: 'float'
  },
  build({ at, input, parameter: p }) {
    const cell = input.cells(at).toVar();
    const random = idHash(cell.w, p.seed.add(41)).toVar();
    // Each unit reads the noise from its own place, so a face never continues across a joint.
    const shifted = at.add(random.xy).toVar();
    const breakage = fractalNoise(at.mul(p.chipScale), vec2(p.chipScale), p.seed.add(43), 4, 0.6, 0).x.toVar();
    const corner = smoothstep(0.55, 1, abs(cell.x)).mul(smoothstep(0.4, 1, abs(cell.y))).toVar();
    const lost = smoothstep(0.05, 0.55, breakage.add(random.z.mul(0.3))).mul(corner.mul(2).add(1)).mul(p.chip);
    const inside = cell.z.sub(lost).toVar();
    const mask = smoothstep(0, 0.0012, inside).toVar();
    const shoulder = dome(inside, p.bevel).toVar();

    const broad = fractalNoise(shifted.mul(p.faceScale), vec2(p.faceScale), p.seed.add(47), 6, 0.52, 0.35).x.toVar();
    const fine = fractalNoise(at.mul(110), vec2(110), p.seed.add(53), 3, 0.6, 0).x.toVar();
    const pit = smoothstep(0.32, 0.6, fine.add(broad.mul(0.25))).toVar();
    const face = random.x.sub(0.5).mul(p.proud).mul(2)
      .add(cell.x.mul(random.y.sub(0.5)).add(cell.y.mul(random.z.sub(0.5))).mul(p.tilt).mul(2))
      .add(broad.mul(p.faceRelief))
      .add(cell.xy.length().min(1).oneMinus().mul(p.crown))
      .sub(pit.mul(p.pits)).toVar();
    const grain = fractalNoise(at.mul(70), vec2(70), p.seed.add(59), 4, 0.65, 0).x;
    const sag = fractalNoise(at.mul(9), vec2(9), p.seed.add(61), 3, 0.5, 0).x;
    const joint = p.jointDepth.negate().add(grain.add(sag.mul(0.6)).mul(p.jointRelief)).toVar();
    const unit = mix(joint.sub(p.bevel.mul(0.4)), face, shoulder);
    return vec4(max(joint, unit), mask, inside, cell.w);
  }
});

/** Albedo and roughness of laid units and their joints, and the traits the finish reads. */
export const unitColourKernel = defineKernel({
  name: 'unit-colour',
  inputs: ['relief', 'units'],
  outputs: 2,
  parameters: {
    seed: 'float', dark: 'vec3', middle: 'vec3', light: 'vec3',
    accent: 'vec3', accentChance: 'float', jointColour: 'vec3',
    unitVariation: 'float', mottle: 'float', mottleScale: 'float', mottleStretch: 'float', vein: 'float', veinColour: 'vec3',
    roughness: 'float', jointRoughness: 'float', courseVariation: 'float'
  },
  build({ at, input, parameter: p }) {
    const relief = input.relief(at).toVar();
    const random = idHash(relief.w, p.seed.add(67)).toVar();
    const shifted = at.add(random.yz).toVar();
    const mottlePeriod = vec2(p.mottleScale.mul(p.mottleStretch), p.mottleScale).toVar();
    const cloud = fractalNoise(shifted.mul(mottlePeriod), mottlePeriod, p.seed.add(71), 5, 0.55, 0).x.toVar();
    const speck = fractalNoise(at.mul(90), vec2(90), p.seed.add(73), 3, 0.6, 0).x.toVar();
    const unit = input.units(at).toVar();
    const course = unit.w.sub(0.5).mul(p.courseVariation);
    const value = random.x.sub(0.5).mul(p.unitVariation).add(0.5).add(cloud.mul(p.mottle)).add(speck.mul(0.1)).add(course).toVar();
    const colour = ramp(p.dark, p.middle, p.light, value).toVar();
    const overfired = step(random.y, p.accentChance).mul(smoothstep(-0.7, 0.3, cloud.add(random.z.mul(0.6)))).toVar();
    colour.assign(mixColour(colour, p.accent, overfired.mul(0.8)));
    const seam = abs(fractalNoise(shifted.mul(6), vec2(6), p.seed.add(79), 5, 0.5, 0).x).toVar();
    colour.assign(mixColour(colour, p.veinColour, smoothstep(0.05, 0, seam).mul(p.vein)));
    const sand = fractalNoise(at.mul(64), vec2(64), p.seed.add(83), 4, 0.7, 0).x.toVar();
    const joint = p.jointColour.mul(sand.mul(0.28).add(cloud.mul(0.12)).add(1)).toVar();
    const albedo = mix(joint, colour, relief.y);
    const roughness = mix(p.jointRoughness, p.roughness.add(speck.mul(0.06)).sub(overfired.mul(0.18)).add(cloud.mul(0.05)), relief.y);
    return [vec4(max(albedo, vec3(0.01)), roughness), vec4(0, relief.y.oneMinus(), 0, unit.z)];
  }
});
