import type { MeshStandardNodeMaterial } from 'three/webgpu';
import {
  abs, attribute, cameraViewMatrix, cross, dFdx, dFdy, dot, float, max, mix, normalWorldGeometry, normalize, positionWorld, pow, sign, smoothstep, texture,
  uv, varying, vec2, vec3
} from 'three/tsl';
import type { SurfaceInputs } from '../layers';
import type { BakedSurface } from '../surface';
import { noiseField } from './field';
import type { Float, Vec2, Vec3, Vec4 } from '../surface/nodes/types';

/** What one covering contributes at a point. `bend` tips the geometric normal, in world space. */
export interface Layer {
  colour: Vec3;
  bend: Vec3;
  occlusion: Float;
  roughness: Float;
  height: Float;
}

export const worldNormal = normalWorldGeometry as unknown as Vec3;
export const worldPosition = positionWorld as unknown as Vec3;

/** Smooth variation over metres, in about [-1, 1]. */
export function drift(perMetre: number, offset = 0, at: Vec3 = worldPosition): Float {
  return noiseField(at.mul(perMetre).add(vec3(offset, offset * 0.37, offset * 0.71)) as unknown as Vec3);
}

export function cloud(perMetre: number, offset = 0, at: Vec3 = worldPosition): Float {
  return drift(perMetre, offset, at).add(drift(perMetre * 2.1, offset + 7, at).mul(0.5)).add(drift(perMetre * 4.3, offset + 13, at).mul(0.25)).mul(0.7);
}

function sample(surface: BakedSurface, metres: Vec2, along: Vec3, across: Vec3, strength: number): Layer {
  const at = metres.div(surface.tileMetres).toVar();
  const albedo = texture(surface.color, at).rgb as unknown as Vec3;
  const tilt = texture(surface.normal, at).xy.mul(2).sub(1).mul(strength);
  const arm = texture(surface.arm, at).toVar() as unknown as Vec4;
  return {
    colour: albedo.toVar(),
    bend: along.mul(tilt.x).add(across.mul(tilt.y)).toVar(),
    occlusion: arm.x, roughness: arm.y, height: arm.w
  };
}

export function mixLayers(below: Layer, above: Layer, amount: Float): Layer {
  const t = amount.clamp(0, 1).toVar();
  return {
    colour: mix(below.colour, above.colour, t),
    bend: mix(below.bend, above.bend, t),
    occlusion: mix(below.occlusion, above.occlusion, t),
    roughness: mix(below.roughness, above.roughness, t),
    height: mix(below.height, above.height, t)
  };
}

/** Covers one layer with another where `amount` says, letting the lower one's high points show through. */
export function cover(below: Layer, above: Layer, amount: Float, softness = 0.12): Layer {
  const rise = above.height.sub(below.height).mul(0.45);
  return mixLayers(below, above, smoothstep(float(0.5 - softness), float(0.5 + softness), amount.add(rise)));
}

/** A surface laid flat over ground. Two differently turned copies trade places, so no tiling shows. */
export function ground(surface: BakedSurface, strength = 1, scale = 1, at: Vec3 = worldPosition): Layer {
  const flat = at.xz.mul(scale) as unknown as Vec2;
  const first = sample(surface, flat, vec3(1, 0, 0), vec3(0, 0, 1), strength);
  const [cos, sin] = [Math.cos(0.9), Math.sin(0.9)];
  const turned = vec2(flat.x.mul(cos).add(flat.y.mul(sin)), flat.y.mul(cos).sub(flat.x.mul(sin))).mul(0.83).add(3.7);
  const second = sample(surface, turned, vec3(cos, 0, sin), vec3(-sin, 0, cos), strength);
  const share = drift(0.75 * scale / surface.tileMetres * 1.6, 31, at).mul(2.2).add(0.5);
  return mixLayers(first, second, smoothstep(float(0.3), float(0.7), share.add(second.height.sub(first.height).mul(0.8))));
}

/** A surface projected along all three axes, for shapes that have no flat faces. */
export function wrapped(surface: BakedSurface, strength = 1, scale = 1, at: Vec3 = worldPosition, normal: Vec3 = worldNormal): Layer {
  const facing = pow(abs(normal), vec3(5)).toVar();
  const weight = facing.div(facing.x.add(facing.y).add(facing.z)).toVar();
  const p = at.mul(scale).toVar();
  const x = sample(surface, vec2(p.z, p.y).add(1.3), vec3(0, 0, 1), vec3(0, 1, 0), strength);
  const y = sample(surface, vec2(p.x, p.z), vec3(1, 0, 0), vec3(0, 0, 1), strength);
  const z = sample(surface, vec2(p.x, p.y).add(2.9), vec3(1, 0, 0), vec3(0, 1, 0), strength);
  const sum = <Kind extends Float | Vec3>(a: Kind, b: Kind, c: Kind): Kind =>
    (a.mul(weight.x) as Float).add((b.mul(weight.y)) as Float).add((c.mul(weight.z)) as Float) as unknown as Kind;
  return {
    colour: sum(x.colour, y.colour, z.colour),
    bend: sum(x.bend, y.bend, z.bend),
    occlusion: sum(x.occlusion, y.occlusion, z.occlusion),
    roughness: sum(x.roughness, y.roughness, z.roughness),
    height: sum(x.height, y.height, z.height)
  };
}

/** [random, random, metres from the piece's edge, free] of a sculpted piece. */
export const piece = varying(attribute('piece', 'vec4')) as unknown as Vec4;

/** Where on its own face a point of a sculpted block lies: [x, y, half width, half height] in metres. */
export const local = varying(attribute('local', 'vec4')) as unknown as Vec4;

/** Masks painted on terrain, one value for each vertex. */
export const paint = varying(attribute('paint', 'vec4')) as unknown as Vec4;

/** Adds relief given only as a height in metres, taking its slope from neighbouring pixels. */
export function raise(layer: Layer, metres: Float, strength = 1): Layer {
  const height = metres.toVar();
  const [stepX, stepY] = [dFdx(worldPosition) as unknown as Vec3, dFdy(worldPosition) as unknown as Vec3];
  const [sideX, sideY] = [cross(stepY, worldNormal) as unknown as Vec3, cross(worldNormal, stepX) as unknown as Vec3];
  const area = dot(stepX, sideX).toVar() as unknown as Float;
  const slope = sideX.mul(dFdx(height) as unknown as Float).add(sideY.mul(dFdy(height) as unknown as Float))
    .mul(sign(area)).div(max(abs(area), 1e-9)) as unknown as Vec3;
  // Seen edge on, neighbouring pixels are too far apart for their difference to be a slope.
  const seen = smoothstep(float(0.06), float(0.3), abs(area).div(max(stepX.length().mul(sideX.length()), 1e-9)));
  return { ...layer, bend: layer.bend.sub(slope.mul(strength).mul(seen).clamp(-1, 1)) as unknown as Vec3 };
}

/** The same layer with its colour multiplied. */
export function tinted(layer: Layer, by: Float | Vec3 | number): Layer {
  return { ...layer, colour: layer.colour.mul(by as Vec3) as unknown as Vec3 };
}

/** Keeps the relief of a layer to a share of itself, so that some places are calm. */
export function calmed(layer: Layer, share: Float): Layer {
  return { ...layer, bend: layer.bend.mul(share) as unknown as Vec3, occlusion: mix(float(1), layer.occlusion, share.clamp(0, 1)) as unknown as Float };
}

/** A surface worn by a sculpted piece, on the coordinates it was cut with. */
export function carved(surface: BakedSurface, strength = 1, scale = 1): Layer {
  const along = normalize(varying(attribute('along', 'vec3'))) as unknown as Vec3;
  const across = normalize(varying(attribute('across', 'vec3'))) as unknown as Vec3;
  return sample(surface, (uv() as unknown as Vec2).mul(scale), along, across, strength);
}

/** Unit view normal of a layer. */
function bentNormal(layer: Layer): Vec3 {
  return normalize(cameraViewMatrix.transformDirection(normalize(worldNormal.add(layer.bend)))) as unknown as Vec3;
}

/** A finished layer as something the runtime's coverings can be laid over. */
export function wearing(layer: Layer): SurfaceInputs {
  return {
    color: max(layer.colour, vec3(0.002)) as unknown as Vec3, roughness: layer.roughness.clamp(0.05, 1) as unknown as Float, metalness: float(0) as unknown as Float,
    ambientOcclusion: layer.occlusion, normal: bentNormal(layer), relief: layer.height, lowRelief: float(0.5) as unknown as Float
  };
}

/** Dresses a material in a finished layer. */
export function wear(material: MeshStandardNodeMaterial, layer: Layer): void {
  material.colorNode = max(layer.colour, vec3(0.002));
  material.roughnessNode = layer.roughness.clamp(0.05, 1);
  material.aoNode = layer.occlusion;
  material.metalness = 0;
  material.normalNode = bentNormal(layer) as never;
}
