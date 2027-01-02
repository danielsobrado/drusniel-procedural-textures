import { Matrix4, Vector3 } from 'three/webgpu';
import { float, mix, smoothstep, vec3 } from 'three/tsl';
import type { Float, Vec3 } from '../surface/nodes/types';
import { flakes, plume, veil } from './air';
import { BEAM, moved, timberBetween } from './carpentry';
import { addTube, addTurned } from '../shapes/tubes';
import { plantGrass, type Blade } from './grass';
import { Yard, buildHouse, lantern, raiseYard, slopes, type House } from './homestead';
import { plantConifers, raiseHills, shadeOf } from './horizon';
import { calmed, cloud, drift, ground, paint, raise, tinted, worldNormal, wrapped } from './layers';
import { Random, fractal, smoothstep as step } from '../shapes/noise';
import { Sculpture, addBlock, addBoulder, addSnowCap, addStone, groundAndPatch, terrain, type BlockStyle } from '../shapes/sculpture';
import type { SceneStage, Triple } from './stage';
import { woodpile } from './stores';

const SUN = [-0.95, 0.24, -0.62] as const;
const HUT = [3.35, -12.4] as const;
const HUT_YAW = -0.5;
/** Drifted snow, rolled round at its edges. */
const PILLOW: BlockStyle = { bevel: 0.1, bevelSteps: 7, spacing: 0.05, lumps: 0.05, lumpMetres: 0.65, chips: 0.012, chipMetres: 0.2 };

interface Rock { x: number; z: number; radius: number; flatness: number }

const ROCKS: readonly Rock[] = [
  { x: 2.75, z: -2.6, radius: 0.52, flatness: 0.72 }, { x: 3.45, z: -2.95, radius: 0.27, flatness: 0.85 }, { x: 2.15, z: -2.25, radius: 0.13, flatness: 0.8 },
  { x: -3.1, z: 8.4, radius: 0.75, flatness: 0.75 }, { x: -2.1, z: 9.1, radius: 0.32, flatness: 0.8 }, { x: 5.4, z: 12.6, radius: 1, flatness: 0.7 },
  { x: -5.6, z: -9.6, radius: 0.7, flatness: 0.8 }, { x: 8.6, z: -9.5, radius: 0.85, flatness: 0.75 }, { x: 9.6, z: -8.7, radius: 0.4, flatness: 0.7 }, { x: -1.4, z: -15.5, radius: 0.5, flatness: 0.7 }
];
/** A fence from the edge of the wood to the corner of the hut. */
const POSTS = [[-6.9, -5.1, 0.85], [-5.6, -6, 0.9], [-4.3, -6.9, 0.8], [-3.1, -7.8, 0.95], [-2, -8.8, 0.78], [-0.95, -9.8, 0.95], [-0.05, -10.75, 0.9]] as const;

/** The way someone walked from here to the door. */
function trail(share: number): readonly [number, number] {
  const z = 1 - 11.2 * share;
  return [0.45 - 0.75 * Math.sin(share * 3.3) * (1 - share * 0.4) + 1.35 * Math.max(share, 0) ** 2.2, z];
}

/** They came from beyond where the viewer stands. */
const PRINTS = Array.from({ length: 78 }, (_, step) => {
  const index = step - 48;
  const share = (index + 0.5) / 30;
  const [x, z] = trail(share);
  const [ax, az] = trail(share + 0.01);
  const length = Math.hypot(ax - x, az - z);
  const [hx, hz] = [(ax - x) / length, (az - z) / length];
  const side = (index % 2 === 0 ? 1 : -1) * (0.13 + 0.03 * fractal(index * 0.7, 1, 0, 5, 2));
  return { x: x - hz * side, z: z + hx * side, hx: hx + 0.14 * Math.sign(side) * -hz, hz: hz + 0.14 * Math.sign(side) * hx };
});

/** Boulders, stumps and a bush the winter has covered: [x, z, reach, height]. */
const MOUNDS = [[-2.6, -0.7, 0.85, 0.3], [4.9, -1.2, 1.15, 0.4], [-7.6, -2.4, 1.4, 0.5], [6.6, -5.9, 1.2, 0.45], [-3.7, -9.6, 1, 0.4], [-9.4, -8, 1.8, 0.7], [11.8, -10.5, 1.9, 0.7], [1.9, 5.6, 0.8, 0.25], [-5.5, 6.8, 1.3, 0.5], [7.8, 4.2, 1.5, 0.55]] as const;
/** The great spruce stands in a well its boughs have kept open. */
const SPRUCE = [-3.75, -4.6] as const;

/** The lie of the snow before anything stood in it: a rise to the hut, long swells, and ridges the wind has cut. */
function swell(x: number, z: number): number {
  let height = 0.85 * step(-4, -11.5, z) * step(-5, 1.5, x) + fractal(x * 0.17, 0, z * 0.2, 71, 3, 0.45) * 0.55 + Math.max(-z - 16, 0) * 0.03 + Math.max(z - 9, 0) * 0.05;
  // Steep on the lee side, long on the other, and broken into lenses.
  const run = (x * 0.75 + z * 0.55) * 0.62 + fractal(x * 0.4, 1, z * 0.4, 73, 3) * 1.5;
  const wave = run - Math.floor(run);
  const lens = step(-0.02, 0.34, fractal(x * 0.32, 5, z * 0.45, 75, 2)) * step(0.35, 1.2, Math.hypot((x - 0.3) * 0.9, 0));
  height += step(0, 0.82, wave) ** 1.4 * step(1, 0.86, wave) * lens * 0.23;
  // Smaller blades of packed snow lie across them, sharp to windward.
  const blade = (x * 0.62 + z * 0.95) * 1.35 + fractal(x * 0.9, 6, z * 0.6, 79, 3) * 1.7;
  const cut = blade - Math.floor(blade);
  height += step(0, 0.7, cut) * step(1, 0.78, cut) * step(0.05, 0.4, fractal(x * 0.45, 8, z * 0.6, 81, 2)) * 0.075;
  // Things lie buried here and there.
  for (const [mx, mz, reach, high] of MOUNDS) {
    const near = Math.hypot((x - mx) * 0.86 + (z - mz) * 0.25, (z - mz) * 1.15 - (x - mx) * 0.12) / reach;
    if (near < 1.6) height += high * step(1.45, 0.1, near + 0.22 * fractal(x * 0.9, 4, z * 0.9, 83, 2)) ** 1.3;
  }
  return height + fractal(x * 1.1, 2, z * 2, 77, 4, 0.45) * 0.035;
}

function lie(x: number, z: number): number {
  let height = swell(x, z);
  let raised = 0;
  for (const { x: cx, z: cz, radius } of ROCKS) {
    const [dx, dz] = [(x - cx) / radius, (z - cz) / radius];
    const away = Math.hypot(dx, dz);
    if (away > 8) continue;
    const lee = dx * 0.93 - dz * 0.36;
    const collar = step(2.4, 0.7, away) * (0.4 + 0.18 * lee / Math.max(away, 0.3));
    const tail = step(-0.2, 1, lee) * step(7, 1, lee) * step(1.05 - lee * 0.07, 0.15, Math.abs(dx * 0.36 + dz * 0.93)) * 0.4;
    raised = Math.max(raised, Math.max(collar, tail) * radius);
  }
  // Snow heaps along the hut's walls, but not before its door.
  const [dx, dz] = [x - HUT[0], z - HUT[1]];
  const [u, v] = [dx * Math.cos(HUT_YAW) - dz * Math.sin(HUT_YAW), dx * Math.sin(HUT_YAW) + dz * Math.cos(HUT_YAW)];
  const wall = Math.max(Math.abs(u) - 2.2, Math.abs(v) - 2.8);
  raised = Math.max(raised, step(1.5, -0.1, wall) * (0.72 + 0.5 * fractal(x * 0.55, 3, z * 0.55, 85, 2)) * (v > 2.2 ? 0.22 + 0.78 * step(0.55, 1.25, Math.abs(u + 0.55)) : 1));
  // Along the fence the wind has dropped its load, deep in the middle of a bay and scooped out round the posts.
  for (let bay = 0; bay < POSTS.length - 1; bay += 1) {
    const [a, b] = [POSTS[bay]!, POSTS[bay + 1]!];
    const [ex, ez] = [b[0] - a[0], b[1] - a[1]];
    const long = Math.hypot(ex, ez);
    const share = ((x - a[0]) * ex + (z - a[1]) * ez) / (long * long);
    if (share < -0.02 || share > 1.02) continue;
    const lee = ((x - a[0]) * ez - (z - a[1]) * ex) / long;
    const deep = 0.36 + 0.3 * fractal(x * 0.6, 7, z * 0.6, 89, 2);
    raised = Math.max(raised, deep * (lee < 0 ? step(-0.95, 0, lee) : step(2, 0, lee)) * (0.55 + 0.45 * Math.sin(Math.min(Math.max(share, 0), 1) * Math.PI)));
  }
  const well = Math.hypot(x - SPRUCE[0], z - SPRUCE[1]);
  if (well < 3) raised += 0.2 * Math.exp(-(((well - 1.65) / 0.5) ** 2)) - 0.12 * step(1.3, 0.4, well);
  for (const [px, pz] of POSTS) raised = Math.max(raised, 0.16 * step(0.5, 0.05, Math.hypot(x - px, z - pz)));
  height += raised;
  for (const print of PRINTS) {
    const [px, pz] = [x - print.x, z - print.z];
    if (Math.abs(px) > 0.34 || Math.abs(pz) > 0.34) continue;
    const [long, wide] = [px * print.hx + pz * print.hz, -px * print.hz + pz * print.hx];
    const from = Math.hypot(long / 0.165, wide / (0.075 + 0.012 * long / 0.16));
    height -= 0.1 * step(1.25, 0.72, from) * (0.85 + 0.25 * step(-0.05, 0.1, long)) - 0.012 * Math.exp(-(((from - 1.5) / 0.3) ** 2));
  }
  // Between the prints the snow has been kicked and dragged a little.
  const [tx] = trail((1 - z) / 11.2);
  return height - 0.03 * step(0.42, 0.1, Math.abs(x - tx)) * step(1.5, -10, z) + fractal(x * 9, 3, z * 9, 87, 2) * 0.012 * step(0.45, 0.15, Math.abs(x - tx));
}

/** A snowbound watch hut at the end of a winter's day: a lit window, a laden spruce, and one line of tracks to the door. */
export async function snow(stage: SceneStage): Promise<void> {
  const [drifted, crag, timber, loam] = [await stage.bake('norse-drift', 2048), await stage.bake('norse-crag', 1024), await stage.bake('norse-timber', 2048), await stage.bake('norse-loam', 512)];
  stage.view({ position: [0.2, 1.75, 3], yaw: -1, pitch: 1.5, fov: 58, orbit: { ahead: 3.2, far: 1.2 } });
  const random = new Random(88);

  // Wind has carved some reaches into ripples and left others smooth as poured cream.
  const scoured = smoothstep(float(-0.1), float(0.45), cloud(0.33, 7).add(cloud(1.3, 11).mul(0.25)));
  let white = calmed(ground(drifted, 1.1), scoured.mul(1).add(0.15) as unknown as Float);
  white = tinted(white, mix(vec3(0.88, 0.94, 1.03), vec3(1.01, 1, 0.985), smoothstep(float(-0.35), float(0.4), cloud(0.4, 3))) as unknown as Vec3);
  const grain = drift(160, 5).mul(0.0003).add(drift(330, 9).mul(0.0002)).add(cloud(2.2, 21).mul(0.01));
  white = raise({ ...white, occlusion: mix(float(1), white.occlusion, 0.5) as unknown as Float }, grain as unknown as Float);
  for (const part of groundAndPatch({ x: [-60, 60], z: [-75, 3.2] }, [1000, 760], 2.4, { x: [-4.5, 5], z: [-8, 3.2] }, [900, 1060], lie)) stage.add(part, white);
  const plant = (list: ReadonlyArray<readonly [number, number, number]>): Array<readonly [number, number, number, number]> => list.map(([x, z, tall]) => [x, lie(x, z) - 0.2, z, tall] as const);
  // The wood the walker came out of: left of the viewer, behind, and to the right.
  const wood = [
    plant([[-13.5, 1.5, 9], [-11.2, -3.6, 6.2], [-17, -2.5, 11.5], [-19.5, 5, 10], [-15.5, 8, 7.5], [-24, 0, 12.5], [-23, 10, 11], [-9.6, 5.4, 2.1]]),
    plant([[-5.6, 13.5, 7.8], [-9.5, 17, 10.5], [-3.4, 19.5, 9.4], [6.2, 16.5, 8.8], [9.6, 21, 11.5], [3.4, 25, 10], [-12.5, 23, 12], [-1.4, 28, 11.5], [2.7, 12.4, 1.4], [14, 15, 9.6]]),
    plant([[14.2, 2.6, 8.6], [12.4, -3.4, 5.2], [18.5, -1.5, 11], [17, 7.5, 9.8], [22.5, 3.5, 12.4], [20, -8, 9], [25, -5, 11.5], [11.6, 6.8, 1.9]])
  ];
  const shade = shadeOf(wood.flat(), SUN);
  const shaded = tinted(white, mix(vec3(1), vec3(0.62, 0.7, 0.82), paint.x) as unknown as Vec3);
  const masks = (x: number, z: number): readonly [number, number, number, number] => [shade(x, z), 0, 0, 0];
  stage.add(terrain({ x: [-75, 75], z: [80, 2.9] }, 420, 300, (x, z) => lie(x, z) - (Math.abs(x - 0.5) < 3.2 && z < 18.4 && z > 3.4 ? 0.4 : 0), 2.4, masks, 2.2), shaded, false);
  stage.add(terrain({ x: [-3, 4], z: [18.8, 3.1] }, 300, 620, lie, 1, masks), shaded, false);

  const [stones, caps, ice] = [new Sculpture(), new Sculpture(), new Sculpture()];
  for (const [index, rock] of ROCKS.entries()) {
    const at = [rock.x, swell(rock.x, rock.z) + rock.radius * 0.5, rock.z] as const;
    const detail = Math.round(rock.radius * 130 + 35);
    addStone(stones, at, rock.radius, detail, index + 311, rock.flatness);
    addSnowCap(caps, at, rock.radius, detail, index + 311, rock.flatness, 0.035 + rock.radius * 0.11, 0.52);
  }
  const bare = tinted(wrapped(crag, 1.5, 1.4), cloud(2.4, 3).mul(0.5).add(1.05) as unknown as Float);
  const rime = smoothstep(float(0.3), float(0.8), worldNormal.y.mul(0.5).add(cloud(5, 5).mul(0.5)).add(bare.height.sub(0.5).mul(-0.5)));
  stage.add(stones.geometry(), { ...bare, colour: mix(bare.colour, vec3(0.6, 0.65, 0.72), rime.mul(0.5)) as unknown as Vec3 });

  const yard = new Yard();
  const ground0 = swell(...HUT) - 0.05;
  const house: House = {
    at: [HUT[0], ground0, HUT[1]], yaw: HUT_YAW, width: 4.4, depth: 5.6, wall: 2.15, rise: 2.35, plinth: 0.35, walls: 'logs', roof: 'bare', over: [0.7, 0.55], coarse: 1.15, seed: 211,
    openings: [{ face: 'front', x: -0.55, y: 0.3, width: 0.95, height: 1.7, isDoor: true }, { face: 'front', x: 1.15, y: 0.98, width: 0.66, height: 0.68, light: 1, shutters: true }, { face: 'left', x: 0.5, y: 0.98, width: 0.6, height: 0.62, light: 1 }]
  };
  buildHouse(yard, house);
  const frame = new Matrix4().makeRotationY(HUT_YAW).setPosition(...house.at as Triple);
  for (const [index, { matrix, run, long }] of slopes(frame, house).entries()) {
    // A winter's falls lie on the roof, thicker towards the eave, where they have crept over the edge.
    addBlock(caps, matrix.clone().multiply(new Matrix4().makeRotationX(0.035).setPosition(0, run / 2 - 0.08, 0.2)), [long + 0.14, run + 0.24, 0.36], { ...PILLOW, bevel: 0.16, lumps: 0.075, lumpMetres: 0.9 }, 230 + index);
    let x = -long / 2 + 0.1;
    while (x < long / 2) {
      const cluster = fractal(x * 0.9, index, 0, 233, 2);
      const drop = random.between(0.08, 0.3) * (1 + cluster * 2.2);
      if (cluster > -0.12) {
        const top = new Vector3(x, -0.12 + random.around(0.03), 0.1).applyMatrix4(matrix);
        addTurned(ice, moved(top.x, top.y - drop, top.z), [[0, 0], [0.004, drop * 0.1], [0.009, drop * 0.45], [0.02, drop], [0.01, drop + 0.05]], { around: 9, lumps: 0.003, lumpMetres: 0.05 }, 240 + Math.round(x * 30));
      }
      x += random.between(0.05, 0.17);
    }
  }
  addBlock(caps, frame.clone().multiply(moved(0, house.wall + house.rise + 0.24, 0)), [0.62, 0.3, house.depth + 1.5], { ...PILLOW, bevel: 0.14 }, 236);
  addBlock(caps, frame.clone().multiply(moved(1.15, 0.98 + 0.02, 2.95)), [0.86, 0.17, 0.2], { ...PILLOW, bevel: 0.075, lumps: 0.045, lumpMetres: 0.24 }, 237);
  // Snow has lodged on the ledges: the beam over the door, the shutters, the ends of the logs.
  addBlock(caps, frame.clone().multiply(moved(-0.55, 2.12, 2.93)), [1.24, 0.12, 0.17], { ...PILLOW, bevel: 0.055, lumps: 0.035, lumpMetres: 0.25 }, 238);
  addBlock(caps, frame.clone().multiply(moved(1.15, 1.75, 2.92)), [0.92, 0.1, 0.15], { ...PILLOW, bevel: 0.045, lumps: 0.03, lumpMetres: 0.22 }, 239);
  addBlock(caps, frame.clone().multiply(moved(-2.27, 1.06, 0.5)), [0.18, 0.15, 0.74], { ...PILLOW, bevel: 0.065, lumps: 0.04, lumpMetres: 0.22 }, 240);
  const spot = (x: number, y: number, z: number): Triple => {
    const point = new Vector3(x, y, z).applyMatrix4(frame);
    return [point.x, point.y, point.z];
  };
  // Where the logs cross at the corners their ends stand proud, and a thin streak has settled in the notch over some of them.
  for (const side of [-1, 1]) for (let row = 0; row < 7; row += 1) {
    const own = new Random(2410 + side * 40 + row);
    const [much, long, off] = [own.next(), own.between(0.13, 0.21), own.around(0.015)];
    if (much < 0.4) continue;
    addBlock(caps, frame.clone().multiply(new Matrix4().makeRotationZ(own.around(0.05)).setPosition(side * (2.42 - long / 2) + off, 0.692 + row * 0.2418, 2.785)), [long, 0.028 + 0.022 * much, 0.1], { ...PILLOW, bevel: 0.012 + 0.009 * much, lumps: 0.014, lumpMetres: 0.09 }, 2420 + side * 40 + row);
  }
  lantern(stage, yard, spot(0.32, 1.98, 3.0), 0.17, 10, 250, true);
  timberBetween(yard.wood, spot(0.32, 2.03, 2.75), spot(0.32, 2.03, 3.08), 0.045, 0.05, 251, { ...BEAM, spacing: 0.05, bevel: 0.01 });
  stage.lamp('#ff9a4a', 5, spot(1.15, 1.25, 3.3), false);
  woodpile(yard, frame.clone().multiply(new Matrix4().makeRotationY(-Math.PI / 2).setPosition(-2.75, 0.35, -0.9)), 1.9, 0.85, 0.42, 260);
  addBlock(caps, frame.clone().multiply(moved(-2.52, 1.3, -0.9)), [0.56, 0.24, 1.95], { ...PILLOW, bevel: 0.1 }, 261);
  plume(stage, [spot(0.4, 0, -1.2)[0], ground0 + 4.7, spot(0.4, 0, -1.2)[2]], 6.5, 3.6, [0.52, 0.5, 0.55], 0.4, 5);

  // What shows of a fence, each post under its own cap.
  for (const [index, [x, z, tall]] of POSTS.entries()) {
    const y = swell(x, z);
    const lean = random.around(0.09);
    addTube(yard.wood, [-0.2, 0.4, 1].map((t) => new Vector3(x + lean * t, y + tall * t, z + lean * 0.4 * t)), () => 0.062, { around: 18, sawn: true, lumps: 0.012, lumpMetres: 0.16, flutes: 0.04, fluteCount: 5 }, 270 + index);
    // What lies on a post sits flat on its sawn top and hangs a little over the lee side: a low cushion on one, a leaning peak on the next.
    const [wide, high] = [random.between(0.092, 0.118), random.between(0.11, 0.175)];
    const peak = 0.5 * fractal(index * 1.7, 2, 0, 283, 2);
    addBoulder(caps, new Matrix4().makeRotationZ(random.around(0.09)).multiply(new Matrix4().makeScale(wide, high, wide)).setPosition(x + lean + 0.01, y + tall - 0.004, z + lean * 0.4 + 0.008), 28, ([dx, dy, dz]) => {
      const under = 0.12 + 0.3 * Math.max(dx * 0.93 - dz * 0.36, 0);
      const lump = 1 + 0.2 * fractal(dx * 0.9, dy * 0.9, dz * 0.9, 280 + index, 2) + peak * dx * Math.max(dy, 0);
      return dy < 0 ? Math.min(lump, under / Math.max(-dy, 0.02)) : lump;
    }, 280 + index);
  }
  for (const [from, to, high] of [[0, 1, 0.3], [0, 1, 0.62], [1, 2, 0.32], [1, 2, 0.64], [2, 3, 0.6], [3, 4, 0.3], [3, 4, 0.58], [4, 5, 0.33], [5, 6, 0.3], [5, 6, 0.65]] as const) {
    const [a, b] = [POSTS[from], POSTS[to]];
    const [start, end] = [[a[0], swell(a[0], a[1]) + high, a[1]], [b[0], swell(b[0], b[1]) + high * (from === 4 || from === 2 ? 0.45 : 1), b[1]]] as const;
    timberBetween(yard.wood, start, end, 0.06, 0.09, 290 + from * 7 + Math.round(high * 10), { ...BEAM, spacing: 0.04, bevel: 0.02 });
    // What lies on a rail is a ragged ridge, thick by the posts, thin or fallen away between.
    const seed = 292 + from * 7 + Math.round(high * 10);
    const path = Array.from({ length: 40 }, (_, step) => new Vector3(...start).lerp(new Vector3(...end), 0.02 + 0.96 * step / 39));
    const depth = (t: number): number => 0.052 + 0.03 * Math.abs(t * 2 - 1) ** 3 + 0.075 * fractal(t * 3.1, seed, 0, 93, 3);
    for (let head = 0; head < path.length;) {
      let tail = head;
      while (tail < path.length && depth(tail / 39) > 0.024) tail += 1;
      if (tail - head > 3) {
        const [first, count] = [head, tail - head - 1];
        const slope = (t: number): number => depth((first + t * count) / 39) * Math.min(1, Math.sin(Math.min(Math.max(t, 0.01), 0.99) * Math.PI) * 3.2) ** 0.5;
        addTube(caps, path.slice(head, tail).map((point, step) => point.clone().setY(point.y + 0.042 + slope(step / count) * 0.62)), slope, { around: 14, lumps: 0.012, lumpMetres: 0.11, flat: 1.15 }, seed);
      }
      head = Math.max(tail, head + 1);
    }
  }
  await raiseYard(stage, yard, { timber, stone: crag, loam }, {
    wood: [{ layer: 'snow', amount: smoothstep(float(-0.3), float(0.5), cloud(1.6, 93)).mul(smoothstep(float(0.3), float(0.75), worldNormal.y)).mul(0.5) as never }, { layer: 'frost', amount: 0.3 }], stone: [{ layer: 'snow', amount: 0.5 }], woodTint: [0.72, 0.68, 0.66]
  });
  const settled = raise(calmed(wrapped(drifted, 0.6), float(0.3) as unknown as Float), cloud(7, 13).mul(0.004).add(drift(160, 5).mul(0.0003)) as unknown as Float);
  stage.add(caps.geometry(), { ...settled, occlusion: float(1) as unknown as Float });
  stage.add(ice.geometry(), (material) => {
    material.colorNode = mix(vec3(0.42, 0.55, 0.68), vec3(0.8, 0.87, 0.93), smoothstep(float(-0.3), float(0.4), cloud(14, 5)));
    material.roughness = 0.12;
  });

  // Not every tree lived: snapped trunks, with snow on what boughs they have left.
  const [wood0, laden] = [new Sculpture(), new Sculpture()];
  for (const [index, [x, z, tall, lean, girth]] of ([[11.4, -7.2, 0.95, 0.04, 0.24], [-8.8, 7.4, 0.8, -0.05, 0.2]] as const).entries()) {
    const own = new Random(700 + index);
    const y = lie(x, z);
    const trunk = [-0.4, tall * 0.25, tall * 0.5, tall * 0.75, tall].map((up, at) => new Vector3(x + lean * up + own.around(0.04) * at, y + up, z + own.around(0.05) * at));
    addTube(wood0, trunk, (t) => girth * (1 - t * 0.62), { around: 16, lumps: 0.03, lumpMetres: 0.3, flutes: 0.12, fluteCount: 6, sawn: true }, 710 + index);
    for (let bough = 0; bough < tall * 9; bough += 1) {
      const t = own.between(0.28, 0.97);
      const angle = bough * 2.4 + own.around(0.5);
      const long = (1 - t * 0.6) * own.between(0.15, 1.25) * Math.min(tall * 0.3, 1);
      const from = new Vector3(x + lean * tall * t, y + tall * t, z);
      const at = (s: number): Vector3 => from.clone().add(new Vector3(Math.cos(angle) * long * s, long * (0.12 * s - 0.5 * s * s), Math.sin(angle) * long * s));
      addTube(wood0, [at(0), at(0.5), at(1)], (s) => 0.024 - s * 0.017, { around: 7, lumps: 0.006, lumpMetres: 0.1 }, 730 + index * 30 + bough);
      if (long > 0.3 && own.next() < 0.7) addTube(laden, [0.1, 0.3, 0.5, 0.75].map((s) => at(s).add(new Vector3(0, 0.035, 0))), (s) => 0.034 * Math.sin(Math.min(s * 0.9 + 0.08, 1) * Math.PI) ** 0.5 + 0.003, { around: 8, lumps: 0.01, lumpMetres: 0.08 }, 900 + index * 30 + bough);
    }
    addTube(laden, [0, 1].map((s) => new Vector3(x + lean * tall, y + tall - 0.03 + s * 0.12, z)), (s) => girth * 0.45 * (1 - s * 0.6), { around: 12, lumps: 0.02, lumpMetres: 0.1, sawn: true }, 960 + index);
  }
  stage.add(wood0.geometry(), await stage.coat(tinted(wrapped(timber, 1.2), vec3(0.34, 0.36, 0.4) as unknown as Vec3), [{ layer: 'snow', amount: 0.35 }, { layer: 'frost', amount: 0.4 }]));
  stage.add(laden.geometry(), { ...settled, occlusion: float(1) as unknown as Float });

  // Last summer's grass stands through the crust in the lee of things.
  const straws: Blade[] = [];
  for (const [cx, cz, spread, count] of [[2.1, -3.0, 0.45, 60], [-3.2, -7.6, 0.4, 40], [-1.1, -9.6, 0.4, 36], [-2.2, -1.6, 0.35, 46], [3.6, -4.6, 0.5, 34], [1.5, -0.9, 0.2, 22], [8, -9, 0.7, 40], [-2.6, 7.9, 0.6, 60], [4.6, 11.7, 0.7, 60], [2.4, 6.4, 0.4, 36]] as const) {
    for (let index = 0; index < count; index += 1) {
      const [angle, out] = [random.between(0, 6.28), spread * random.next() ** 0.8];
      const [x, z] = [cx + Math.cos(angle) * out, cz + Math.sin(angle) * out * 0.7];
      straws.push({ root: [x, lie(x, z) - 0.03, z], height: random.between(0.1, 0.38), heading: 0.3 + random.around(0.9), lean: random.between(0.2, 0.9), width: 0.0045, tone: random.next() });
    }
  }
  plantGrass(stage, straws, { root: [0.16, 0.11, 0.06], middle: [0.3, 0.21, 0.11], tip: [0.45, 0.33, 0.18], dry: [0.5, 0.38, 0.22], dryness: 0.6, glow: 0.02, through: [0.4, 0.26, 0.1] });

  plantConifers(stage, plant([[-3.75, -4.6, 6.4]]), '#3a5145', 60, true, 0.7, true, undefined, 1);
  for (const [index, part] of wood.entries()) plantConifers(stage, part, '#38504a', 91 + index * 7, false, 0.7, true);
  plantConifers(stage, plant([[-7.4, -11, 5.2], [-10.4, -15, 11.8], [-5.2, -17.5, 3.1], [9.6, -15.5, 7.4], [12.4, -18, 13], [8.1, -21.5, 5.8], [-13.5, -19, 8.2], [-2.7, -23, 9.6], [15.8, -20.5, 4.6], [1.2, -26, 12], [-6.6, -11.8, 1.6], [8.3, -16.4, 2.4], [13.6, -16.6, 3.2], [-11.6, -13.6, 2.7], [-4.3, -18.4, 6.4], [17.5, -25, 11.5]]), '#38504a', 71, true, 0.7, true);

  stage.sky('#2f5f9e', '#e9b58e', '#8f9bb0', 0.62, { colour: '#ffc27e', direction: SUN, strength: 0.95, tightness: 11, veils: true }, { colour: '#ffd9bb', shade: '#7284a6', amount: 0.85, seed: 12 });
  raiseHills(stage, { near: 48, far: 95, foot: 0, rise: 13, hills: 0.12, from: 65, to: -65, low: '#9fb0c8', high: '#d9dfe8', trees: 440, treeMetres: 9, leaf: '#1f2e34', seed: 51, snow: 0.3, isMixed: true });
  raiseHills(stage, { near: 130, far: 250, foot: 0, rise: 92, hills: 0.09, from: 65, to: -65, low: '#6d7f9c', high: '#e6e3e6', trees: 420, treeMetres: 11, leaf: '#2c3c46', seed: 57, snow: 0.1, isMixed: true });
  stage.sun('#ffb27a', 4.6, SUN, [0.5, 0.5, -6.5], 13, 2.2);
  stage.fill('#86a9df', '#8090b0', 0.55);
  stage.haze('#b9b4c0', 0.009, 0.02, 8, 0.6);
  veil(stage, [2, 1.4, -17], 34, 2, [0.9, 0.78, 0.7], 0.22, 5);
  flakes(stage, 380, 1.5, 16, 0.013, [1, 0.96, 0.92], 7);
  stage.compose({
    exposure: 0.92, shadows: [0.93, 1, 1.08], highlights: [1.03, 1, 0.96], lift: [0.006, 0.011, 0.022], contrast: 1.08, saturation: 1.04, bloom: 0.13, bloomThreshold: 1.3, occlusionMetres: 0.3, occlusion: 0.8, occlusionSamples: 8, vignette: 0.2
  }, { glows: yard.glows, mist: { colour: '#d8bfb4', density: 0.012, height: 1, level: 0.4, banks: 0.12 } });
}
