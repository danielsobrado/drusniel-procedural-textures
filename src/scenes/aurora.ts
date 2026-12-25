import { Matrix4, Vector3 } from 'three/webgpu';
import { dot, float, fract, max, mix, screenCoordinate, sin, smoothstep, vec2, vec3 } from 'three/tsl';
import type { Float, Vec3 } from '../surface/nodes/types';
import { plume } from './air';
import { BEAM, moved, timberBetween, turned } from './carpentry';
import { addCrag } from './crags';
import { blow } from './dust';
import { FIRE, flame } from './flame';
import { addTube, addTurned, curve } from './forms';
import { plantGrass, type Blade } from './grass';
import { Yard, buildHouse, lantern, raiseYard, slopes, type House } from './homestead';
import { plantConifers, raiseHills } from './horizon';
import { calmed, carved, cloud, drift, ground, mixLayers, paint, raise, tinted, wear, worldNormal, worldPosition, wrapped } from './layers';
import { Random, fractal, smoothstep as step } from './noise';
import { Sculpture, addBlock, addSnowCap, addStone, groundAndPatch, terrain, type BlockStyle } from './shapes';
import type { SceneStage, Triple } from './stage';
import { woodpile } from './stores';
import { addLimbs, addTrunk, type Trunk } from './wildwood';

const MOON = [-0.42, 0.72, -0.3] as const;
const HALL = [5.2, -14.6] as const;
const HALL_YAW = -0.55;
const PILLOW: BlockStyle = { bevel: 0.1, bevelSteps: 7, spacing: 0.06, lumps: 0.05, lumpMetres: 0.65, chips: 0.012, chipMetres: 0.2 };

/** The frozen stream, from the ice cliff past the hall to the viewer's left hand. */
const streamAt = (z: number): number => -1.5 + 1.5 * Math.sin(z * 0.24 + 0.9) - 1.6 * step(-13, -23, z) - 0.5 * step(-2, 4, z);
const halfAt = (z: number): number => 1.15 + 0.35 * Math.sin(z * 0.6) + 0.5 * step(-12, -20, z);
/** The way from the ice to the door, trodden daily. */
const pathAt = (z: number): number => 0.95 + 2.15 * step(-2.5, -11, z) + 0.25 * Math.sin(z * 0.7);

const byHall = (x: number, z: number): readonly [number, number] => {
  const [dx, dz] = [x - HALL[0], z - HALL[1]];
  return [dx * Math.cos(HALL_YAW) - dz * Math.sin(HALL_YAW), dx * Math.sin(HALL_YAW) + dz * Math.cos(HALL_YAW)];
};
const ROCKS = [[2.7, -2.3, 0.4, 0.62], [3.2, -2.75, 0.2, 0.7], [-3.5, -4.7, 0.45, 0.6], [-4, -5.4, 0.25, 0.7], [0.8, -8.4, 0.2, 0.7], [-4.3, -9.4, 0.62, 0.6], [-3, 4.6, 0.6, 0.6], [4.6, 5.2, 0.8, 0.6], [9.8, -9.4, 0.7, 0.6]] as const;
const bankAt = (x: number, z: number): number => Math.abs(x - streamAt(z)) - halfAt(z) + fractal(x * 0.5, 1, z * 0.5, 301, 2) * 0.35;

function lie(x: number, z: number): number {
  const off = bankAt(x, z);
  let snow = 0.42 + fractal(x * 0.13, 2, z * 0.13, 303, 3) * 0.7 + fractal(x * 0.8, 3, z * 1.4, 305, 3) * 0.05 + 0.055 * Math.max(Math.hypot(x, z + 5) - 17, 0);
  snow += 0.55 * step(-7, -13, z) * step(0, 3.4, x);
  const [u, v] = byHall(x, z);
  const wall = Math.max(Math.abs(u) - 2.9, Math.abs(v) - 4.2);
  snow += step(1.9, -0.1, wall) * (0.5 + 0.35 * fractal(x * 0.5, 3, z * 0.5, 307, 2)) * (v > 3.6 ? 0.25 + 0.75 * step(0.7, 1.8, Math.abs(u)) : 1);
  // Drifts have run up against the stones and trail away behind them.
  for (const [cx, cz, size] of ROCKS) {
    const [dx, dz] = [(x - cx) / size, (z - cz) / size];
    if (Math.abs(dx) > 5 || Math.abs(dz) > 5) continue;
    snow += size * (0.42 * step(2.6, 0.7, Math.hypot(dx, dz)) + 0.3 * step(0, 1, dx) * step(4.6, 1, dx) * step(1, 0.2, Math.abs(dz)));
  }
  const trod = Math.abs(x - pathAt(z) + fractal(z * 1.7, 0, 0, 309, 2) * 0.14);
  snow -= (0.13 + 0.035 * fractal(x * 5, 1, z * 5, 311, 2)) * step(0.44, 0.24, trod) * step(-12.4, -11.6, z);
  return Math.max(snow, 0.2) * step(-0.05, 0.75, off) + 0.02 * fractal(x, 5, z, 313, 2);
}

/** Curtains of light hung in the high air: thin winding sheets, looked at through many levels, green at the hem and violet above. */
function curtains(direction: Vec3, seconds: Float): Vec3 {
  const up = max(direction.y, 0.02);
  let light = vec3(0) as unknown as Vec3;
  const layers = 30;
  // Each pixel looks at levels of its own, so that the levels do not show as steps.
  const step0 = fract(fract(dot(screenCoordinate.xy.floor(), vec2(0.06711056, 0.00583715))).mul(52.9829189)).sub(0.5);
  for (let index = 0; index < layers; index += 1) {
    const high = index / (layers - 1);
    const at = direction.xz.div(up.add(0.1)).mul(step0.mul(0.62 / layers).add(1 + high * 0.62)).toVar();
    const slow = seconds.mul(0.012);
    const bend = drift(0.42, 3, vec3(at.x, slow, at.y) as unknown as Vec3).mul(1.5).add(drift(1.3, 9, vec3(at.x, slow.mul(1.6), at.y) as unknown as Vec3).mul(0.3));
    const line = at.y.mul(0.85).add(at.x.mul(0.42)).add(bend).toVar();
    // Three sheets one behind another.
    const sheet = (where: number, thick: number): Float => smoothstep(float(thick), float(0), line.sub(where).abs()).pow(1.6) as unknown as Float;
    const along = at.x.mul(0.9).sub(at.y.mul(0.42)).toVar();
    const rays = drift(5.5, 21, vec3(along, slow.mul(5), 0) as unknown as Vec3).mul(0.5).add(drift(15, 25, vec3(along, slow.mul(8), 0) as unknown as Vec3).mul(0.3)).add(0.62).clamp(0.05, 1.4);
    const strength = sheet(-1.75, 0.1).add(sheet(-3.1, 0.17).mul(0.75)).add(sheet(1.6, 0.14).mul(0.7)).mul(rays).mul(smoothstep(float(-0.4), float(0.3), cloud(0.3, 31, vec3(along, 2, line) as unknown as Vec3)).mul(0.8).add(0.25));
    const hue = new Vector3(0.05, 1, 0.42).lerp(new Vector3(0.12, 0.55, 0.75), Math.min(high * 1.7, 1)).lerp(new Vector3(0.62, 0.16, 0.75), Math.max(high * 1.7 - 0.7, 0) * 0.9);
    light = light.add(vec3(hue.x, hue.y, hue.z).mul(strength.mul((1 - high) ** 1.15 * 0.25))) as unknown as Vec3;
  }
  return light.mul(smoothstep(float(0.03), float(0.2), direction.y)) as unknown as Vec3;
}

/** A hall snowed in for the winter below an ice cliff, its windows lit, while the sky burns green. */
export async function aurora(stage: SceneStage): Promise<void> {
  const [ice, bark, crust, turf, stone, shingle, timber] = [
    await stage.bake('aurora-ice', 2048), await stage.bake('aurora-bark', 1024), await stage.bake('aurora-crust', 2048), await stage.bake('aurora-turf', 1024), await stage.bake('aurora-stone', 1024), await stage.bake('aurora-shingle', 1024), await stage.bake('norse-timber', 1024)
  ];
  stage.view({ position: [0.3, lie(0.3, 1.2) + 1.65, 1.2], yaw: -3, pitch: 7.2, fov: 60, orbit: { ahead: 4.2, far: 1.2, sink: 1 } });
  const random = new Random(321);

  // Snow, with the stream's ice swept clear by the wind and blown over in tongues.
  let white = calmed(ground(crust, 1.2), cloud(0.4, 7).mul(0.5).add(0.6).clamp(0.15, 1) as unknown as Float);
  white = tinted({ ...white, occlusion: mix(float(1), white.occlusion, 0.6) as unknown as Float }, mix(vec3(0.86, 0.93, 1.02), vec3(1.02), smoothstep(float(-0.35), float(0.4), cloud(0.4, 3))) as unknown as Vec3);
  white = raise(white, drift(160, 5).mul(0.0003).add(cloud(2.2, 21).mul(0.008)) as unknown as Float);
  const frozen = calmed(ground(ice, 1), float(0.16) as unknown as Float);
  const veins = smoothstep(float(0.035), float(0.005), drift(0.55, 41).add(drift(1.7, 43).mul(0.35)).abs()).mul(0.5).add(smoothstep(float(0.03), float(0.006), drift(1.3, 47).add(drift(4, 49).mul(0.25)).abs()).mul(0.28));
  const sheet = { ...tinted({ ...frozen, colour: mix(frozen.colour.mul(vec3(0.4, 0.62, 0.78)), vec3(0.6, 0.78, 0.85), veins) as unknown as Vec3 }, 1), roughness: frozen.roughness.mul(0.35).add(0.05) as unknown as Float };
  const swept = smoothstep(float(0.62), float(0.4), paint.x.add(cloud(0.8, 11).mul(0.38)).add(drift(5, 13).mul(0.07)));
  const turfy = tinted(ground(turf, 1.3), 0.9);
  let floor = mixLayers(white, turfy, smoothstep(float(0.62), float(0.85), paint.y.add(cloud(1.6, 15).mul(0.4))).mul(0.85) as unknown as Float);
  floor = tinted(floor, paint.z.mul(-0.16).add(1) as unknown as Float);
  floor = mixLayers(floor, sheet, swept as unknown as Float);
  const masks = (x: number, z: number): readonly [number, number, number, number] => [
    step(-0.15, 0.55, bankAt(x, z)), step(0.35, 0.8, fractal(x * 0.5, 7, z * 0.5, 315, 3) + 0.35 * step(1.3, 0.3, bankAt(x, z))) * step(0.2, 0.7, bankAt(x, z)), step(0.42, 0.25, Math.abs(x - pathAt(z))) * step(-12.4, -11.6, z), 0
  ];
  for (const part of groundAndPatch({ x: [-60, 60], z: [-70, 3.2] }, [420, 380], 2.1, { x: [-6, 7.5], z: [-14, 3] }, [640, 760], lie, masks)) stage.add(part, floor);
  stage.add(terrain({ x: [-60, 60], z: [64, 3] }, 360, 260, lie, 2.2, masks, 1.8), floor, false);

  // The glacier's end: leaning seracs, blue where they have split.
  const [cliff, stones, caps, icicles] = [new Sculpture(), new Sculpture(), new Sculpture(), new Sculpture()];
  const front = curve([[-22, 0, -3], [-17.5, 0, -8.5], [-13.2, 0, -14], [-9.8, 0, -19.6], [-5.4, 0, -23.6], [0.6, 0, -27.4], [7, 0, -31.4], [15, 0, -36]], 12);
  // Three ranks, each taller than the one before it and split at other places, make one broken wall.
  for (const [rank, back, tall, wide, gap] of [[0, -0.4, 2.7, 1.7, 1], [1, 1.5, 5.6, 2.5, 1.35], [2, 3.9, 8, 3.6, 1.9], [3, 7, 10.4, 5.4, 2.7]] as const) {
    let travelled = random.next();
    for (let index = 1; index < front.length; index += 1) {
      const [here, last] = [front[index]!, front[index - 1]!];
      travelled += here.distanceTo(last);
      if (travelled < gap) continue;
      travelled = random.next() * gap * 0.3;
      const way = here.clone().sub(last).normalize();
      const out = back + random.around(0.55);
      const [x, z] = [here.x + way.z * out, here.z - way.x * out];
      const swell = 1 + 0.42 * fractal(index * 0.11, rank * 0.3, 0, 343, 2);
      if (rank === 0 && fractal(index * 0.16, 7, 0, 345, 2) < -0.05) continue;
      const high = tall * swell * random.between(0.82, 1.12);
      addCrag(cliff, new Matrix4().makeRotationY(-Math.atan2(way.z, way.x) + random.around(0.3)).multiply(new Matrix4().makeRotationX(random.between(-0.02, 0.1) * (3 - rank))).multiply(new Matrix4().makeRotationZ(random.around(0.05))).setPosition(x, lie(x, z) - 0.6, z), {
        size: [wide * random.between(0.85, 1.35), high, wide * random.between(0.8, 1.1)], sides: 6 + index % 3, taper: random.between(0.04, 0.16), cut: [random.around(0.35), random.around(0.35)], rough: 0.17 + rank * 0.05, roughMetres: 0.75 + rank * 0.25, spacing: 0.1 + rank * 0.03
      }, 1200 + rank * 100 + index);
    }
  }
  for (let index = 0; index < 26; index += 1) {
    const [x, z] = [-9.4 + random.around(5) + index * 0.12, -13.2 - index * 0.22 + random.around(2)];
    const size = random.between(0.2, 0.95) * random.between(0.5, 1);
    addCrag(cliff, new Matrix4().makeRotationY(random.between(0, 6)).multiply(new Matrix4().makeRotationX(random.around(0.7))).setPosition(x, lie(x, z) - size * 0.25, z), { size: [size, size * 1.2, size * 0.8], sides: 5, taper: 0.2, cut: [random.around(0.6), random.around(0.6)], rough: 0.05, roughMetres: 0.3, spacing: 0.06 }, 360 + index);
  }
  const blue = carved(ice, 1.4, 1);
  const depth = smoothstep(float(0.9), float(0.15), worldNormal.y.abs().add(cloud(0.5, 5).mul(0.35)));
  const split = tinted(blue, mix(vec3(0.95, 1.05, 1.1), vec3(0.6, 0.92, 1.05), depth).mul(smoothstep(float(-0.5), float(0.5), cloud(0.45, 25)).mul(0.6).add(0.62)) as unknown as Vec3);
  const laden = smoothstep(float(0.42), float(0.66), worldNormal.y.add(cloud(0.8, 9).mul(0.22)));
  const glacier = mixLayers({ ...split, roughness: split.roughness.mul(0.6) as unknown as Float }, white, laden as unknown as Float);
  stage.add(cliff.geometry(), (material) => {
    wear(material, glacier);
    // Light that has gone some way into old ice comes out of it blue.
    material.emissiveNode = vec3(0.004, 0.034, 0.05).mul(depth).mul(laden.oneMinus()).mul(cloud(0.35, 17).mul(0.6).add(0.9));
  });
  for (const [x, z, size, flat] of ROCKS) {
    const at = [x, lie(x, z) - size * 0.12, z] as const;
    const detail = Math.round(size * 110 + 32);
    addStone(stones, at, size, detail, Math.round(x * 30) + 400, flat);
    addSnowCap(caps, at, size, detail, Math.round(x * 30) + 400, flat, 0.02 + size * 0.07, 0.6);
  }
  stage.add(stones.geometry(), await stage.coat(wrapped(stone, 1.5, 1.3), [{ layer: 'frost', amount: 0.5 }]));

  // The hall. Snow has come up to its sills and lies a metre thick along its roof.
  const yard = new Yard();
  const base = lie(4.1, -11.6) - 0.12;
  const house: House = {
    at: [HALL[0], base, HALL[1]], yaw: HALL_YAW, width: 5.6, depth: 8.2, wall: 2.25, rise: 3.3, plinth: 0.4, walls: 'logs', roof: 'bare', over: [0.8, 0.75], coarse: 1.2, seed: 411, carved: true,
    openings: [{ face: 'front', x: 0, y: 0.32, width: 1.15, height: 1.85, isDoor: true }, { face: 'front', x: -1.75, y: 1.05, width: 0.62, height: 0.7, light: 1 }, { face: 'front', x: 1.75, y: 1.05, width: 0.62, height: 0.7, light: 1 }, { face: 'left', x: 1.9, y: 1.1, width: 0.6, height: 0.62, light: 1 }, { face: 'left', x: -1.2, y: 1.1, width: 0.6, height: 0.62, light: 0.8 }]
  };
  buildHouse(yard, house);
  const frame = new Matrix4().makeRotationY(HALL_YAW).setPosition(...house.at as Triple);
  const spot = (x: number, y: number, z: number): Triple => { const point = new Vector3(x, y, z).applyMatrix4(frame); return [point.x, point.y, point.z]; };
  const roof = new Sculpture();
  for (const [index, { matrix, run, long }] of slopes(frame, house).entries()) {
    addBlock(roof, matrix.clone().multiply(moved(0, run / 2, 0.05)), [long, run, 0.12], { bevel: 0.02, bevelSteps: 2, spacing: 0.1, lumps: 0.03, lumpMetres: 1.2, chips: 0.04, chipMetres: 0.2 }, 420 + index);
    // The lower courses have been swept by wind; above them a winter's falls lie in one quilt.
    addBlock(caps, matrix.clone().multiply(new Matrix4().makeRotationX(0.05).setPosition(0, run * 0.6, 0.26)), [long + 0.12, run * 0.86, 0.46], { ...PILLOW, bevel: 0.2, lumps: 0.13, lumpMetres: 0.9 }, 430 + index);
    let x = -long / 2 + 0.1;
    while (x < long / 2) {
      const cluster = fractal(x * 0.9, index, 0, 433, 2);
      const drop = random.between(0.08, 0.32) * (1 + cluster * 2.2);
      if (cluster > -0.12) {
        const top = new Vector3(x, 0.02, 0.02).applyMatrix4(matrix);
        addTurned(icicles, moved(top.x, top.y - drop, top.z), [[0, 0], [0.004, drop * 0.1], [0.01, drop * 0.45], [0.022, drop], [0.01, drop + 0.05]], { around: 8, lumps: 0.003, lumpMetres: 0.05 }, 440 + Math.round(x * 30));
      }
      x += random.between(0.06, 0.2);
    }
  }
  addBlock(caps, frame.clone().multiply(moved(0, house.wall + house.rise + 0.3, 0)), [0.8, 0.4, house.depth + 1.6], { ...PILLOW, bevel: 0.18, lumps: 0.1 }, 436);
  for (const x of [-1.75, 1.75]) addBlock(caps, frame.clone().multiply(moved(x, 1.08, 4.22)), [0.8, 0.09, 0.16], { ...PILLOW, bevel: 0.035, lumps: 0.02, lumpMetres: 0.2, spacing: 0.03 }, 450 + Math.round(x));
  const scales = tinted(carved(shingle, 1.4), 1.05);
  stage.add(roof.geometry(), await stage.coat(scales, [{ layer: 'snow', amount: smoothstep(float(-0.2), float(0.5), cloud(1.3, 19)).mul(0.5) as never }, { layer: 'frost', amount: 0.4 }]));
  lantern(stage, yard, spot(0.95, 2.15, 4.5), 0.2, 6, 460, true);
  timberBetween(yard.wood, spot(0.95, 2.2, 4.1), spot(0.95, 2.2, 4.6), 0.06, 0.07, 461, { ...BEAM, spacing: 0.05, bevel: 0.012 });
  for (const x of [-1.75, 1.75]) stage.lamp('#ff9a4a', 3, spot(x, 1.3, 4.75), false);
  stage.lamp('#ff9a4a', 5, spot(-3.4, 1.35, 1.9), false);
  woodpile(yard, frame.clone().multiply(new Matrix4().makeRotationY(-Math.PI / 2).setPosition(-3.2, 0.5, -2.6)), 2.1, 0.95, 0.45, 470);
  plume(stage, spot(0, 6, -1.2), 8, 3.4, [0.2, 0.24, 0.26], 0.45, 5);

  // Somebody has just come in with wood: the sledge stands by the path, a torch stuck in the drift beside it.
  const sledge = turned(2.35, lie(2.35, -6.1) + 0.03, -6.1, 0.42);
  const on = (x: number, y: number, z: number): Vector3 => new Vector3(x, y, z).applyMatrix4(sledge);
  for (const side of [-1, 1]) {
    addTube(yard.wood, curve([[side * 0.36, 0.03, -0.85], [side * 0.36, 0.03, 0.55], [side * 0.36, 0.14, 0.85], [side * 0.33, 0.42, 1.02], [side * 0.3, 0.5, 0.9]], 8).map((point) => point.applyMatrix4(sledge)), () => 0.032, { around: 10 }, 480 + side);
    for (const z of [-0.6, 0, 0.5]) timberBetween(yard.wood, on(side * 0.36, 0.04, z).toArray() as Triple, on(side * 0.33, 0.28, z).toArray() as Triple, 0.05, 0.05, 484 + side, { ...BEAM, spacing: 0.05, bevel: 0.01 });
  }
  for (const [index, x] of [-0.3, -0.1, 0.1, 0.3].entries()) timberBetween(yard.wood, on(x, 0.3, -0.8).toArray() as Triple, on(x, 0.3, 0.68).toArray() as Triple, 0.17, 0.03, 488 + index, { ...BEAM, spacing: 0.05, bevel: 0.008 });
  for (let log = 0; log < 11; log += 1) {
    const [row, side] = [log < 5 ? 0 : log < 9 ? 1 : 2, log < 5 ? log - 2 : log < 9 ? log - 6.5 : log - 9.5];
    addTube(yard.wood, [on(side * 0.145 + random.around(0.015), 0.385 + row * 0.12, -0.66 + random.around(0.09)), on(side * 0.145 + random.around(0.015), 0.385 + row * 0.12, 0.4 + random.around(0.09))], () => 0.068, { around: 14, sawn: true, lumps: 0.01, lumpMetres: 0.15 }, 495 + log);
  }
  addTube(yard.straw, curve([[0.28, 0.45, 0.95], [0.1, 0.12, 1.5], [-0.1, 0.05, 1.9], [0.25, 0.04, 2.3]], 8).map((point) => { const at = point.applyMatrix4(sledge); return at.setY(Math.max(at.y, lie(at.x, at.z) + 0.02)); }), () => 0.013, { around: 6 }, 510);
  const [tx, tz] = [1.72, -5.6];
  addTube(yard.wood, [new Vector3(tx, lie(tx, tz) - 0.2, tz), new Vector3(tx + 0.05, lie(tx, tz) + 0.7, tz), new Vector3(tx + 0.12, lie(tx, tz) + 1.3, tz + 0.02)], () => 0.028, { around: 9, sawn: true }, 512);
  addTube(yard.straw, Array.from({ length: 50 }, (_, index) => new Vector3(tx + 0.115 + Math.cos(index * 0.7) * 0.045, lie(tx, tz) + 1.16 + index * 0.0036, tz + 0.02 + Math.sin(index * 0.7) * 0.045)), () => 0.016, { around: 5 }, 513);
  const torch = [tx + 0.13, lie(tx, tz) + 1.3, tz + 0.02] as const;
  flame(stage, torch, 0.42, FIRE, 5);
  stage.lamp('#ff9446', 11, [torch[0], torch[1] + 0.22, torch[2]], true);
  yard.glows.push({ at: [torch[0], torch[1] + 0.2, torch[2]], colour: '#ff9446', strength: 0.05, core: 0.16, reach: 1.6 });
  await raiseYard(stage, yard, { timber, stone, loam: turf }, {
    wood: [{ layer: 'snow', amount: smoothstep(float(-0.3), float(0.5), cloud(1.6, 93)).mul(0.35) as never }, { layer: 'frost', amount: 0.3 }], stone: [{ layer: 'snow', amount: 0.5 }], woodTint: [0.8, 0.72, 0.66]
  });
  const settled = raise(calmed(wrapped(crust, 0.6), float(0.3) as unknown as Float), cloud(7, 13).mul(0.004).add(drift(160, 5).mul(0.0003)) as unknown as Float);
  stage.add(caps.geometry(), { ...settled, occlusion: float(1) as unknown as Float });
  stage.add(icicles.geometry(), (material) => { material.colorNode = mix(vec3(0.35, 0.52, 0.66), vec3(0.75, 0.87, 0.95), smoothstep(float(-0.3), float(0.4), cloud(14, 5))); material.roughness = 0.12; });

  // Birches, furred with rime.
  const birches = new Sculpture();
  const birch = (x: number, z: number, girth: number, tall: number, lean: readonly [number, number], isNear: boolean, seed: number): void => {
    const trunk: Trunk = { at: [x, lie(x, z), z], height: tall, girth, top: 0.22, lean, crook: 0.55, ribs: 4, flare: 0.5, rise: 0.25, sharp: 2.5, around: isNear ? 44 : 16, rows: isNear ? 90 : 30, barkMetres: bark.tileMetres };
    const stem = addTrunk(birches, trunk, seed);
    addLimbs(birches, trunk, stem, { from: 0.3, to: 0.98, count: isNear ? 20 : 11, metres: tall * 0.36, shrink: 0.6, thick: 0.36, climb: 0.95, crook: 0.13, forks: isNear ? 2 : 1 }, seed + 5);
  };
  birch(-3.15, -3.4, 0.16, 7.4, [1.1, -0.4], true, 521);
  birch(-3.75, -3.9, 0.12, 6, [-0.8, 0.3], true, 532);
  birch(-5.4, -7.2, 0.14, 7, [0.6, 0.4], true, 543);
  for (const [index, [x, z]] of ([[1.7, -17.6], [9.8, -7.2], [11.4, -8.6], [-8.4, -3.6], [-7.6, 3.4], [-5.2, 6.8], [6.4, 4.4], [8.2, 7.6], [1.4, 9.4], [-11, 8]] as const).entries()) birch(x, z, random.between(0.09, 0.15), random.between(4.6, 7.4), [random.around(1), random.around(1)], false, 560 + index * 7);
  const pale = carved(bark, 1.3, 1, false, true);
  stage.add(birches.geometry(), await stage.coat(mixLayers(pale, { ...pale, colour: vec3(0.72, 0.8, 0.88) as unknown as Vec3, roughness: float(0.8) as unknown as Float }, smoothstep(float(2.4), float(4), worldPosition.y.add(cloud(1.3, 7))).mul(0.65) as unknown as Float), [{ layer: 'frost', amount: 0.6 }, { layer: 'snow', amount: smoothstep(float(0.3), float(0.8), worldNormal.y).mul(0.6) as never }]));

  const plant = (list: ReadonlyArray<readonly [number, number, number]>): Array<readonly [number, number, number, number]> => list.map(([x, z, tall]) => [x, lie(x, z) - 0.2, z, tall] as const);
  plantConifers(stage, plant([[10.6, -13.4, 7.8], [12.8, -17.4, 9.8], [9.4, -21.4, 8.6], [0.4, -20.4, 6.2], [1.9, -22.8, 8.4], [7, -3.9, 4.6], [8.7, -5.2, 6.8], [-6.9, -10.4, 3.2]]), '#2c4648', 571, true, 0.75, true);
  plantConifers(stage, plant([[14.5, -9.6, 9.4], [16.4, -14, 11], [6.2, -25.6, 9.6], [15, -23, 11.6], [-12, 1.5, 8.6], [-9.8, 11, 9], [-3, 13, 8], [4.2, 14.4, 10], [11.4, 11, 9.4], [14.6, 2.6, 9.8], [-15.6, 7, 11], [20, -4, 11.4], [0.6, 19, 11], [10.8, 1.2, 2.2]]), '#2c4648', 577, false, 0.75, true);

  const straws: Blade[] = [];
  for (const [cx, cz, spread, count] of [[1.95, -1.9, 0.4, 70], [-2.9, -3.5, 0.5, 80], [-0.05, -4.4, 0.4, 60], [-3.1, -6.6, 0.6, 70], [1.4, -8.6, 0.5, 60], [2.9, -5.2, 0.4, 40], [-2.6, 3.4, 0.7, 80], [3.8, 3.6, 0.8, 80]] as const) {
    for (let index = 0; index < count; index += 1) {
      const [angle, out] = [random.between(0, 6.28), spread * random.next() ** 0.8];
      const [x, z] = [cx + Math.cos(angle) * out, cz + Math.sin(angle) * out];
      straws.push({ root: [x, lie(x, z) - 0.03, z], height: random.between(0.12, 0.46), heading: 0.4 + random.around(0.9), lean: random.between(0.2, 0.9), width: 0.0048, tone: random.next() });
    }
  }
  plantGrass(stage, straws, { root: [0.2, 0.2, 0.2], middle: [0.42, 0.44, 0.45], tip: [0.7, 0.76, 0.82], dry: [0.6, 0.56, 0.5], dryness: 0.5, glow: 0.02, through: [0.3, 0.4, 0.36] });

  const towards = new Vector3(0.1, 0.4, -1).normalize();
  stage.sky('#071326', '#1d4a55', '#28444e', 1, undefined, undefined, (colour, direction) => {
    // Stars: scattered points, few of them bright.
    const far = direction.mul(58).toVar();
    const cell = far.floor().toVar();
    const chance = (a: number, b: number, c: number): Float => fract(sin(dot(cell, vec3(a, b, c))).mul(43758.5453)) as unknown as Float;
    const spot = cell.add(vec3(chance(12.99, 78.23, 37.72), chance(39.35, 11.14, 83.16), chance(73.16, 52.24, 9.15)).mul(0.6).add(0.2)).toVar();
    const aside = spot.sub(direction.mul(dot(spot, direction))).length();
    const rank = chance(26.65, 61.7, 47.13).pow(7).toVar();
    const stars = smoothstep(rank.mul(0.07).add(0.055), float(0.01), aside).mul(rank.mul(2.4).add(0.22)).mul(smoothstep(float(0.02), float(0.3), direction.y));
    const band = max(dot(direction, vec3(towards.x, towards.y, towards.z)), 0).pow(4);
    return colour.add(vec3(0.012, 0.075, 0.05).mul(band)).add(vec3(0.75, 0.86, 1).mul(stars)).add(curtains(direction, stage.clock)) as unknown as Vec3;
  });
  raiseHills(stage, { near: 62, far: 120, foot: 0, rise: 17, hills: 0.12, from: 65, to: -65, low: '#5b7688', high: '#8fa9b6', trees: 380, treeMetres: 8, leaf: '#14262c', seed: 81, snow: 0.35 });
  raiseHills(stage, { near: 140, far: 260, foot: 0, rise: 74, hills: 0.085, from: 65, to: -65, low: '#40586c', high: '#9bb4c2', trees: 0, treeMetres: 1, leaf: '#000000', seed: 87 });
  stage.sun('#8fe8d0', 1.15, MOON, [0.8, 1, -8], 17, 2.6, 0.02);
  stage.fill('#4fb4a4', '#3a5a78', 0.5);
  stage.haze('#1f4450', 0.0088, 0.02, 8, 0.35);
  blow(stage, { count: 420, centre: [0, 2.2, -5], box: [15, 6, 15], wind: [0.22, -0.18, 0.08], size: 0.013, colour: [0.7, 0.9, 0.95], opacity: 0.6, sway: 0.25, seed: 19 });
  stage.compose({ occlusionSamples: 8, occlusionScale: 0.6, exposure: 1.18, shadows: [0.92, 1, 1.07], highlights: [1.03, 1, 0.96], lift: [0.006, 0.012, 0.02], contrast: 1.08, saturation: 1.06, occlusion: 0.8, occlusionMetres: 0.35, bloom: 0.2, bloomThreshold: 0.95, vignette: 0.2 }, {
    glows: yard.glows, mist: { colour: '#3c7078', density: 0.014, height: 1.2, level: 0.3, banks: 0.1 }
  });
}
