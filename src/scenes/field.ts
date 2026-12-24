import { Data3DTexture, DataUtils, HalfFloatType, LinearFilter, NearestFilter, RGBAFormat, RepeatWrapping } from 'three/webgpu';
import { texture3D } from 'three/tsl';
import type { Float, Vec3 } from '../surface/nodes/types';
import { cellField, noise } from './noise';

/**
 * Noise worked out once and kept in a volume. Scenes read it dozens of times a pixel, which as
 * arithmetic would take minutes to compile and seconds to draw.
 */
const EDGE = 128;
const CELLS = 16;

function volume(fill: (x: number, y: number, z: number) => readonly [number, number], filter: typeof LinearFilter | typeof NearestFilter): Data3DTexture {
  const values = new Uint16Array(EDGE ** 3 * 4);
  let at = 0;
  for (let z = 0; z < EDGE; z += 1) {
    for (let y = 0; y < EDGE; y += 1) {
      for (let x = 0; x < EDGE; x += 1) {
        const [a, b] = fill((x + 0.5) * CELLS / EDGE, (y + 0.5) * CELLS / EDGE, (z + 0.5) * CELLS / EDGE);
        values[at] = DataUtils.toHalfFloat(a);
        values[at + 1] = DataUtils.toHalfFloat(b);
        at += 4;
      }
    }
  }
  const texture = new Data3DTexture(values, EDGE, EDGE, EDGE);
  texture.format = RGBAFormat;
  texture.type = HalfFloatType;
  texture.minFilter = filter;
  texture.magFilter = filter;
  texture.wrapS = texture.wrapT = texture.wrapR = RepeatWrapping;
  texture.needsUpdate = true;
  return texture;
}

let smooth: Data3DTexture | null = null;
let cells: Data3DTexture | null = null;

/** Gradient noise in about [-1, 1], one lattice cell for each unit of `at`. */
export function noiseField(at: Vec3): Float {
  smooth ??= volume((x, y, z) => [noise(x, y, z, 401, CELLS), 0], LinearFilter);
  return texture3D(smooth, at.div(CELLS) as never).r as unknown as Float;
}

/** How far the nearest of one scattered point for each unit cell lies, less a random share of `spread`. */
export function scatterField(at: Vec3): Float {
  cells ??= volume((x, y, z) => [cellField(x, y, z, 409, CELLS), 0], LinearFilter);
  return texture3D(cells, at.div(CELLS) as never).r as unknown as Float;
}
