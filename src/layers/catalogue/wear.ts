import { float, mix, smoothstep, vec3 } from 'three/tsl';
import { mixColour, ramp } from '../../surface/nodes/colour';
import type { Float, Vec2 } from '../../surface/nodes/types';
import type { LayerBuilder } from '../Layer';
import { luminance } from './grime';

/** Whatever stands proud is rubbed back to paler, smoother material, in the places that get used. */
export const wear: LayerBuilder<'wear'> = (site, p, below) => {
  const field = site.standing.mul(4.5).add(site.relief.sub(0.5).mul(0.4)).sub(site.hollow.mul(0.6))
    .add(site.patch.mul(0.45)).add(site.grain.y.sub(0.5).mul(0.2)).add(0.05).toVar() as Float;
  const cover = site.cover(field, p.amount, 0.16, 1, 0.25);
  const fresh = mixColour(below.color.mul(p.lift.add(1)).min(0.85), p.bare, p.bareShare);
  return {
    cover: cover.mul(site.grain.x.mul(0.3).add(0.65)).mul(smoothstep(-0.05, 0.05, site.standing).mul(0.6).add(0.4)) as Float,
    color: fresh,
    roughness: below.roughness.sub(p.smoothing).clamp(0.12, 1) as Float,
    slope: below.slope.mul(0.6) as Vec2
  };
};

/** Sun and rain draw the colour out: silver on timber, chalk on stone, sheltered hollows keep theirs. */
export const bleach: LayerBuilder<'bleach'> = (site, p, below) => {
  const open = smoothstep(-0.4, 0.7, site.up).mul(0.35);
  const field = site.patch.mul(0.55).add(site.fine.x.mul(0.15)).add(open).add(site.standing.mul(1.6)).sub(site.hollow.mul(0.45))
    .add(site.runs.y.sub(0.5).mul(site.wall).mul(0.2)).add(0.1).toVar() as Float;
  const cover = site.cover(field, p.amount, 0.22, 1.05, 0.12);
  const grey = luminance(below.color);
  const leached = mix(below.color, vec3(grey), p.drain).mul(p.lift.add(1));
  return {
    cover: cover.mul(0.9) as Float,
    color: mixColour(leached, p.silver.mul(grey.mul(1.6).add(0.18)), float(0.5) as Float),
    roughness: below.roughness.add(p.roughness).min(1) as Float
  };
};

/** Corrosion: blooms from pits and seams, orange at the live rim and near black where it is oldest. */
export const rust: LayerBuilder<'rust'> = (site, p, below) => {
  const field = site.patch.mul(0.45).add(site.fine.x.mul(0.3)).add(site.fine.y.mul(0.2)).add(site.hollow.mul(0.3))
    .add(site.runs.y.mul(site.wall).mul(0.2)).toVar() as Float;
  const cover = site.cover(field, p.amount, 0.03, 1, 0.2);
  const depth = site.depth(field, p.amount, 1, 0.2).toVar();
  const flake = site.fine.y.mul(0.4).add(site.grain.y.mul(0.6)).toVar();
  const age = smoothstep(0, 0.4, depth).toVar();
  const run = smoothstep(0.55, 0.9, site.runs.y.mul(0.8).add(site.patch.mul(0.35))).mul(smoothstep(-0.35, 0, depth)).mul(site.wall).mul(site.present(p.amount)).mul(0.75).toVar();
  const crust = ramp(p.dark, p.middle, p.light, flake.mul(0.8).add(age.mul(-0.4)).add(site.rough.sub(0.5).mul(0.25)).add(site.fine.x.mul(0.2)).add(0.22) as Float);
  return {
    cover: cover.max(run) as Float,
    // What has run off is a thin stain, darker than the crust it came from.
    color: mix(p.middle.mul(0.45), crust, cover),
    roughness: p.roughness,
    metalness: float(0),
    ambientOcclusion: flake.mul(0.35).add(0.7) as Float,
    slope: below.slope.mul(0.7) as Vec2,
    thickness: flake.mul(1.3).add(0.3).mul(cover).mul(p.thickness) as Float
  };
};
