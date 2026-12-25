import { abs, cos, floor, fract, length, max, min, mix, mod, sin, smoothstep, sqrt, step, vec2, vec3, vec4 } from 'three/tsl';
import { defineKernel } from '../KernelRunner';
import { mixColour, ramp } from '../nodes/colour';
import { cellHash, fractalNoise, idHash, powerCells, storedId } from '../nodes/noise';
import { forRange, type Float } from '../nodes/types';

/**
 * Passes that add one more thing to a finished family: each reads height, material and traits
 * and hands back all three. A family runs one only when its recipe asks for it.
 */
const DRESSED = ['height', 'material', 'traits'] as const;

/**
 * A coat the material always wears: slime, rime, soot, tar, tight moss. It settles by hollow
 * or crest and by which way a face leans, and thick coats bury what they lie on.
 */
export const coatKernel = defineKernel({
  name: 'coat',
  inputs: [...DRESSED, 'broad'],
  outputs: 3,
  parameters: {
    seed: 'float', tileMetres: 'float', reliefMetres: 'float', coat: 'float', coatDepth: 'float', coatBury: 'float',
    coatHollow: 'float', coatUpward: 'float', coatPatch: 'float', coatWander: 'float', coatPatchiness: 'float', coatRun: 'float', coatEdge: 'float', coatBillow: 'float',
    coatGrain: 'float', coatRelief: 'float', coatDark: 'vec3', coatLight: 'vec3', coatRoughness: 'float', coatGlint: 'float'
  },
  build({ at, texel, input, parameter: p }) {
    const height = input.height(at).toVar();
    const material = input.material(at).toVar();
    const traits = input.traits(at).toVar();
    const broad = input.broad(at).x.toVar();
    const standing = height.x.sub(broad).div(p.reliefMetres).toVar();
    const rise = input.broad(at.sub(vec2(0, texel.mul(4)))).x.sub(input.broad(at.add(vec2(0, texel.mul(4)))).x).div(texel.mul(8).mul(p.tileMetres));
    const upward = rise.div(length(vec2(1, rise))).toVar();
    const period = vec2(p.coatPatch.mul(p.coatRun), p.coatPatch).toVar();
    const wander = vec2(
      fractalNoise(at.mul(2), vec2(2), p.seed.add(1373), 3, 0.5, 0).x,
      fractalNoise(at.mul(2), vec2(2), p.seed.add(1377), 3, 0.5, 0).x
    ).mul(p.coatWander);
    const patch = fractalNoise(at.add(wander).mul(period), period, p.seed.add(1381), 6, 0.56, 0).x.toVar();
    const grit = fractalNoise(at.mul(p.coatGrain), vec2(p.coatGrain), p.seed.add(1399), 4, 0.6, 0).x.toVar();
    // Folding the noise turns grit into cushions with creases between them.
    const grain = mix(grit, abs(grit).mul(2.4).sub(0.55), p.coatBillow).toVar();
    const tuft = fractalNoise(at.mul(p.coatGrain.mul(3)), vec2(p.coatGrain.mul(3)), p.seed.add(1409), 2, 0.6, 0).x.toVar();
    const field = patch.mul(p.coatPatchiness).add(grain.mul(0.14)).sub(standing.mul(p.coatHollow).mul(1.6)).add(upward.mul(p.coatUpward)).add(p.coat.mul(2)).sub(1).toVar();
    const cover = smoothstep(p.coatEdge.negate(), p.coatEdge, field).toVar();
    const thick = smoothstep(p.coatEdge.negate(), p.coatEdge.add(0.5), field).toVar();
    const lie = mix(height.x, broad, thick.mul(p.coatBury).min(1));
    const top = lie.add(thick.mul(p.coatDepth)).add(grain.add(tuft.mul(0.5)).mul(p.coatRelief).mul(cover));
    const colour = mixColour(p.coatDark, p.coatLight, grain.mul(0.45).add(tuft.mul(0.3)).add(patch.mul(0.3)).add(thick.mul(0.4)).add(0.2));
    const glint = step(0.42, tuft).mul(cover).mul(p.coatGlint);
    const bare = cover.oneMinus().toVar();
    return [
      vec4(top, height.yzw),
      vec4(mixColour(material.rgb, max(colour, vec3(0.01)), cover), mix(material.a, p.coatRoughness.add(grain.mul(0.08)), cover)),
      vec4(traits.x.mul(bare), traits.y.mul(bare), max(traits.z.mul(bare), glint), traits.w)
    ];
  }
});

/** Barnacles in colonies: ridged cones with a dark mouth. */
export const barnacleKernel = defineKernel({
  name: 'barnacles',
  inputs: DRESSED,
  outputs: 3,
  parameters: { seed: 'float', tileMetres: 'float', layer: 'float', count: 'float', barnacles: 'float', barnaclePale: 'vec3', barnacleDark: 'vec3' },
  build({ at, input, parameter: p }) {
    const height = input.height(at).toVar();
    const material = input.material(at).toVar();
    const traits = input.traits(at).toVar();
    const lattice = at.mul(p.count).toVar();
    const origin = floor(lattice).toVar();
    const unit = p.tileMetres.div(p.count).toVar();
    // [height, cover, shade, identifier]
    const shell = vec4(height.x, 0, 0, 0).toVar();
    forRange(-1, 1, 'y', (y) => {
      forRange(-1, 1, 'x', (x) => {
        const cell = origin.add(vec2(x.toFloat(), y.toFloat())).toVar();
        const random = cellHash(cell, vec2(p.count), p.seed.add(p.layer).add(1423)).toVar();
        const more = cellHash(cell, vec2(p.count), p.seed.add(p.layer).add(1427)).toVar();
        const centre = cell.add(0.5).add(random.xy.sub(0.5).mul(0.8)).toVar();
        const place = centre.div(p.count).toVar();
        const colony = fractalNoise(place.mul(4), vec2(4), p.seed.add(1429), 4, 0.6, 0).x;
        const offset = lattice.sub(centre).mul(vec2(1, more.x.mul(0.5).add(0.85))).toVar();
        const turn = offset.y.atan(offset.x).add(more.y.mul(6)).toVar();
        const plates = abs(sin(turn.mul(3))).toVar();
        const ribs = abs(sin(turn.mul(13))).toVar();
        const radius = more.z.mul(0.3).add(0.28).mul(plates.mul(0.1).add(0.92)).toVar();
        const reach = length(offset).div(radius).toVar();
        const wall = smoothstep(1, 0.42, reach).toVar();
        const mouth = smoothstep(0.44, 0.34, reach.add(plates.mul(0.06))).toVar();
        const lid = smoothstep(0.05, 0.14, abs(offset.x.mul(cos(more.y.mul(6))).add(offset.y.mul(sin(more.y.mul(6))))).div(radius)).mul(mouth);
        const covered = step(reach, 1).mul(step(random.z, smoothstep(-0.25, 0.35, colony.add(p.barnacles).sub(0.5)))).mul(step(0.0001, p.barnacles));
        const ground = input.height(place).x;
        const top = max(ground, height.x.mul(0.4).add(ground.mul(0.6))).add(wall.mul(ribs.mul(0.12).add(0.9)).sub(mouth.mul(0.75)).add(lid.mul(0.22)).mul(radius).mul(unit).mul(0.95)).toVar();
        const shade = wall.mul(0.55).add(ribs.mul(0.22)).add(0.2).mul(mouth.mul(0.9).oneMinus()).add(lid.mul(0.3));
        shell.assign(mix(shell, vec4(top, 1, shade, random.x), covered.mul(step(shell.x, top))));
      });
    });
    const tone = idHash(shell.w, p.seed.add(1433)).x.mul(0.3).add(shell.z.mul(0.85));
    return [
      vec4(shell.x, height.yzw),
      vec4(mix(material.rgb, max(mixColour(p.barnacleDark, p.barnaclePale, tone), vec3(0.01)), shell.y), mix(material.a, 0.78, shell.y)),
      traits.mul(vec4(shell.y.oneMinus(), shell.y.oneMinus(), shell.y.oneMinus(), 1))
    ];
  }
});

/** Cockle shells cast up on a beach, some hollow side up and some broken. */
export const shellKernel = defineKernel({
  name: 'shells',
  inputs: [...DRESSED, 'bed'],
  outputs: 3,
  parameters: { seed: 'float', tileMetres: 'float', layer: 'float', count: 'float', shells: 'float', shellPale: 'vec3', shellWarm: 'vec3', shellDark: 'vec3' },
  build({ at, input, parameter: p }) {
    const height = input.height(at).toVar();
    const material = input.material(at).toVar();
    const lattice = at.mul(p.count).toVar();
    const origin = floor(lattice).toVar();
    const unit = p.tileMetres.div(p.count).toVar();
    const shell = vec4(height.x, 0, 0, 0).toVar();
    forRange(-1, 1, 'y', (y) => {
      forRange(-1, 1, 'x', (x) => {
        const cell = origin.add(vec2(x.toFloat(), y.toFloat())).toVar();
        const random = cellHash(cell, vec2(p.count), p.seed.add(p.layer).add(1439)).toVar();
        const more = cellHash(cell, vec2(p.count), p.seed.add(p.layer).add(1447)).toVar();
        const centre = cell.add(0.5).add(random.xy.sub(0.5).mul(0.7)).toVar();
        const angle = more.x.mul(Math.PI * 2).toVar();
        const offset = lattice.sub(centre).toVar();
        const size = more.y.mul(0.22).add(0.3).toVar();
        const q = vec2(offset.x.mul(cos(angle)).add(offset.y.mul(sin(angle))), offset.y.mul(cos(angle)).sub(offset.x.mul(sin(angle)))).div(size).toVar();
        // Ribs fan out from the hinge at the bottom of a rounded, slightly wide outline.
        const hinge = q.add(vec2(0, 0.86)).toVar();
        const fan = hinge.x.atan(hinge.y).toVar();
        const rib = abs(sin(fan.mul(13))).toVar();
        const outline = length(q.mul(vec2(0.86, 1))).add(rib.mul(0.035)).add(smoothstep(0.35, 0.9, abs(fan)).mul(0.12)).toVar();
        const broken = step(more.z, 0.25).mul(step(0.12, q.x.add(sin(q.y.mul(7)).mul(0.12)))).toVar();
        const covered = step(outline, 1).mul(step(random.z, p.shells)).mul(broken.oneMinus()).toVar();
        const round = sqrt(max(outline.mul(outline).oneMinus(), 0)).toVar();
        const cupped = step(0.62, more.z).toVar();
        const growth = fract(length(hinge).mul(4.5).add(more.y)).toVar();
        const relief = mix(round, round.oneMinus().mul(0.55).add(smoothstep(1, 0.93, outline).mul(0.1)), cupped);
        const bed = input.bed(centre.div(p.count)).x;
        const top = max(bed, height.x.sub(unit.mul(0.06))).add(relief.mul(0.5).add(0.06).add(rib.mul(0.045)).add(growth.mul(0.02)).mul(size).mul(unit)).toVar();
        const shade = rib.mul(0.3).add(growth.mul(0.18)).add(round.mul(0.3)).add(cupped.mul(-0.12)).add(0.2);
        shell.assign(mix(shell, vec4(top, 1, shade, storedId(random.x)), covered.mul(step(shell.x, top))));
      });
    });
    const random = idHash(shell.w, p.seed.add(1451)).toVar();
    const body = mixColour(p.shellPale, mix(p.shellWarm, p.shellDark, step(0.72, random.x)), random.y.mul(0.95)).toVar();
    const colour = body.mul(shell.z.mul(0.75).add(0.42));
    return [
      vec4(shell.x, height.yzw),
      vec4(mix(material.rgb, max(colour, vec3(0.01)), shell.y), mix(material.a, 0.42, shell.y)),
      input.traits(at).mul(shell.y.oneMinus())
    ];
  }
});

/** Native metal in a rock: veins that stand proud, with a crust of their own salts around them. */
export const oreKernel = defineKernel({
  name: 'ore',
  inputs: DRESSED,
  outputs: 3,
  parameters: {
    seed: 'float', ore: 'float', oreScale: 'float', oreWidth: 'float', oreRelief: 'float', oreDark: 'vec3', oreLight: 'vec3',
    patina: 'vec3', patinaReach: 'float', oreRoughness: 'float'
  },
  build({ at, input, parameter: p }) {
    const height = input.height(at).toVar();
    const material = input.material(at).toVar();
    const traits = input.traits(at).toVar();
    const rich = fractalNoise(at.mul(3), vec2(3), p.seed.add(1453), 4, 0.55, 0).x.toVar();
    const grain = fractalNoise(at.mul(60), vec2(60), p.seed.add(1459), 4, 0.62, 0).x.toVar();
    const nugget = fractalNoise(at.mul(26), vec2(26), p.seed.add(1471), 4, 0.6, 0).x.toVar();
    const line = (scale: number, seed: number): Float => {
      const period = vec2(p.oreScale.mul(scale));
      const wander = fractalNoise(at.mul(period), period, p.seed.add(seed), 6, 0.5, 0).toVar();
      return abs(wander.x).div(max(wander.yz.length(), 0.4)).mul(1 / scale);
    };
    const width = p.oreWidth.mul(rich.mul(1.3).add(0.75).max(0.02)).mul(nugget.mul(0.6).add(1).max(0.2)).toVar();
    const away = min(line(1, 1481), line(2, 1487).add(p.oreWidth.mul(0.75)).add(rich.mul(-0.03))).toVar();
    const lode = smoothstep(width, width.mul(0.55), away).mul(p.ore).toVar();
    const flecks = smoothstep(0.36, 0.44, nugget.add(rich.mul(0.25)).add(grain.mul(0.15))).mul(smoothstep(p.patinaReach.mul(1.6), 0, away)).mul(p.ore).toVar();
    const metal = max(lode, flecks).clamp(0, 1).toVar();
    const crust = smoothstep(p.patinaReach, p.patinaReach.mul(0.1), away.add(grain.mul(p.patinaReach).mul(0.45)).add(rich.mul(p.patinaReach).mul(-0.9))).mul(p.ore).toVar();
    // Open metal stays bright on its crests and greens over in its dents.
    const tarnish = smoothstep(0.12, -0.3, grain.add(nugget.mul(0.5))).toVar();
    const colour = mix(material.rgb, max(mixColour(material.rgb, p.patina.mul(grain.mul(0.5).add(1)), crust.mul(grain.mul(0.4).add(0.72))), vec3(0.01)), step(0.0001, p.ore)).toVar();
    const copper = mixColour(mixColour(p.oreDark, p.oreLight, grain.mul(0.7).add(0.55)), p.patina, tarnish.mul(0.6));
    colour.assign(mix(colour, max(copper, vec3(0.01)), metal));
    return [
      vec4(height.x.add(metal.mul(nugget.mul(0.5).add(0.8)).mul(p.oreRelief)).add(crust.mul(grain).mul(p.oreRelief).mul(0.3)), height.yzw),
      vec4(colour, mix(mix(material.a, 0.92, crust.mul(0.7)), p.oreRoughness.add(tarnish.mul(0.35)), metal)),
      vec4(metal.mul(tarnish.mul(-0.85).add(1)), traits.y, traits.zw)
    ];
  }
});

/** Lines cut into dressed blocks and filled with metal: a border on each, a figure on some, and a braid along some courses. */
export const inlayKernel = defineKernel({
  name: 'inlay',
  inputs: [...DRESSED, 'cells', 'units'],
  outputs: 3,
  parameters: {
    seed: 'float', tileMetres: 'float', courses: 'float', inlay: 'float', inlayWidth: 'float', inlaySet: 'float', inlayDepth: 'float',
    figures: 'float', braids: 'float', braidCount: 'float', inlayDark: 'vec3', inlayLight: 'vec3', inlayRoughness: 'float'
  },
  build({ at, input, parameter: p }) {
    const height = input.height(at).toVar();
    const material = input.material(at).toVar();
    const traits = input.traits(at).toVar();
    const cell = input.cells(at).toVar();
    const unit = input.units(at).toVar();
    const random = idHash(cell.w, p.seed.add(1489)).toVar();
    const wear = fractalNoise(at.mul(40), vec2(40), p.seed.add(1493), 4, 0.6, 0).x.toVar();
    const cloud = fractalNoise(at.mul(5), vec2(5), p.seed.add(1499), 4, 0.55, 0).x.toVar();
    const place = cell.xy.mul(unit.xy).toVar();
    const inner = unit.xy.sub(p.inlaySet.mul(1.9)).toVar();
    const braided = step(fract(unit.w.mul(7.31)), p.braids).toVar();
    const border = abs(cell.z.sub(p.inlaySet)).toVar();
    // Nested lozenges, their points cut off by the border.
    const lozenge = abs(place.x).div(inner.y.mul(1.25)).add(abs(place.y).div(inner.y)).toVar();
    const rings = min(min(abs(lozenge.sub(0.94)), abs(lozenge.sub(0.5))).mul(inner.y).mul(0.78), abs(length(place).sub(p.inlayWidth.mul(1.6)))).toVar();
    const wings = abs(abs(place.x).sub(inner.y.mul(1.5)).sub(abs(place.y))).mul(0.707).toVar();
    const framed = step(cell.z.negate(), p.inlaySet.mul(-1.7));
    const figure = min(rings, wings).add(framed.oneMinus()).add(step(random.x, p.figures).mul(braided.oneMinus()).oneMinus()).toVar();
    // Two cords cross and recross; each passes over at every other crossing.
    const braidAt = at.x.mul(p.braidCount).toVar();
    const half = inner.y.mul(0.72).toVar();
    const wave = (shift: number): Float => abs(fract(braidAt.add(shift)).sub(0.5)).mul(4).sub(1).mul(half);
    const steep = p.braidCount.mul(4).mul(half).div(p.tileMetres).toVar();
    const lean = sqrt(steep.mul(steep).add(1)).toVar();
    const first = abs(place.y.sub(wave(0))).div(lean).toVar();
    const second = abs(place.y.sub(wave(0.5))).div(lean).toVar();
    const parity = step(0.5, fract(braidAt.add(0.25))).toVar();
    const over = mix(first, second, parity).toVar();
    const under = mix(second, first, parity).add(smoothstep(p.inlayWidth.mul(2.4), p.inlayWidth.mul(2), over)).toVar();
    const braid = min(over, under).add(step(abs(place.x), unit.x.sub(p.inlaySet.mul(1.5))).oneMinus()).add(braided.oneMinus()).toVar();

    const away = min(border, min(figure, braid)).toVar();
    const lost = smoothstep(0.34, 0.42, wear.mul(0.5).add(cloud.mul(0.5)).add(random.z.mul(0.12))).toVar();
    const line = smoothstep(p.inlayWidth, p.inlayWidth.mul(0.8), away).mul(p.inlay).toVar();
    const groove = smoothstep(p.inlayWidth.mul(1.7), p.inlayWidth.mul(1.1), away).mul(p.inlay).toVar();
    const metal = line.mul(lost.oneMinus()).toVar();
    const polish = mixColour(p.inlayDark, p.inlayLight, wear.mul(0.4).add(cloud.mul(0.35)).add(0.55)).toVar();
    const cut = material.rgb.mul(mix(1, 0.32, groove)).toVar();
    const level = groove.mul(p.inlayDepth).negate().add(metal.mul(p.inlayDepth).mul(1.35));
    return [
      vec4(height.x.add(level), height.yzw),
      vec4(mix(cut, max(polish, vec3(0.01)), metal), mix(material.a, p.inlayRoughness.add(wear.mul(0.12)), metal)),
      vec4(max(traits.x, metal), traits.y.mul(metal.oneMinus()), traits.zw)
    ];
  }
});

/** Hull planking: each board laps over the one below, held by a row of clenched iron rivets. */
export const lapKernel = defineKernel({
  name: 'lap',
  inputs: [...DRESSED, 'cells', 'units'],
  outputs: 3,
  parameters: {
    seed: 'float', tileMetres: 'float', lap: 'float', rivets: 'float', rivetSize: 'float', bead: 'float',
    ironDark: 'vec3', ironRust: 'vec3'
  },
  build({ at, input, parameter: p }) {
    const height = input.height(at).toVar();
    const material = input.material(at).toVar();
    const traits = input.traits(at).toVar();
    const cell = input.cells(at).toVar();
    const unit = input.units(at).toVar();
    const board = idHash(cell.w, p.seed.add(1511)).toVar();
    const wear = fractalNoise(at.mul(70), vec2(70), p.seed.add(1523), 4, 0.6, 0).x.toVar();
    const fromEdge = cell.y.add(1).mul(unit.y).toVar();
    // Rows start at different places, but every row holds a whole number of rivets.
    const along = fract(at.x.mul(p.rivets).add(board.x)).sub(0.5).div(p.rivets).mul(p.tileMetres).toVar();
    const spot = vec2(along, fromEdge.sub(p.rivetSize.mul(2.6))).toVar();
    const reach = length(spot).div(p.rivetSize).add(wear.mul(0.1)).toVar();
    const head = smoothstep(1, 0.86, reach).mul(step(0.0001, p.rivets)).toVar();
    const crown = sqrt(max(reach.mul(reach).oneMinus(), 0));
    const bleed = smoothstep(2.2, 0.6, length(vec2(along.mul(1.3), max(spot.y, spot.y.mul(-0.22)))).div(p.rivetSize).add(wear.mul(0.7))).mul(head.oneMinus()).toVar();
    // A moulding scraped along the lower edge.
    const mould = smoothstep(p.rivetSize.mul(0.35), 0, abs(fromEdge.sub(p.rivetSize.mul(4.6)))).toVar();
    const lie = cell.y.mul(-0.5).mul(p.lap).sub(smoothstep(0.003, 0, fromEdge).mul(p.lap).mul(0.25)).sub(mould.mul(p.bead));
    const iron = mixColour(p.ironDark, p.ironRust, smoothstep(-0.25, 0.45, wear.add(board.y.sub(0.5).mul(0.4))));
    const colour = mixColour(material.rgb.mul(mix(1, 0.55, mould)), p.ironRust.mul(0.55), bleed.mul(0.6)).toVar();
    return [
      vec4(height.x.add(lie).add(crown.mul(head).mul(p.rivetSize).mul(0.45)), height.yzw),
      vec4(mix(max(colour, vec3(0.01)), max(iron, vec3(0.01)), head), mix(material.a, wear.mul(0.15).add(0.62), head)),
      vec4(head.mul(smoothstep(0.2, -0.3, wear)).mul(0.8), traits.y.mul(head.oneMinus()), traits.zw)
    ];
  }
});

/**
 * Standing water, tar or slush: raises a bed's hollows to one level. [height, 0, crack mask, tone],
 * then the same bed for loose pieces, which sinks where floating ones have drifted apart.
 */
export const floodKernel = defineKernel({
  name: 'flood',
  inputs: ['bed'],
  outputs: 2,
  parameters: { seed: 'float', waterLevel: 'float', openWater: 'float' },
  build({ at, input, parameter: p }) {
    const bed = input.bed(at).toVar();
    const swell = fractalNoise(at.mul(8), vec2(8), p.seed.add(1531), 3, 0.5, 0).x.mul(0.0001);
    const wet = step(bed.x, p.waterLevel).toVar();
    const flooded = vec4(max(bed.x, p.waterLevel.add(swell)), bed.y, bed.z.mul(wet.oneMinus()), bed.w.mul(wet.oneMinus())).toVar();
    const drift = fractalNoise(at.mul(4), vec2(4), p.seed.add(1537), 5, 0.55, 0).x;
    const open = smoothstep(0.03, 0.12, drift.add(p.openWater).sub(0.5)).mul(step(0.0001, p.openWater)).mul(wet);
    return [flooded, vec4(flooded.x.sub(open.mul(0.05)), flooded.yzw)];
  }
});

/** Colours what the flood covers by its depth, and darkens the shore it has soaked. */
export const waterColourKernel = defineKernel({
  name: 'water-colour',
  inputs: [...DRESSED, 'bed'],
  outputs: 3,
  parameters: {
    seed: 'float', reliefMetres: 'float', waterLevel: 'float', waterColour: 'vec3', waterClarity: 'float', waterRoughness: 'float',
    scum: 'float', scumColour: 'vec3', shore: 'float'
  },
  build({ at, input, parameter: p }) {
    const height = input.height(at).toVar();
    const material = input.material(at).toVar();
    const traits = input.traits(at).toVar();
    const depth = p.waterLevel.sub(input.bed(at).x).toVar();
    // Pieces that float or stand in the water rise above its level.
    const clear = smoothstep(0.0005, 0.0002, height.x.sub(p.waterLevel)).toVar();
    const under = smoothstep(0, 0.0012, depth).mul(clear).toVar();
    const film = fractalNoise(at.mul(6).add(vec2(height.x, 0)), vec2(6), p.seed.add(1543), 6, 0.6, 0).toVar();
    const scum = smoothstep(0.05, 0.3, film.x.add(p.scum).sub(0.5)).mul(step(0.0001, p.scum)).toVar();
    const soaked = smoothstep(p.shore.negate(), 0, depth).mul(under.oneMinus()).mul(clear.mul(0.4).add(0.6)).toVar();
    const damp = material.rgb.mul(mix(1, 0.5, soaked)).toVar();
    const deep = mix(damp.mul(0.7), p.waterColour, smoothstep(0, max(p.waterClarity, 1e-4), depth)).toVar();
    deep.assign(mixColour(deep, p.scumColour, scum.mul(0.7)));
    return [
      height,
      vec4(mix(damp, max(deep, vec3(0.01)), under), mix(mix(material.a, 0.35, soaked.mul(0.8)), p.waterRoughness.add(scum.mul(0.3)), under)),
      vec4(traits.x, traits.y.mul(under.oneMinus()), traits.zw)
    ];
  }
});

const ROOT_COUNT = 6;

/** Roots that surface, run on and dive again. [height in metres, root mask, bark tone, 0]. */
export const rootsKernel = defineKernel({
  name: 'roots',
  inputs: ['bed'],
  parameters: { seed: 'float', tileMetres: 'float', roots: 'float', rootSize: 'float' },
  build({ at, input, parameter: p }) {
    const bed = input.bed(at).toVar();
    const result = vec4(bed.x, 0, 0, 0).toVar();
    const wander = vec2(
      fractalNoise(at.mul(5), vec2(5), p.seed.add(1549), 4, 0.5, 0).x,
      fractalNoise(at.mul(5), vec2(5), p.seed.add(1553), 4, 0.5, 0).x
    ).toVar();
    const bark = fractalNoise(at.mul(44), vec2(44), p.seed.add(1559), 4, 0.6, 0).x.toVar();
    forRange(0, ROOT_COUNT - 1, 'i', (i) => {
      const index = i.toFloat().toVar();
      const random = cellHash(vec2(index, 1), vec2(64, 8), p.seed.add(1567)).toVar();
      const more = cellHash(vec2(index, 2), vec2(64, 8), p.seed.add(1571)).toVar();
      const exists = step(index.add(0.5), p.roots).toVar();
      const turned = mod(index, 2).toVar();
      const run = mix(at.x, at.y, turned).toVar();
      const side = mix(at.y, at.x, turned).toVar();
      const phase = run.mul(Math.PI * 2).toVar();
      const centre = random.x
        .add(sin(phase.add(random.y.mul(6.3))).mul(random.z.mul(0.09).add(0.05)))
        .add(sin(phase.mul(2).add(more.y.mul(6.3))).mul(0.035))
        .add(sin(phase.mul(5).add(more.x.mul(6.3))).mul(0.009)).add(mix(wander.x, wander.y, turned).mul(0.018)).toVar();
      const slope = cos(phase.add(random.y.mul(6.3))).mul(random.z.mul(0.09).add(0.05)).add(cos(phase.mul(2).add(more.y.mul(6.3))).mul(0.07)).mul(Math.PI * 2).toVar();
      const away = fract(side.sub(centre).add(0.5)).sub(0.5).div(sqrt(slope.mul(slope).add(1))).mul(p.tileMetres).toVar();
      const depthWave = sin(phase.add(more.z.mul(6.3))).add(sin(phase.mul(3).add(more.x.mul(6.3))).mul(0.35)).toVar();
      const radius = p.rootSize.mul(random.y.mul(0.6).add(0.55)).mul(bark.mul(0.1).add(1)).mul(depthWave.mul(0.14).add(0.9)).toVar();
      const round = sqrt(max(away.div(radius).mul(away.div(radius)).oneMinus(), 0)).toVar();
      const top = bed.x.add(round.sub(0.62).add(depthWave.mul(0.45)).mul(radius)).add(bark.mul(radius).mul(0.05)).toVar();
      // Cracks in the bark run round a root and lines along it.
      const line = sin(away.div(radius).mul(9).add(bark.mul(3))).mul(0.25).add(bark.mul(0.6)).add(round.mul(0.4)).add(0.2);
      result.assign(mix(result, vec4(top, 1, line, 0), exists.mul(step(0.01, round)).mul(step(result.x, top))));
    });
    return result;
  }
});

/** Puts roots into the bed that pieces fall on. */
export const rootedKernel = defineKernel({
  name: 'rooted',
  inputs: ['bed', 'roots'],
  parameters: {},
  build({ at, input }) {
    const bed = input.bed(at).toVar();
    return vec4(max(bed.x, input.roots(at).x), bed.yzw);
  }
});

export const rootColourKernel = defineKernel({
  name: 'root-colour',
  inputs: [...DRESSED, 'roots'],
  outputs: 3,
  parameters: { seed: 'float', rootDark: 'vec3', rootLight: 'vec3' },
  build({ at, input, parameter: p }) {
    const height = input.height(at).toVar();
    const material = input.material(at).toVar();
    const root = input.roots(at).toVar();
    const shown = root.y.mul(smoothstep(0.0012, 0.0002, height.x.sub(root.x))).toVar();
    const speck = fractalNoise(at.mul(80), vec2(80), p.seed.add(1579), 3, 0.65, 0).x;
    const colour = max(mixColour(p.rootDark, p.rootLight, root.z.add(speck.mul(0.25))), vec3(0.01));
    return [height, vec4(mix(material.rgb, colour, shown), mix(material.a, 0.82, shown)), input.traits(at)];
  }
});

/**
 * Broken ironwork, one size at a time: bitten plates with rivet holes, bars, and links.
 * [height in metres, coverage, edge shading, identifier], as loose ground pieces are.
 */
export const scrapKernel = defineKernel({
  name: 'scrap',
  inputs: ['below', 'bed'],
  parameters: {
    seed: 'float', tileMetres: 'float', layer: 'float', count: 'float', cover: 'float', pieceSize: 'float',
    pieceVariation: 'float', pieceAspect: 'float', pieceHeight: 'float', pieceBurial: 'float'
  },
  build({ at, input, parameter: p }) {
    const bite = fractalNoise(at.mul(p.count.mul(4)), vec2(p.count.mul(4)), p.seed.add(p.layer).add(1583), 4, 0.6, 0).x.toVar();
    const lattice = at.mul(p.count).toVar();
    const origin = floor(lattice).toVar();
    const unit = p.tileMetres.div(p.count).toVar();
    const result = input.below(at).toVar();
    forRange(-1, 1, 'y', (y) => {
      forRange(-1, 1, 'x', (x) => {
        const cell = origin.add(vec2(x.toFloat(), y.toFloat())).toVar();
        const random = cellHash(cell, vec2(p.count), p.seed.add(p.layer).add(1597)).toVar();
        const more = cellHash(cell, vec2(p.count), p.seed.add(p.layer).add(1601)).toVar();
        const centre = cell.add(0.5).add(random.xy.sub(0.5).mul(0.8)).toVar();
        const angle = more.x.mul(Math.PI * 2).toVar();
        const offset = lattice.sub(centre).toVar();
        const q = vec2(offset.x.mul(cos(angle)).add(offset.y.mul(sin(angle))), offset.y.mul(cos(angle)).sub(offset.x.mul(sin(angle)))).toVar();
        const size = p.pieceSize.mul(more.y.mul(p.pieceVariation).oneMinus()).toVar();
        const aspect = p.pieceAspect.mul(more.z.mul(0.7).add(0.6)).max(1);
        const kind = fract(random.z.mul(17.7)).toVar();
        const isBar = step(0.58, kind).mul(step(kind, 0.93)).toVar();
        const isLink = step(0.93, kind).toVar();
        const half = vec2(size, size.div(mix(aspect, 7.5, isBar))).toVar();
        const plate = min(half.x.sub(abs(q.x)), half.y.sub(abs(q.y))).sub(bite.add(0.15).max(0).mul(size).mul(0.32).mul(isBar.mul(0.8).oneMinus())).toVar();
        const holeAt = abs(q).sub(half.mul(vec2(0.72, 0.6))).toVar();
        const hole = size.mul(0.085).sub(length(holeAt)).toVar();
        const thickness = size.mul(0.13).toVar();
        // Rings are bent out of round, and most have rusted through somewhere.
        const ring = thickness.mul(more.z.mul(0.5).add(0.5)).sub(abs(length(q.mul(vec2(random.x.mul(0.5).add(0.5), 1))).sub(size.mul(random.y.mul(0.25).add(0.35)))));
        const link = min(ring, size.mul(random.y.mul(1.1)).sub(q.x)).toVar();
        const inside = mix(min(plate, hole.negate().add(isBar)), link, isLink).toVar();
        const covered = step(0, inside).mul(step(random.z, p.cover)).toVar();
        const rounded = max(isBar, isLink).toVar();
        const profile = mix(smoothstep(0, 0.02, inside), sqrt(inside.div(thickness).clamp(0, 1)), rounded).toVar();
        const lie = q.x.mul(more.z.sub(0.5)).add(q.y.mul(random.x.sub(0.5))).mul(0.5).add(q.x.mul(q.x).mul(random.y.sub(0.4)).mul(0.6).mul(rounded.oneMinus()));
        const bed = input.bed(centre.div(p.count)).x;
        const top = bed.add(profile.mul(p.pieceHeight).mul(mix(0.4, 1, rounded)).add(lie).sub(random.y.mul(p.pieceBurial).mul(0.35)).mul(unit)).toVar();
        const shade = smoothstep(0.09, 0, inside).mul(0.45).add(0.4);
        result.assign(mix(result, vec4(top, 1, shade, storedId(random.x)), covered.mul(step(result.x, top))));
      });
    });
    return result;
  }
});

/** Rust on scrap: black scale lifting off orange, which bleeds into the mud beside it. */
export const rustKernel = defineKernel({
  name: 'rust',
  inputs: [...DRESSED, 'pieces', 'spread'],
  outputs: 3,
  parameters: { seed: 'float', rustDark: 'vec3', rustMiddle: 'vec3', rustLight: 'vec3', scaleColour: 'vec3', rustRelief: 'float' },
  build({ at, input, parameter: p }) {
    const height = input.height(at).toVar();
    const material = input.material(at).toVar();
    const piece = input.pieces(at).toVar();
    const random = idHash(piece.w, p.seed.add(1607)).toVar();
    const cloud = fractalNoise(at.mul(12), vec2(12), p.seed.add(1609), 5, 0.6, 0).x.toVar();
    const pit = fractalNoise(at.mul(70), vec2(70), p.seed.add(1613), 4, 0.65, 0).x.toVar();
    const flake = smoothstep(0.02, 0.12, cloud.add(pit.mul(0.3)).add(random.x.sub(0.6).mul(0.5))).toVar();
    const colour = ramp(p.rustDark, p.rustMiddle, p.rustLight, piece.z.mul(0.55).add(pit.mul(0.45)).add(cloud.mul(0.3)).add(random.y.mul(0.25)).add(0.02)).toVar();
    colour.assign(mixColour(colour, p.scaleColour, flake.mul(0.85)));
    const bled = smoothstep(0.12, 0.7, input.spread(at).y.add(cloud.mul(0.35))).mul(piece.y.oneMinus()).toVar();
    const mud = mixColour(material.rgb, p.rustMiddle.mul(0.7), bled.mul(0.7));
    return [
      vec4(height.x.add(flake.mul(0.7).add(pit.mul(0.6)).mul(p.rustRelief).mul(piece.y)), height.yzw),
      vec4(max(mix(mud, colour, piece.y), vec3(0.01)), mix(material.a, mix(0.9, 0.5, flake), piece.y)),
      input.traits(at).add(vec4(flake.mul(piece.y).mul(0.55), 0, 0, 0))
    ];
  }
});

/** Joints and a few broken stones opened by heat: black at their lips, still alight inside. */
export const fissureKernel = defineKernel({
  name: 'fissures',
  inputs: [...DRESSED, 'cells'],
  outputs: 3,
  parameters: {
    seed: 'float', tileMetres: 'float', fissures: 'float', fissureScale: 'float', fissureWidth: 'float', fissureDepth: 'float',
    fissureHeat: 'float', fissureColour: 'vec3', charColour: 'vec3'
  },
  build({ at, input, parameter: p }) {
    const height = input.height(at).toVar();
    const material = input.material(at).toVar();
    const cells = input.cells(at).toVar();
    const ragged = fractalNoise(at.mul(36), vec2(36), p.seed.add(1637), 4, 0.6, 0).x.toVar();
    const region = fractalNoise(at.mul(3), vec2(3), p.seed.add(1657), 4, 0.55, 0).x.toVar();
    const open = smoothstep(-0.1, 0.3, region.add(p.fissures).sub(0.5)).toVar();
    const joint = cells.z.max(0).toVar();
    // Straight breaks with ragged lips, only through stones that have given way.
    const period = vec2(p.fissureScale).toVar();
    const shard = powerCells(at.add(vec2(ragged, ragged.negate()).mul(0.006)).mul(period), period, p.seed.add(1663), 1, 0.3, 0.5, 0, 1).z;
    const broken = step(idHash(cells.w, p.seed.add(1667)).x, p.fissures.mul(0.8)).toVar();
    const split = shard.div(p.fissureScale).mul(p.tileMetres).add(broken.oneMinus()).toVar();
    const gape = p.fissureWidth.mul(open).mul(ragged.mul(0.9).add(0.85).max(0.1)).add(1e-5).toVar();
    const away = min(joint, split.mul(1.8)).toVar();
    const crack = smoothstep(gape, gape.mul(0.4), away).mul(smoothstep(0, 0.15, open)).toVar();
    const char = smoothstep(p.fissureWidth.mul(8), 0, away.add(ragged.mul(p.fissureWidth).mul(3))).mul(open).toVar();
    const heat = crack.mul(smoothstep(0.35, 1, open.add(ragged.mul(0.3)))).mul(p.fissureHeat).toVar();
    const colour = mixColour(material.rgb, p.charColour, max(char.mul(0.8), crack)).toVar();
    colour.assign(mixColour(colour, p.fissureColour, heat));
    return [
      vec4(height.x.sub(crack.mul(p.fissureDepth)), height.yzw),
      vec4(max(colour, vec3(0.01)), mix(material.a, 0.9, char)),
      max(input.traits(at), vec4(0, crack.mul(heat.oneMinus()), heat, 0))
    ];
  }
});
