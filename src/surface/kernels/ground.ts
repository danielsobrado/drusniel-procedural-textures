import { abs, cos, float, max, min, mix, pow, sin, smoothstep, sqrt, step, vec2, vec3, vec4 } from 'three/tsl';
import { defineKernel } from '../KernelRunner';
import { mixColour, ramp } from '../nodes/colour';
import { cellHash, fractalNoise, gradientNoise, idHash, powerCells } from '../nodes/noise';
import { forRange } from '../nodes/types';

export const PIECE_SHAPES = ['stone', 'leaf', 'needle', 'scrap'] as const;

/** Bare ground: soil, sand ripples or drying mud. [height in metres, 0, crack mask, crumb tone]. */
export const soilKernel = defineKernel({
  name: 'soil',
  inputs: [],
  parameters: {
    seed: 'float', soilRelief: 'float', soilScale: 'float', clods: 'float', clodScale: 'float',
    ripples: 'float', rippleCount: 'float', rippleBend: 'float',
    cracks: 'float', crackScale: 'float', crackWidth: 'float', crackRim: 'float', crackBend: 'float', crackSplit: 'float', grain: 'float'
  },
  build({ at, parameter: p }) {
    const broad = fractalNoise(at.mul(p.soilScale), vec2(p.soilScale), p.seed.add(359), 6, 0.5, 0.5).x.toVar();
    const crumb = powerCells(at.mul(p.clodScale).add(broad.mul(0.5)), vec2(p.clodScale), p.seed.add(367), 1, 0.7, 0.5, 0.12, 1).toVar();
    const crumbRandom = idHash(crumb.w, p.seed.add(373)).toVar();
    const crumble = powerCells(at.mul(p.clodScale.mul(3)).add(broad), vec2(p.clodScale.mul(3)), p.seed.add(369), 1, 0.7, 0.5, 0.12, 1).toVar();
    const crumbleRandom = idHash(crumble.w, p.seed.add(371)).x.toVar();
    const lump = smoothstep(0, 0.35, crumb.z).mul(crumbRandom.x).mul(crumbRandom.x)
      .add(smoothstep(0, 0.35, crumble.z).mul(crumbleRandom).mul(crumbleRandom).mul(0.5)).toVar();
    const bend = fractalNoise(at.mul(3), vec2(3), p.seed.add(379), 3, 0.5, 0).x.mul(p.rippleBend).toVar();
    const phase = at.y.mul(p.rippleCount).add(bend).toVar();
    const wave = phase.fract().toVar();
    // Wind builds a ripple slowly and drops it quickly: a long stoss slope, a short lee.
    const ripple = smoothstep(0, 0.72, wave).mul(smoothstep(1, 0.72, wave)).toVar();
    const strength = gradientNoise(at.mul(4), vec2(4), p.seed.add(383)).x.mul(0.35).add(0.75);
    const wander = vec2(
      fractalNoise(at.mul(7), vec2(7), p.seed.add(387), 5, 0.6, 0).x,
      fractalNoise(at.mul(7), vec2(7), p.seed.add(393), 5, 0.6, 0).x
    ).toVar();
    const plate = powerCells(at.add(broad.mul(0.02)).add(wander.mul(p.crackBend)).mul(p.crackScale), vec2(p.crackScale), p.seed.add(389), 0.85, 0.4, 0.5, 0.03, 1).toVar();
    const ragged = fractalNoise(at.mul(40), vec2(40), p.seed.add(397), 3, 0.6, 0).x.toVar();
    const gape = p.crackWidth.mul(wander.y.mul(1.2).add(1).max(0.35)).toVar();
    const parting = smoothstep(gape, gape.mul(0.3), plate.z.add(ragged.mul(p.crackWidth).mul(0.25)));
    // Shrinkage splits plates again, but only partway across.
    const shard = powerCells(at.add(wander.mul(p.crackBend)).mul(p.crackScale.mul(2)), vec2(p.crackScale.mul(2)), p.seed.add(391), 1, 0.5, 0.5, 0.03, 1);
    const split = smoothstep(gape.mul(0.9), 0, shard.z).mul(smoothstep(0, 0.35, wander.x)).mul(p.crackSplit);
    const gap = max(parting, split).mul(step(0.0001, p.cracks)).toVar();
    const curl = smoothstep(0.3, p.crackWidth, plate.z).mul(p.cracks).mul(0.35);
    // Salt creeps up along plate edges and stands there as a crumbling ridge.
    const rim = smoothstep(p.crackWidth.mul(wander.x.mul(1.6).add(1.8)), 0, plate.z.add(ragged.mul(p.crackWidth)))
      .mul(ragged.mul(0.6).add(wander.x.mul(0.9)).add(0.7).clamp(0, 1.4));
    const grain = fractalNoise(at.mul(120), vec2(120), p.seed.add(401), 3, 0.7, 0).x.toVar();
    const height = broad.mul(p.soilRelief)
      .add(lump.mul(p.clods))
      .add(ripple.sub(0.5).mul(p.ripples).mul(strength))
      .add(curl).sub(gap.mul(p.cracks)).add(rim.mul(p.crackRim))
      .add(grain.mul(p.grain));
    return vec4(height, 0, gap, crumbRandom.y.mul(lump).mul(step(0.00001, p.clods)).add(grain.mul(0.3)));
  }
});

/**
 * Lays one size of loose pieces over what is already there. Run it once per size: whatever
 * stands higher wins, so pieces overlap, bury and half cover each other as real scree does.
 *
 * Fields are [height in metres, piece coverage, edge or rib shading, identifier].
 */
export const scatterKernel = defineKernel({
  name: 'scatter',
  inputs: ['below', 'bed'],
  parameters: {
    seed: 'float', tileMetres: 'float', layer: 'float', count: 'float', cover: 'float', shape: 'float',
    pieceSize: 'float', pieceVariation: 'float', pieceAspect: 'float', pieceSquareness: 'float',
    pieceHeight: 'float', pieceBurial: 'float'
  },
  build({ at, input, parameter: p }) {
    const lattice = at.mul(p.count).toVar();
    const origin = lattice.floor().toVar();
    const unit = p.tileMetres.div(p.count).toVar();
    const result = input.below(at).toVar();
    const isLeaf = step(0.5, p.shape).mul(step(p.shape, 1.5)).toVar();
    const isNeedle = step(1.5, p.shape).toVar();
    const lumps = fractalNoise(at.mul(p.count.mul(3)), vec2(p.count.mul(3)), p.seed.add(p.layer).add(409), 4, 0.55, 0).x.toVar();
    const facets = gradientNoise(at.mul(p.count.mul(2)), vec2(p.count.mul(2)), p.seed.add(p.layer).add(419)).toVar();

    forRange(-1, 1, 'y', (y) => {
      forRange(-1, 1, 'x', (x) => {
        const cell = origin.add(vec2(float(x), float(y))).toVar();
        const random = cellHash(cell, vec2(p.count), p.seed.add(p.layer).add(421)).toVar();
        const more = cellHash(cell, vec2(p.count), p.seed.add(p.layer).add(431)).toVar();
        const centre = cell.add(0.5).add(random.xy.sub(0.5).mul(0.95)).toVar();
        const angle = more.x.mul(Math.PI * 2).toVar();
        const offset = lattice.sub(centre).toVar();
        const turned = vec2(
          offset.x.mul(cos(angle)).add(offset.y.mul(sin(angle))),
          offset.y.mul(cos(angle)).sub(offset.x.mul(sin(angle)))
        );
        const radius = p.pieceSize.mul(more.y.mul(p.pieceVariation).oneMinus()).toVar();
        const aspect = max(p.pieceAspect.mul(more.z.mul(0.35).add(0.65)), 1).toVar();
        const q = turned.div(vec2(radius, radius.div(aspect))).toVar();

        const exponent = mix(float(2), float(5), p.pieceSquareness).toVar();
        const reach = pow(pow(abs(q.x), exponent).add(pow(abs(q.y), exponent)), float(1).div(exponent)).toVar();
        const stone = reach.oneMinus().add(lumps.mul(0.16)).toVar();
        const taper = q.x.mul(q.x).oneMinus().toVar();
        const leaf = min(taper, taper.mul(q.x.mul(0.35).add(0.9)).sub(abs(q.y))).toVar();
        const needle = min(float(1).sub(abs(q.x)), float(0.09).sub(abs(turned.y.add(q.x.mul(q.x).mul(0.06))).div(radius)).mul(9)).toVar();
        const inside = mix(mix(stone, leaf, isLeaf), needle, isNeedle).toVar();
        const covered = smoothstep(0, 0.05, inside).mul(step(random.z, p.cover)).toVar();

        const profile = mix(sqrt(inside.clamp(0, 1)), smoothstep(0, 0.25, inside), isLeaf).toVar();
        const rib = smoothstep(0.09, 0, abs(q.y)).mul(isLeaf).toVar();
        const side = abs(sin(q.x.mul(14).sub(abs(q.y).mul(9)))).mul(isLeaf).toVar();
        const curl = q.y.mul(q.y).mul(more.x.sub(0.3)).add(q.x.mul(more.y.sub(0.5))).mul(isLeaf);
        const thickness = radius.mul(unit).mul(p.pieceHeight).toVar();
        const lie = q.x.mul(more.z.sub(0.5)).add(q.y.mul(random.x.sub(0.5))).mul(0.35);
        const bed = input.bed(centre.div(p.count)).x;
        const top = bed.add(
          thickness.mul(profile.add(lie).add(curl.mul(0.8)).add(rib.mul(0.25)).add(lumps.mul(0.09)).add(facets.x.mul(0.1).mul(isLeaf.oneMinus()))
            .sub(p.pieceBurial.mul(random.y.mul(0.8).add(0.6))))
        ).add(random.z.mul(thickness).mul(isLeaf).mul(1.5)).toVar();
        const wins = covered.mul(step(result.x, top)).toVar();
        const shade = mix(profile.mul(0.35).add(0.65), rib.mul(0.5).add(side.mul(0.16)).add(0.45), isLeaf);
        result.assign(mix(result, vec4(top, 1, shade, random.x.mul(0.97).add(0.015)), wins));
      });
    });
    return result;
  }
});

export const groundColourKernel = defineKernel({
  name: 'ground-colour',
  inputs: ['surface', 'bed'],
  outputs: 2,
  parameters: {
    seed: 'float', soilRelief: 'float', soilDark: 'vec3', soilMiddle: 'vec3', soilLight: 'vec3',
    pieceDark: 'vec3', pieceMiddle: 'vec3', pieceLight: 'vec3', pieceAccent: 'vec3', accentShare: 'float',
    soilRoughness: 'float', pieceRoughness: 'float'
  },
  build({ at, input, parameter: p }) {
    const surface = input.surface(at).toVar();
    const bed = input.bed(at).toVar();
    const cloud = fractalNoise(at.mul(6), vec2(6), p.seed.add(433), 5, 0.56, 0).x.toVar();
    const speck = fractalNoise(at.mul(100), vec2(100), p.seed.add(439), 3, 0.65, 0).x.toVar();
    const rise = bed.x.div(max(p.soilRelief, 0.001)).clamp(-1, 1);
    const soil = ramp(p.soilDark, p.soilMiddle, p.soilLight, rise.mul(0.3).add(cloud.mul(0.25)).add(bed.w.mul(0.4)).add(speck.mul(0.14)).add(0.42)).toVar();
    soil.assign(mix(soil, soil.mul(0.3), bed.z.mul(0.85)));
    const random = idHash(surface.w, p.seed.add(443)).toVar();
    const piece = ramp(p.pieceDark, p.pieceMiddle, p.pieceLight, random.x.mul(0.8).add(0.1).add(cloud.mul(0.12)).add(speck.mul(0.12))).toVar();
    piece.assign(mixColour(piece, p.pieceAccent, step(random.y, p.accentShare).mul(random.z.mul(0.5).add(0.5))));
    piece.mulAssign(surface.z.mul(0.6).add(0.5));
    const colour = mix(soil, piece, surface.y);
    const roughness = mix(p.soilRoughness.add(rise.mul(0.04)), p.pieceRoughness.add(random.z.sub(0.5).mul(0.14)), surface.y).add(speck.mul(0.04));
    return [vec4(max(colour, vec3(0.01)), roughness), vec4(0, surface.y.oneMinus(), 0, 0)];
  }
});
