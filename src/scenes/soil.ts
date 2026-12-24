import { Matrix4, Vector3 } from 'three/webgpu';
import { float, mix, smoothstep, vec3 } from 'three/tsl';
import type { Float, Vec3 } from '../surface/nodes/types';
import { plume } from './air';
import { BEAM, barrel, moved, timberBetween, turned } from './carpentry';
import { addTube } from './forms';
import { plantGrass, type Blade } from './grass';
import { Yard, buildHouse, raiseYard, wattle } from './homestead';
import { plantConifers, raiseHills } from './horizon';
import { cloud, cover, drift, ground, mixLayers, paint, piece, tinted, worldPosition, wrapped } from './layers';
import { Random, fractal, smoothstep as step } from './noise';
import { Sculpture, addBlock, addStone, groundAndPatch } from './shapes';
import type { SceneStage, Triple } from './stage';
import { basket, handcart, pail, woodpile } from './stores';
import { growTree, plantTrees } from './trees';
import { plantUndergrowth, type Plant } from './undergrowth';

const PITCH = 0.82;
const SLANT = 0.17;
const SUN = [-0.72, 0.43, -1] as const;

/** Which ridge a place is nearest to, counted across the furrows, with the plough's wandering in it. */
function across(x: number, z: number): number {
  return (x + z * SLANT + 0.12 * fractal(z * 0.22, 0, x * 0.05, 91, 2)) / PITCH;
}

/** 1 within the dug plot, falling to 0 at its ragged edge. */
function dug(x: number, z: number): number {
  const ragged = fractal(x * 0.7, 1, z * 0.7, 93, 3) * 0.5;
  const row = across(x, z);
  return step(-5.6, -5.1, row + ragged) * step(5.4, 4.9, row + ragged) * step(-10.6, -9.6, z + ragged);
}

function lie(x: number, z: number): number {
  const plot = dug(x, z);
  const row = across(x, z);
  const from = Math.abs(row - Math.round(row)) * 2;
  // Earth thrown up by a spade: steep-sided, blunt on top, slumped here and full there.
  const crest = 1 - step(0.22, 0.92, from + 0.16 * fractal(x * 2.3, 2, z * 1.7, 95, 3));
  const full = 0.17 + 0.05 * fractal(row * 0.9, 7, z * 0.35, 97, 2);
  const clods = (fractal(x * 7, 0, z * 7, 99, 4) * 0.035 + Math.abs(fractal(x * 19, 4, z * 19, 101, 3)) * 0.02) * (0.5 + crest * 0.8);
  const field = fractal(x * 0.16, 3, z * 0.16, 103, 3) * 0.5 * step(8, 18, Math.hypot(x, z + 4)) + Math.max(-z - 10, 0) * 0.035;
  return field + plot * (crest * full - 0.06 + clods) + (1 - plot) * (0.05 + fractal(x * 2, 5, z * 2, 105, 3) * 0.03);
}

/** Where along a ridge something grows. */
function rowAt(row: number, z: number): number {
  let x = row * PITCH - z * SLANT;
  for (let pass = 0; pass < 4; pass += 1) x += (row - across(x, z)) * PITCH;
  return x;
}

/** A garden plot in the late sun: dug ridges run between cabbages, leeks, beans and young barley to a log hut. */
export async function soil(stage: SceneStage): Promise<void> {
  const [loam, turf, timber, stone] = [await stage.bake('norse-loam', 2048), await stage.bake('norse-turf', 1024), await stage.bake('norse-timber', 2048), await stage.bake('norse-hewn', 1024)];
  stage.view({ position: [0.35, 1.28, 2.6], yaw: 3, pitch: -3.2, fov: 56 });
  const random = new Random(17);

  const crumbs = ground(loam, 1.5);
  const damp = smoothstep(float(0.12), float(-0.06), worldPosition.y.add(cloud(1.4, 5).mul(0.05)));
  let earth = tinted(crumbs, mix(vec3(1.5, 1.24, 1), vec3(0.72, 0.62, 0.56), damp) as unknown as Vec3);
  earth = tinted(earth, cloud(2.6, 9).mul(0.4).add(1) as unknown as Float);
  earth = { ...earth, colour: earth.colour.min(vec3(0.15, 0.108, 0.074)) as unknown as Vec3 };
  const flecks = smoothstep(float(0.42), float(0.5), drift(38, 13).add(cloud(2, 15).mul(0.3)));
  earth = { ...earth, colour: mix(earth.colour, vec3(0.24, 0.19, 0.12), flecks.mul(0.25)) as unknown as Vec3, roughness: mix(float(0.95), float(0.62), damp.mul(0.7)) as unknown as Float };
  const sod = tinted(ground(turf, 1.2), mix(vec3(1, 1, 0.8), vec3(1.4, 1.2, 0.75), smoothstep(float(-0.3), float(0.4), cloud(0.25, 23))) as unknown as Vec3);
  const covered = mixLayers(cover(sod, tinted(crumbs, 1.2 as unknown as Float), paint.y as unknown as Float, 0.2), earth, smoothstep(float(0.35), float(0.65), paint.x.add(cloud(4, 3).mul(0.2))) as unknown as Float);
  const path = (x: number, z: number): number => step(0.75, 0.3, Math.abs(x - (4.75 - 0.35 * Math.max(-z - 9, 0) + fractal(z * 0.3, 0, 0, 9, 2) * 0.3)));
  for (const part of groundAndPatch({ x: [-75, 75], z: [-95, 2.8] }, [900, 640], 2.6, { x: [-5.5, 5.5], z: [-9, 2.8] }, [900, 980], lie, (x, z) => [dug(x, z), path(x, z), 0, 0])) {
    stage.add(part, await stage.coat(covered, [{ layer: 'litter', amount: smoothstep(float(0.05), float(0.5), cloud(0.9, 71)).mul(0.09) as never }]));
  }

  // Clods and field stones, thickest in the furrows.
  const [clods, flints] = [new Sculpture(), new Sculpture()];
  for (let index = 0; index < 5200; index += 1) {
    const z = 2.3 - 12 * random.next() ** 1.5;
    const x = random.around(5.4);
    if (dug(x, z) < 0.6) continue;
    const row = across(x, z);
    const low = Math.abs(row - Math.round(row)) * 2;
    if (random.next() > 0.3 + low * 0.5 + fractal(x * 1.2, 0, z * 1.2, 107, 2)) continue;
    const radius = 0.007 + 0.042 * random.next() ** 4;
    addStone(clods, [x, lie(x, z) + radius * 0.3, z], radius, radius > 0.022 ? 14 : 6, index + 5000, 0.8);
  }
  for (let index = 0; index < 46; index += 1) {
    const z = 1.8 - 9 * random.next();
    const x = rowAt(Math.round(random.around(4)) + 0.5, z) + random.around(0.09);
    addStone(flints, [x, lie(x, z) + 0.01, z], random.between(0.02, 0.055), 18, index + 11000, 0.7);
  }
  for (let index = 0; index < 13; index += 1) addStone(flints, [4.05 + random.around(0.3), 0.08 + (index > 8 ? 0.13 : 0), -7.4 + random.around(0.4)], random.between(0.08, 0.17), 30, index + 11100, 0.75);
  stage.add(clods.geometry(), tinted(wrapped(loam, 0.7), vec3(2.3, 1.85, 1.5).mul(piece.x.mul(0.6).add(0.6)) as unknown as Vec3));
  stage.add(flints.geometry(), await stage.coat(tinted(wrapped(stone, 0.9), piece.x.mul(0.5).add(0.7) as unknown as Float), [{ layer: 'dirt', amount: 0.55 }]));

  crops(stage, random);
  const yard = new Yard();
  const hut: Triple = [-1.15, lie(-1.15, -14.6), -14.6];
  buildHouse(yard, {
    at: hut, yaw: 0.52, width: 4.5, depth: 6.3, wall: 1.85, rise: 2.65, plinth: 0.32, walls: 'logs', roof: 'thatch', over: [0.75, 0.6], coarse: 1.35, seed: 131,
    openings: [{ face: 'front', x: 0.55, y: 0.28, width: 0.95, height: 1.6, isDoor: true }, { face: 'front', x: -1.05, y: 0.85, width: 0.55, height: 0.55, light: 0.8 }, { face: 'right', x: 0.8, y: 0.85, width: 0.55, height: 0.5, light: 0.8 }]
  });
  plume(stage, [-1.9, hut[1] + 4.6, -16], 6.5, 3.4, [0.62, 0.55, 0.47], 0.36, 5);
  // The fence leaves the viewer's side, sags along the plot, and turns behind it to a hurdle standing open.
  wattle(yard, [[3.6, 1.75], [4.05, -1.2], [5.15, -4.2], [5.4, -6.6]], lie, 0.95, 1, 141);
  wattle(yard, [[5.9, -8.4], [6.4, -10.6], [5.2, -12.8], [3.4, -13.7]], lie, 0.95, 1.4, 143);
  wattle(yard, [[-4.6, -11.6], [-6.4, -10.8], [-7.2, -7.5], [-6.5, -3.8]], lie, 0.9, 1.4, 147);
  tools(yard);
  beans(stage, yard, random);
  await raiseYard(stage, yard, { timber, stone, loam }, {
    wood: [{ layer: 'dirt', amount: 0.3 }, { layer: 'moss', amount: smoothstep(float(0.8), float(0.05), worldPosition.y).mul(0.25) as never }],
    roof: [{ layer: 'moss', amount: smoothstep(float(0), float(0.5), cloud(0.6, 91)).mul(0.4) as never }], woodTint: [1.05, 0.98, 0.9]
  });
  headland(stage, random);

  stage.sky('#4a80bd', '#efcf9a', '#4a4636', 0.75, { colour: '#ffd590', direction: SUN, strength: 1, tightness: 16, veils: true }, { colour: '#ffe9c8', shade: '#8f98ab', amount: 0.85, seed: 8 });
  raiseHills(stage, { near: 60, far: 120, foot: 0.5, rise: 13, hills: 0.12, from: 65, to: -65, low: '#4c5a2a', high: '#7a7a3a', trees: 420, treeMetres: 7, leaf: '#24331d', seed: 63, treesFrom: 0.1 });
  raiseHills(stage, { near: 150, far: 260, foot: 2, rise: 55, hills: 0.15, from: 65, to: -65, low: '#67765a', high: '#9a9a86', trees: 420, treeMetres: 10, leaf: '#33432f', seed: 67 });
  stage.sun('#ffbf78', 5.4, SUN, [0, 0, -6], 14, 1.8, 0.02);
  stage.fill('#a9bfe0', '#57503a', 0.72);
  stage.haze('#d9c09a', 0.0065, 0.02, 8, 0.6);
  stage.compose({
    exposure: 0.95, shadows: [0.95, 1, 1.04], highlights: [1.04, 1, 0.93], lift: [0.012, 0.013, 0.016], contrast: 1.08, saturation: 1.02, occlusion: 0.85, occlusionMetres: 0.2, occlusionSamples: 8, bloom: 0.13, bloomThreshold: 1.1
  }, { mist: { colour: '#ecc994', density: 0.02, height: 1.1, level: 0, banks: 0.1 } });
}

/** Tools left where the digging stopped. */
function tools(yard: Yard): void {
  const [x, z] = [rowAt(1, -0.75), -0.75];
  const y = lie(x, z);
  const spade = new Matrix4().makeRotationZ(-0.15).multiply(new Matrix4().makeRotationX(-0.12)).multiply(new Matrix4().makeRotationY(0.55)).setPosition(x, y, z);
  addBlock(yard.wood, spade.clone().multiply(moved(0, 0.07, 0)), [0.19, 0.3, 0.028], { ...BEAM, spacing: 0.03, bevel: 0.011, lumps: 0.003 }, 150);
  addBlock(yard.iron, spade.clone().multiply(moved(0, -0.05, 0)), [0.2, 0.14, 0.032], { bevel: 0.01, spacing: 0.04, lumps: 0.003, lumpMetres: 0.05, chips: 0.004, chipMetres: 0.03 }, 151);
  addTube(yard.wood, [0.16, 0.5, 0.8, 1.02].map((t) => new Vector3(0.004 * Math.sin(t * 9), t, 0).applyMatrix4(spade)), () => 0.0175, { around: 12, lumps: 0.002, lumpMetres: 0.1 }, 152);
  addTube(yard.wood, [-0.075, 0, 0.075].map((t) => new Vector3(t, 1.03, 0).applyMatrix4(spade)), () => 0.017, { around: 12, sawn: true }, 153);
  basket(yard, turned(rowAt(1.55, -0.35), lie(rowAt(1.55, -0.35), -0.35) + 0.005, -0.35, 0.5), 0.21, 0.23, 154);
  handcart(yard, turned(4.35, lie(4.35, -9.9), -9.9, -2.2), 160);
  barrel(yard, [1.95, lie(1.95, -12.5), -12.5], 0.85, 170);
  pail(yard, moved(1.45, lie(1.45, -11.9), -11.9), 0.3, 171);
  woodpile(yard, turned(2.3, lie(2.3, -14.2), -14.2, 0.52 + Math.PI / 2), 2.2, 0.95, 0.45, 180);
}

const LEAFY = { dark: [0.035, 0.09, 0.035], light: [0.11, 0.22, 0.055], through: [0.17, 0.33, 0.045] } as const;

/** Rows as a household would sow them: each its own crop, with gaps where something failed or was pulled. */
function crops(stage: SceneStage, random: Random): void {
  const [heads, leeks, sprouts]: [Plant[], Plant[], Plant[]] = [[], [], []];
  const sow = (into: Plant[], row: number, from: number, to: number, gap: number, low: number, high: number, fails: number): void => {
    for (let z = from; z > to; z -= gap * random.between(0.8, 1.25)) {
      const x = rowAt(row, z) + random.around(0.05);
      if (random.next() < fails || fractal(row * 3.1, 0, z * 0.7, 111, 2) < -0.24) continue;
      into.push({ at: [x, lie(x, z) - 0.015, z], size: random.between(low, high) * (0.9 + 0.4 * fractal(row, 2, z * 0.5, 113, 2)), turn: random.between(0, 6.28), tilt: [random.around(0.12), random.around(0.12)] });
    }
  };
  for (const row of [-1, -2]) sow(heads, row, 0.9, -9.4, 0.5, 0.46, 0.66, 0.06);
  sow(heads, 2, 0.4, -5.2, 0.52, 0.4, 0.6, 0.12);
  // Two already cut, in the basket.
  for (const [dx, dz, high] of [[-0.04, 0.03, 0.12], [0.08, -0.05, 0.14]] as const) heads.push({ at: [rowAt(1.55, -0.35) + dx, lie(rowAt(1.55, -0.35), -0.35) + high, -0.35 + dz], size: 0.27, turn: dx * 40, tilt: [dx * 4, 0.2] });
  sow(leeks, 1, -1.7, -9.4, 0.13, 0.7, 1.15, 0.1);
  sow(leeks, 2, -5.7, -9.4, 0.14, 0.7, 1.1, 0.1);
  sow(sprouts, 0, 1.3, -9.2, 0.17, 0.13, 0.27, 0.15);
  sow(sprouts, -3, 1.3, -1.6, 0.2, 0.2, 0.42, 0.2);
  plantUndergrowth(stage, 'cabbage', heads, { dark: [0.035, 0.085, 0.03], light: [0.2, 0.31, 0.12], through: [0.19, 0.31, 0.06], strength: 1 }, 81);
  plantUndergrowth(stage, 'leek', leeks, { dark: [0.04, 0.1, 0.04], light: [0.17, 0.27, 0.11], through: [0.3, 0.44, 0.12] }, 82);
  plantUndergrowth(stage, 'herb', sprouts, LEAFY, 83);

  const barley: Blade[] = [];
  for (let index = 0; index < 15000; index += 1) {
    const row = 3 + Math.floor(random.next() * 2);
    const z = 1 - 10.4 * random.next();
    const x = rowAt(row, z) + random.around(0.15);
    if (dug(x, z) < 0.5 || fractal(x * 0.9, 0, z * 0.9, 115, 2) < -0.25) continue;
    barley.push({ root: [x, lie(x, z) - 0.01, z], height: random.between(0.34, 0.62), heading: 0.5 + random.around(1), lean: random.between(0.1, 0.45), width: random.between(0.005, 0.009) + Math.max(-z, 0) * 0.0003, tone: random.next() });
  }
  plantGrass(stage, barley, { root: [0.06, 0.11, 0.03], middle: [0.17, 0.29, 0.07], tip: [0.42, 0.46, 0.16], dry: [0.6, 0.46, 0.18], dryness: 0.22, glow: 0.04, through: [0.45, 0.55, 0.12] });
}

/** Beans up crossed poles, two rows leaning together under one long rod. */
function beans(stage: SceneStage, yard: Yard, random: Random): void {
  const vines: Plant[] = [];
  for (let z = -2.3; z > -8.6; z -= random.between(0.5, 0.68)) {
    const [left, right] = [rowAt(-4, z), rowAt(-3, z)];
    const middle = (left + right) / 2;
    const top = 2.05 + random.around(0.12);
    for (const foot of [left, right]) {
      const y = lie(foot, z);
      const lean = new Vector3(middle - foot, top, random.around(0.12));
      const end = new Vector3(foot, y, z).addScaledVector(lean, 1.12);
      addTube(yard.wood, [new Vector3(foot, y - 0.1, z), new Vector3(foot, y, z).addScaledVector(lean, 0.5).add(new Vector3(random.around(0.02), 0, 0)), end], (t) => 0.018 - t * 0.006, { around: 7 }, Math.round(z * 40 + foot * 9) + 900);
      if (random.next() < 0.1) continue;
      vines.push({ at: [foot, y, z], size: random.between(1.35, 2.05), turn: random.between(0, 6.28), tilt: [lean.x / top, lean.z / top] });
    }
  }
  const [near, far] = [-2.1, -8.7];
  timberBetween(yard.wood, [(rowAt(-4, near) + rowAt(-3, near)) / 2, 2.09, near], [(rowAt(-4, far) + rowAt(-3, far)) / 2, 2.11, far], 0.035, 0.035, 950, { ...BEAM, spacing: 0.1, bevel: 0.014 });
  plantUndergrowth(stage, 'bean', vines, LEAFY, 84);
}

/** Rough grass round the plot, weeds along the fence, an apple tree by the hut and spruces beyond. */
function headland(stage: SceneStage, random: Random): void {
  const blades: Blade[] = [];
  for (let index = 0; index < 120000; index += 1) {
    const z = 2 - 42 * random.next() ** 1.6;
    const x = random.around(1) * (6 - z * 0.75);
    if (dug(x, z) > 0.12) continue;
    const patch = fractal(x * 0.4, 7, z * 0.4, 48, 3);
    const trodden = Math.abs(x - (4.75 - 0.35 * Math.max(-z - 9, 0))) < 0.5 && z < -6;
    if (trodden || random.next() > 0.7 + patch * 1.8) continue;
    const tall = patch > 0.08 ? 1.6 : 1;
    blades.push({ root: [x, lie(x, z) - 0.02, z], height: random.between(0.1, 0.27) * tall * (1 + patch * 1.3), heading: 0.6 + patch * 4 + random.around(1.1), lean: random.between(0.15, 0.75), width: 0.0055 + Math.max(1 - z, 0) * 0.00055, tone: Math.min(Math.max(random.next() * 0.7 + 0.15 + patch, 0), 1) });
  }
  plantGrass(stage, blades, { root: [0.045, 0.085, 0.025], middle: [0.17, 0.25, 0.055], tip: [0.4, 0.42, 0.13], dry: [0.55, 0.41, 0.17], dryness: 0.32, glow: 0.04, through: [0.45, 0.5, 0.1] });
  const clump = (list: ReadonlyArray<readonly [number, number, number, number]>, low: number, high: number): Plant[] => list.flatMap(([cx, cz, spread, count]) => Array.from({ length: count }, (): Plant => {
    const [a, out] = [random.between(0, 6.28), spread * Math.sqrt(random.next())];
    const [x, z] = [cx + Math.cos(a) * out, cz + Math.sin(a) * out];
    return { at: [x, lie(x, z) - 0.01, z], size: random.between(low, high), turn: random.between(0, 6.28), tilt: [random.around(0.2), random.around(0.2)] };
  }));
  plantUndergrowth(stage, 'herb', clump([[3.75, 0.2, 0.3, 9], [5, -3.2, 0.5, 14], [5.5, -6.9, 0.5, 12], [-4.5, -11, 0.6, 12]], 0.5, 1.15), LEAFY, 85);
  plantUndergrowth(stage, 'daisy', clump([[4.4, -2.6, 0.4, 16], [5.9, -7.9, 0.7, 24], [-6.1, -9.7, 0.8, 26], [3.3, -12.2, 0.6, 14]], 0.24, 0.42), { ...LEAFY, petal: [0.82, 0.8, 0.72], eye: [0.7, 0.42, 0.03] }, 86, 0.06);
  const apple = growTree({ trunk: 1.5, girth: 0.24, lean: [0.35, 0.15], limbs: 7, boughs: 6, twigs: 4, limbMetres: 2.1, boughMetres: 1.2, twigMetres: 0.65, gnarl: 1.15, leaves: 80, spray: 0.45, leafMetres: 0.1, around: 12, roots: 4 }, 171);
  const birch = growTree({ trunk: 3.6, girth: 0.2, lean: [0.2, 0.3], limbs: 8, boughs: 5, twigs: 3, limbMetres: 2, boughMetres: 1.2, twigMetres: 0.7, gnarl: 0.6, leaves: 80, spray: 0.5, leafMetres: 0.11, around: 10, roots: 3 }, 177);
  const foliage = { dark: [0.03, 0.065, 0.017], light: [0.15, 0.2, 0.045], through: [0.2, 0.23, 0.035], strength: 0.95 } as const;
  plantTrees(stage, apple, [[5.7, lie(5.7, -16), -16, 1.25, 0.4], [-11.6, lie(-11.6, -17.5), -17.5, 1.35, 2.6]], foliage, null, true);
  plantTrees(stage, birch, [[-7.6, lie(-7.6, -22), -22, 1.35, 1], [10.5, lie(10.5, -25), -25, 1.6, 3.7]], { ...foliage, isBirch: true }, null, true);
  plantConifers(stage, ([[-13, -30, 9], [-16.5, -33, 12], [13, -32, 10.5], [17, -35, 13], [6.5, -37, 8.5], [9, -39, 11]] as const).map(([x, z, tall]) => [x, lie(x, z) - 0.2, z, tall] as const), '#34472a', 31, false, 0, true, '#485c22');
}
