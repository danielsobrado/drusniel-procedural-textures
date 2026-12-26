import { DoubleSide, Matrix4, Vector3 } from 'three/webgpu';
import { cameraPosition, dot, float, max, mix, normalize, sin, smoothstep, vec2, vec3 } from 'three/tsl';
import type { Float, Vec3 } from '../surface/nodes/types';
import { plume } from './air';
import type { Glow } from './atmosphere';
import { BEAM, barrel, shield, timberBetween, turned } from './carpentry';
import { slabForm } from './crags';
import { blow } from './dust';
import { FIRE, flame } from './flame';
import { addTube, curve } from './forms';
import { plantGrass, strewn, type Blade } from './grass';
import { raiseHills } from './horizon';
import { carved, cloud, drift, ground, local, mixLayers, paint, raise, piece, tinted, worldNormal, worldPosition, wrapped, calmed, type Layer } from './layers';
import { Random, fractal, smoothstep as step } from './noise';
import { Sculpture, addBoulder, addStone, groundAndPatch, terrain } from './shapes';
import type { SceneStage, Triple } from './stage';
import { woodpile } from './stores';
import { Yard } from './homestead';
import { hangFronds, type Hung } from './wildwood';

const SUN = [0.72, 0.24, -0.6] as const;
const TAR = [3.7, -5.4, 1.75] as const;
/** How far out from the middle of the tar a place lies, by its own ragged measure: bays, tongues and all. */
const poolAt = (x: number, z: number): number => Math.hypot((x - TAR[0]) * 0.8, z - TAR[1]) + fractal(x * 0.8, 5, z * 0.8, 77, 3) * 0.75 + fractal(x * 3.1, 8, z * 3.1, 78, 3) * 0.2;
const TAR_LEVEL = -0.27;
const FIREPLACE = [0.7, -12.2] as const;
/** Bubbles in the tar, from its middle: [x, z, radius]. */
const BUBBLES = [[-0.62, 0.42, 0.13], [-0.42, 0.6, 0.06], [-0.71, 0.63, 0.04], [0.72, 0.05, 0.09], [0.9, 0.13, 0.045], [-0.2, -0.95, 0.06], [1.05, 0.72, 0.05]] as const;

interface Standing { x: number; z: number; size: Triple; yaw: number; lean: readonly [number, number]; seed: number; detail: number }

/** The stones: one that dwarfs the camp beneath it, its fellows, and one that fell. */
const STONES: readonly Standing[] = [
  { x: -4.3, z: -15.6, size: [2.5, 7.4, 1.75], yaw: 0.45, lean: [0.13, 0.05], seed: 21, detail: 230 },
  { x: -9.6, z: -19.6, size: [2.3, 3.5, 1.1], yaw: 1.25, lean: [-0.3, 0.06], seed: 24, detail: 150 },
  { x: -7.6, z: -13.6, size: [3, 1.05, 1.2], yaw: 0.75, lean: [0.1, -0.05], seed: 29, detail: 170 },
  { x: 11.4, z: -31, size: [1.15, 6.6, 0.95], yaw: 2.4, lean: [-0.2, 0.05], seed: 33, detail: 110 },
  { x: 25, z: -58, size: [5.6, 8.6, 3.4], yaw: 0.8, lean: [0.1, 0], seed: 37, detail: 90 },
  { x: 14.2, z: -33.5, size: [2.6, 0.9, 1.5], yaw: 0.5, lean: [0.06, 0.1], seed: 41, detail: 80 },
  { x: 34, z: -66, size: [2.2, 3.4, 2.4], yaw: 2, lean: [-0.34, 0], seed: 38, detail: 60 },
  { x: -34, z: -62, size: [2.2, 10.5, 2], yaw: 1.2, lean: [0.16, 0], seed: 39, detail: 60 },
  // What stands of a ring, out on the plain behind the viewer.
  { x: -8, z: 44, size: [2, 5.6, 1.5], yaw: 0.2, lean: [0.05, 0.08], seed: 51, detail: 60 },
  { x: 0.5, z: 41, size: [1.9, 4.2, 1.5], yaw: 0.9, lean: [-0.2, 0], seed: 52, detail: 60 },
  { x: 8.5, z: 46, size: [2.1, 6.1, 1.6], yaw: 1.4, lean: [0.03, -0.05], seed: 53, detail: 60 },
  { x: 11.5, z: 55, size: [2, 3, 1.6], yaw: 2.2, lean: [0.1, 0.1], seed: 54, detail: 60 },
  { x: -11.5, z: 54, size: [2.2, 5.2, 1.6], yaw: 2.9, lean: [-0.08, 0], seed: 55, detail: 60 },
  { x: -19, z: 12, size: [2.2, 5.8, 1.8], yaw: 1.9, lean: [0.12, -0.06], seed: 44, detail: 90 },
  { x: 14, z: 17, size: [2.4, 6.6, 1.7], yaw: 0.3, lean: [-0.07, 0.1], seed: 47, detail: 90 }
];

/** Where heath has taken over from the grass: [x, z, reach, tufts]. */
const HEATH = [[-2.7, -6.1, 0.9, 90], [-3.9, -7.6, 1.2, 100], [6.4, -8.2, 1, 80], [-1.5, 5.4, 1.3, 90], [5.6, 3.4, 1.4, 100], [-7.5, 1.5, 1.8, 110], [9.5, -3, 1.6, 90], [-5.5, 11, 2.2, 110], [4, 13.5, 2.4, 110], [-13, -6, 2.4, 100], [14.5, -14, 2.6, 100]] as const;
const heathy = (x: number, z: number): number => {
  let most = 0;
  for (const [cx, cz, reach] of HEATH) most = Math.max(most, step(1.35, 0.6, Math.hypot(x - cx, (z - cz) / 0.7) / reach + fractal(x * 1.3, 4, z * 1.3, 503, 2) * 0.5));
  return most;
};

/** The beaten way from the viewer to the fire. */
const pathAt = (z: number): number => -0.35 + 0.95 * step(-3, -11.5, z) + 0.8 * Math.sin(z * 0.33) * step(-12, -7, z) + 1.4 * Math.sin((z - 1) * 0.12) * step(1, 9, z);

function lie(x: number, z: number): number {
  const rolling = fractal(x * 0.045, 1, z * 0.045, 71, 3) * 2.6 * step(6, 40, Math.hypot(x, z + 8)) + fractal(x * 0.3, 3, z * 0.3, 73, 3) * 0.22;
  let heaped = 0;
  for (const { x: sx, z: sz, size } of STONES) heaped = Math.max(heaped, 0.34 * step(1.9, 0.7, Math.hypot(x - sx, z - sz) / Math.max(size[0], size[2]) + fractal(x, 2, z, 75, 2) * 0.3));
  const pool = poolAt(x, z);
  // The ground sags towards it over a couple of paces; here and there turf has slipped in as a clod.
  const dip = 0.3 * step(TAR[2] + 1.5, TAR[2] - 0.1, pool) + 0.08 * step(TAR[2] + 0.35, TAR[2] - 0.1, pool) - 0.07 * Math.max(fractal(x * 2.4, 6, z * 2.4, 80, 3), 0) * step(TAR[2] + 1.2, TAR[2] + 0.5, pool);
  const camp = step(5.4, 3, Math.hypot(x - 1.6, z + 13.4));
  // Tar finds its own level.
  const flat = step(TAR[2] + 0.3, TAR[2] + 0.02, pool);
  if (flat === 1) return TAR_LEVEL;
  const land = rolling * (1 - camp * 0.7) + heaped * (1 - camp * 0.4) - dip - 0.05 * step(0.6, 0.2, Math.abs(x - pathAt(z))) * step(-13, -11, z);
  // Far out it dips under the first of the hills, before the ground itself ends.
  const under = 5 * step(94, 116, Math.hypot(x, z));
  return land + (TAR_LEVEL - land) * flat - under;
}

/** Evening on the dry plains: a camp of hides under a leaning stone older than any road. */
export async function steppe(stage: SceneStage): Promise<void> {
  const [turf, earth, boards, monolith, tar, hide, cloth] = [
    await stage.bake('steppe-turf', 1024), await stage.bake('steppe-earth', 1024), await stage.bake('steppe-boards', 1024), await stage.bake('steppe-monolith', 2048), await stage.bake('steppe-tar', 1024), await stage.bake('steppe-hide', 1024), await stage.bake('steppe-cloth', 1024)
  ];
  stage.view({ position: [0, lie(0, 0) + 1.7, 0.2], yaw: 2, pitch: 5.2, fov: 56, orbit: { ahead: 4.6, far: 1.3 } });
  const random = new Random(83);
  const glows: Glow[] = [];

  const tall = new Sculpture();
  for (const { x, z, size, yaw, lean, seed, detail } of STONES) {
    const matrix = new Matrix4().makeRotationZ(-lean[0]).multiply(new Matrix4().makeRotationX(lean[1])).multiply(new Matrix4().makeRotationY(yaw)).multiply(new Matrix4().makeScale(...size)).setPosition(x, lie(x, z) + size[1] * 0.62, z);
    addBoulder(tall, matrix, detail, slabForm(seed, size), seed);
  }
  const raw = wrapped(monolith, 1.3, 0.8);
  // The baked stone is spattered with rust red. Nearly all of that is taken back to bare stone, and crusts are laid on again where they would grow.
  const rusty = smoothstep(float(0.03), float(0.12), raw.colour.r.sub(raw.colour.g.mul(1.32)));
  const bare = mix(raw.colour, vec3(0.42, 0.37, 0.31).mul(raw.colour.b.mul(1.6).add(0.62)), rusty);
  // They keep to the weather side and to the shelter of ledges, in colonies.
  const side = worldNormal.x.mul(-0.35).add(worldNormal.z.mul(0.28)).add(worldNormal.y.mul(0.3));
  const colony = (perMetre: number, seed: number, least: number): Float => {
    const lace = drift(perMetre * 5, seed + 3).mul(0.2).add(drift(perMetre * 13, seed + 7).mul(0.13));
    return smoothstep(float(least), float(least + 0.07), cloud(perMetre, seed).add(side.mul(0.5)).add(lace)) as unknown as Float;
  };
  const grain = drift(38, 5).mul(0.3).add(1);
  let crusted = mix(bare, vec3(0.3, 0.3, 0.26).mul(grain), colony(0.9, 61, 0.24).mul(0.75));
  crusted = mix(crusted, vec3(0.42, 0.27, 0.07).mul(grain), colony(1.15, 71, 0.36).mul(0.85));
  crusted = mix(crusted, vec3(0.5, 0.17, 0.03).mul(grain), colony(1.7, 81, 0.52).mul(0.85));
  crusted = mix(crusted, raw.colour, rusty.mul(colony(0.8, 91, 0.55)));
  let pale: Layer = { ...raw, colour: crusted as unknown as Vec3 };
  pale = tinted(pale, cloud(0.35, 3).mul(0.32).add(0.95) as unknown as Float);
  // No two came from the same bed: some are grey and dark, some nearly white, one reddish.
  pale = tinted(pale, mix(mix(vec3(0.6, 0.62, 0.66), vec3(1.12, 1.08, 1), smoothstep(float(0.15), float(0.75), piece.x)), vec3(1.02, 0.78, 0.64), smoothstep(float(0.72), float(0.8), piece.y)) as unknown as Vec3);
  const banded = drift(1, 21, worldPosition.mul(vec3(0.35, 1.7, 0.35)).add(cloud(0.5, 25).mul(0.6)) as unknown as Vec3);
  pale = tinted(pale, mix(vec3(0.74, 0.7, 0.68), vec3(1.05, 1.02, 0.97), smoothstep(float(-0.4), float(0.35), banded)) as unknown as Vec3);
  stage.add(tall.geometry(), await stage.coat(pale, [{ layer: 'streaks', amount: 0.12, stain: '#4a3a2a' }, { layer: 'dirt', amount: smoothstep(float(1.4), float(0), worldPosition.y.sub(lie(-4.3, -14))).mul(0.6) as never }]));

  // The camp. Poles first, then what is stretched over them.
  const yard = new Yard();
  const [hides, awning] = [new Sculpture(), new Sculpture()];
  const foot = (x: number, z: number): number => lie(x, z);
  /** A skin of hides drawn over a ring of poles: `open` is the way its door looks. */
  const tent = (x: number, z: number, reach: number, high: number, open: number, seed: number): void => {
    const [columns, rows] = [120, 44];
    const poles = 11;
    const [first, start] = [hides.vertexCount, hides.indexCount];
    const [up, across, point] = [new Vector3(), new Vector3(), new Vector3()];
    for (let row = 0; row <= rows; row += 1) {
      const t = row / rows;
      for (let column = 0; column <= columns; column += 1) {
        const s = column / columns;
        // The two edges of the skin part at the door, folded back below and pinned above.
        const gap = 0.46 * Math.max(1 - t / 0.62, 0) ** 0.6;
        const angle = open + gap + (Math.PI * 2 + 0.12 * step(0.6, 0.7, t) - gap * 2) * s;
        const sag = 0.085 * (0.5 - 0.5 * Math.cos(s * poles * Math.PI * 2)) * Math.sin(Math.min(t * 1.1, 1) * Math.PI) ** 0.7;
        const out = reach * (1 - t * 0.93) * (1 - sag) + 0.03 * fractal(s * 9, t * 5, seed, seed, 3) + (row === 0 ? 0.05 : 0);
        const [px, pz] = [x + Math.sin(angle) * out, z + Math.cos(angle) * out];
        point.set(px, foot(x, z) - 0.06 + high * t + (t < 0.05 ? foot(px, pz) - foot(x, z) : 0) + 0.02 * Math.sin(s * 40 + seed) * (1 - t), pz);
        up.set(-Math.sin(angle) * reach, high, -Math.cos(angle) * reach).normalize();
        across.set(Math.cos(angle), 0, -Math.sin(angle));
        // Pieced from many hides, each with its own shade and lie.
        const patch = Math.floor(s * 7 + (Math.floor(t * 3.2) % 2) * 0.5) * 3 + Math.floor(t * 3.2);
        hides.vertex(point, [s * Math.PI * 2 * reach + patch * 0.31, t * Math.hypot(reach, high)], across, up, [(patch * 0.618 + seed * 0.1) % 1, (patch * 0.37) % 1, 0.1, 0], [s, t, reach, high]);
        if (row === rows || column === columns) continue;
        const a = first + row * (columns + 1) + column;
        hides.quad(a, a + 1, a + columns + 2, a + columns + 1);
      }
    }
    hides.smooth(first, start);
    for (let pole = 0; pole < poles; pole += 1) {
      const angle = open + pole / poles * Math.PI * 2 + 0.28;
      const [px, pz] = [x + Math.sin(angle) * reach * 0.96, z + Math.cos(angle) * reach * 0.96];
      const beyond = random.between(1.08, 1.2);
      const top = new Vector3(x - Math.sin(angle) * reach * (beyond - 1), foot(x, z) + high * beyond, z - Math.cos(angle) * reach * (beyond - 1));
      addTube(yard.wood, [new Vector3(px, foot(px, pz) - 0.1, pz), new Vector3(px, foot(px, pz), pz).lerp(top, 0.5), top], () => 0.036, { around: 8, lumps: 0.01, lumpMetres: 0.2 }, seed * 9 + pole);
    }
    addTube(yard.straw, Array.from({ length: 80 }, (_, index) => new Vector3(x + Math.sin(index * 0.24) * reach * 0.13, foot(x, z) + high * 0.94 + index * 0.0016, z + Math.cos(index * 0.24) * reach * 0.13)), () => 0.016, { around: 6 }, seed + 60);
  };
  tent(3.7, -15.2, 1.95, 3.3, -0.75, 11);
  tent(-0.4, -17.6, 1.55, 2.7, 0.1, 17);

  // Woven cloth stretched from the great stone to two poles makes a roof by the fire.
  const corners = [[-2.35, 2.3, -14.5], [-0.35, 2.45, -14.9], [-0.55, 1.95, -12.55], [-2.55, 1.85, -12.3]].map(([x, y, z]) => new Vector3(x, y! + lie(-1.5, -13.5), z)) as [Vector3, Vector3, Vector3, Vector3];
  const [first, start] = [awning.vertexCount, awning.indexCount];
  const [along, across] = [corners[1].clone().sub(corners[0]).normalize(), corners[3].clone().sub(corners[0]).normalize()];
  for (let row = 0; row <= 40; row += 1) {
    for (let column = 0; column <= 44; column += 1) {
      const [s, t] = [column / 44, row / 40];
      const point = corners[0].clone().lerp(corners[1], s).lerp(corners[3].clone().lerp(corners[2], s), t);
      point.y -= 0.42 * Math.sin(s * Math.PI) ** 0.8 * Math.sin(t * Math.PI) ** 0.8 + 0.035 * Math.sin(s * 14 + t * 5) + 0.05 * fractal(s * 3, t * 3, 0, 91, 3);
      point.x += 0.13 * (s < 0.5 ? 1 : -1) * Math.sin(t * Math.PI) * Math.abs(s - 0.5) * 2;
      awning.vertex(point, [s * 2.5, t * 2.3], along, across, [0.5, 0.5, Math.min(s, 1 - s, t, 1 - t), 0], [s, t, 1, 1]);
      if (row === 40 || column === 44) continue;
      const a = first + row * 45 + column;
      awning.quad(a, a + 45, a + 46, a + 1);
    }
  }
  awning.smooth(first, start);
  for (const [index, corner] of corners.entries()) {
    const lean = index === 3 || index === 0 ? -0.12 : 0.1;
    addTube(yard.wood, [new Vector3(corner.x + lean, lie(corner.x, corner.z) - 0.2, corner.z), corner.clone().lerp(new Vector3(corner.x + lean, 0, corner.z), 0.4), corner.clone().add(new Vector3(0, 0.2, 0))], () => 0.045, { around: 10, lumps: 0.012, lumpMetres: 0.2 }, 120 + index);
    // Its corner is bound to the pole with several turns of cord.
    addTube(yard.straw, Array.from({ length: 50 }, (_, turn) => corner.clone().add(new Vector3(Math.cos(turn * 0.75) * 0.056, -0.05 + turn * 0.0022, Math.sin(turn * 0.75) * 0.056))), () => 0.012, { around: 5 }, 140 + index);
    const peg = new Vector3(corner.x + (index === 3 || index === 0 ? -0.7 : 1), 0, corner.z + (index < 2 ? -0.7 : 0.9));
    addTube(yard.straw, [corner.clone().add(new Vector3(0, 0.1, 0)), corner.clone().lerp(peg.setY(lie(peg.x, peg.z)), 0.5), peg], () => 0.01, { around: 5 }, 130 + index);
  }

  // About the fire: stones, a spit, seats, and the day's things put down where they were last used.
  const [fx, fz] = FIREPLACE;
  const stones = new Sculpture();
  for (let index = 0; index < 11; index += 1) {
    const angle = index / 11 * Math.PI * 2 + random.around(0.12);
    addStone(stones, [fx + Math.cos(angle) * 0.5, lie(fx, fz) + 0.05, fz + Math.sin(angle) * 0.5], random.between(0.09, 0.17), 20, 200 + index);
  }
  for (const [x, z, size] of [[-2.1, -4.6, 0.32], [-2.6, -4.9, 0.18], [5.8, -4.5, 0.42], [6.3, -5.2, 0.24], [2, -7.1, 0.2], [-6.2, -11.6, 0.55], [-2.4, -13.2, 0.4], [-5.5, -12.7, 0.3], [6.8, -11, 0.5], [-4.2, 3.8, 0.7], [5.2, 6, 0.9]] as const) addStone(stones, [x, lie(x, z) + size * 0.2, z], size, 40, Math.round(x * 70) + 260, 0.7);
  // A cairn marks where the way forks, a rag of the camp's cloth tied to its staff.
  const [mx, mz] = [-1.95, 6.4];
  for (let index = 0; index < 9; index += 1) addStone(stones, [mx + random.around(0.1) + (index < 4 ? Math.cos(index * 1.6) * 0.26 : 0), lie(mx, mz) + (index < 4 ? 0.12 : 0.34 + (index - 4) * 0.17), mz + (index < 4 ? Math.sin(index * 1.6) * 0.26 : 0)], index < 4 ? 0.28 : 0.27 - (index - 4) * 0.035, 30, 280 + index, 0.5);
  addTube(yard.wood, [new Vector3(mx + 0.2, lie(mx, mz) - 0.2, mz), new Vector3(mx + 0.13, lie(mx, mz) + 1, mz), new Vector3(mx + 0.2, lie(mx, mz) + 2.1, mz + 0.05)], () => 0.028, { around: 8, sawn: true }, 296);
  stage.add(stones.geometry(), await stage.coat(tinted({ ...wrapped(monolith, 1.3, 1.2), colour: vec3(0.34, 0.3, 0.26).mul(cloud(2.2, 5).mul(0.5).add(1)) as unknown as Vec3 }, piece.x.mul(0.4).add(0.7) as unknown as Float), [{ layer: 'dirt', amount: 0.45 }]));
  for (let index = 0; index < 6; index += 1) {
    const angle = index * 1.05 + 0.3;
    addTube(yard.wood, [new Vector3(fx + Math.cos(angle) * 0.36, lie(fx, fz) + 0.05, fz + Math.sin(angle) * 0.36), new Vector3(fx - Math.cos(angle) * 0.03, lie(fx, fz) + 0.24, fz - Math.sin(angle) * 0.03)], () => 0.04, { around: 8, sawn: true }, 300 + index);
  }
  for (const [dx, high, seed] of [[0, 0.78, 3], [0.14, 0.5, 6], [-0.13, 0.56, 9]] as const) flame(stage, [fx + dx, lie(fx, fz) + 0.08, fz + dx * 0.4], high, FIRE, seed);
  glows.push({ at: [fx, lie(fx, fz) + 0.5, fz], colour: '#ff8c3a', strength: 0.05, core: 0.3, reach: 1.8 });
  stage.lamp('#ff8f42', 20, [fx, lie(fx, fz) + 0.75, fz + 0.1], true);
  for (const side of [-1, 1]) addTube(yard.wood, curve([[fx + side * 0.72, lie(fx, fz) - 0.1, fz], [fx + side * 0.68, lie(fx, fz) + 0.7, fz], [fx + side * 0.76, lie(fx, fz) + 1.12, fz]], 5), () => 0.03, { around: 8 }, 320 + side);
  addTube(yard.wood, [new Vector3(fx - 0.95, lie(fx, fz) + 1.03, fz), new Vector3(fx, lie(fx, fz) + 1, fz), new Vector3(fx + 0.95, lie(fx, fz) + 1.04, fz)], () => 0.024, { around: 8 }, 325);
  for (const [x, z, way, long] of [[-0.75, -11.9, 1.2, 1.3], [1.75, -11.4, 2.3, 1.1]] as const) {
    const [dx, dz] = [Math.cos(way) * long / 2, Math.sin(way) * long / 2];
    addTube(yard.wood, [new Vector3(x - dx, lie(x, z) + 0.17, z - dz), new Vector3(x, lie(x, z) + 0.17, z), new Vector3(x + dx, lie(x, z) + 0.18, z + dz)], () => 0.19, { around: 26, sawn: true, lumps: 0.03, lumpMetres: 0.3, flutes: 0.04, fluteCount: 7 }, 330 + Math.round(x * 10));
  }
  barrel(yard, [2.2, lie(2.2, -13.3), -13.3], 0.75, 340);
  barrel(yard, [2.75, lie(2.75, -13.1), -13.1], 0.62, 343);
  woodpile(yard, turned(-1.75, lie(-1.75, -13.9), -13.9, 0.2), 1.2, 0.6, 0.45, 350);
  shield(yard.wood, yard.iron, turned(2.05, lie(2, -12.8) + 0.44, -12.86, -0.35).multiply(new Matrix4().makeRotationX(-0.3)), 0.44, 360);
  for (const [dx, tilt] of [[0, 0.13], [0.14, 0.07], [0.3, 0.18]] as const) {
    const base = new Vector3(4.6 + dx, lie(4.6, -12.7), -12.7);
    addTube(yard.wood, [base, base.clone().add(new Vector3(tilt * 0.5, 1.2, -0.25)), base.clone().add(new Vector3(tilt, 2.3, -0.5))], () => 0.018, { around: 7 }, 370);
    timberBetween(yard.iron, [base.x + tilt, base.y + 2.3, base.z - 0.5], [base.x + tilt * 1.14, base.y + 2.66, base.z - 0.58], 0.014, 0.06, 371, { ...BEAM, spacing: 0.05, bevel: 0.006 });
  }

  // Sharpened stakes, driven leaning outwards, close the camp on the open side.
  for (let index = 0; index < 25; index += 1) {
    const angle = -0.5 + index * 0.093 + random.around(0.02);
    const [x, z] = [1.5 + Math.sin(angle) * 6.6, -14 + -Math.cos(angle) * 5.6 + 0.5];
    if (index === 8 || index === 17) continue;
    const high = random.between(1.45, 2.05);
    const out = new Vector3(Math.sin(angle), 0, -Math.cos(angle)).multiplyScalar(0.55);
    const base = new Vector3(x, lie(x, z) - 0.25, z);
    addTube(yard.wood, [0, 0.45, 0.82, 0.83, 1].map((t) => base.clone().addScaledVector(out, t).add(new Vector3(0, high * t, 0))), (t) => t > 0.82 ? 0.085 * Math.max((1 - t) / 0.18, 0.04) : 0.085, { around: 12, lumps: 0.014, lumpMetres: 0.2 }, 400 + index);
  }
  for (const [from, to] of [[-0.4, 0.2], [0.32, 1.0], [1.12, 1.72]] as const) addTube(yard.wood, Array.from({ length: 9 }, (_, index) => { const angle = from + (to - from) * index / 8; const [x, z] = [1.5 + Math.sin(angle) * 6.88, -13.5 - Math.cos(angle) * 5.88]; return new Vector3(x, lie(x, z) + 0.78, z); }), () => 0.05, { around: 9 }, 440);

  const dry = await stage.coat(tinted(tinted(carved(boards, 1.3, 0.7), piece.x.mul(0.6).add(0.62) as unknown as Float), vec3(0.86, 0.82, 0.8) as unknown as Vec3), [{ layer: 'dirt', amount: 0.35 }]);
  stage.add(yard.wood.geometry(), dry);
  stage.add(yard.straw.geometry(), (material) => { material.colorNode = mix(vec3(0.2, 0.14, 0.07), vec3(0.42, 0.32, 0.18), cloud(9, 3).add(0.5).clamp(0, 1)); material.roughness = 0.9; });
  stage.add(yard.iron.geometry(), (material) => { material.colorNode = mix(vec3(0.09, 0.08, 0.08), vec3(0.2, 0.11, 0.06), smoothstep(float(-0.2), float(0.5), cloud(13, 5))); material.roughness = 0.5; material.metalness = 0.7; });
  const pelt = tinted(tinted(carved(hide, 1.3, 0.8), piece.x.mul(0.75).add(0.5) as unknown as Float), mix(vec3(0.75, 0.8, 0.85), vec3(1.25, 1.2, 1.15), smoothstep(float(0.3), float(0.7), piece.y)) as unknown as Vec3);
  const cured = await stage.coat(pelt, [{ layer: 'dirt', amount: 0.3 }, { layer: 'soot', amount: smoothstep(float(0.72), float(1), max(piece.w, 0).add(0)).mul(0.2) as never }]);
  stage.add(hides.geometry(), (material) => { cured(material); material.side = DoubleSide; });
  stage.add(awning.geometry(), (material) => {
    const weave = carved(cloth, 1.2, 0.85);
    material.colorNode = weave.colour.mul(cloud(1.3, 3).mul(0.25).add(0.95));
    // Low sun comes through the wool.
    material.emissiveNode = weave.colour.mul(vec3(0.5, 0.3, 0.16));
    material.roughness = 0.95;
    material.side = DoubleSide;
  });

  // The plain: thatch of old grass, cracked earth where feet and drought have won, tar where it seeps.
  let plain = tinted(ground(turf, 1.4), cloud(0.12, 5).mul(0.35).add(1) as unknown as Float);
  const cracked = tinted(ground(earth, 1.5, 0.9), vec3(0.78, 0.72, 0.7) as unknown as Vec3);
  plain = mixLayers(plain, cracked, smoothstep(float(0.35), float(0.62), max(paint.x, paint.z).add(cloud(1.9, 7).mul(0.22))) as unknown as Float);
  // The earth is soaked black some way out, thinning into stains.
  plain = mixLayers(plain, { ...tinted(cracked, 0.16), roughness: mix(cracked.roughness, float(0.35), 0.7) as unknown as Float }, smoothstep(float(0.4), float(0.8), paint.w.add(cloud(1.5, 17).mul(0.55)).add(drift(7, 19).mul(0.2))) as unknown as Float);
  // Far out the blades stand too thinly to hide the earth, which would show between them along the skyline as a row of dark dashes: there it takes the grass's own colour.
  const afar = smoothstep(float(24), float(46), worldPosition.xz.length()).mul(0.9);
  plain = mixLayers(plain, { ...calmed(plain, float(0.4) as unknown as Float), colour: mix(vec3(0.5, 0.34, 0.115), vec3(0.66, 0.47, 0.17), cloud(0.12, 5).add(0.5).clamp(0, 1)) as unknown as Vec3 }, afar as unknown as Float);
  // Thick and glossy, wrinkled only where a skin has begun to set by the edge.
  const skin = smoothstep(float(0.98), float(0.6), paint.y);
  // Rings creep out from every bubble that has burst, and an oily film lies on the tar in drawn-out bands.
  let rings = float(0) as unknown as Float;
  for (const [bx, bz, size] of BUBBLES) {
    const off = worldPosition.xz.sub(vec2(TAR[0] + bx, TAR[1] + bz)).length().toVar();
    rings = rings.add(sin(off.sub(size).mul(62)).mul(smoothstep(float(size + 0.24), float(size), off)).mul(smoothstep(float(size * 0.9), float(size), off)).mul(0.0022)) as unknown as Float;
  }
  const film = drift(1.3, 23, vec3(worldPosition.x.add(cloud(0.8, 27).mul(0.7)), 0, worldPosition.z.mul(2.3).add(cloud(0.9, 29).mul(0.8))) as unknown as Vec3).add(rings.mul(40)).toVar();
  const sheen = vec3(sin(film.mul(17)), sin(film.mul(17).add(2.1)), sin(film.mul(17).add(4.2))).mul(0.5).add(0.5).mul(smoothstep(float(0.02), float(0.4), cloud(0.8, 31).add(0.12))).mul(vec3(0.02, 0.015, 0.024));
  const pitch = { ...raise(calmed(ground(tar, 1, 1.1), skin.mul(0.45).add(0.05) as unknown as Float), rings.add(cloud(1.1, 33).mul(0.004)) as unknown as Float), colour: vec3(0.006, 0.0055, 0.006).add(sheen) as unknown as Vec3, roughness: mix(float(0.09), float(0.26), skin) as unknown as Float, occlusion: mix(float(0.62), float(0.3), smoothstep(float(0.2), float(-0.5), cloud(0.7, 37).add(worldPosition.z.sub(TAR[1]).mul(0.3)))) as unknown as Float };
  plain = mixLayers(plain, pitch, smoothstep(float(0.46), float(0.52), paint.y.add(cloud(3.2, 9).mul(0.05))) as unknown as Float);
  const masks = (x: number, z: number): readonly [number, number, number, number] => {
    const pool = poolAt(x, z);
    const camp = step(3.4, 1.6, Math.hypot((x - 1.1) * 0.8, z + 12.9));
    return [Math.max(step(0.75, 0.3, Math.abs(x - pathAt(z) + fractal(x, 3, z, 79, 2) * 0.4)) * step(-14, -12, z), camp), step(TAR[2] + 0.3, TAR[2] - 0.3, pool), step(TAR[2] + 0.75, TAR[2] + 0.1, pool), step(TAR[2] + 1.1, TAR[2] + 0.15, pool)];
  };
  const dusted = await stage.coat(plain, [{ layer: 'dirt', amount: smoothstep(float(0.4), float(0.1), paint.y).mul(0.25) as never }]);
  for (const part of groundAndPatch({ x: [-120, 120], z: [-140, 2.2] }, [460, 380], 2.4, { x: [-6, 8.5], z: [-17, 2] }, [560, 660], lie, masks)) stage.add(part, dusted);
  stage.add(terrain({ x: [-120, 120], z: [130, 2] }, 360, 260, lie, 2.4, masks, 1.8), dusted);

  // Roots hang out of the bank and trail into the tar, and a dead branch has half gone under.
  const snags = new Sculpture();
  for (let index = 0; index < 30; index += 1) {
    const angle = Math.PI * (1.02 + 0.96 * random.next()) + (index % 7 === 0 ? Math.PI : 0);
    let out = 1;
    while (poolAt(TAR[0] + Math.cos(angle) * out, TAR[1] + Math.sin(angle) * out) < TAR[2] + 0.34 && out < 5) out += 0.04;
    const spot = (share: number, aside: number): Triple => {
      const [x, z] = [TAR[0] + Math.cos(angle + aside) * share, TAR[1] + Math.sin(angle + aside) * share];
      return [x, lie(x, z), z];
    };
    const [top, brow, end] = [spot(out + 0.12, 0), spot(out - 0.12, random.around(0.03)), spot(out - random.between(0.35, 0.75), random.around(0.12))];
    addTube(snags, curve([[top[0], top[1] - 0.03, top[2]], [brow[0], brow[1] + random.between(0.03, 0.09), brow[2]], [end[0], TAR_LEVEL - 0.03, end[2]]], 10), (t) => 0.004 + (1 - t) * (index % 5 === 0 ? 0.022 : 0.009), { around: 7, lumps: 0.004, lumpMetres: 0.05 }, 610 + index);
  }
  const [bx, bz] = [TAR[0] + 0.25, TAR[1] - 0.35];
  addTube(snags, curve([[bx + 2.6, lie(bx + 2.6, bz - 1.9) + 0.02, bz - 1.9], [bx + 1.75, lie(bx + 1.75, bz - 1.2) + 0.1, bz - 1.2], [bx + 1.15, TAR_LEVEL + 0.2, bz - 1.02], [bx + 0.62, TAR_LEVEL + 0.17, bz - 0.6], [bx + 0.1, TAR_LEVEL + 0.05, bz - 0.36], [bx - 0.5, TAR_LEVEL - 0.08, bz - 0.12]], 64), (t) => 0.075 - t * 0.045, { around: 18, lumps: 0.026, lumpMetres: 0.3, flutes: 0.22, fluteCount: 4, twist: 1.6 }, 651);
  addTube(snags, curve([[bx + 0.62, TAR_LEVEL + 0.17, bz - 0.6], [bx + 0.42, TAR_LEVEL + 0.33, bz - 0.74], [bx + 0.36, TAR_LEVEL + 0.44, bz - 0.7], [bx + 0.16, TAR_LEVEL + 0.56, bz - 0.86]], 22), (t) => 0.03 - t * 0.024, { around: 9, lumps: 0.012, lumpMetres: 0.12, flutes: 0.2 }, 652);
  addTube(snags, curve([[bx + 0.38, TAR_LEVEL + 0.41, bz - 0.71], [bx + 0.45, TAR_LEVEL + 0.52, bz - 0.62], [bx + 0.4, TAR_LEVEL + 0.66, bz - 0.6]], 12), (t) => 0.013 - t * 0.01, { around: 6, lumps: 0.005, lumpMetres: 0.08 }, 654);
  addTube(snags, curve([[bx + 0.1, TAR_LEVEL + 0.08, bz - 0.32], [bx - 0.12, TAR_LEVEL + 0.2, bz - 0.5], [bx - 0.42, TAR_LEVEL + 0.27, bz - 0.48]], 10), (t) => 0.022 - t * 0.016, { around: 7, lumps: 0.006, lumpMetres: 0.07 }, 653);
  // Tar has climbed the wood as far as it once stood.
  stage.add(snags.geometry(), (material) => {
    const tarred = smoothstep(float(TAR_LEVEL + 0.13), float(TAR_LEVEL + 0.03), worldPosition.y.add(drift(9, 41).mul(0.05)));
    // Weathered wood, checked along its length.
    const streaks = drift(1, 43, vec3(local.x.mul(5), local.y.mul(5.5), 0) as unknown as Vec3).add(drift(1, 45, vec3(local.x.mul(14), local.y.mul(13), 3) as unknown as Vec3).mul(0.7));
    material.colorNode = mix(mix(vec3(0.035, 0.024, 0.016), vec3(0.23, 0.17, 0.115), smoothstep(float(-0.35), float(0.45), streaks)), vec3(0.007, 0.006, 0.006), tarred);
    material.roughnessNode = mix(float(0.9), float(0.18), tarred);
  });

  // Slow bubbles stand in the tar; some have only just begun to rise.
  const bubbles = new Sculpture();
  for (const [index, [dx, dz, size]] of BUBBLES.entries()) addBoulder(bubbles, new Matrix4().makeScale(size * 1.25, size * 0.62, size * 1.25).setPosition(TAR[0] + dx, TAR_LEVEL - size * 0.1, TAR[1] + dz), 26, () => 1, 560 + index);
  // A bubble is a film: dark where it is looked at squarely, with colours crowding towards its edge.
  stage.add(bubbles.geometry(), (material) => {
    const edge = dot(normalize(cameraPosition.sub(worldPosition)), worldNormal).clamp(0, 1).oneMinus().toVar();
    const thick = edge.mul(9).add(cloud(5, 7).mul(3)).add(worldPosition.y.mul(22));
    material.colorNode = mix(vec3(0.008, 0.007, 0.007), vec3(sin(thick), sin(thick.add(2.1)), sin(thick.add(4.2))).mul(0.5).add(0.5).mul(vec3(0.5, 0.36, 0.3)).add(0.1), edge.pow(1.2));
    material.metalness = 0.45;
    material.roughness = 0.08;
  });

  // Wind has combed the grass one way; long gusts lie across it as paler bands.
  const [fore, round]: [Blade[], Blade[]] = [[], []];
  const sow = (x: number, z: number, into: Blade[], width: number, high: number): void => {
    const [open, tarred, bare] = masks(x, z);
    if (random.next() < Math.max(open, bare * 0.5) * 1.4 || tarred > 0.22) return;
    const brink = masks(x, z)[3];
    if (STONES.some((stone) => Math.hypot(x - stone.x, z - stone.z) < Math.max(stone.size[0], stone.size[2]) * 0.62) || Math.hypot(x - 3.7, z + 15.2) < 2.1 || Math.hypot(x + 0.4, z + 17.6) < 1.7) return;
    const clump = fractal(x * 0.9, 1, z * 0.9, 101, 3);
    const gust = fractal(x * 0.09 + z * 0.04, 3, z * 0.13, 103, 3);
    if (random.next() > 0.78 + clump * 1.3) return;
    const height = high * random.between(0.65, 1.15) * (1 + clump * 1.1 + gust * 0.5) * (1 - 0.72 * open) * (1 - 0.25 * bare) * (1 - 0.62 * heathy(x, z)) * (1 - brink * Math.min(Math.max(0.35 + fractal(x * 1.9, 9, z * 1.9, 87, 3) * 1.6 + step(-0.6, 1, z - TAR[1]) * 0.35, 0), 0.85));
    // By the pool it leans out over the edge and trails.
    const inwards = Math.atan2(TAR[1] - z, TAR[0] - x);
    into.push({ root: [x, lie(x, z) - 0.02, z], height, heading: brink > 0.35 && random.next() < 0.8 ? inwards + random.around(0.6) : 2.75 + gust * 1.6 + random.around(0.42), lean: Math.min(Math.max(0.5 + gust * 0.75 + random.around(0.2) + brink * 0.4, 0.1), 1.15), width: width * random.between(0.7, 1.35), tone: Math.min(Math.max(0.4 + gust * 0.9 + random.around(0.32), 0), 1) });
  };
  for (const [count, from, to, width, high] of [[96000, 1, 9, 0.0082, 0.5], [130000, 7, 34, 0.014, 0.58], [80000, 30, 95, 0.045, 0.72]] as const) {
    for (let index = 0; index < count; index += 1) {
      const z = 0.2 - from - (to - from) * random.next() ** 1.25;
      sow(random.around(1) * (-z * 1.05 + 1.7), z, fore, width, high);
    }
  }
  for (const [count, from, to, width, high] of [[120000, 0.8, 10, 0.009, 0.5], [110000, 8, 40, 0.024, 0.6], [50000, 34, 95, 0.06, 0.75]] as const) {
    for (const [x, z] of strewn(random, count, [0, 0.2], from, to, 1.1)) if (z > -0.8 || Math.abs(x) > -z * 1.05 + 1.7) sow(x, z, round, width, high);
  }
  const straw = { root: [0.12, 0.075, 0.025], middle: [0.4, 0.27, 0.08], tip: [0.56, 0.41, 0.16], dry: [0.5, 0.31, 0.11], dryness: 0.3, glow: 0.03, through: [0.58, 0.36, 0.1], hairline: 0.0005 } as const;
  plantGrass(stage, fore, straw);
  plantGrass(stage, round, straw, false, [0, 0.2]);

  // Red heath grows in patches through the grass, with grey thorn bushes here and there in the open.
  const thorn: Hung[] = [];
  const heath: Array<[number, number, number]> = [];
  const free = (x: number, z: number): boolean => {
    const [open, tarred, border] = masks(x, z);
    return Math.max(open, tarred, border) < 0.15 && Math.hypot(x - 1.6, z + 13.6) > 6 && !STONES.some((stone) => Math.hypot(x - stone.x, z - stone.z) < Math.max(stone.size[0], stone.size[2]) * 0.9);
  };
  for (const [cx, cz, reach, count] of HEATH) {
    for (let index = 0; index < count; index += 1) {
      const [angle, away] = [random.between(0, 6.28), reach * 1.5 * random.next() ** 0.75];
      const [x, z] = [cx + Math.cos(angle) * away, cz + Math.sin(angle) * away * 0.7];
      if (free(x, z) && fractal(x * 1.3, 4, z * 1.3, 503, 2) > -0.12) heath.push([x, z, random.between(0.22, 0.42)]);
    }
  }
  for (const [cx, cz, size] of [[-9.8, -7.4, 1.5], [9.2, 7, 1.3], [-6.4, 6.2, 1.1], [1.6, 9.8, 1.2], [18, -22, 2.2], [-17, -30, 2.4], [-14, 21, 2], [21, 8, 1.8], [-22, 3, 2]] as const) {
    for (let index = 0; index < 90; index += 1) thorn.push({ at: [cx + random.around(size * 0.3), lie(cx, cz) + random.between(0, size * 0.55), cz + random.around(size * 0.3)], heading: random.between(0, 6.28), size: size * random.between(0.45, 0.8), droop: -random.between(0.1, 1.3) });
  }
  // Heather: a woody tuft of upright sprigs, each a spike set with small bells that fade downwards.
  const heather = new Sculpture();
  for (const [index, [x, z, size]] of heath.entries()) {
    const isNear = Math.hypot(x, z) < 11;
    for (let sprig = 0; sprig < (isNear ? 15 : 8); sprig += 1) {
      const [angle, splay] = [random.between(0, 6.28), random.between(0.08, 0.62)];
      const high = size * random.between(0.7, 1.35);
      const [ox, oz] = [x + Math.cos(angle) * size * 0.16, z + Math.sin(angle) * size * 0.16];
      const root = new Vector3(ox, lie(ox, oz) - 0.02, oz);
      const tip = root.clone().add(new Vector3(Math.cos(angle) * splay * high, high, Math.sin(angle) * splay * high));
      const middle = root.clone().lerp(tip, 0.5).add(new Vector3(-Math.cos(angle) * high * 0.06, 0, -Math.sin(angle) * high * 0.06));
      const tone = random.next();
      const stalk = curve([root.toArray(), middle.toArray(), tip.toArray()], isNear ? 6 : 4);
      addTube(heather, stalk, (t) => 0.0026 - t * 0.0014, { around: 3, tone }, 3000 + index * 16 + sprig);
      // Bells hang all round the upper half of it, smaller towards the tip.
      const bells = isNear ? 20 : 9;
      const place = new Vector3();
      for (let bell = 0; bell < bells; bell += 1) {
        const t = 0.36 + 0.64 * (bell + random.next() * 0.6) / bells;
        const [turn, big] = [bell * 2.4 + random.around(0.5), (isNear ? 0.019 : 0.03) * (1.25 - t * 0.75) * random.between(0.75, 1.3)];
        const at = t * (stalk.length - 1);
        const from = Math.min(Math.floor(at), stalk.length - 2);
        place.copy(stalk[from]!).lerp(stalk[from + 1]!, at - from);
        const [out, over] = [new Vector3(Math.cos(turn), 0, Math.sin(turn)), new Vector3(-Math.sin(turn), 0, Math.cos(turn))];
        const first = heather.vertexCount;
        const start = heather.indexCount;
        const tones = [Math.min(Math.max(tone * 0.6 + random.next() * 0.4, 0), 1), 1, 0, 0] as const;
        const corner = (outwards: number, sideways: number, rise: number): void => {
          heather.vertex(place.clone().addScaledVector(out, outwards * big).addScaledVector(over, sideways * big).add(new Vector3(0, rise * big, 0)), [t, turn], out, over, [...tones], [high, turn, 1, 1]);
        };
        corner(0, 0, 0.35); corner(1.15, 0.6, 0.1); corner(1.15, -0.6, 0.1); corner(0.75, 0, -0.75);
        heather.triangle(first, first + 1, first + 2);
        heather.triangle(first + 1, first + 3, first + 2);
        heather.smooth(first, start);
      }
    }
  }
  stage.add(heather.geometry(), (material) => {
    const [own, up] = [piece.x, smoothstep(float(0.1), float(0.12), local.x)];
    const bells = mix(mix(vec3(0.42, 0.075, 0.075), vec3(0.8, 0.33, 0.27), own.mul(own)), vec3(0.3, 0.15, 0.07), smoothstep(float(0.72), float(0.95), own.add(drift(9, 3).mul(0.3))));
    material.colorNode = mix(vec3(0.09, 0.075, 0.03), bells, up).mul(drift(60, 5).mul(0.7).add(1));
    material.emissiveNode = bells.mul(0.16).mul(up);
    material.roughness = 0.95;
    material.side = DoubleSide;
  });
  hangFronds(stage, 'bough', thorn, { dark: [0.045, 0.045, 0.02], light: [0.2, 0.17, 0.07], through: [0.25, 0.2, 0.05], strength: 0.6 }, 511);

  plume(stage, [fx, lie(fx, fz) + 0.7, fz - 0.2], 6.5, -3.2, [0.62, 0.52, 0.46], 0.26, 5);
  stage.sky('#5d86b8', '#f3c98e', '#7a5a34', 0.72, { colour: '#ffd899', direction: SUN, strength: 0.95, tightness: 13, veils: true }, { colour: '#ffe2b8', shade: '#a98f94', amount: 0.75, seed: 23 });
  // The plain breaks up towards its edge: a scrubby swell, then wooded hills, then pale mountains.
  raiseHills(stage, { near: 92, far: 125, foot: -1.4, rise: 6.5, hills: 0.07, from: 62, to: -62, low: '#96702f', high: '#c2954a', trees: 150, treeMetres: 2.1, leaf: '#57491f', treesFrom: 0.1, seed: 57 });
  raiseHills(stage, { near: 135, far: 205, foot: -1, rise: 21, hills: 0.13, from: 62, to: -62, low: '#8b6c3a', high: '#ac8a52', trees: 210, treeMetres: 6.5, leaf: '#4a4427', treesFrom: 0.05, seed: 61 });
  // A drift of low humped rocks out on the plain, like beasts lying down to rest.
  const herd = new Sculpture();
  for (let index = 0; index < 15; index += 1) {
    const [x, z] = [-13 + index * 1.1 + random.around(3.2) + (index > 10 ? 5 : 0), -70 - index * 0.8 + random.around(5)];
    const bulk = random.between(0.55, 1.5) * (index === 4 || index === 11 ? 1.5 : 1);
    addBoulder(herd, new Matrix4().makeRotationY(random.around(0.9)).multiply(new Matrix4().makeScale(bulk * random.between(1.1, 1.7), bulk * random.between(0.7, 1.05), bulk)).setPosition(x, lie(x, z) + bulk * 0.25, z), 16, ([px, py, pz]) => 1 + fractal(px * 1.3, py * 1.3, pz * 1.3, 700 + index, 3) * 0.5, 720 + index);
  }
  stage.add(herd.geometry(), (material) => {
    const up = worldNormal.y.clamp(0, 1);
    material.colorNode = mix(vec3(0.17, 0.115, 0.08), mix(vec3(0.36, 0.27, 0.18), vec3(0.4, 0.17, 0.07), smoothstep(float(0), float(0.35), cloud(0.9, 5))), up);
    material.roughness = 0.95;
  });
  raiseHills(stage, { near: 215, far: 300, foot: 0, rise: 58, hills: 0.17, from: 62, to: -62, low: '#8d7a6a', high: '#b59a88', trees: 0, treeMetres: 1, leaf: '#444444', seed: 67 });
  stage.sun('#ffb565', 6.4, SUN, [-0.4, 1, -10], 19, 1.8, 0.03);
  stage.fill('#9db8dc', '#8a6430', 0.8);
  stage.haze('#e2bd8a', 0.0052, 0.015, 9, 0.65);
  blow(stage, { count: 80, centre: [0, 2, -7], box: [18, 4, 18], wind: [-0.9, 0.05, 0.25], size: 0.0055, colour: [1.5, 1.1, 0.55], opacity: 0.55, sway: 0.2, seed: 9 });
  const ahead = new Vector3(...SUN).normalize();
  glows.push({ at: [ahead.x * 280, ahead.y * 280, ahead.z * 280], colour: '#ffd592', strength: 6, core: 5, reach: 20 });
  stage.compose({ occlusionSamples: 8, occlusionScale: 0.6, exposure: 0.86, shadows: [0.95, 0.99, 1.07], highlights: [1.04, 1, 0.93], lift: [0.012, 0.012, 0.018], contrast: 1.1, saturation: 1.05, occlusion: 0.82, occlusionMetres: 0.35, bloom: 0.15, bloomThreshold: 1.1 }, {
    glows, mist: { colour: '#f0c996', density: 0.006, height: 1.6, level: -0.6, banks: 0.06 }
  });
}
