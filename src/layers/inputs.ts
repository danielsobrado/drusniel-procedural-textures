import type { Texture } from 'three/webgpu';
import { float, texture, uv, vec2 } from 'three/tsl';
import type { BakedSurface } from '../surface/SurfaceBaker';
import type { Float, Vec2, Vec3, Vec4 } from '../surface/nodes/types';
import { LAYER_BLEND } from './generated/layerConfig';

/**
 * The surface being covered. Only `color` is required; the more is known about the relief,
 * the better coverings settle into it.
 */
export interface SurfaceInputs {
  /** Linear albedo. */
  color: Vec3;
  roughness?: Float;
  metalness?: Float;
  ambientOcclusion?: Float;
  /** Relief as rise per screen pixel in metres; `normalMapSlope` makes it from a normal map. */
  slope?: Vec2;
  /** Unit view-space normal, for a host that has already bent its own. Used instead of the mesh normal. */
  normal?: Vec3;
  /** Relief in [0, 1], and the same blurred over a few centimetres. */
  relief?: Float;
  lowRelief?: Float;
  /** Where growth takes hold, where water sits, and edges that water runs off, each in [0, 1]. */
  growth?: Float;
  damp?: Float;
  ledge?: Float;
}

/** Reads a tangent-space normal map as rise per pixel. `metres` are the map's coordinates in metres. */
export function normalMapSlope(packed: Vec3, metres: Vec2, strength: Float | number = 1): Vec2 {
  const normal = packed.mul(2).sub(1).toVar();
  const rise = normal.xy.div(normal.z.max(0.2)).negate().mul(strength).toVar();
  return vec2(rise.dot(metres.dFdx()), rise.dot(metres.dFdy()));
}

/** The maps a bake returns; `masks` may be left out by a host that did not keep it. */
export type LayeredSurface = Pick<BakedSurface, 'color' | 'normal' | 'arm' | 'tileMetres'> &
  Partial<Pick<BakedSurface, 'masks' | 'cutout'>>;

/** Everything a baked surface knows about itself, at tile coordinate `at` (the mesh's uv by default). */
export function bakedInputs(surface: LayeredSurface, at: Vec2 = uv() as Vec2): SurfaceInputs {
  const read = (map: Texture): Vec4 => texture(map, at).toVar() as unknown as Vec4;
  const arm = read(surface.arm);
  const texels = (surface.arm.image as { width: number }).width;
  const blurred = Math.max(Math.log2(texels * LAYER_BLEND.standingMetres / surface.tileMetres), 0);
  const masks = surface.masks === undefined ? null : read(surface.masks);
  return {
    color: texture(surface.color, at).rgb as unknown as Vec3,
    ambientOcclusion: arm.x,
    roughness: arm.y,
    metalness: arm.z,
    relief: arm.w,
    lowRelief: texture(surface.arm, at).level(float(blurred)).a as unknown as Float,
    slope: normalMapSlope(texture(surface.normal, at).xyz as unknown as Vec3, at.mul(surface.tileMetres)),
    ...(masks === null ? {} : { growth: masks.x, damp: masks.y }),
    ...(masks === null || surface.cutout === true ? {} : { ledge: masks.w })
  };
}
