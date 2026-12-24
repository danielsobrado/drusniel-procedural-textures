import { dot, float, mix, smoothstep, vec3 } from 'three/tsl';
import { mixColour } from '../../surface/nodes/colour';
import type { Float, Vec2, Vec3 } from '../../surface/nodes/types';
import type { LayerBuilder } from '../Layer';

export const luminance = (colour: Vec3): Float => dot(colour, vec3(0.2126, 0.7152, 0.0722)) as Float;

/** Earth packed into joints and hollows, spreading over the faces as there is more of it. */
export const dirt: LayerBuilder<'dirt'> = (site, p, below) => {
  const lying = smoothstep(-0.3, 0.8, site.up);
  const foot = smoothstep(0.6, 0, site.height).mul(0.35);
  const field = site.hollow.mul(0.5).sub(site.standing.mul(1.4)).mul(p.joints)
    .add(site.patch.mul(0.45)).add(site.fine.x.mul(0.25)).add(site.rough.mul(0.12))
    .add(lying.mul(p.settle).mul(0.3)).add(foot).sub(0.1).toVar() as Float;
  const cover = site.cover(field, p.amount, 0.08, 1, 0.05);
  const depth = site.depth(field, p.amount, 1, 0.05).toVar();
  const pack = smoothstep(0, 0.35, depth).toVar();
  const colour = mixColour(p.light, p.dark, site.grain.y.mul(0.35).add(site.fine.y.mul(0.2)).add(pack.mul(0.3)).add(site.rough.sub(0.5).mul(0.35)) as Float);
  return {
    // Thin dirt lets the surface through; packed dirt hides it.
    cover: cover.mul(pack.mul(0.45).add(0.52)).mul(site.grain.x.mul(0.3).add(0.85)).min(1) as Float,
    color: colour,
    roughness: p.roughness,
    metalness: float(0),
    slope: below.slope.mul(pack.mul(-0.6).add(0.9)) as Vec2,
    thickness: pack.mul(site.grain.y.mul(0.5).add(0.6)).mul(p.thickness) as Float
  };
};

/** Stains drawn down a wall by rain: broad curtains, thin trickles under ledges, a few of them pale lime. */
export const streaks: LayerBuilder<'streaks'> = (site, p, below) => {
  const runs = site.runs;
  // A run starts and gives out where the wall's own patches say, never at one level.
  const broken = smoothstep(0.2, 0.65, site.patch.mul(0.55).add(site.fine.x.mul(0.3)).add(site.rough.mul(0.15))).toVar();
  const upright = smoothstep(0.35, 0.8, site.wall).mul(broken.mul(0.45).add(0.55)).toVar();
  const chance = p.amount.mul(upright).toVar() as Float;
  const curtain = site.cover(runs.x.mul(0.72).add(site.patch.mul(0.34)).add(site.ledge.mul(0.1)) as Float, chance.mul(0.85) as Float, 0.24, 0.9, 0.08);
  const trickle = site.cover(runs.y.mul(0.8).add(site.patch.mul(0.24)).add(site.ledge.mul(0.12)) as Float, chance.mul(0.78) as Float, 0.1, 0.92, 0.16);
  const lime = smoothstep(p.paleShare, p.paleShare.sub(0.06), site.patch.mul(0.5).add(runs.x.oneMinus().mul(0.5))).mul(trickle);
  // Water skips the hollows between courses less than it wets the faces, so relief shows through.
  const held = site.hollow.mul(0.3).add(0.7).mul(site.fine.y.mul(0.35).add(0.75));
  const dark = curtain.mul(0.5).add(trickle.mul(broken).mul(0.6)).clamp(0, 1).mul(held).mul(p.strength);
  const stained = mixColour(below.color, p.stain, dark.mul(0.85) as Float);
  return {
    cover: float(1) as Float,
    color: mixColour(stained, p.pale, lime.mul(held).mul(p.strength).mul(0.8) as Float),
    roughness: below.roughness.add(dark.mul(p.roughness)).clamp(0.04, 1) as Float
  };
};

/** The wet foot of a wall: a ragged tide mark, salts at its edge, algae where it never dries. */
export const damp: LayerBuilder<'damp'> = (site, p, below) => {
  const ragged = site.patch.mul(0.75).add(site.fine.x.mul(0.25)).add(site.damp.sub(0.5).mul(0.25)).sub(0.5);
  const rise = p.riseMetres.mul(p.amount.mul(1.5).add(0.2));
  // 1 at the ground, 0 at the tide mark, negative above it.
  const level = site.height.div(rise.max(0.01)).oneMinus().add(ragged.mul(0.9)).toVar();
  const present = site.present(p.amount).mul(smoothstep(0.35, 0.75, site.wall)).toVar();
  const soaked = smoothstep(-0.02, 0.1, level).mul(present).toVar();
  const salt = smoothstep(-0.16, -0.01, level).mul(smoothstep(0.1, 0.01, level))
    .mul(smoothstep(0.35, 0.75, site.fine.x.mul(0.5).add(site.fine.y.mul(0.5)))).mul(p.saltShare).mul(present);
  const green = smoothstep(0.35, 0.95, level.add(site.fine.x.sub(0.5).mul(0.7)).add(site.hollow.mul(0.3))).mul(p.algaeShare).mul(present);
  const wet = below.color.mul(p.darkening.mul(soaked).mul(level.clamp(0, 1).mul(0.3).add(0.7)).oneMinus());
  const grown = mixColour(wet, p.algae.mul(luminance(below.color).mul(1.6).add(0.4)), green as Float);
  return {
    cover: float(1) as Float,
    color: mixColour(grown, p.salt, salt.mul(0.8) as Float),
    roughness: mix(below.roughness, below.roughness.min(p.roughness), soaked.mul(salt.oneMinus())).add(salt.mul(0.05)) as Float
  };
};

/** Smoke: cloudy, thickest high up and under anything that overhangs, rubbed off what stands proud. */
export const soot: LayerBuilder<'soot'> = (site, p, below) => {
  const risen = smoothstep(0, p.fullMetres, site.height).mul(0.4);
  const under = smoothstep(0.1, -0.7, site.up).mul(0.35);
  const field = site.patch.mul(0.5).add(site.fine.x.mul(0.18)).add(risen).add(under)
    .add(site.hollow.mul(0.22)).sub(site.standing.mul(1.1)).add(site.runs.x.mul(site.wall).mul(0.14)).toVar() as Float;
  const cover = site.cover(field, p.amount, 0.2, 0.85, 0.05);
  const thick = smoothstep(0, 0.45, site.depth(field, p.amount, 0.85, 0.05)).toVar();
  return {
    cover: cover.mul(thick.mul(0.45).add(0.5)).mul(site.fine.y.mul(0.2).add(0.85)).mul(p.strength).clamp(0, 1) as Float,
    color: mixColour(p.brown, p.colour, thick as Float),
    roughness: p.roughness,
    metalness: float(0),
    slope: below.slope.mul(0.85) as Vec2
  };
};
