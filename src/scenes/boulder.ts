import { Matrix4, Mesh, MeshStandardNodeMaterial, PlaneGeometry, Vector3 } from 'three/webgpu';
import { abs, cos, float, max, mix, sin, smoothstep, vec3 } from 'three/tsl';
import type { BakedSurface } from '../surface';
import type { Float, Vec3 } from '../surface/nodes/types';
import type { Shaft } from './atmosphere';
import { scatterField } from './field';
import { plantGrass, strewn, type Blade } from './grass';
import { plantConifers, raiseHills } from './horizon';
import { carved, cloud, drift, ground, local, mixLayers, paint, piece, raise, tinted, worldNormal, worldPosition, wrapped, type Layer } from './layers';
import { Random, facets, fractal, noise, smoothstep as step } from '../shapes/noise';
import { Seats } from './seats';
import { Sculpture, addBoulder, addStone, terrain, type Point } from '../shapes/sculpture';
import type { SceneStage, Triple } from './stage';
import { growTree, type Tree, type TreeForm } from '../shapes/tree';
import { plantTrees } from './trees';
import { plantUndergrowth, type Plant } from './undergrowth';

const TREE = [-4.5, -13.4] as const;
const LAKE = -6.4;
const SUN = [0.56, 0.4, -0.74] as const;

/** Where the footpath runs: in at the viewer's feet, between the tree and the stones, and down to the water. */
function pathAt(z: number): number {
  return 0.55 + 1.5 * Math.sin((z + 1.6) * 0.17) * step(1, -7, z) - 1.05 * step(-6, -13, z) + 3.4 * step(-13, -30, z) - 7 * step(-28, -52, z) + 1.9 * Math.sin((z - 1) * 0.17) * step(1, 9, z);
}

function beside(x: number, z: number): number {
  return Math.abs(x - pathAt(z) + fractal(z * 0.8, 3, x * 0.4, 15, 2) * 0.35);
}

/** Where the great stones stand: [x, z, reach, height] of the turf banked against them. */
const FEET = [[3.6, -9.2, 1.75, 0.2], [5.35, -9.5, 2, 0.16], [2.25, -7.9, 1.2, 0.1], [-2.25, -4.05, 1.7, 0.1]] as const;

/** A shoulder of meadow that falls away to a lake. */
function lie(x: number, z: number): number {
  const away = Math.max(-z - 5, 0);
  const fall = away * 0.05 + Math.max(-z - 13, 0) ** 2 * 0.003;
  const knoll = 0.95 * Math.exp(-((x - TREE[0]) ** 2 + (z - TREE[1]) ** 2) / 17);
  const steep = Math.max(Math.abs(x + 3) - 9, 0) ** 1.25 * 0.075 * step(-6, -26, z);
  // The banks ease off into the hillside, which runs on behind the viewer.
  const banks = 2.6 * (1 - Math.exp(-steep / 2.6)) + 4.2 * step(12, 62, Math.hypot(x * 0.9, Math.max(z + 2, 0))) * step(-38, -6, z);
  const rolling = fractal(x * 0.16, 0, z * 0.16, 12, 3) * 0.6 + fractal(x * 0.7, 4, z * 0.7, 14, 3) * 0.1;
  // Turf has crept up about the feet of the stones.
  let heaped = 0;
  for (const [cx, cz, wide, high] of FEET) heaped = Math.max(heaped, high * step(1, 0.35, Math.hypot(x - cx, z - cz) / wide + fractal(x * 1.7, 2, z * 1.7, 16, 2) * 0.35));
  const worn = step(0.62, 0.2, beside(x, z)) * 0.07;
  return Math.max(rolling + knoll + banks - fall, -9 + rolling) + heaped - worn;
}

const PLANES: ReadonlyArray<readonly [Vector3, number]> = ([
  [[-0.2, 0.95, 0.35], 0.74], [[0.55, 0.8, -0.1], 0.8], [[-0.85, 0.45, 0.1], 0.86], [[0.12, 0.28, 0.95], 0.66], [[-0.5, 0.55, 0.65], 0.72],
  [[0.75, 0.35, 0.6], 0.78], [[-0.1, 0.75, -0.7], 0.8], [[0.3, 0.72, 0.62], 0.715]
] as const).map(([[x, y, z], distance]) => [new Vector3(x, y, z).normalize(), distance]);

/** How far out the rock lies: broken planes, each split and scarred again. */
function rockface([x, y, z]: Point): number {
  let reach = 0.92;
  for (const [plane, distance] of PLANES) {
    const facing = plane.x * x + plane.y * y + plane.z * z + fractal(x * 1.4, y * 1.4, z * 1.4, 95, 2) * 0.05;
    if (facing > 0) reach = Math.min(reach, distance / facing);
  }
  // A summit is weathered smoother; on a tall stone its scars would stand up as horns.
  const scar = (facets(x * 2.6 + 3, y * 1.9, z * 2.6, 61, 0.05) * 0.075 + facets(x * 6.5, y * 5, z * 6.5, 62, 0.06) * 0.026) * (1 - 0.85 * step(0.6, 0.92, y));
  const joint = Math.abs(noise(x * 1.25 + fractal(x * 4, y * 4, z * 4, 63, 3) * 0.16, y * 1.7 + 4, z * 1.25, 64));
  const open = step(-0.1, 0.35, noise(x * 1.3, y * 1.3 + 9, z * 1.3, 65));
  return reach + scar + fractal(x * 7, y * 7, z * 7, 97, 4, 0.5) * 0.012 - step(0.035, 0, joint) * open * 0.055;
}

/** Crusts of lichen: positive within a colony, running out raggedly across its rim. */
function colonies(perMetre: number, offset: number, reach: Float, isNear = true): Float {
  const at = worldPosition.mul(perMetre).add(offset);
  const ragged = vec3(drift(perMetre * 2.3, offset), drift(perMetre * 2.3, offset + 5), drift(perMetre * 2.3, offset + 9)).mul(0.3);
  // Close to, a rim is a crowd of separate granules.
  const coarse = drift(perMetre * 8, offset + 2).mul(0.13);
  const granules = isNear ? coarse.add(drift(95, offset + 4).mul(0.12)).add(drift(210, offset + 6).mul(0.07)) : coarse;
  return reach.sub(scatterField(at.add(ragged) as unknown as Vec3)).add(granules).toVar() as unknown as Float;
}

function crusted(below: Layer, crust: Layer, inside: Float, perMetre: number, colour: Vec3): Layer {
  const share = smoothstep(float(-0.015), float(0.07), inside).toVar() as unknown as Float;
  // Old crust thins to bare stone towards the middle; the growing rim is pale and stands up.
  const rim = smoothstep(float(0), float(0.06), inside).mul(smoothstep(float(0.26), float(0.09), inside));
  const grains = drift(230, 3).mul(0.5).add(drift(95, 8).mul(0.7)).toVar();
  const old = smoothstep(float(0.16), float(0.42), inside.add(drift(28, 12).mul(0.16))).mul(0.7);
  const worn = crust.colour.r.add(crust.colour.g).mul(0.5).div(0.42).clamp(0.4, 1.4);
  const skin: Layer = {
    ...crust,
    colour: colour.mul(worn.mul(0.55).add(0.42)).mul(rim.mul(0.3).add(0.82)).mul(grains.mul(0.4).add(1)) as unknown as Vec3,
    bend: mix(below.bend, crust.bend, 0.55) as unknown as Vec3
  };
  const thick = share.mul(0.3).add(rim.mul(0.6)).add(grains.mul(0.35).mul(share)).mul(0.0062 / Math.sqrt(perMetre));
  return raise(mixLayers(below, skin, share.mul(old.oneMinus()).mul(0.9) as unknown as Float), thick as unknown as Float, 0.9);
}

/** Warm grey rock with its cracks, bands and crusts. `base` is the height of the ground it stands on. */
function lichenedRock(rock: BakedSurface, crust: BakedSurface, base: number, isNear: boolean): Layer {
  let face = wrapped(rock, 1.25);
  const broad = cloud(0.75, 3).toVar() as unknown as Float;
  face = tinted(face, broad.mul(0.42).add(0.92));
  face = tinted(face, mix(vec3(1.02, 0.98, 0.93), vec3(0.8, 0.94, 1.1), smoothstep(float(-0.35), float(0.4), cloud(0.9, 8))) as unknown as Vec3);
  // Mineral bands and damp hollows, soft and broad; no streaks.
  const band = drift(1, 21, worldPosition.mul(vec3(0.6, 5.2, 0.9)).add(cloud(0.8, 25).mul(0.9)) as unknown as Vec3);
  face = tinted(face, smoothstep(float(-0.3), float(0.5), band).mul(0.2).add(0.88) as unknown as Float);
  // Broken stone is hard: a coarse hackle on some planes, grit everywhere.
  const grit = (isNear ? drift(70, 131).mul(0.6).add(drift(170, 133).mul(0.5)) : drift(70, 131).mul(0.8)).toVar();
  const hackle = abs(drift(1, 135, worldPosition.mul(vec3(9, 15, 9)) as unknown as Vec3)).add(abs(drift(23, 137)).mul(0.5)).toVar();
  const broken = smoothstep(float(-0.05), float(0.35), cloud(1.7, 139)).toVar();
  face = tinted(face, grit.mul(0.3).add(1).mul(hackle.mul(0.5).mul(broken).add(0.9)) as unknown as Float);
  face = raise(face, grit.mul(0.0022).add(hackle.mul(broken).mul(0.011)) as unknown as Float);
  // Hairline cracks that open and pinch out.
  const bedded = vec3(worldPosition.x.mul(0.75).sub(worldPosition.y.mul(0.5)), worldPosition.y.mul(3.1).sub(worldPosition.x.mul(1.25)), worldPosition.z.mul(1.5)) as unknown as Vec3;
  const wander = drift(1, 41, bedded).add(drift(6, 43).mul(0.09)).add(drift(19, 45).mul(0.045));
  const hair = smoothstep(float(0.02), float(0.003), abs(wander)).mul(smoothstep(float(0.02), float(0.3), cloud(1.3, 47))).toVar() as unknown as Float;
  face = raise(tinted(face, hair.mul(-0.72).add(1) as unknown as Float), hair.mul(-0.007) as unknown as Float);

  // Lichen gathers on the lit shoulder and thins to scattered outliers.
  const shoulder = smoothstep(float(0.3), float(0.92), worldNormal.y.add(cloud(1.3, 14).mul(0.25))).toVar();
  const gather = shoulder.mul(0.5).add(cloud(1.15, 17).mul(0.75)).toVar();
  const hue = cloud(2.3, 71).toVar();
  const ochre = mix(vec3(0.33, 0.185, 0.045), vec3(0.5, 0.36, 0.1), smoothstep(float(-0.3), float(0.35), hue.add(drift(14, 73).mul(0.4)))) as unknown as Vec3;
  const green = mix(vec3(0.23, 0.24, 0.1), vec3(0.42, 0.39, 0.15), smoothstep(float(-0.3), float(0.3), cloud(3.1, 77))) as unknown as Vec3;
  const grey = mix(vec3(0.25, 0.27, 0.22), vec3(0.42, 0.43, 0.36), smoothstep(float(-0.3), float(0.3), cloud(4.1, 83))) as unknown as Vec3;
  const skin = wrapped(crust, 1.2, 1.6);
  const reach = (base: number, gain: number): Float => gather.mul(gain).add(base).clamp(-0.4, 0.34) as unknown as Float;
  face = crusted(face, skin, colonies(9, 11, reach(-0.16, 0.6), isNear), 9, grey);
  face = crusted(face, skin, colonies(6.1, 23, reach(-0.2, 0.85), isNear), 6.1, ochre);
  face = crusted(face, skin, colonies(11, 37, reach(-0.24, 0.75), isNear), 11, green);
  if (isNear) face = crusted(face, skin, colonies(23, 53, reach(-0.14, 0.5)), 23, ochre);
  // Soil and shade gather along the foot of the rock.
  const foot = smoothstep(float(0.42), float(0.02), worldPosition.y.sub(base).add(cloud(2.6, 91).mul(0.14)));
  return tinted(face, mix(vec3(1), vec3(0.42, 0.36, 0.25), foot) as unknown as Vec3);
}

interface Great { at: Triple; size: Triple; yaw: number; tilt: number; seed: number; detail: number }

/** Three weathered stones on the shoulder of the hill, and one that lies close by the path. */
const GREAT: readonly Great[] = [
  { at: [3.6, 1.05, -9.2], size: [0.98, 2.45, 0.85], yaw: 0.5, tilt: -0.13, seed: 7, detail: 300 },
  { at: [5.35, 0.35, -9.5], size: [1.25, 1.35, 1.05], yaw: 2.1, tilt: 0.16, seed: 8, detail: 240 },
  { at: [2.25, 0.02, -7.9], size: [0.72, 0.7, 0.66], yaw: 3.9, tilt: 0.1, seed: 9, detail: 200 },
  { at: [-2.25, 0.1, -4.05], size: [1.25, 0.72, 0.85], yaw: 1.1, tilt: 0.12, seed: 10, detail: 320 }
];

/** A great gnarled tree above standing stones, on a hill path that winds down to a lake. */
export async function boulder(stage: SceneStage): Promise<void> {
  const [rock, crust, turf, loam, timber] = [
    await stage.bake('norse-boulder', 2048), await stage.bake('norse-lichen', 1024), await stage.bake('norse-turf', 1024), await stage.bake('norse-loam', 1024), await stage.bake('norse-timber', 1024)
  ];
  stage.view({ position: [0, lie(0, 0) + 1.62, 0.4], yaw: 0, pitch: 3.6, fov: 57, orbit: { far: 1.3 } });

  const probe = new Vector3();
  const inverses = GREAT.map(({ at, size, yaw, tilt }) => {
    const y = lie(at[0], at[2]) + at[1];
    const matrix = new Matrix4().makeRotationZ(tilt).multiply(new Matrix4().makeRotationY(yaw)).multiply(new Matrix4().makeScale(...size)).setPosition(at[0], y, at[2]);
    return { matrix, inverse: matrix.clone().invert() };
  });
  /** How far out of the great stones a point lies: above 1 is clear of them all. */
  const clear = (x: number, y: number, z: number): number => {
    let least = 9;
    for (const { inverse } of inverses) {
      probe.set(x, y, z).applyMatrix4(inverse);
      const length = Math.max(probe.length(), 1e-6);
      least = Math.min(least, length > 1.6 ? length : length / rockface([probe.x / length, probe.y / length, probe.z / length]));
    }
    return least;
  };
  const standing = new Sculpture();
  const lying = new Sculpture();
  for (const [index, great] of GREAT.entries()) {
    // Each is the same broken rock seen from another side.
    const turn = new Matrix4().makeRotationY(index * 1.7 + 0.8);
    const spun = new Vector3();
    addBoulder(index < 3 ? standing : lying, inverses[index]!.matrix, Math.round(great.detail * 0.6), (direction) => {
      spun.set(...direction).applyMatrix4(turn);
      return rockface([spun.x, spun.y, spun.z]);
    }, great.seed);
  }
  const mossy = { layer: 'moss', deep: '#1b260e', body: '#44571f', tip: '#8a9a3e', dryness: 0.2 } as const;
  stage.add(standing.geometry(), await stage.coat(lichenedRock(rock, crust, lie(3.6, -8.8), false), [{ ...mossy, amount: smoothstep(float(0.15), float(0.8), worldNormal.y).mul(0.34).add(0.06) as never }]));
  stage.add(lying.geometry(), await stage.coat(lichenedRock(rock, crust, lie(-2.25, -4.05), true), [{ ...mossy, amount: smoothstep(float(0.2), float(0.9), worldNormal.y).mul(0.3).add(0.05) as never }]));

  const random = new Random(3);
  const stones = new Sculpture();
  const seats = new Seats(2.1, 2);
  const strew = (x: number, z: number, radius: number, detail: number, seed: number, flatness = 0.65): void => {
    addStone(stones, [x, lie(x, z) + radius * 0.16, z], radius, detail, seed, flatness);
    seats.add(x, z, radius);
  };
  // Broken pieces keep to the great stones, the tree's roots and the edges of the path.
  for (const [index, [x, z, radius]] of ([
    [4.5, -7.75, 0.3], [2.95, -7.1, 0.17], [6.7, -8.7, 0.4], [1.62, -8.4, 0.2], [4.05, -7.4, 0.12], [-1.55, -3.3, 0.2], [-3.6, -3.05, 0.26], [-1.3, -3.75, 0.1], [-6.4, -9.9, 0.42], [-7, -10.6, 0.25],
    [-2.6, -10.2, 0.2], [1.9, -4.6, 0.16], [2.2, -4.85, 0.09], [8.6, -17, 0.8], [9.7, -17.8, 0.5], [10.4, -16.4, 0.35], [3.4, 6.2, 0.55], [4.3, 6.9, 0.3], [-3.8, 9.5, 0.8], [-2.9, 10.3, 0.35], [7.5, 13, 0.9], [-9.5, -21, 0.9], [-10.9, -21.6, 0.5], [-8.6, -20.2, 0.35]
  ] as const).entries()) strew(x, z, radius, radius > 0.25 ? 44 : 24, index + 51, 0.55 + (index * 0.37) % 0.35);
  for (let index = 0; index < 330; index += 1) {
    const z = -0.8 - 21 * random.next() ** 1.6;
    const x = pathAt(z) + random.around(1) * (index % 3 === 0 ? 0.35 : 0.75);
    if (clear(x, lie(x, z), z) < 1.02) continue;
    strew(x, z, 0.012 + 0.045 * random.next() ** 2.4, 9, index + 160);
  }
  const skin = wrapped(crust, 1.2, 1.6);
  let pebble = tinted(wrapped(rock, 1.3), piece.x.mul(0.45).add(0.6));
  pebble = crusted(pebble, skin, colonies(9, 61, smoothstep(float(0.35), float(0.95), worldNormal.y).mul(0.4).sub(0.25) as unknown as Float), 9, vec3(0.36, 0.33, 0.18) as unknown as Vec3);
  stage.add(stones.geometry(), await stage.coat(pebble, [{ ...mossy, amount: 0.22 }]));

  // Turf, thin under the tree and beside stones, trodden to earth along the path.
  let sod = ground(turf, 1.3);
  const hue = mix(vec3(0.95, 1, 0.8), vec3(1.55, 1.32, 0.85), smoothstep(float(-0.3), float(0.4), cloud(0.16, 23)));
  sod = tinted(sod, hue as unknown as Vec3);
  const earth = tinted(ground(loam, 1.5), vec3(1.55, 1.4, 1.2) as unknown as Vec3);
  const bare = smoothstep(float(0.32), float(0.68), max(paint.x.mul(0.8), paint.y).add(cloud(5, 3).mul(0.22)));
  sod = mixLayers(sod, earth, bare as unknown as Float);
  sod = tinted(sod, paint.x.mul(-0.4).add(1) as unknown as Float);
  const masks = (x: number, z: number): readonly [number, number, number, number] => {
    const great = z > -13 ? step(1.42, 0.98, clear(x, lie(x, z), z)) : 0;
    const roots = step(2.3, 0.6, Math.hypot(x - TREE[0], z - TREE[1])) * 0.75;
    return [Math.max(great, seats.near(x, z), roots), step(0.62, 0.26, beside(x, z)), 0, 0];
  };
  stage.add(terrain({ x: [-125, 125], z: [-150, 1.6] }, 640, 470, lie, 3.2, masks, 1.4), sod);
  stage.add(terrain({ x: [-125, 125], z: [125, 1.5] }, 400, 300, lie, 3, masks, 2.2), sod);

  meadow(stage, clear, seats);
  await woods(stage, timber);

  // The lake: still, and bright under the sun.
  const water = new MeshStandardNodeMaterial();
  const long = worldPosition.mul(vec3(0.16, 1, 1)) as unknown as Vec3;
  const lap = drift(0.16, 3, long).add(drift(0.55, 7, long).mul(0.6)).add(drift(1.7, 11, long).mul(0.35));
  const wind = cloud(0.02, 5).add(smoothstep(float(-62), float(-150), worldPosition.z).mul(-0.5)).add(0.25);
  water.colorNode = mix(vec3(0.03, 0.09, 0.12), vec3(0.1, 0.19, 0.23), smoothstep(float(-0.3), float(0.5), lap));
  water.emissiveNode = mix(vec3(0.05, 0.12, 0.16), vec3(0.75, 0.74, 0.6), smoothstep(float(0.12), float(0.62), lap.add(wind.mul(0.55))).mul(0.8));
  water.roughness = 0.35;
  stage.put(new Mesh(new PlaneGeometry(420, 200).rotateX(-Math.PI / 2).translate(0, LAKE, -150), water), false, false);

  stage.sky('#3079c6', '#c8dade', '#5a6a38', 0.95, { colour: '#ffedc4', direction: SUN, strength: 0.72, tightness: 85, veils: true }, { colour: '#fff8ea', shade: '#a3b6d2', amount: 0.85, seed: 5 });
  raiseHills(stage, { near: 105, far: 190, foot: -7.5, rise: 26, hills: 0.13, from: 62, to: -62, low: '#4a6030', high: '#8c9650', trees: 1500, treeMetres: 8.5, leaf: '#22351d', seed: 5, treesFrom: 0.03 });
  raiseHills(stage, { near: 195, far: 285, foot: -2, rise: 74, hills: 0.17, from: 62, to: -62, low: '#48634a', high: '#7d8f70', trees: 700, treeMetres: 11, leaf: '#243b31', seed: 9 });
  stage.sun('#ffdca6', 7, SUN, [-0.5, 0, -11], 19, 1.6, 0.045);
  stage.lamp('#ffe6c4', 9, [1.4, 2.6, -4.6], false);
  stage.fill('#a9c8ee', '#5d6b34', 0.9);
  stage.haze('#cfd6cc', 0.0044, 0.02, 8, 0.62);
  const away = new Vector3(...SUN).normalize();
  const shafts = ([[-3.2, 5.4, -10.6, 0.5], [-5.4, 5.8, -11.5, 0.42], [-1.6, 4.6, -11, 0.34], [-6.9, 4.9, -12.2, 0.38]] as const).map(([x, y, z, radius]): Shaft => {
    const run = (y - lie(x, z) + 0.6) / away.y;
    return { from: [x, y, z], to: [x - away.x * run, y - away.y * run, z - away.z * run], radius, colour: '#ffe0a4', strength: 0.085 };
  });
  stage.compose({ occlusionSamples: 5, occlusionScale: 0.5, exposure: 0.82, shadows: [0.94, 1, 1.05], highlights: [1.03, 1, 0.95], lift: [0.008, 0.013, 0.017], contrast: 1.1, saturation: 1.04, occlusion: 0.8, occlusionMetres: 0.35, bloom: 0.14, bloomThreshold: 1.1 }, {
    glows: [{ at: [away.x * 280, away.y * 280, away.z * 280], colour: '#ffe2a8', strength: 6.5, core: 4.5, reach: 17 }],
    shafts, mist: { colour: '#e9e0c4', density: 0.005, height: 2.4, level: LAKE, banks: 0.05 }
  });
}

/** Grass in tussocks, with flowers, ferns and low leaves where each would grow. */
function meadow(stage: SceneStage, clear: (x: number, y: number, z: number) => number, seats: Seats): void {
  const random = new Random(5);
  // Nearest, middling and far: the further off, the simpler a blade is drawn.
  const blades: [Blade[], Blade[], Blade[]] = [[], [], []];
  const round: [Blade[], Blade[], Blade[]] = [[], [], []];
  function* ahead(count: number, from: number, to: number): Generator<readonly [number, number, number]> {
    for (let index = 0; index < count; index += 1) {
      const z = 0.4 - from - (to - from) * random.next() ** 1.3;
      yield [random.around(1) * (-z * 1.02 + 1.6), z, 0];
    }
  }
  /** Behind and to either side the meadow runs on, more thinly sown. */
  function* beyond(count: number, from: number, to: number): Generator<readonly [number, number, number]> {
    for (const [x, z, away] of strewn(random, count, [0, 0.4], from, to, 1.15)) if (z > -0.7 || Math.abs(x) > -z * 1.02 + 1.6) yield [x, z, away];
  }
  const plant = (into: Blade[], places: Iterable<readonly [number, number, number]>, width: number, tall: number): void => {
    for (const [x, z] of places) {
      const thick = fractal(x * 0.8, 0, z * 0.8, 44, 3);
      if (random.next() > 0.8 + thick * 1.1) continue;
      // Tussocks share a height and a heading, so the field has shape and not just noise.
      const tussock = fractal(x * 1.6, 4, z * 1.6, 46, 2);
      const patch = fractal(x * 0.33, 7, z * 0.33, 48, 3);
      const trodden = step(0.3, 1.25, beside(x, z));
      if (random.next() > trodden * 1.5 + 0.02) continue;
      const shade = Math.hypot(x - TREE[0], z - TREE[1]);
      if (random.next() < step(2.6, 0.8, shade)) continue;
      const heading = 2.6 + tussock * 3 + random.around(1);
      let height = tall * random.between(0.6, 1.12) * (1 + tussock * 1.4 + patch * 1.5) * (0.3 + 0.7 * trodden) * (0.55 + 0.45 * step(1.5, 4, shade));
      const lean = random.between(0.12, 0.62);
      const y = lie(x, z);
      if (y < LAKE + 0.2) continue;
      if (z > -13) {
        const [tipX, tipZ] = [x + Math.cos(heading) * lean * height, z + Math.sin(heading) * lean * height];
        const gap = Math.min(clear(x, y, z), clear(tipX, y + height * 0.85, tipZ), clear((x + tipX) / 2, y + height * 0.5, (z + tipZ) / 2));
        if (gap < 1.03) continue;
        // It grows long where nothing can graze it.
        height *= 0.75 + 0.6 * step(1.02, 1.12, gap) * step(1.6, 1.2, gap) + 0.25 * step(1.2, 1.6, gap);
      }
      if (seats.near(x, z) > 0.72) continue;
      into.push({ root: [x, y - 0.02, z], height, heading, lean, width: width * random.between(0.7, 1.3), tone: Math.min(Math.max(random.next() * 0.7 + 0.14 + patch * 1.1, 0), 1) });
    }
  };
  plant(blades[0], ahead(105000, 1.1, 9), 0.0062, 0.27);
  plant(blades[1], ahead(92000, 7, 34), 0.0155, 0.32);
  plant(blades[2], ahead(44000, 30, 75), 0.046, 0.44);
  plant(round[0], beyond(190000, 0, 10), 0.0085, 0.27);
  plant(round[1], beyond(170000, 8, 34), 0.02, 0.33);
  plant(round[2], beyond(42000, 30, 75), 0.062, 0.46);
  const sward = { root: [0.045, 0.11, 0.03], middle: [0.17, 0.33, 0.06], tip: [0.36, 0.5, 0.13], dry: [0.55, 0.42, 0.17], dryness: 0.2, glow: 0.05, through: [0.42, 0.62, 0.1] } as const;
  for (const [index, rows] of [6, 4, 2].entries()) {
    plantGrass(stage, blades[index]!, { ...sward, rows }, index < 2);
    plantGrass(stage, round[index]!, { ...sward, rows }, false, [0, 0.4]);
  }

  const place = (x: number, z: number, size: number): Plant => ({ at: [x, lie(x, z) - 0.01, z], size, turn: random.between(0, 6.28), tilt: [random.around(0.22), random.around(0.22)] });
  const sown = (into: Plant[], cx: number, cz: number, spread: number, count: number, low: number, high: number): void => {
    // A few close families of unequal size, and strays between them.
    const families = Array.from({ length: 4 }, () => [cx + random.around(spread), cz + random.around(spread), random.between(0.12, 0.34) * spread] as const);
    for (let index = 0; index < count; index += 1) {
      const angle = random.between(0, 6.28);
      const [fx, fz, wide] = random.next() < 0.16 ? [cx, cz, spread * 1.5] as const : families[Math.floor(4 * random.next() ** 2)]!;
      const out = wide * random.next() ** 0.8;
      const [x, z] = [fx + Math.cos(angle) * out, fz + Math.sin(angle) * out];
      if (clear(x, lie(x, z) + 0.1, z) < 1.08 || beside(x, z) < 0.42 || seats.near(x, z) > 0.8) continue;
      into.push(place(x, z, random.between(low, high)));
    }
  };
  const [ferns, herbs, daisies, yellows, bells]: [Plant[], Plant[], Plant[], Plant[], Plant[]] = [[], [], [], [], []];
  for (const [x, z, spread, count] of [[-3.7, -4.5, 0.8, 9], [-1.7, -4.75, 0.6, 5], [4.6, -7.9, 1.2, 9], [2.3, -8.7, 0.8, 5], [-5.9, -10.4, 1.4, 12], [-2.9, -12.4, 1.3, 8], [6.6, -9.8, 1.2, 8], [2.75, -4.3, 0.5, 5]] as const) sown(ferns, x, z, spread, count, 0.75, 1.35);
  for (const [x, z, spread, count] of [[-1.7, -3, 0.9, 16], [2.2, -3.3, 1, 16], [1.7, -6.6, 1.2, 18], [-3, -7, 1.8, 24], [4.6, -7, 1.5, 18]] as const) sown(herbs, x, z, spread, count, 0.45, 0.95);
  for (const [x, z, spread, count] of [[2.5, -4.2, 0.7, 40], [2.0, -5.1, 0.3, 12], [-1.5, -6.1, 0.8, 44], [-3.6, -8, 1.3, 46], [6.4, -12, 2.5, 60], [0.9, -14, 1.6, 40]] as const) sown(daisies, x, z, spread, count, 0.24, 0.42);
  for (const [x, z, spread, count] of [[2.0, -2.75, 0.55, 20], [-2.5, -7.1, 0.9, 34], [5.4, -6.6, 1.1, 40], [-7, -8.4, 2, 60]] as const) sown(yellows, x, z, spread, count, 0.22, 0.4);
  for (const [x, z, spread, count] of [[-1.25, -2.9, 0.5, 18], [3.9, -5.1, 0.6, 26], [-4.4, -6.2, 0.9, 40], [4.9, -8, 1.5, 30]] as const) sown(bells, x, z, spread, count, 0.28, 0.48);
  const stem = { dark: [0.05, 0.12, 0.03], light: [0.2, 0.32, 0.08], through: [0.3, 0.45, 0.1] } as const;
  plantUndergrowth(stage, 'fern', ferns, { dark: [0.03, 0.085, 0.02], light: [0.055, 0.13, 0.022], through: [0.09, 0.16, 0.018] }, 61);
  plantUndergrowth(stage, 'herb', herbs, { dark: [0.03, 0.08, 0.02], light: [0.08, 0.16, 0.04], through: [0.08, 0.14, 0.02] }, 62);
  plantUndergrowth(stage, 'daisy', daisies, { ...stem, petal: [0.82, 0.8, 0.74], eye: [0.7, 0.42, 0.03] }, 63, 0.06);
  plantUndergrowth(stage, 'daisy', yellows, { ...stem, petal: [0.85, 0.55, 0.03], eye: [0.5, 0.24, 0.02] }, 64, 0.045);
  plantUndergrowth(stage, 'bell', bells, { ...stem, petal: [0.3, 0.2, 0.68], eye: [0.5, 0.4, 0.6] }, 65, 0.055);
}

/** The great tree, groves of its kind down the slope, and spruces on the far banks. */
async function woods(stage: SceneStage, timber: BakedSurface): Promise<void> {
  const bark = barkOf(timber);
  const great = growTree({
    trunk: 2.5, girth: 0.72, lean: [0.9, 0.2], limbs: 9, boughs: 6, twigs: 5, limbMetres: 4.7, boughMetres: 2.1, twigMetres: 1, gnarl: 1.1, leaves: 140, spray: 0.57, leafMetres: 0.09, around: 48, roots: 8, isMassed: true
  }, 77);
  const [x, z] = TREE;
  plantTrees(stage, great, [[x, lie(x, z), z, 0.94, 0.4]], { dark: [0.03, 0.075, 0.018], light: [0.17, 0.27, 0.05], through: [0.16, 0.25, 0.028], strength: 1.15 }, bark);

  const random = new Random(15);
  // Five habits: spreading, tall, forked low down, bent by the wind, and squat; each with its own bole, roots and lopsided crown.
  const habits: ReadonlyArray<Omit<TreeForm, 'leaves' | 'spray' | 'leafMetres' | 'around'>> = [
    { trunk: 2.3, girth: 0.25, lean: [0.45, 0.1], limbs: 6, boughs: 4, twigs: 3, limbMetres: 3, boughMetres: 1.45, twigMetres: 0.7, crown: 0.34, gnarl: 1, roots: 6, lopsided: [0.5, 0.28] },
    { trunk: 3.9, girth: 0.21, lean: [-0.3, 0.25], limbs: 9, boughs: 4, twigs: 2, limbMetres: 2.1, boughMetres: 1.15, twigMetres: 0.65, crown: 0.55, gnarl: 0.8, roots: 5, lopsided: [2.6, 0.18] },
    { trunk: 2.2, girth: 0.27, lean: [-0.5, -0.1], limbs: 8, boughs: 4, twigs: 2, limbMetres: 2.4, boughMetres: 1.35, twigMetres: 0.7, crown: 0.3, gnarl: 0.95, roots: 6, fork: { at: 0.36, towards: 0.3, metres: 2.7 } },
    { trunk: 3, girth: 0.22, lean: [1.35, 0.3], limbs: 7, boughs: 4, twigs: 3, limbMetres: 2.5, boughMetres: 1.3, twigMetres: 0.7, crown: 0.42, gnarl: 1.1, roots: 5, lopsided: [0.2, 0.42] },
    { trunk: 1.7, girth: 0.31, lean: [0.15, -0.35], limbs: 7, boughs: 4, twigs: 3, limbMetres: 3.3, boughMetres: 1.4, twigMetres: 0.7, crown: 0.36, gnarl: 1.3, roots: 7, lopsided: [3.6, 0.24] }
  ];
  // Those far off have fewer leaves, and larger.
  const grown = (kinds: readonly number[], leaves: number, spray: number, leafMetres: number, around: number): Tree[] =>
    kinds.map((kind) => growTree({ ...habits[kind]!, ...(around < 9 ? { twigs: 2 } : {}), leaves, spray, leafMetres, around }, 90 + kind));
  const young = grown([0, 1, 2, 3, 4], 82, 0.58, 0.145, 14);
  const distant = grown([0, 2, 3], 40, 0.6, 0.205, 10);
  const furthest = grown([1, 4, 0], 18, 0.66, 0.31, 7);
  type Place = readonly [number, number, number, number, number];
  const front: Place[] = [];
  for (const [cx, cz, spread, count] of [[-17, -29, 6, 9], [-26, -37, 8, 12], [-12, -47, 6, 8], [17, -33, 5, 7], [27, -42, 8, 12], [13, -58, 6, 7], [-34, -58, 12, 14], [38, -62, 12, 12]] as const) {
    for (let index = 0; index < count; index += 1) {
      const [tx, tz] = [cx + random.around(spread), cz + random.around(spread * 0.7)];
      if (lie(tx, tz) < LAKE + 0.4 || beside(tx, tz) < 2) continue;
      front.push([tx, lie(tx, tz) - 0.1, tz, random.between(0.85, 1.6), random.between(0, 6)]);
    }
  }
  // Only the nearest few are looked at closely.
  const byReach = front.map((place) => ({ place, away: Math.hypot(place[0], place[2]) })).sort((a, b) => a.away - b.away).map(({ place }) => place);
  const nearest = byReach.slice(0, 6);
  const groves = [
    ...young.map((tree, kind) => [tree, nearest.filter((_, index) => index % 5 === kind)] as const),
    ...distant.map((tree, kind) => [tree, byReach.slice(6).filter(([, , tz], index) => tz >= -36 && index % 3 === kind)] as const),
    ...furthest.map((tree, kind) => [tree, byReach.slice(6).filter(([, , tz], index) => tz < -36 && index % 3 === kind)] as const)
  ];
  // Behind the viewer, and on either hand, the same wood closes in along the top of the meadow.
  const [left, back, right]: Array<Array<readonly [number, number, number, number, number]>> = [[], [], []];
  for (const [into, cx, cz, spread, count] of [[left, -25, -3, 6, 6], [left, -36, -10, 8, 7], [back, -14, 21, 6, 6], [back, 9, 27, 7, 7], [back, -2, 40, 10, 7], [right, 26, 1, 6, 6], [right, 38, -8, 8, 7], [right, 26, 14, 5, 4]] as const) {
    for (let index = 0; index < count; index += 1) {
      const [tx, tz] = [cx + random.around(spread), cz + random.around(spread * 0.7)];
      if (beside(tx, tz) > 2) into!.push([tx, lie(tx, tz) - 0.1, tz, random.between(0.9, 1.7), random.between(0, 6)]);
    }
  }
  for (const [index, places] of [left!, back!, right!].entries()) {
    for (let part = 0; part < 3; part += 1) plantTrees(stage, part === 2 ? distant[index]! : young[(index * 2 + part * 2) % 5]!, places.filter((_, at) => at % 3 === part), { dark: [0.02, 0.055, 0.015], light: [0.1, 0.19, 0.035], through: [0.09, 0.14, 0.015], strength: 0.9, isFurrowed: true }, null, false);
  }
  for (const [index, places] of ([[[-31, 3, 11], [-35, -4, 13], [-28, 9, 9], [-42, 2, 14]], [[-7, 33, 11], [4, 37, 13.5], [15, 33, 10], [-19, 30, 12.5], [20, 26, 9]], [[33, 7, 12], [36, 0, 10], [42, -14, 13.5], [45, 5, 14]]] as const).entries()) {
    plantConifers(stage, places.map(([fx, fz, tall]) => [fx, lie(fx, fz) - 0.2, fz, tall] as const), '#35502a', 41 + index, false, 0, true, '#46621f', 0.3);
  }
  for (const [tree, places] of groves) {
    if (places.length > 0) plantTrees(stage, tree, places, { dark: [0.018, 0.05, 0.014], light: [0.06, 0.125, 0.025], through: [0.035, 0.055, 0.006], strength: 0.8, isFurrowed: true }, null, false);
  }

  const firs = ([[15.5, -23, 9], [19, -26, 11.5], [22.5, -24, 10], [17.5, -30, 8.5], [25, -31, 13], [-22, -26, 10], [-27, -30, 12.5], [-19, -35, 9], [30, -35, 12], [-33, -40, 13], [12.5, -40, 9.5]] as const)
    .map(([fx, fz, tall]) => [fx, lie(fx, fz) - 0.2, fz, tall] as const);
  plantConifers(stage, firs, '#35502a', 31, false, 0, true, '#46621f', 0.3);
}

/** Bark: deep plates that run up the trunk, mossed near the ground and on what faces up. */
function barkOf(timber: BakedSurface): Layer {
  let bark = tinted(carved(timber, 1.4, 1.2), vec3(0.5, 0.56, 0.6) as unknown as Vec3);
  // `local` is [metres along, radians round]: plates are long and narrow.
  const round = local.y;
  const at = vec3(sin(round).mul(4.2), local.x.mul(1.5), cos(round).mul(4.2)) as unknown as Vec3;
  const plates = abs(drift(1, 3, at)).add(abs(drift(2.3, 7, at)).mul(0.5)).toVar();
  const split = smoothstep(float(0.2), float(0.02), plates).toVar();
  bark = raise(tinted(bark, split.mul(-0.72).add(1.12) as unknown as Float), split.mul(-0.028).add(drift(24, 5).mul(0.003)) as unknown as Float);
  const green = smoothstep(float(0.1), float(0.55), cloud(1.6, 33).add(worldNormal.y.mul(0.35)).add(smoothstep(float(2.4), float(0), worldPosition.y).mul(0.25)));
  bark = { ...bark, colour: mix(bark.colour, vec3(0.07, 0.1, 0.025).mul(cloud(9, 5).mul(0.5).add(1)), green.mul(0.7)) as unknown as Vec3, roughness: float(0.95) as unknown as Float };
  return bark;
}
