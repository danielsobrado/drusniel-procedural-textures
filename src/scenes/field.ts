import { Data3DTexture, DataUtils, HalfFloatType, LinearFilter, RedFormat, RepeatWrapping } from 'three/webgpu';
import { texture3D } from 'three/tsl';
import type { Float, Vec3 } from '../surface/nodes/types';
import { cellField, noise } from '../shapes/noise';

/**
 * Noise worked out once and kept in a volume. Scenes read it dozens of times a pixel, which as
 * arithmetic would take minutes to compile and seconds to draw.
 */
const EDGE = 128;
const CELLS = 16;

function volume(fill: (x: number, y: number, z: number) => number): Data3DTexture {
  const values = new Uint16Array(EDGE ** 3);
  let at = 0;
  for (let z = 0; z < EDGE; z += 1) {
    for (let y = 0; y < EDGE; y += 1) {
      for (let x = 0; x < EDGE; x += 1) {
        values[at] = DataUtils.toHalfFloat(fill((x + 0.5) * CELLS / EDGE, (y + 0.5) * CELLS / EDGE, (z + 0.5) * CELLS / EDGE));
        at += 1;
      }
    }
  }
  const texture = new Data3DTexture(values, EDGE, EDGE, EDGE);
  texture.format = RedFormat;
  texture.type = HalfFloatType;
  texture.minFilter = LinearFilter;
  texture.magFilter = LinearFilter;
  texture.wrapS = texture.wrapT = texture.wrapR = RepeatWrapping;
  texture.needsUpdate = true;
  return texture;
}

let smooth: Data3DTexture | null = null;
let cells: Data3DTexture | null = null;

/** Gradient noise in about [-1, 1], one lattice cell for each unit of `at`. */
export function noiseField(at: Vec3): Float {
  smooth ??= volume((x, y, z) => noise(x, y, z, 401, CELLS));
  return texture3D(smooth, at.div(CELLS) as never).r as unknown as Float;
}

/** How far the nearest of one scattered point for each unit cell lies, less a random share of `spread`. */
export function scatterField(at: Vec3): Float {
  cells ??= volume((x, y, z) => cellField(x, y, z, 409, CELLS));
  return texture3D(cells, at.div(CELLS) as never).r as unknown as Float;
}
