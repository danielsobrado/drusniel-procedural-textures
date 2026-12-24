import { abs, exp, float, floor, max, mix, pow, sin, smoothstep, sqrt, step, vec2, vec3, vec4 } from 'three/tsl';
import { defineKernel } from '../KernelRunner';
import { mixColour, ramp } from '../nodes/colour';
import { cellHash, fractalNoise, idHash, powerCells, ridgedNoise, storedId } from '../nodes/noise';

/**
 * Old bone, its grain along U. The hard outer sheet has pores and drying cracks; where it has
 * worn through, the spongy inside shows. [height in metres, hollow mask, sponge mask, grain].
 */
export const boneReliefKernel = defineKernel({
  name: 'bone-relief',
  inputs: [],
  parameters: {
    seed: 'float', swell: 'float', swellScale: 'float', grainRows: 'float', grainStretch: 'float', grainRelief: 'float',
    pores: 'float', poreRows: 'float', poreDepth: 'float', splits: 'float', splitRows: 'float', splitDepth: 'float',
    sponge: 'float', spongeScale: 'float', spongeDepth: 'float', sutures: 'float', sutureDepth: 'float'
  },
  build({ at, parameter: p }) {
    const swellPeriod = vec2(p.swellScale, p.swellScale.mul(2)).toVar();
    const swell = fractalNoise(at.mul(swellPeriod), swellPeriod, p.seed.add(1229), 4, 0.42, 0.3).x.toVar();
    const warp = vec2(
      fractalNoise(at.mul(vec2(3, 6)), vec2(3, 6), p.seed.add(1231), 5, 0.55, 0).x,
      fractalNoise(at.mul(vec2(3, 6)), vec2(3, 6), p.seed.add(1237), 5, 0.55, 0).x
    ).toVar();
    const q = at.add(warp.mul(vec2(0.02, 0.03))).toVar();
    const grainPeriod = vec2(p.grainRows.div(p.grainStretch).ceil(), p.grainRows).toVar();
    const grain = fractalNoise(q.mul(grainPeriod), grainPeriod, p.seed.add(1249), 4, 0.6, 0).x.toVar();

    const porePeriod = vec2(p.poreRows.mul(0.4).ceil(), p.poreRows).toVar();
    const pore = powerCells(q.mul(porePeriod), porePeriod, p.seed.add(1259), 1, 0, 0.5, 0.05, 1).toVar();
    const poreRandom = idHash(pore.w, p.seed.add(1277)).toVar();
    const poreShape = pore.xy.mul(vec2(0.55, 1.3)).length().div(poreRandom.y.mul(poreRandom.y).mul(0.3).add(0.09));
    const hole = smoothstep(1, 0.55, poreShape).mul(step(poreRandom.x, p.pores.mul(smoothstep(-0.35, 0.3, warp.x).mul(0.8).add(0.2)))).toVar();

    const splitPeriod = vec2(2, p.splitRows).toVar();
    const split = ridgedNoise(q.mul(splitPeriod).add(vec2(0, warp.y.mul(0.8))), splitPeriod, p.seed.add(1279), 4, 0.5);
    const crack = smoothstep(0.8, 0.95, split).mul(smoothstep(0.02, 0.3, warp.y.add(p.splits).sub(0.4))).mul(step(0.0001, p.splits)).toVar();

    // The hard sheet ends in a ragged lip above the open cells beneath it.
    const wear = fractalNoise(at.mul(vec2(4, 5)), vec2(4, 5), p.seed.add(1283), 6, 0.56, 0).x.toVar();
    const open = smoothstep(0.02, 0.07, wear.add(p.sponge).sub(0.62)).mul(step(0.0001, p.sponge)).toVar();
    const spongePeriod = vec2(p.spongeScale.mul(0.7).ceil(), p.spongeScale).toVar();
    const strut = powerCells(q.add(warp.mul(0.01)).mul(spongePeriod), spongePeriod, p.seed.add(1289), 1, 0.7, 0.5, 0.14, 1).toVar();
    const cell = smoothstep(0.05, 0.26, strut.z.add(grain.mul(0.08))).toVar();

    // Plates meet in toothed lines that fork and die out before they get far.
    const suturePeriod = vec2(max(p.sutures, 1)).toVar();
    const teeth = vec2(
      fractalNoise(at.mul(30), vec2(30), p.seed.add(1291), 3, 0.55, 0).x,
      fractalNoise(at.mul(30), vec2(30), p.seed.add(1293), 3, 0.55, 0).x
    ).mul(0.02).add(warp.mul(0.06));
    const plate = powerCells(at.add(teeth).mul(suturePeriod), suturePeriod, p.seed.add(1295), 1, 0.4, 0.5, 0, 1).toVar();
    const seamAt = plate.z.div(suturePeriod.x).toVar();
    const knit = smoothstep(-0.02, 0.2, fractalNoise(at.mul(4), vec2(4), p.seed.add(1296), 3, 0.45, 0).x).mul(step(0.5, p.sutures)).toVar();
    const suture = smoothstep(knit.mul(0.007).add(1e-5), knit.mul(0.001), seamAt).mul(smoothstep(0, 0.25, knit)).toVar();
    const lipped = exp(seamAt.mul(-60)).mul(knit);

    const height = swell.mul(p.swell).add(grain.mul(p.grainRelief)).add(lipped.mul(p.sutureDepth).mul(0.6))
      .sub(hole.mul(p.poreDepth)).sub(crack.mul(p.splitDepth)).sub(suture.mul(p.sutureDepth))
      .sub(open.mul(cell.mul(0.75).add(0.3)).mul(p.spongeDepth));
    const hollow = max(max(hole, crack), max(suture, open.mul(cell))).toVar();
    return vec4(height, hollow, open, grain);
  }
});

export const boneColourKernel = defineKernel({
  name: 'bone-colour',
  inputs: ['relief', 'broad'],
  outputs: 2,
  parameters: {
    seed: 'float', reliefMetres: 'float', dark: 'vec3', middle: 'vec3', light: 'vec3', stain: 'vec3', staining: 'float',
    hollowColour: 'vec3', spongeColour: 'vec3', roughness: 'float', polish: 'float'
  },
  build({ at, input, parameter: p }) {
    const relief = input.relief(at).toVar();
    const standing = relief.x.sub(input.broad(at).x).div(p.reliefMetres).toVar();
    const cloud = fractalNoise(at.mul(vec2(3, 6)), vec2(3, 6), p.seed.add(1297), 6, 0.56, 0).x.toVar();
    const speck = fractalNoise(at.mul(vec2(50, 130)), vec2(50, 130), p.seed.add(1301), 3, 0.65, 0).x.toVar();
    const colour = ramp(p.dark, p.middle, p.light, cloud.mul(0.35).add(relief.w.mul(0.2)).add(standing.mul(0.8)).add(speck.mul(0.1)).add(0.55)).toVar();
    colour.assign(mixColour(colour, p.stain, smoothstep(-0.05, 0.5, cloud.negate().add(relief.w.mul(0.35))).mul(p.staining)));
    colour.assign(mixColour(colour, p.spongeColour, relief.z.mul(0.75)));
    colour.assign(mixColour(colour, p.hollowColour, relief.y.mul(0.85)));
    const sheen = p.polish.mul(smoothstep(-0.1, 0.4, standing.mul(1.5).add(cloud.mul(0.5)))).mul(relief.z.oneMinus());
    const roughness = p.roughness.sub(sheen).add(relief.y.mul(0.15)).add(speck.mul(0.05));
    return [vec4(max(colour, vec3(0.01)), roughness), vec4(0, relief.y, 0, 0)];
  }
});

/**
 * Horny bands that overlap down a back, each drawn out into blunt points. Every band is domed
 * and ribbed along the body, with rings of growth that follow its free edge.
 *
 * [height in metres, edge mask, ring and rib tone, band and point identifier] and
 * [distance from the free edge, 0 at it and 1 at the next band; 0; 0; 0].
 */
export const chitinReliefKernel = defineKernel({
  name: 'chitin-relief',
  inputs: [],
  outputs: 2,
  parameters: {
    seed: 'float', tileMetres: 'float', bands: 'float', points: 'float', pointDepth: 'float', thickness: 'float',
    dome: 'float', ribs: 'float', ribRelief: 'float', rings: 'float', ringRelief: 'float',
    lip: 'float', lipWidth: 'float', knobs: 'float', knobScale: 'float', pits: 'float', pitScale: 'float'
  },
  build({ at, parameter: p }) {
    const wave = vec2(
      fractalNoise(at.mul(5), vec2(5), p.seed.add(1307), 4, 0.5, 0).x,
      fractalNoise(at.mul(5), vec2(5), p.seed.add(1309), 4, 0.5, 0).x
    ).toVar();
    const v = at.y.mul(p.bands).add(wave.y.mul(0.1)).toVar();
    const row = floor(v).toVar();
    // [place across the point, distance up from the free edge, identifier, rise of the band]
    const found = vec4(0).toVar();
    const slope = float(1).toVar();
    const covered = float(0).toVar();
    for (const above of [1, 0, -1, -2]) {
      const band = row.add(above).toVar();
      const random = cellHash(vec2(band, 3), vec2(p.bands, 8), p.seed.add(1303)).toVar();
      const u = at.x.mul(p.points).add(random.x).add(wave.x.mul(0.12)).toVar();
      const x = u.fract().sub(0.5).mul(2).toVar();
      const reach = abs(x).toVar();
      const edge = band.add(pow(reach, float(1.5)).sub(0.4).mul(p.pointDepth)).toVar();
      const up = v.sub(edge).toVar();
      const wins = step(0, up).mul(covered.oneMinus()).toVar();
      const id = cellHash(vec2(floor(u), band), vec2(p.points, p.bands), p.seed.add(1319)).x;
      found.assign(mix(found, vec4(x, up, storedId(id), float(above).sub(up.add(edge).sub(row)).mul(p.thickness)), wins));
      slope.assign(mix(slope, pow(reach, float(0.5)).mul(3).mul(p.pointDepth).mul(p.points).div(p.bands), wins));
      covered.assign(max(covered, wins));
    }
    const x = found.x.toVar();
    const up = found.y.toVar();
    const inside = up.mul(p.tileMetres).div(p.bands).div(sqrt(slope.mul(slope).add(1))).toVar();
    const bulge = smoothstep(0, 0.7, up).mul(smoothstep(1.7, 0.6, up)).mul(x.mul(x).mul(-0.75).add(1)).mul(p.dome);
    // Ribs spread from the root of a band to its point; a crease parts one point from the next.
    const rib = abs(sin(x.mul(up.mul(0.25).add(0.85)).mul(p.ribs).add(wave.x.mul(0.5)).mul(Math.PI))).toVar();
    const ribbed = pow(rib, float(0.6)).mul(smoothstep(0.05, 0.4, up)).toVar();
    const keel = exp(abs(x).mul(-7)).toVar();
    const crease = exp(abs(x).oneMinus().mul(-16)).toVar();
    const ringAt = inside.div(max(p.rings, 1e-4)).add(wave.y.mul(0.6)).toVar();
    const ring = smoothstep(0, 0.75, ringAt.fract()).mul(smoothstep(1, 0.8, ringAt.fract())).mul(smoothstep(6, 0.5, ringAt)).toVar();
    const rim = smoothstep(p.lipWidth, 0, inside).toVar();
    const rolled = smoothstep(0, p.lipWidth.mul(0.5), inside).mul(smoothstep(p.lipWidth.mul(1.4), p.lipWidth.mul(0.6), inside)).toVar();
    const knob = powerCells(at.mul(p.knobScale), vec2(p.knobScale), p.seed.add(1321), 0.9, 0, 0.5, 0.05, 1).toVar();
    const knobRandom = idHash(knob.w, p.seed.add(1327)).toVar();
    const bead = smoothstep(0.36, 0.06, knob.xy.length().div(knobRandom.y.mul(0.8).add(0.4)))
      .mul(step(knobRandom.x, p.knobs.mul(keel.mul(1.4).add(rim.mul(0.4)).add(0.1)))).toVar();
    // Punctures: fine dimples all over a real wing case.
    const dimple = powerCells(at.mul(p.pitScale), vec2(p.pitScale), p.seed.add(1361), 0.7, 0, 0.5, 0.05, 1).toVar();
    const pit = smoothstep(0.3, 0.08, dimple.xy.length()).mul(smoothstep(0.1, 0.5, up)).toVar();
    const height = found.w.add(bulge).add(ribbed.sub(0.6).mul(p.ribRelief)).add(keel.mul(p.ribRelief).mul(1.6)).sub(crease.mul(p.ribRelief).mul(2))
      .add(ring.mul(p.ringRelief)).add(rolled.mul(p.lip)).add(bead.mul(p.lip).mul(1.3)).add(wave.x.mul(p.ringRelief))
      .sub(pit.mul(p.pits)).sub(smoothstep(0.004, 0, inside).mul(p.lip));
    return [
      vec4(height, rim, ring.mul(0.4).add(ribbed.mul(0.35)).add(keel.mul(0.35)).add(bead.mul(0.4)).sub(pit.mul(0.4)), found.z),
      vec4(up, 0, 0, 0)
    ];
  }
});

export const chitinColourKernel = defineKernel({
  name: 'chitin-colour',
  inputs: ['relief', 'place'],
  outputs: 2,
  parameters: {
    seed: 'float', dark: 'vec3', middle: 'vec3', light: 'vec3', sheen: 'vec3', sheenShare: 'float', lipColour: 'vec3', lipTinting: 'float',
    unitVariation: 'float', roughness: 'float', edgeRoughness: 'float', gloss: 'float'
  },
  build({ at, input, parameter: p }) {
    const relief = input.relief(at).toVar();
    const up = input.place(at).x.toVar();
    const random = idHash(relief.w, p.seed.add(1361)).toVar();
    const cloud = fractalNoise(at.add(random.yz).mul(6), vec2(6), p.seed.add(1367), 5, 0.55, 0).x.toVar();
    const streak = fractalNoise(at.mul(vec2(70, 9)), vec2(70, 9), p.seed.add(1373), 4, 0.6, 0).x.toVar();
    const colour = ramp(p.dark, p.middle, p.light, random.x.sub(0.5).mul(p.unitVariation).add(cloud.mul(0.3)).add(streak.mul(0.16)).add(relief.z.mul(0.35)).add(0.3)).toVar();
    // Thin films shift hue across a plate, strongest where it curves over.
    const film = smoothstep(0.15, 0.75, up.add(cloud.mul(0.6))).mul(p.sheenShare).toVar();
    colour.assign(mixColour(colour, p.sheen, film.mul(random.y.mul(0.5).add(0.5))));
    colour.assign(mixColour(colour, p.lipColour, relief.y.mul(cloud.mul(0.5).add(0.8)).mul(p.lipTinting)));
    const shaded = smoothstep(1.25, 0.85, up).toVar();
    colour.assign(mix(colour.mul(0.3), colour, shaded));
    const roughness = mix(p.roughness, p.edgeRoughness, max(relief.y, smoothstep(0.1, 0.5, streak.add(cloud).mul(0.5)))).add(streak.mul(0.05));
    return [vec4(max(colour, vec3(0.01)), roughness), vec4(p.gloss, shaded.oneMinus(), 0, relief.y.mul(0.4))];
  }
});
