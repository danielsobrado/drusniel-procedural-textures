import { abs, cos, exp, float, floor, log, max, min, mix, sin, smoothstep, step, vec2, vec3, vec4 } from 'three/tsl';
import { defineKernel } from '../KernelRunner';
import { mixColour, ramp } from '../nodes/colour';
import { cellHash, fractalNoise, gradientNoise, idHash, storedId, wrappedSum } from '../nodes/noise';
import { forRange } from '../nodes/types';

export const FACET_FORMS = ['slab', 'scoop'] as const;

const SLAB_SIDES = 5;

/** The mass that slabs break out of. [height in metres, 0, 1, identifier]. */
export const facetBedKernel = defineKernel({
  name: 'facet-bed',
  inputs: [],
  parameters: { seed: 'float', bedScale: 'float', bedRelief: 'float' },
  build({ at, parameter: p }) {
    const mass = fractalNoise(at.mul(p.bedScale), vec2(p.bedScale), p.seed.add(1051), 5, 0.5, 0.5).x;
    return vec4(mass.mul(p.bedRelief), 0, 1, 0.31);
  }
});

/**
 * Lays one size of split slab over what is already there; run it once per size. Every slab is a
 * flat face that dips roughly the same way, so the highest ones cut each other off in hard edges.
 * [height in metres, distance inside the edge, 0, identifier].
 */
export const slabsKernel = defineKernel({
  name: 'slabs',
  inputs: ['below', 'bed'],
  parameters: {
    seed: 'float', tileMetres: 'float', layer: 'float', count: 'float', slabSize: 'float', slabStretch: 'float',
    dip: 'float', dipTurn: 'float', dipSpread: 'float', slabDepth: 'float', slabRagged: 'float'
  },
  build({ at, input, parameter: p }) {
    const chip = vec2(
      fractalNoise(at.mul(30), vec2(30), p.seed.add(1061), 4, 0.6, 0).x,
      fractalNoise(at.mul(30), vec2(30), p.seed.add(1063), 4, 0.6, 0).x
    );
    const lattice = at.mul(p.count).add(chip.mul(p.slabRagged)).toVar();
    const origin = floor(lattice).toVar();
    const unit = p.tileMetres.div(p.count).toVar();
    const result = input.below(at).toVar();
    forRange(-2, 2, 'y', (y) => {
      forRange(-2, 2, 'x', (x) => {
        const cell = origin.add(vec2(x.toFloat(), y.toFloat())).toVar();
        const random = cellHash(cell, vec2(p.count), p.seed.add(p.layer).add(1069)).toVar();
        const more = cellHash(cell, vec2(p.count), p.seed.add(p.layer).add(1087)).toVar();
        const centre = cell.add(random.xy).toVar();
        const angle = p.dipTurn.add(random.z.sub(0.5).mul(p.dipSpread)).mul(Math.PI * 2).toVar();
        const down = vec2(cos(angle), sin(angle)).toVar();
        const offset = lattice.sub(centre).toVar();
        const along = offset.dot(down).toVar();
        const across = offset.y.mul(down.x).sub(offset.x.mul(down.y)).toVar();
        const local = vec2(along, across.div(p.slabStretch)).toVar();
        const size = p.slabSize.mul(more.x.mul(0.6).add(0.4)).toVar();
        // A convex polygon: the nearest of a ring of cuts, each turned and set back at random.
        const inside = float(1e3).toVar();
        for (let side = 0; side < SLAB_SIDES; side += 1) {
          const turn = float(side).add(more.y.mul(7.3 * (side + 1)).fract().sub(0.5).mul(0.8)).mul(Math.PI * 2 / SLAB_SIDES);
          const back = more.z.mul(5.1 * (side + 1)).fract().mul(0.4).add(0.6);
          inside.assign(min(inside, size.mul(back).sub(local.dot(vec2(cos(turn), sin(turn))))));
        }
        const bed = input.bed(centre.div(p.count)).x;
        const tilt = along.mul(p.dip).add(across.mul(random.x.sub(0.5)).mul(p.dip).mul(0.6));
        const top = bed.add(tilt.add(more.x.add(random.y).sub(1).mul(p.slabDepth)).mul(unit))
          .sub(smoothstep(0.05, 0, inside).mul(unit).mul(0.03)).toVar();
        const wins = step(0, inside).mul(step(result.x, top)).toVar();
        result.assign(mix(result, vec4(top, inside.mul(unit), 0, storedId(wrappedSum(random.x, more.y))), wins));
      });
    });
    return result;
  }
});

/** Grain, bedding and small breaks on the faces of finished slabs. */
export const slabFaceKernel = defineKernel({
  name: 'slab-face',
  inputs: ['slabs'],
  parameters: { seed: 'float', dipTurn: 'float', faceRelief: 'float', faceScale: 'float', laminae: 'float', edgeChip: 'float' },
  build({ at, input, parameter: p }) {
    const slab = input.slabs(at).toVar();
    const random = idHash(slab.w, p.seed.add(1091)).toVar();
    const shifted = at.add(random.xy).toVar();
    const grain = fractalNoise(shifted.mul(p.faceScale), vec2(p.faceScale), p.seed.add(1093), 6, 0.55, 0.3).x.toVar();
    const tears = gradientNoise(shifted.mul(p.faceScale), vec2(p.faceScale), p.seed.add(1097)).x.mul(3).add(grain.mul(1.2)).toVar();
    // The face splits along its bedding in low steps with sharp risers.
    const steps = floor(tears).add(smoothstep(0.86, 1, tears.fract())).div(3).toVar();
    const bite = fractalNoise(at.mul(52), vec2(52), p.seed.add(1103), 4, 0.6, 0).x;
    const worn = smoothstep(0.012, 0, slab.y).mul(smoothstep(-0.1, 0.5, bite)).toVar();
    const height = slab.x.add(grain.mul(p.faceRelief)).add(steps.mul(p.laminae)).sub(worn.mul(p.edgeChip));
    return vec4(height, smoothstep(0.014, 0.001, slab.y), steps.mul(0.5).add(0.5), slab.w);
  }
});

/**
 * Hollows struck or melted out of a mass: the lowest of many bowls, so they meet in crests.
 * [height in metres, crest mask, ripple tone, identifier].
 */
export const scoopKernel = defineKernel({
  name: 'scoop',
  inputs: [],
  parameters: {
    seed: 'float', scoopScale: 'float', scoopDepth: 'float', scoopSoft: 'float', scoopStretch: 'float', scoopSpread: 'float',
    scoopCut: 'float', ripples: 'float', rippleRelief: 'float', bedScale: 'float', bedRelief: 'float', faceRelief: 'float', faceScale: 'float'
  },
  build({ at, parameter: p }) {
    const warp = vec2(
      fractalNoise(at.mul(5), vec2(5), p.seed.add(1109), 4, 0.5, 0).x,
      fractalNoise(at.mul(5), vec2(5), p.seed.add(1117), 4, 0.5, 0).x
    ).toVar();
    const mass = fractalNoise(at.mul(p.bedScale), vec2(p.bedScale), p.seed.add(1123), 5, 0.5, 0.4).x.toVar();
    const sharpness = float(1).div(max(p.scoopSoft, 0.02)).toVar();
    const height = float(0).toVar();
    const crest = float(1).toVar();
    const ripple = float(0).toVar();
    const sliced = float(0).toVar();
    const id = float(0).toVar();
    for (const [index, scale] of [1, 2, 5].entries()) {
      const share = 1 / scale;
      const period = vec2(p.scoopScale, p.scoopScale.mul(p.scoopStretch).ceil()).mul(scale).toVar();
      const lattice = at.add(warp.mul(0.03 * share)).mul(period).toVar();
      const origin = floor(lattice).toVar();
      const sum = float(0).toVar();
      const lowest = float(1e3).toVar();
      const second = float(1e3).toVar();
      const nearest = vec3(0).toVar();
      forRange(-2, 2, `y${index}`, (y) => {
        forRange(-2, 2, `x${index}`, (x) => {
          const cell = origin.add(vec2(x.toFloat(), y.toFloat())).toVar();
          const random = cellHash(cell, period, p.seed.add(1129 + index)).toVar();
          const offset = lattice.sub(cell).sub(random.xy).toVar();
          const bowl = offset.dot(offset).mul(0.8).add(random.z.mul(p.scoopSpread)).toVar();
          sum.addAssign(exp(bowl.mul(sharpness).negate().max(-60)));
          const closer = step(bowl, lowest).toVar();
          second.assign(mix(min(second, bowl), lowest, closer));
          nearest.assign(mix(nearest, vec3(offset, wrappedSum(random.x, random.y)), closer));
          lowest.assign(min(lowest, bowl));
        });
      });
      const bowl = log(max(sum, 1e-26)).div(sharpness).negate().toVar();
      // Small breaks only bite here and there, or the whole face turns to gravel.
      const bites = index === 0 ? float(1) : smoothstep(-0.05, 0.35, gradientNoise(at.mul(4 + index), vec2(4 + index), p.seed.add(1151 + index)).x.add(warp.x.mul(0.3)));
      // Added scoops dimple the face; cut ones slice through it, so planes meet at sharp edges.
      const gate = gradientNoise(at.mul(3 + index), vec2(3 + index), p.seed.add(1153 + index)).x.mul(0.45).add(0.22 + index * 0.05);
      const cut = lowest.mul(share * 0.8).add(index === 0 ? 0 : gate).toVar();
      const slices = index === 0 ? float(1) : step(cut, sliced).toVar();
      crest.assign(mix(
        min(crest, second.sub(lowest).add(bites.oneMinus())),
        mix(min(crest, cut.sub(sliced)), min(second.sub(lowest).mul(share), index === 0 ? float(1) : sliced.sub(cut)), slices),
        p.scoopCut
      ));
      if (index === 0) sliced.assign(cut); else sliced.assign(min(sliced, cut));
      height.addAssign(bowl.sub(0.45).mul(share).mul(bites));
      const taken = mix(step(0.5, bites), slices, p.scoopCut).toVar();
      // Shock rings spread from the blow, which landed to one side of the hollow.
      const ring = sin(nearest.xy.add(vec2(0.45, 0.3)).length().mul(p.ripples).mul(Math.PI * 2));
      ripple.assign(mix(ripple.add(ring.mul(share).mul(bites).mul(smoothstep(0.1, 0.5, lowest))), mix(ripple, ring.mul(share), slices), p.scoopCut));
      id.assign(mix(wrappedSum(id, nearest.z.mul(taken)), mix(id, nearest.z, slices), p.scoopCut));
    }
    const face = fractalNoise(at.mul(p.faceScale), vec2(p.faceScale), p.seed.add(1163), 5, 0.55, 0).x.toVar();
    const metres = mix(height, sliced, p.scoopCut).mul(p.scoopDepth).add(ripple.mul(p.rippleRelief)).add(mass.mul(p.bedRelief)).add(face.mul(p.faceRelief));
    return vec4(metres, smoothstep(mix(0.03, 0.006, p.scoopCut), 0, crest), ripple.mul(mix(0.5, 0.15, p.scoopCut)).add(0.5), storedId(id));
  }
});

export const facetColourKernel = defineKernel({
  name: 'facet-colour',
  inputs: ['relief', 'broad'],
  outputs: 2,
  parameters: {
    seed: 'float', reliefMetres: 'float', dark: 'vec3', middle: 'vec3', light: 'vec3', edgeTint: 'vec3', edgeTinting: 'float',
    faceVariation: 'float', depthTone: 'float', cloudTone: 'float', stain: 'vec3', staining: 'float',
    bands: 'float', bandColour: 'vec3', bandBend: 'float', flaws: 'float', flawScale: 'float', flawColour: 'vec3',
    roughness: 'float', roughVariation: 'float'
  },
  build({ at, input, parameter: p }) {
    const relief = input.relief(at).toVar();
    const standing = relief.x.sub(input.broad(at).x).div(p.reliefMetres).toVar();
    const random = idHash(relief.w, p.seed.add(1171)).toVar();
    const cloud = fractalNoise(at.mul(4), vec2(4), p.seed.add(1181), 6, 0.55, 0).x.toVar();
    const speck = fractalNoise(at.mul(84), vec2(84), p.seed.add(1187), 3, 0.65, 0).x.toVar();
    const colour = ramp(p.dark, p.middle, p.light, standing.mul(p.depthTone).add(random.x.sub(0.5).mul(p.faceVariation))
      .add(cloud.mul(p.cloudTone)).add(relief.z.sub(0.5).mul(0.16)).add(speck.mul(0.1)).add(0.45)).toVar();
    colour.assign(mixColour(colour, p.stain, smoothstep(0, 0.5, cloud.negate().add(random.y.sub(0.5).mul(0.5))).mul(p.staining)));

    // Buried layers: old surfaces, or flow bands in glass.
    const warp = fractalNoise(at.mul(3), vec2(3), p.seed.add(1193), 4, 0.5, 0).x.toVar();
    const layer = at.y.mul(p.bands).add(warp.mul(p.bandBend)).toVar();
    const layerRandom = cellHash(vec2(floor(layer), 1), vec2(max(p.bands, 1), 4), p.seed.add(1201)).toVar();
    const band = smoothstep(0, layerRandom.y.mul(0.35).add(0.06), layer.fract()).mul(smoothstep(layerRandom.y.mul(0.6).add(0.3), 0.1, layer.fract()))
      .mul(step(0.5, p.bands)).mul(layerRandom.x.mul(0.8).add(0.1)).toVar();
    colour.assign(mixColour(colour, p.bandColour, band));

    const flawMask = float(0).toVar();
    for (const [index, scale] of [1, 2, 4].entries()) {
      const period = vec2(p.flawScale.mul(scale));
      const line = fractalNoise(at.mul(period), period, p.seed.add(1213 + index * 7), 3, 0.35, 0).toVar();
      const runs = smoothstep(-0.05, 0.3, fractalNoise(at.mul(5 + index), vec2(5 + index), p.seed.add(1223 + index), 3, 0.5, 0).x);
      flawMask.assign(max(flawMask, smoothstep(0.014, 0.001, abs(line.x).div(max(line.yz.length(), 0.5)).div(scale)).mul(runs).mul(1.1 - index * 0.25)));
      // A flaw is a sheet inside the mass: one side of it stays cloudy.
      flawMask.assign(max(flawMask, smoothstep(0.22, 0, line.x.div(max(line.yz.length(), 0.5))).mul(step(0, line.x)).mul(runs).mul(0.35)));
    }
    colour.assign(mixColour(colour, p.flawColour, flawMask.mul(p.flaws)));
    colour.assign(mixColour(colour, p.edgeTint, relief.y.mul(p.edgeTinting)));
    const roughness = p.roughness.add(speck.mul(0.06)).add(smoothstep(-0.2, 0.5, cloud.add(random.z.sub(0.5).mul(0.6))).mul(p.roughVariation)).add(flawMask.mul(p.flaws).mul(0.15));
    return [vec4(max(colour, vec3(0.01)), roughness), vec4(0, relief.y.oneMinus().mul(0), 0, 0)];
  }
});
