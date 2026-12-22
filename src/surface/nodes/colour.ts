import { dot, max, mix, pow, vec3 } from 'three/tsl';
import { shaderFunction, type Float, type Vec3 } from './types';

/** Ottosson's Oklab, from and to linear Rec. 709. */
const toOklab = shaderFunction<[Vec3], Vec3>('to_oklab', 'vec3', [['c', 'vec3']], (c) => {
  const lms = vec3(pow(max(vec3(
    dot(c, vec3(0.4122214708, 0.5363325363, 0.0514459929)),
    dot(c, vec3(0.2119034982, 0.6806995451, 0.1073969566)),
    dot(c, vec3(0.0883024619, 0.2817188376, 0.6299787005))
  ), vec3(0)), vec3(1 / 3))).toVar();
  return vec3(
    dot(lms, vec3(0.2104542553, 0.7936177850, -0.0040720468)),
    dot(lms, vec3(1.9779984951, -2.4285922050, 0.4505937099)),
    dot(lms, vec3(0.0259040371, 0.7827717662, -0.8086757660))
  );
});

const fromOklab = shaderFunction<[Vec3], Vec3>('from_oklab', 'vec3', [['c', 'vec3']], (c) => {
  const root = vec3(
    c.x.add(c.y.mul(0.3963377774)).add(c.z.mul(0.2158037573)),
    c.x.sub(c.y.mul(0.1055613458)).sub(c.z.mul(0.0638541728)),
    c.x.sub(c.y.mul(0.0894841775)).sub(c.z.mul(1.2914855480))
  ).toVar();
  const lms = root.mul(root).mul(root).toVar();
  return max(vec3(
    dot(lms, vec3(4.0767416621, -3.3077115913, 0.2309699292)),
    dot(lms, vec3(-1.2684380046, 2.6097574011, -0.3413193965)),
    dot(lms, vec3(-0.0041960863, -0.7034186147, 1.7076147010))
  ), vec3(0));
});

/** Mixes linear colours along a perceptually even path, so a ramp's middle never goes muddy. */
export function mixColour(a: Vec3, b: Vec3, amount: Float): Vec3 {
  return fromOklab(mix(toOklab(a), toOklab(b), amount.clamp(0, 1)));
}

/** A three-stop ramp over [0, 1] with its middle stop at one half. */
export function ramp(dark: Vec3, middle: Vec3, light: Vec3, position: Float): Vec3 {
  const t = position.clamp(0, 1).mul(2);
  const lower = mix(toOklab(dark), toOklab(middle), t.min(1));
  return fromOklab(mix(lower, toOklab(light), t.sub(1).max(0)));
}
