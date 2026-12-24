import { float, max, mix, smoothstep, vec2 } from 'three/tsl';
import type { Float, Vec2 } from '../../surface/nodes/types';
import { mixColour, ramp } from '../../surface/nodes/colour';
import type { LayerBuilder } from '../Layer';

/** Cushions of leafy moss: from the joints and ledges outward, breaking into single tufts at the rim. */
export const moss: LayerBuilder<'moss'> = (site, p, below) => {
  const mat = site.moss;
  const grown = mat.value.x;
  const light = mat.value.w;
  const foot = smoothstep(p.footMetres, 0, site.height.add(site.patch.sub(0.5).mul(p.footMetres))).mul(p.foot);
  const sky = smoothstep(0, 0.75, site.up.mul(0.8).add(site.reliefUp.mul(0.2)));
  const chance = p.amount.mul(max(sky, max(p.wall, foot)));
  const start = site.growth.mul(0.75).add(site.hollow.mul(0.35)).sub(site.standing.mul(0.9)).mul(p.joints);
  const field = site.patch.mul(0.62).add(site.fine.x.mul(0.2)).add(start).add(grown.sub(0.5).mul(0.34)).add(light.sub(0.4).mul(0.08)).toVar() as Float;
  const cover = site.cover(field, chance, 0.018, 0.92, 0.1);
  const depth = site.depth(field, chance, 0.92, 0.1).toVar();
  // Growth is thinnest and palest at its rim, deepest where it has stood longest.
  const age = smoothstep(0, 0.32, depth).toVar();
  const cushion = grown.mul(age.mul(0.6).add(0.4));
  const cloud = site.fine.x;
  const colour = ramp(p.deep, p.body, p.tip, light.mul(0.66).add(grown.mul(0.24)).add(cloud.sub(0.5).mul(0.2)).add(site.patch.sub(0.5).mul(0.22)).add(age.mul(-0.1)).add(0.05) as Float);
  const parched = smoothstep(0.62, 0.95, site.rough.mul(0.6).add(site.patch.mul(0.4)).add(light.mul(0.15))).mul(p.dryness);
  return {
    cover,
    color: mixColour(colour, p.dry, parched as Float),
    roughness: p.roughness,
    metalness: float(0),
    ambientOcclusion: smoothstep(0, 0.65, grown.mul(0.7).add(light.mul(0.45))).mul(0.6).add(0.4) as Float,
    slope: below.slope.mul(0.25).add(mat.slope.mul(p.relief).mul(site.detail)) as Vec2,
    thickness: smoothstep(0, 0.16, depth).mul(cushion.mul(0.5).add(0.5)).mul(p.thickness) as Float,
    skirt: smoothstep(-0.055, 0.01, depth).mul(site.present(chance)) as Float
  };
};

/** Round crusts of lichen, each its own age, on open stone rather than in the joints. */
export const lichen: LayerBuilder<'lichen'> = (site, p, below) => {
  const fine = site.fine;
  const grain = site.grain;
  const open = smoothstep(0.75, 0.2, site.hollow).mul(smoothstep(-0.45, 0.15, site.reliefUp));
  const favour = smoothstep(0.1, 0.6, site.patch.mul(0.8).add(p.amount.mul(0.3)));
  const chance = p.amount.mul(open).mul(favour).toVar() as Float;
  const field = fine.z.add(grain.x.sub(0.5).mul(0.09)).add(grain.y.sub(0.5).mul(0.08)).toVar() as Float;
  const reach = site.cover(field, chance, 0.015, 0.9, 0.12);
  const depth = site.depth(field, chance, 0.9, 0.12).toVar();
  // The heart of an old crust breaks up and falls away; its rim is pale and still growing.
  const old = smoothstep(0.14, 0.4, depth).toVar();
  const crumbs = smoothstep(old.mul(0.42).sub(0.02), old.mul(0.42).add(0.2), grain.y).toVar();
  const rim = smoothstep(0.09, 0.02, depth);
  const isOchre = smoothstep(p.ochreShare.add(0.02), p.ochreShare.sub(0.02), fine.w);
  const body = mix(mix(p.grey, p.pale, fine.w), p.ochre, isOchre);
  return {
    cover: reach.mul(crumbs.mul(0.85).add(0.15)) as Float,
    color: body.mul(grain.y.mul(0.6).add(0.62)).mul(rim.mul(0.2).add(1)).mul(old.mul(-0.22).add(1)),
    roughness: p.roughness,
    metalness: float(0),
    ambientOcclusion: mix(float(1), below.ambientOcclusion, 0.6).mul(grain.y.mul(0.4).add(0.65)).min(1) as Float,
    slope: below.slope.mul(0.75) as Vec2
  };
};

/** Fallen leaves, whole ones: on the flat, and thickest where the wind leaves them. */
export const litter: LayerBuilder<'litter'> = (site, p, below) => {
  const leaf = site.litter;
  const lying = smoothstep(0.2, 0.75, site.up);
  // Drifts change slowly: a bar that moved within one leaf would cut it in half.
  const drift = smoothstep(0.1, 0.9, site.region).mul(0.8).add(0.5);
  const chance = p.amount.mul(lying).mul(drift).clamp(0, 1).toVar();
  const bar = mix(float(1), float(0.03), chance);
  const cover = smoothstep(bar, bar.add(0.008), leaf.x).mul(smoothstep(0, 0.03, chance)).toVar() as Float;
  const tone = leaf.z;
  const autumn = ramp(p.dark, p.middle, p.light, tone.mul(0.8).add(leaf.y.mul(0.3)).sub(0.05) as Float);
  const colour = mix(autumn, p.fresh, smoothstep(p.freshShare, p.freshShare.sub(0.02), tone.mul(5.7).fract()));
  return {
    cover,
    color: colour.mul(leaf.y.mul(0.85).add(0.42)),
    roughness: p.roughness.add(tone.sub(0.5).mul(0.15)) as Float,
    metalness: float(0),
    ambientOcclusion: leaf.w.mul(0.5).add(0.6).min(1) as Float,
    slope: vec2(leaf.w.mul(0.012).dFdx(), leaf.w.mul(0.012).dFdy()).mul(site.detail).add(below.slope.mul(0.1)) as Vec2,
    thickness: p.thickness,
    skirt: smoothstep(bar, bar.add(0.008), site.litterShade.x).mul(site.present(chance)) as Float
  };
};
