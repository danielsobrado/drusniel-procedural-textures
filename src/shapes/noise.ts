/** Seeded, repeatable randomness for building scenes. Nothing here reads a clock or Math.random. */

const UINT_TO_UNIT = 1 / 4294967296;
const PRIME_X = 0x1f123bb5;
const PRIME_Y = 0x5f356495;
const PRIME_Z = 0x6c8e9cf5;
const PRIME_SEED = 0x2545f491;

function scramble(value: number): number {
  let x = value | 0;
  x = Math.imul(x ^ (x >>> 16), 0x45d9f3b);
  x = Math.imul(x ^ (x >>> 16), 0x45d9f3b);
  return (x ^ (x >>> 16)) >>> 0;
}

function hash(x: number, y: number, z: number, seed: number): number {
  return scramble(Math.imul(x, PRIME_X) ^ Math.imul(y, PRIME_Y) ^ Math.imul(z, PRIME_Z) ^ Math.imul(seed + 1, PRIME_SEED));
}

export class Random {
  private count = 0;

  public constructor(private readonly seed: number) {}

  public next(): number {
    this.count += 1;
    return hash(this.count, 17, 91, this.seed) * UINT_TO_UNIT;
  }

  public between(low: number, high: number): number {
    return low + (high - low) * this.next();
  }

  /** Within `spread` of zero, on either side. */
  public around(spread: number): number {
    return (this.next() * 2 - 1) * spread;
  }
}

function slope(cell: number, x: number, y: number, z: number): number {
  const h = cell & 15;
  const u = h < 8 ? x : y;
  const v = h < 4 ? y : h === 12 || h === 14 ? x : z;
  return ((h & 1) === 0 ? u : -u) + ((h & 2) === 0 ? v : -v);
}

const fade = (t: number): number => t * t * t * (t * (t * 6 - 15) + 10);
const blend = (a: number, b: number, t: number): number => a + (b - a) * t;

/** Gradient noise in about [-1, 1]; with a `period` in cells it repeats along every axis. */
export function noise(x: number, y: number, z: number, seed: number, period = 0): number {
  const i = Math.floor(x);
  const j = Math.floor(y);
  const k = Math.floor(z);
  const fx = x - i;
  const fy = y - j;
  const fz = z - k;
  const u = fade(fx);
  const v = fade(fy);
  const w = fade(fz);
  // Written out rather than looped: scenes call this tens of millions of times.
  const x0 = Math.imul(i, PRIME_X);
  const next = (cell: number): number => period > 0 && cell + 1 === period ? 0 : cell + 1;
  const x1 = Math.imul(next(i), PRIME_X);
  const y0 = Math.imul(j, PRIME_Y);
  const y1 = Math.imul(next(j), PRIME_Y);
  const z0 = Math.imul(k, PRIME_Z) ^ Math.imul(seed + 1, PRIME_SEED);
  const z1 = Math.imul(next(k), PRIME_Z) ^ Math.imul(seed + 1, PRIME_SEED);
  const near = blend(
    blend(slope(scramble(x0 ^ y0 ^ z0), fx, fy, fz), slope(scramble(x1 ^ y0 ^ z0), fx - 1, fy, fz), u),
    blend(slope(scramble(x0 ^ y1 ^ z0), fx, fy - 1, fz), slope(scramble(x1 ^ y1 ^ z0), fx - 1, fy - 1, fz), u), v
  );
  const far = blend(
    blend(slope(scramble(x0 ^ y0 ^ z1), fx, fy, fz - 1), slope(scramble(x1 ^ y0 ^ z1), fx - 1, fy, fz - 1), u),
    blend(slope(scramble(x0 ^ y1 ^ z1), fx, fy - 1, fz - 1), slope(scramble(x1 ^ y1 ^ z1), fx - 1, fy - 1, fz - 1), u), v
  );
  return blend(near, far, w);
}

export function fractal(x: number, y: number, z: number, seed: number, octaves = 4, gain = 0.5): number {
  let total = 0;
  let amplitude = 1;
  let weight = 0;
  let frequency = 1;
  for (let octave = 0; octave < octaves; octave += 1) {
    total += noise(x * frequency, y * frequency, z * frequency, seed + octave * 13) * amplitude;
    weight += amplitude;
    amplitude *= gain;
    frequency *= 2.03;
  }
  return total / weight;
}

/** Sharp crests in [0, 1]. */
export function ridged(x: number, y: number, z: number, seed: number, octaves = 4): number {
  let total = 0;
  let amplitude = 1;
  let weight = 0;
  let frequency = 1;
  for (let octave = 0; octave < octaves; octave += 1) {
    total += (1 - Math.abs(noise(x * frequency, y * frequency, z * frequency, seed + octave * 17))) ** 2 * amplitude;
    weight += amplitude;
    amplitude *= 0.5;
    frequency *= 2.07;
  }
  return total / weight;
}

/**
 * Distance to the nearest of one scattered point for each cell, where each point reaches a
 * different way: large points subtract up to 0.4. Repeats after `period` cells.
 */
export function cellField(x: number, y: number, z: number, seed: number, period: number): number {
  const [i, j, k] = [Math.floor(x), Math.floor(y), Math.floor(z)];
  let nearest = 9;
  for (let dk = -1; dk <= 1; dk += 1) {
    for (let dj = -1; dj <= 1; dj += 1) {
      for (let di = -1; di <= 1; di += 1) {
        const h = hash((i + di + period) % period, (j + dj + period) % period, (k + dk + period) % period, seed);
        const ox = i + di + (h & 255) / 255 - x;
        const oy = j + dj + (h >>> 8 & 255) / 255 - y;
        const oz = k + dk + (h >>> 16 & 255) / 255 - z;
        nearest = Math.min(nearest, Math.sqrt(ox * ox + oy * oy + oz * oz) - (h >>> 24) / 255 * 0.4);
      }
    }
  }
  return nearest;
}

/** Flat scars left by a hammer: every cell has its own tilt and depth. In about [-1, 1]. */
export function facets(x: number, y: number, z: number, seed: number, softness = 0.14): number {
  const i = Math.floor(x);
  const j = Math.floor(y);
  const k = Math.floor(z);
  let nearest = 9;
  let second = 9;
  let nearestHeight = 0;
  let secondHeight = 0;
  for (let dk = -1; dk <= 1; dk += 1) {
    for (let dj = -1; dj <= 1; dj += 1) {
      for (let di = -1; di <= 1; di += 1) {
        const h = hash(i + di, j + dj, k + dk, seed);
        const ox = i + di + (h & 255) / 255 - x;
        const oy = j + dj + (h >>> 8 & 255) / 255 - y;
        const oz = k + dk + (h >>> 16 & 255) / 255 - z;
        const distance = Math.sqrt(ox * ox + oy * oy + oz * oz);
        if (distance >= second) continue;
        const g = scramble(h);
        const height = ((g & 255) / 128 - 1) * 0.5 + (ox * ((g >>> 8 & 255) / 128 - 1) + oy * ((g >>> 16 & 255) / 128 - 1) + oz * ((g >>> 24) / 128 - 1)) * 0.6;
        if (distance < nearest) {
          second = nearest;
          secondHeight = nearestHeight;
          nearest = distance;
          nearestHeight = height;
        } else {
          second = distance;
          secondHeight = height;
        }
      }
    }
  }
  const share = 0.5 + 0.5 * smoothstep(0, softness, second - nearest);
  return blend(secondHeight, nearestHeight, share);
}

export function smoothstep(low: number, high: number, value: number): number {
  const t = Math.min(Math.max((value - low) / (high - low), 0), 1);
  return t * t * (3 - 2 * t);
}
