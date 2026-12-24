import { cos, float, max, mix, sin, smoothstep, vec2 } from 'three/tsl';
import { mixColour } from '../../surface/nodes/colour';
import type { Float, Vec2 } from '../../surface/nodes/types';
import type { LayerBuilder } from '../Layer';

/** Settled snow: fills the low ground first, then lies as one cap with a rounded lip. */
export const snow: LayerBuilder<'snow'> = (site, p, below) => {
  const lying = smoothstep(0.15, 0.75, site.up.mul(0.75).add(site.reliefUp.mul(0.25)));
  const caught = smoothstep(0.12, 0.6, site.reliefUp).mul(p.wall);
  const chance = p.amount.mul(max(lying, caught)).toVar() as Float;
  const field = site.patch.mul(0.62).add(site.fine.x.mul(0.12)).sub(site.standing.mul(0.6)).add(site.relief.oneMinus().mul(0.16))
    .add(site.hollow.mul(0.08)).add(0.06).toVar() as Float;
  const cover = site.cover(field.add(site.grain.x.sub(0.5).mul(0.05)) as Float, chance, 0.01, 0.95, -0.35);
  const depth = site.depth(field, chance, 0.95, -0.35).toVar();
  const heap = smoothstep(-0.02, 0.22, depth).toVar();
  // Only the smooth part of the relief shapes the cap; stones under thin snow keep their own.
  const cap = smoothstep(-0.02, 0.3, site.depth(site.swell.mul(0.62).add(0.16) as Float, chance, 0.95, -0.35));
  const crystal = smoothstep(0.9, 0.97, site.fine.y).mul(p.glint).mul(site.detail);
  const colour = mix(p.shade, p.crest, heap.mul(0.4).add(site.fine.x.mul(0.2)).add(0.45).clamp(0, 1));
  return {
    cover,
    color: colour,
    roughness: p.roughness.sub(crystal.mul(0.5)) as Float,
    metalness: float(0),
    ambientOcclusion: heap.mul(0.25).add(0.75) as Float,
    slope: below.slope.mul(heap.mul(-0.55).add(0.58)) as Vec2,
    thickness: cap.mul(site.swell.mul(0.6).add(0.4)).mul(p.thickness) as Float,
    skirt: smoothstep(-0.05, 0.01, depth).mul(site.present(chance)) as Float
  };
};

/** Rime: white needles on every edge and grain that stands out, thin enough to see through. */
export const frost: LayerBuilder<'frost'> = (site, p, below) => {
  const open = smoothstep(-0.5, 0.6, site.reliefUp).mul(0.3);
  const field = site.standing.mul(2.6).add(site.patch.mul(0.45)).add(open).add(site.grain.y.mul(0.25)).sub(site.hollow.mul(0.3)).toVar() as Float;
  const cover = site.cover(field, p.amount, 0.2, 1.05, 0.12);
  const needles = smoothstep(0.2, 0.85, site.grain.y.mul(0.75).add(site.grain.x.mul(0.25))).toVar();
  return {
    cover: cover.mul(mix(needles.mul(0.8).add(0.2), float(1), smoothstep(0, 0.6, site.depth(field, p.amount, 1.05, 0.12)).mul(0.75))).mul(p.strength) as Float,
    color: p.colour.mul(needles.mul(0.2).add(0.82)),
    roughness: p.roughness.sub(needles.mul(0.15)) as Float,
    metalness: float(0),
    slope: below.slope.mul(0.85) as Vec2
  };
};

/** Rain: soaked and darkened everywhere, glossy where a film stands, mirror-flat where it pools. */
export const wet: LayerBuilder<'wet'> = (site, p, below) => {
  const soak = smoothstep(0, 0.45, p.amount.add(site.patch.sub(0.5).mul(p.amount.oneMinus()).mul(0.6))).mul(site.present(p.amount)).toVar() as Float;
  const porous = below.roughness.mul(site.damp.mul(0.5).add(0.6)).clamp(0, 1);
  const runs = smoothstep(0.35, 0.75, site.runs.x.add(site.patch.mul(0.2))).mul(site.wall);
  const film = soak.mul(site.wall.mul(runs.oneMinus()).mul(-0.75).add(1)).mul(site.fine.y.mul(-0.35).add(1)).toVar();
  // Water finds its own level: whatever relief stands above it stays dry land.
  const flat = smoothstep(0.93, 0.985, site.up);
  const bowl = site.patch.mul(0.75).add(site.relief.oneMinus().mul(0.4)).sub(site.standing.mul(1.2)).add(site.hollow.mul(0.1)).toVar() as Float;
  const pool = site.cover(bowl, p.amount.mul(p.puddles).mul(flat) as Float, 0.012, 0.95, 0);
  const deep = smoothstep(-0.25, 0.3, site.depth(bowl, p.amount.mul(p.puddles) as Float, 0.95, 0)).mul(pool);
  const soaked = below.color.mul(porous.mul(p.darkening).mul(soak).oneMinus());
  return {
    cover: float(1) as Float,
    color: mix(soaked, mix(soaked.mul(0.7), p.water, p.clarity.oneMinus().mul(deep)), pool),
    roughness: mix(mix(below.roughness, p.film.max(below.roughness.mul(0.35)), film), float(0.03), pool) as Float,
    ambientOcclusion: mix(below.ambientOcclusion, float(1), pool.mul(0.7)) as Float,
    slope: below.slope.mul(film.mul(-0.25).add(1)).mul(pool.mul(-0.97).add(1)) as Vec2
  };
};

/** Sand, or ash: blown onto the flat, level in the low ground and rippled where it lies deep. */
export const sand: LayerBuilder<'sand'> = (site, p, below) => {
  const lying = smoothstep(0.1, 0.8, site.up);
  const banked = smoothstep(0.5, 0, site.height.add(site.patch.mul(0.35))).mul(0.6);
  const chance = p.amount.mul(max(lying, max(p.wall, banked))).toVar() as Float;
  const field = site.patch.mul(0.6).add(site.relief.oneMinus().mul(0.3)).sub(site.standing.mul(1.3)).add(site.hollow.mul(0.12))
    .add(site.fine.x.mul(0.06)).add(site.grain.y.mul(0.07)).add(0.01).toVar() as Float;
  const cover = site.cover(field, chance, 0.025, 0.95, -0.2);
  const depth = site.depth(field, chance, 0.95, -0.2).toVar();
  const bank = smoothstep(0, 0.35, depth).toVar();
  const at = site.position;
  const along = at.x.mul(0.86).add(at.z.mul(0.5)).div(p.rippleMetres).mul(Math.PI * 2).toVar();
  const phase = along.add(site.fine.x.mul(1.4)).add(site.patch.mul(11)).toVar();
  // The steep side of a ripple faces away from the wind.
  const wave = sin(phase.add(sin(phase).mul(0.45))).toVar();
  const rippled = smoothstep(0.35, 0.95, bank).mul(lying).mul(site.detail).toVar();
  const steep = cos(phase.add(sin(phase).mul(0.45))).mul(cos(phase).mul(0.45).add(1)).mul(p.ripple).mul(rippled).toVar();
  const colour = mixColour(p.dark, p.light, wave.mul(rippled).mul(0.16).add(site.fine.y.mul(0.4)).add(site.fine.x.mul(0.25)).add(0.2) as Float);
  return {
    cover: cover.mul(bank.mul(0.2).add(0.8)) as Float,
    color: colour,
    roughness: p.roughness,
    metalness: float(0),
    slope: below.slope.mul(bank.mul(-0.95).add(0.95)).add(vec2(along.dFdx(), along.dFdy()).mul(steep)) as Vec2,
    ambientOcclusion: mix(below.ambientOcclusion, float(1), bank) as Float,
    thickness: bank.mul(p.thickness) as Float
  };
};
