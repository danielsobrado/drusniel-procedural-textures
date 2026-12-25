import { Matrix4, Vector3 } from 'three/webgpu';
import { float, max, mix, smoothstep, vec3 } from 'three/tsl';
import type { Float, Vec3 } from '../surface/nodes/types';
import type { Glow } from './atmosphere';
import { addCrag, addSheaf } from './crags';
import { blow } from './dust';
import { COLD_FIRE, flame } from './flame';
import { addTube, addTurned, curve } from './forms';
import { plantGrass, strewn, type Blade } from './grass';
import { calmed, carved, cloud, drift, ground, mixLayers, paint, piece, tinted, worldNormal, worldPosition, wrapped } from './layers';
import { addMasonry } from './masonry';
import { Random, fractal, noise, smoothstep as step } from './noise';
import { Sculpture, addBlock, addStone, groundAndPatch, terrain, type BlockStyle } from './shapes';
import type { SceneStage, Triple } from './stage';

const SUN = [-0.5, 0.17, -0.85] as const;
const CLOUDS = -4.6;
/** The ruined gate at the far end of the ledge. */
const GATE = [2.1, -17.4] as const;
const GATE_YAW = -0.14;
const CUT: BlockStyle = { bevel: 0.018, bevelSteps: 2, spacing: 0.07, lumps: 0.008, lumpMetres: 0.4, chips: 0.05, chipMetres: 0.2 };

const pathAt = (z: number): number => -0.35 + 2.4 * step(-2.5, -15.5, z) + 0.45 * Math.sin(z * 0.38) * step(-16, -11, z) - 0.9 * step(1, 10, z);

/** How far inside the brink a place lies, in metres. */
function inland(x: number, z: number): number {
  const [dx, dz] = [x - 0.8, z + 5.6];
  const angle = Math.atan2(dx, -dz);
  const reach = 12.4 + 3 * Math.cos(angle) ** 2 + 3.4 * fractal(Math.cos(angle) * 1.4, Math.sin(angle) * 1.4, 3, 121, 3);
  return reach - Math.hypot(dx, dz) + fractal(x * 0.6, 3, z * 0.6, 123, 3) * 0.8;
}

function lie(x: number, z: number): number {
  const deep = inland(x, z);
  const top = fractal(x * 0.16, 1, z * 0.16, 125, 3) * 0.75 + fractal(x * 0.7, 2, z * 0.7, 127, 3) * 0.14 + 1.5 * step(3, 12, z) * step(2, 9, Math.abs(x + 1));
  const way = step(1.7, 0.7, Math.abs(x - pathAt(z))) * step(-19.5, -17, z);
  return top * (1 - way * 0.75) - Math.max(-deep + 0.4, 0) * 2.1 - 0.5 * step(1.5, -0.2, deep);
}

/** Isles of black slate in a sea of cloud: an old paved way runs under the ribs of something vast to a gate that opens on nothing. */
export async function mist(stage: SceneStage): Promise<void> {
  const [slab, moss, carvedStone, bone, chitin, turf] = [
    await stage.bake('mist-slab', 2048), await stage.bake('mist-moss', 2048), await stage.bake('mist-carved', 2048), await stage.bake('mist-bone', 2048), await stage.bake('mist-chitin', 1024), await stage.bake('mist-turf', 1024)
  ];
  stage.view({ position: [-0.5, lie(-0.5, 0.6) + 1.65, 0.6], yaw: -5, pitch: 6.2, fov: 60, orbit: { ahead: 4.6, far: 1.2, sink: 1 } });
  const random = new Random(131);
  const glows: Glow[] = [];

  // The cloud sea: slow billows piled on long swells.
  const billow = (x: number, z: number, metres: number, seed: number): number => 1 - Math.abs(noise(x / metres, 0.5, z / metres, seed)) * 2;
  const top = (x: number, z: number): number => {
    const [px, pz] = [x + fractal(x * 0.03, 1, z * 0.03, 141, 2) * 14, z + fractal(x * 0.03, 5, z * 0.03, 143, 2) * 14];
    const swell = fractal(x * 0.012, 2, z * 0.012, 145, 3);
    return CLOUDS + swell * 5.5 * step(12, 60, Math.hypot(x, z)) + 1.5 * billow(px, pz, 17, 147) + 0.75 * billow(px, pz, 6.5, 149) + 0.28 * billow(px, pz, 2.6, 151) - 0.9;
  };
  const vapour = (material: Parameters<Extract<Parameters<SceneStage['add']>[1], (material: never) => void>>[0]): void => {
    const crest = smoothstep(float(CLOUDS - 1.6), float(CLOUDS + 2.4), worldPosition.y.add(cloud(0.25, 3).mul(0.7)));
    material.colorNode = mix(vec3(0.3, 0.4, 0.45), vec3(0.78, 0.82, 0.82), crest);
    material.emissiveNode = mix(vec3(0.03, 0.05, 0.06), vec3(0.16, 0.15, 0.13), crest);
    material.roughness = 1;
  };
  stage.add(terrain({ x: [-280, 280], z: [-280, 3] }, 420, 380, top, 2.1, undefined, 1.9), vapour, false);
  stage.add(terrain({ x: [-280, 280], z: [280, 3] }, 360, 300, top, 2.1, undefined, 1.9), vapour, false);

  // Slab spires, in crowds with gaps between; the nearest grow from the ledge itself.
  const [spires, distant] = [new Sculpture(), new Sculpture()];
  for (const [x, z, reach, tall, count, seed] of [[-6.6, -9.4, 1.9, 8.6, 11, 1], [-9.2, -13.4, 2.2, 12.5, 9, 2], [-4.7, -6.6, 0.7, 1.9, 7, 3], [10.8, -7.4, 1.8, 6.2, 10, 4], [12.8, -12, 2.1, 9.8, 8, 5], [-10.6, -1.4, 1.9, 6.8, 9, 6], [-5.6, 8.6, 1.6, 5.2, 9, 7], [7.6, 6.8, 1.8, 7.4, 9, 8], [5.4, -4.2, 0.45, 0.9, 6, 9]] as const) {
    addSheaf(spires, [x, lie(x, z) - 0.2, z], reach, tall, count, [0.07 * Math.sign(-x), 0.05], 0.09, 160 + seed, 0.1);
  }
  for (let index = 0; index < 70; index += 1) {
    // Under the brink the rock goes on down into the cloud.
    const angle = index / 70 * Math.PI * 2 + random.around(0.04);
    let away = 8;
    while (inland(0.8 + Math.sin(angle) * away, -5.6 - Math.cos(angle) * away) > 0.2) away += 0.2;
    const [x, z] = [0.8 + Math.sin(angle) * away, -5.6 - Math.cos(angle) * away];
    const tall = random.between(4.2, 5.6);
    addCrag(spires, new Matrix4().makeRotationY(-angle).multiply(new Matrix4().makeRotationX(random.around(0.12))).setPosition(x, lie(x, z) - tall + random.between(-0.3, 0.45), z), {
      size: [random.between(1.2, 2.6), tall, random.between(1, 1.9)], sides: 6, taper: 0.12, cut: [random.around(0.3), random.around(0.3)], rough: 0.16, roughMetres: 0.7, spacing: 0.13
    }, 200 + index);
  }
  for (const [x, z, reach, tall, count, seed] of [
    [-19, -34, 5, 26, 9, 1], [-27, -46, 6, 38, 8, 2], [-13, -58, 4, 21, 6, 3], [15, -44, 4.5, 24, 8, 4], [30, -40, 6, 33, 8, 5], [24, -75, 7, 44, 8, 6], [4, -92, 6, 30, 7, 7], [-44, -88, 9, 56, 8, 8], [48, -96, 9, 50, 7, 9], [-12, -140, 9, 46, 7, 10], [36, -150, 10, 62, 7, 11],
    [-36, -8, 6, 30, 8, 12], [-52, 22, 8, 42, 8, 13], [-24, 34, 5, 25, 8, 14], [8, 40, 6, 34, 8, 15], [34, 26, 6, 28, 8, 16], [42, -6, 6, 36, 8, 17], [20, 78, 9, 52, 7, 18], [-46, 76, 9, 48, 7, 19]
  ] as const) addSheaf(distant, [x, CLOUDS - 5, z], reach, tall, count, [random.around(0.14), random.around(0.08)], 0.32, 300 + seed * 5, 0.12);
  const wetSlab = tinted(carved(slab, 1.4, 1), piece.x.mul(0.45).add(0.95) as unknown as Float);
  const growth = tinted(ground(moss, 1.2), vec3(0.85, 1, 1) as unknown as Vec3);
  const clothed = smoothstep(float(0.35), float(0.8), worldNormal.y.add(cloud(0.7, 11).mul(0.45)).add(drift(5, 3).mul(0.1)));
  stage.add(spires.geometry(), await stage.coat(mixLayers(wetSlab, growth, clothed as unknown as Float), [{ layer: 'streaks', amount: 0.35 }, { layer: 'wet', amount: 0.35 }]));
  stage.add(distant.geometry(), mixLayers(tinted(carved(slab, 1.3, 0.45), 1.1), tinted(wrapped(moss, 0.6, 0.5), vec3(0.8, 1, 1) as unknown as Vec3), smoothstep(float(0.4), float(0.8), worldNormal.y.add(cloud(0.2, 11).mul(0.4))) as unknown as Float), false);

  // Ribs. The first still stands whole over the way; time has had the others.
  const [bones, shell] = [new Sculpture(), new Sculpture()];
  const rib = (points: ReadonlyArray<readonly [number, number, number]>, girth: number, tip: number, seed: number, isBroken: boolean): void => {
    const path = curve(points.map(([x, y, z], index) => [x, y + (index === 0 || (!isBroken && index === points.length - 1) ? lie(x, z) : 0), z]), 26);
    addTube(bones, path, (t) => (girth + (tip - girth) * t) * (1 + 0.45 * Math.exp(-(((t - 0.02) / 0.07) ** 2)) + 0.12 * Math.exp(-(((t - 0.5) / 0.16) ** 2)) + (isBroken ? 0 : 0.25 * Math.exp(-(((t - 1) / 0.05) ** 2)))), {
      around: 56, flat: 1.45, lumps: girth * 0.13, lumpMetres: 0.9, flutes: 0.07, fluteCount: 3, twist: 0.12, sawn: true
    }, seed);
  };
  rib([[-3.5, -0.7, -9.7], [-4.3, 2.4, -9.9], [-4, 5.2, -10.2], [-2.3, 7.7, -10.7], [0.6, 8.75, -11.3], [3.9, 7.5, -11.9], [6.4, 4.7, -12.4], [7.7, 1.9, -12.6], [8.1, -0.8, -12.6]], 0.72, 0.27, 401, false);
  rib([[-4.6, -0.7, -13.2], [-5, 2, -13.5], [-4, 4.6, -13.9], [-1.9, 6.3, -14.3], [-0.5, 6.9, -14.6]], 0.5, 0.3, 402, true);
  rib([[8.1, -0.7, -15.4], [8.6, 1.6, -15.6], [8.2, 3.7, -15.9]], 0.46, 0.33, 403, true);
  rib([[-2.9, -0.7, -6.4], [-3.15, 0.7, -6.5], [-2.95, 1.65, -6.6]], 0.36, 0.27, 404, true);
  rib([[7.1, -0.5, -8.7], [6.4, 0.5, -8.2], [4.9, 0.35, -7.3], [3.75, -0.25, -6.4]], 0.34, 0.2, 405, true);
  let hoary = tinted(carved(bone, 1.4, 1, false, false), cloud(0.6, 5).mul(0.3).add(0.95) as unknown as Float);
  hoary = tinted(hoary, mix(vec3(0.5, 0.56, 0.5), vec3(1), smoothstep(float(0), float(2.6), worldPosition.y.add(cloud(0.9, 7)))) as unknown as Vec3);
  stage.add(bones.geometry(), await stage.coat(mixLayers(hoary, growth, smoothstep(float(0.5), float(0.95), worldNormal.y.mul(0.62).add(cloud(0.9, 21).mul(0.5)).add(smoothstep(float(1.4), float(0), worldPosition.y).mul(0.4))) as unknown as Float), [{ layer: 'streaks', amount: 0.45 }]));
  // Cast shells of the things that gnawed them, heaped in the lee.
  for (const [index, [x, z, size]] of ([[4.55, -5.3, 0.36], [5.2, -5.7, 0.26], [4.1, -5.9, 0.2], [-2.3, -5.4, 0.22], [-6.9, -4.4, 0.4]] as const).entries()) {
    addTurned(shell, new Matrix4().makeRotationY(random.between(0, 6)).multiply(new Matrix4().makeRotationZ(random.around(0.5))).setPosition(x, lie(x, z) - size * 0.1, z), Array.from({ length: 12 }, (_, turn) => { const t = turn / 11; return [size * Math.cos(t * Math.PI / 2) ** 0.7 * (1 + (turn % 2) * 0.05), size * 0.75 * Math.sin(t * Math.PI / 2)] as const; }), { around: 44, lumps: size * 0.09, lumpMetres: size * 0.7 }, 420 + index);
  }
  stage.add(shell.geometry(), carved(chitin, 1.3, 1.6, true));

  // The paved way: slabs of inlaid stone, sunk, split and shifted, more of them lost towards the viewer.
  const paving = new Sculpture();
  for (let z = 3.4; z > -18.4; z -= 0.86) {
    const middle = pathAt(z);
    const turn = Math.atan2(pathAt(z - 0.5) - pathAt(z + 0.5), -1) + Math.PI;
    for (const side of [-1, 0, 1]) {
      const kept = random.next();
      if (kept < (side === 0 ? 0.08 : 0.3) - (z < -12 ? 0.2 : 0)) continue;
      const [x, pz] = [middle + side * 0.88 + random.around(0.05) + (side === 0 ? 0 : side * kept * 0.12), z + random.around(0.05) + (side === 0 ? 0.2 : 0)];
      addBlock(paving, new Matrix4().makeRotationY(-turn + random.around(0.05)).multiply(new Matrix4().makeRotationX(-Math.PI / 2 + random.around(0.035))).multiply(new Matrix4().makeRotationY(random.around(0.035))).setPosition(x, lie(x, pz) + random.between(-0.05, 0.03), pz), [0.84, 0.82, 0.24], CUT, Math.round(500 + z * 10 + side));
    }
  }
  const inlaid = tinted(carved(carvedStone, 1.3, 1, true), piece.x.mul(0.35).add(0.85) as unknown as Float);
  const trodden = mixLayers(inlaid, growth, smoothstep(float(0.32), float(0.62), cloud(1.3, 31).add(smoothstep(float(0.1), float(0), piece.z).mul(0.45))) as unknown as Float);
  stage.add(paving.geometry(), await stage.coat(trodden, [{ layer: 'damp', amount: 0.5 }]));

  // The gate: two leaning pylons, and what is left of the lintel.
  const walls = new Sculpture();
  const frame = new Matrix4().makeRotationY(GATE_YAW).setPosition(GATE[0], lie(...GATE) - 0.25, GATE[1]);
  const at = (x: number, y: number, z: number, yaw = 0): Matrix4 => frame.clone().multiply(new Matrix4().makeRotationY(yaw).setPosition(x, y, z));
  const pylon = (x: number, tall: number, seed: number, broken: (u: number, y: number) => boolean): void => {
    const [wide, deep] = [1.6, 1.6];
    const course = { thick: 0.4, stone: [0.8, 0.48] as const, height: tall, bulge: 0.015, loose: 0.006, batter: 0.045 };
    addMasonry(walls, at(x - wide / 2, 0, deep / 2), { ...course, width: wide, keep: broken }, seed);
    addMasonry(walls, at(x + wide / 2, 0, -deep / 2, Math.PI), { ...course, width: wide, keep: (u, y) => broken(wide - u, y) }, seed + 1);
    addMasonry(walls, at(x - wide / 2, 0, -deep / 2, -Math.PI / 2), { ...course, width: deep, keep: (_u, y) => broken(0.1, y) }, seed + 2);
    addMasonry(walls, at(x + wide / 2, 0, deep / 2, Math.PI / 2), { ...course, width: deep, keep: (_u, y) => broken(1.5, y) }, seed + 3);
  };
  pylon(-2.05, 5.76, 520, (u, y) => y < 4.8 + (u < 0.5 ? 0.4 : 0));
  pylon(2.05, 4.8, 530, (u, y) => y < 2.4 + u * 1.25);
  addBlock(walls, at(-0.95, 5.06, 0).multiply(new Matrix4().makeRotationZ(-0.05)), [2.3, 0.62, 1.1], CUT, 540);
  // The rest of the lintel broke its back on the step below.
  addBlock(walls, at(1.15, 0.52, 1.2, 0.5).multiply(new Matrix4().makeRotationZ(0.42)), [1.9, 0.6, 1.05], CUT, 541);
  addBlock(walls, at(2.4, 0.3, 2.3, 1.2).multiply(new Matrix4().makeRotationZ(-0.16)), [0.9, 0.6, 0.8], CUT, 542);
  const old = mixLayers(inlaid, growth, smoothstep(float(0.5), float(0.9), worldNormal.y.mul(0.75).add(cloud(0.8, 41).mul(0.55))) as unknown as Float);
  stage.add(walls.geometry(), await stage.coat(old, [{ layer: 'streaks', amount: 0.4 }]));

  // Cold lights still stand in their bowls along the way.
  const bowls = new Sculpture();
  const light = (x: number, y: number, z: number, size: number, power: number, casts: boolean, seed: number): void => {
    addTurned(bowls, new Matrix4().setPosition(x, y, z), [[0, 0], [size * 0.45, 0], [size * 0.5, size * 0.12], [size * 0.2, size * 0.3], [size * 0.22, size * 0.5], [size * 0.9, size * 0.9], [size, size * 1.15], [size * 0.86, size * 1.12], [size * 0.5, size * 0.85], [0, size * 0.8]], { around: 32 }, seed);
    flame(stage, [x, y + size * 0.85, z], size * 2.3, COLD_FIRE, seed);
    stage.lamp('#4fc4ff', power, [x, y + size * 1.9, z], casts);
    glows.push({ at: [x, y + size * 1.9, z], colour: '#4fbcff', strength: 0.045, core: 0.22, reach: 2.2 });
  };
  const upon = (x: number, y: number, z: number): Triple => { const point = new Vector3(x, y, z).applyMatrix4(frame); return [point.x, point.y, point.z]; };
  for (const [x, z, seed] of [[-1.95, -4.9, 3], [2.95, -8.2, 5]] as const) {
    const y = lie(x, z);
    light(x, y + 0.62, z, 0.15, 5, seed === 3, seed);
  }
  light(...upon(-1.05, 0.25, 1.35), 0.2, 9, false, 7);
  light(...upon(0.4, 0.25, -1.1), 0.2, 9, false, 9);
  const plinths = new Sculpture();
  for (const [x, z, seed] of [[-1.95, -4.9, 3], [2.95, -8.2, 5]] as const) addCrag(plinths, new Matrix4().setPosition(x, lie(x, z) - 0.1, z), { size: [0.52, 0.74, 0.46], sides: 6, taper: 0.1, cut: [0, 0], rough: 0.05, roughMetres: 0.2, spacing: 0.04 }, 560 + seed);
  stage.add(plinths.geometry(), await stage.coat(tinted(carved(slab, 1.3, 1.4), 1.1), [{ layer: 'moss', amount: 0.4 }]));
  stage.add(bowls.geometry(), tinted(wrapped(slab, 0.6, 2.5), 0.8), false);

  // The ledge: slate where the wind keeps it bare, moss everywhere else.
  const bare = ground(slab, 1.5);
  const banked = smoothstep(float(0.62), float(0.3), paint.y.add(cloud(0.7, 3).mul(0.3)).add(drift(4, 7).mul(0.06)));
  let floor = mixLayers(tinted(bare, 1.15), growth, banked as unknown as Float);
  floor = mixLayers(floor, tinted(ground(turf, 1.3), vec3(0.8, 0.98, 0.95) as unknown as Vec3), smoothstep(float(0.05), float(0.4), cloud(0.45, 17)).mul(banked).mul(0.85) as unknown as Float);
  floor = tinted(calmed(floor, float(1) as unknown as Float), max(paint.x.mul(-0.5).add(1), 0) as unknown as Float);
  const masks = (x: number, z: number): readonly [number, number, number, number] => {
    const way = step(1.5, 0.9, Math.abs(x - pathAt(z))) * step(-19, -17, z);
    return [way * 0.5, Math.max(step(1.8, 0.2, inland(x, z)), step(0.12, 0.45, fractal(x * 0.35, 9, z * 0.35, 171, 3))), 0, 0];
  };
  const dress = await stage.coat(floor, [{ layer: 'wet', amount: 0.25 }]);
  for (const part of groundAndPatch({ x: [-24, 24], z: [-28, 2.4] }, [260, 220], 1.2, { x: [-6, 7.5], z: [-13.5, 2.2] }, [560, 640], lie, masks)) stage.add(part, dress);
  stage.add(terrain({ x: [-24, 24], z: [22, 2.2] }, 300, 230, lie, 1.5, masks, 1.3), dress);
  const rubble = new Sculpture();
  for (const [x, z, size] of [[-1.7, -2.5, 0.16], [-2.05, -2.9, 0.3], [2.2, -3, 0.24], [2.6, -3.4, 0.13], [-3.7, -4.6, 0.42], [3.6, -10, 0.45], [4.4, -10.8, 0.3], [-1.6, -11.6, 0.26], [5.6, -14, 0.5], [-0.7, -15.8, 0.3], [3.2, 3.8, 0.4], [-3.4, 5, 0.5]] as const) addStone(rubble, [x, lie(x, z) + size * 0.2, z], size, 44, Math.round(x * 60) + 600, 0.6);
  stage.add(rubble.geometry(), await stage.coat(mixLayers(wrapped(slab, 1.4, 0.9), growth, smoothstep(float(0.4), float(0.8), worldNormal.y.add(cloud(1.7, 51).mul(0.5))) as unknown as Float), [{ layer: 'wet', amount: 0.3 }]));

  const blades: Blade[] = [];
  for (const [x, z] of strewn(random, 70000, [0, -4], 0.8, 18, 0.9)) {
    const patch = fractal(x * 0.55, 7, z * 0.55, 173, 3);
    if (patch < 0.02 || inland(x, z) < 0.7 || Math.abs(x - pathAt(z)) < 1 + patch) continue;
    blades.push({ root: [x, lie(x, z) - 0.02, z], height: random.between(0.1, 0.34) * (1 + patch * 1.5), heading: 0.6 + patch * 2 + random.around(0.7), lean: random.between(0.35, 1), width: 0.005 + Math.max(Math.hypot(x, z) - 7, 0) * 0.0005, tone: random.next() });
  }
  plantGrass(stage, blades, { root: [0.012, 0.04, 0.035], middle: [0.05, 0.14, 0.11], tip: [0.17, 0.3, 0.22], dry: [0.32, 0.31, 0.2], dryness: 0.25, glow: 0.02, through: [0.24, 0.42, 0.28] }, false, [0, -4]);

  stage.sky('#4d7488', '#c9b9a0', '#6d8790', 0.72, { colour: '#ffd3a0', direction: SUN, strength: 0.85, tightness: 14, veils: true }, { colour: '#e6d8c6', shade: '#728c98', amount: 0.55, seed: 41 });
  stage.sun('#ffcf9c', 4.6, SUN, [0.8, 1.5, -9], 17, 2.2, 0.03);
  stage.fill('#9cc4d2', '#4c6a70', 0.8);
  stage.haze('#a3b6ba', 0.0135, 0.022, 7, 0.55);
  blow(stage, { count: 260, centre: [0, 1.8, -6], box: [16, 5, 14], wind: [0.4, 0.02, 0.1], size: 0.014, colour: [0.8, 0.95, 1], opacity: 0.4, sway: 0.25, seed: 13 });
  const ahead = new Vector3(...SUN).normalize();
  glows.push({ at: [ahead.x * 280, ahead.y * 280, ahead.z * 280], colour: '#ffcf96', strength: 5, core: 5, reach: 26 });
  stage.compose({ occlusionSamples: 8, occlusionScale: 0.6, exposure: 0.95, shadows: [0.92, 1.01, 1.06], highlights: [1.03, 1, 0.95], lift: [0.008, 0.014, 0.018], contrast: 1.1, saturation: 1.05, occlusion: 0.85, occlusionMetres: 0.4, bloom: 0.17, bloomThreshold: 1.05 }, {
    glows, mist: { colour: '#b4c6c9', density: 0.09, height: 1.7, level: CLOUDS + 0.6, banks: 0.07 }
  });
}
