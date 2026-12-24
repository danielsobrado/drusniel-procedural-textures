import { Color, Vector3, type ColorRepresentation } from 'three/webgpu';
import { atan, cross, dot, exp, float, max, min, mix, select, smoothstep, sqrt, tanh, vec3 } from 'three/tsl';
import type { Float, Vec3 } from '../surface/nodes/types';
import { noiseField } from './field';
import type { Triple } from './stage';

/** A lamp lighting up the smoke around it. */
export interface Glow {
  at: Triple;
  colour: ColorRepresentation;
  strength: number;
  /** How far from the lamp its light stops growing, in metres. */
  core?: number;
  /** Distance from it, in metres, over which the smoke it lights gives out. */
  reach?: number;
}

/** Daylight falling through a gap, seen by the dust it lights. */
export interface Shaft {
  from: Triple;
  to: Triple;
  radius: number;
  colour: ColorRepresentation;
  strength: number;
}

/** Fog lying on the ground. */
export interface Mist {
  colour: ColorRepresentation;
  /** Thickness at its foot, by the metre, and the height over which it thins to a third. */
  density: number;
  height: number;
  level?: number;
  /** Size of its banks, by the metre. */
  banks?: number;
}

export interface Air {
  glows?: readonly Glow[];
  shafts?: readonly Shaft[];
  mist?: Mist;
}

function linear(colour: ColorRepresentation): Vec3 {
  const { r, g, b } = new Color(colour);
  return vec3(r, g, b) as unknown as Vec3;
}

/** The light a clear thin smoke sends to the eye from one lamp, summed exactly along the line of sight. */
function glowing(glow: Glow, eye: Vec3, sight: Vec3, away: Float): Vec3 {
  const to = vec3(...glow.at).sub(eye).toVar();
  const nearest = dot(to, sight).toVar();
  const aside = sqrt(max(dot(to, to).sub(nearest.mul(nearest)), 0).add((glow.core ?? 0.35) ** 2)).toVar();
  const lit = atan(away.sub(nearest).div(aside)).add(atan(nearest.div(aside))).div(aside).mul(exp(aside.div(-(glow.reach ?? 2.5))));
  return linear(glow.colour).mul(lit.max(0)).mul(glow.strength) as unknown as Vec3;
}

function beam(shaft: Shaft, eye: Vec3, sight: Vec3, away: Float): Vec3 {
  const [from, to] = [new Vector3(...shaft.from), new Vector3(...shaft.to)];
  const length = from.distanceTo(to);
  const heading = to.clone().sub(from).normalize();
  const axis = vec3(heading.x, heading.y, heading.z);
  const offset = eye.sub(vec3(...shaft.from)).toVar();
  const along = dot(sight, axis).toVar();
  const side = cross(sight, axis).toVar();
  const slant = side.length().max(0.02).toVar();
  const apart = dot(offset, side).div(slant).toVar();
  const nearest = along.mul(dot(axis, offset)).sub(dot(sight, offset)).div(slant.mul(slant)).toVar();
  const reach = shaft.radius;
  const share = apart.div(reach);
  const edge = exp(share.mul(share).mul(share).mul(share).negate());
  const inside = tanh(away.sub(nearest).mul(slant).div(reach).mul(1.2)).add(tanh(nearest.mul(slant).div(reach).mul(1.2)));
  const point = sight.mul(min(nearest.max(0), away)).add(offset);
  const down = dot(point, axis).toVar();
  const ends = smoothstep(float(-0.3), float(0.25), down).mul(smoothstep(float(length + 0.4), float(length * 0.35), down).mul(0.85).add(0.15)).mul(smoothstep(float(length + 0.5), float(length), down));
  // Slats, leaves and dust break a beam into rays that run its whole length.
  const rays = noiseField(vec3(apart.mul(2.6 / reach), down.mul(0.12), length) as unknown as Vec3).add(noiseField(vec3(apart.mul(7 / reach), down.mul(0.25), length + 3) as unknown as Vec3).mul(0.5));
  const dust = noiseField(point.mul(1.7) as unknown as Vec3).mul(0.4);
  return linear(shaft.colour).mul(edge.mul(inside.max(0)).mul(ends).mul(rays.mul(0.9).add(dust).add(0.8).max(0)).mul(reach * shaft.strength).div(slant)) as unknown as Vec3;
}

/** What hangs in the air between the eye and what it sees: adds light, and hides a little. */
export function hang(air: Air, seen: Vec3, eye: Vec3, sight: Vec3, away: Float): Vec3 {
  let colour = seen;
  if (air.mist !== undefined) {
    const { colour: tint, density, height, level = 0, banks = 0.45 } = air.mist;
    const start = eye.y.sub(level).max(0);
    const end = eye.y.add(sight.y.mul(away)).sub(level).max(0);
    // A nearly level line of sight stays at one height, where the integral's own form would divide nothing by nothing.
    const isLevel = sight.y.abs().lessThan(0.004);
    const slanted = exp(start.div(-height)).sub(exp(end.div(-height))).div(select(isLevel, float(1), sight.y)).mul(height).abs();
    const depth = select(isLevel, exp(start.add(end).mul(0.5).div(-height)).mul(away), slanted);
    const reach = min(away, eye.y.sub(level + height * 0.6).div(max(sight.y.negate(), 0.02)).max(0));
    const at = eye.add(sight.mul(reach)).toVar() as unknown as Vec3;
    const bank = noiseField(at.mul(banks) as unknown as Vec3).add(noiseField(at.mul(banks * 2.7) as unknown as Vec3).mul(0.5)).mul(0.9).add(0.75).max(0.12);
    colour = mix(colour, linear(tint), exp(depth.mul(bank).mul(-density)).oneMinus()) as unknown as Vec3;
  }
  for (const glow of air.glows ?? []) colour = colour.add(glowing(glow, eye, sight, away)) as unknown as Vec3;
  for (const shaft of air.shafts ?? []) colour = colour.add(beam(shaft, eye, sight, away)) as unknown as Vec3;
  return colour;
}
