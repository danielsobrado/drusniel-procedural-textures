import { Matrix4, Vector3 } from 'three/webgpu';
import { abs, float, mix, smoothstep, vec2, vec3 } from 'three/tsl';
import { plantGrass, type Blade } from './grass';
import type { Float, Vec3 } from '../surface/nodes/types';
import { hummocks } from './air';
import { raiseHills } from './horizon';
import { calmed, carved, cloud, cover, drift, ground, local, mixLayers, paint, piece, raise, tinted, worldNormal, worldPosition, wrapped, type Layer } from './layers';
import { Seats } from './seats';
import { Random, fractal, ridged, smoothstep as step } from './noise';
import { Sculpture, addBlock, addStone, terrain, type BlockStyle } from './shapes';
import type { SceneStage } from './stage';

const BOARD_WIDTH = 0.38;
const TILE = 2.4;
const TILE_COURSES = 6;
/** Where the parapet's foot stands. The deck lies nearer than this, the turned earth beyond. */
const EDGE = -5.25;
const PLANK: BlockStyle = { bevel: 0.0055, spacing: 0.022, lumps: 0.003, lumpMetres: 0.5, chips: 0.006, chipMetres: 0.06, bevelSteps: 2 };
const DECK_METRES = 8.4;
/** Nails sit this far in from a board's end, and this share of its half width off its middle. */
const NAIL = { inset: 0.05, aside: 0.58 } as const;

/** Cuts a piece from one board of the baked tile, clear of where that board ends. */
function cutFrom(random: Random): [number, number] {
  const course = Math.floor(random.next() * TILE_COURSES);
  return [TILE / 2 + random.around(0.08), (course + 0.5) * TILE / TILE_COURSES];
}

/** Lie of the land, without the clods. Rises away from the parapet to a grassy brow. */
function lie(x: number, z: number): number {
  const away = Math.max(EDGE - z, 0);
  return away * 0.105 + fractal(x * 0.17, 0, z * 0.17, 23, 3) * 0.95 * step(0, 4, away) - 0.12;
}

/** 1 where feet, carts and rain have packed the earth smooth. */
function trodden(x: number, z: number): number {
  return step(-0.02, 0.3, fractal(x * 0.36 + z * 0.12, 9, z * 0.62, 41, 3));
}

export function turnedEarth(x: number, z: number): number {
  const packed = trodden(x, z);
  const clods = Math.max(fractal(x * 2.1, 3, z * 2.6, 33, 5, 0.56), -0.2);
  const furrow = ridged(x * 0.7, 1, z * 1.1, 35, 3) - 0.6;
  return lie(x, z) + clods * 0.15 * (1 - 0.85 * packed) + furrow * 0.12 * (1 - 0.6 * packed) - packed * 0.03;
}

/** A sunlit board deck with a low parapet, and beyond it turned earth running up to dry grass. */
export async function homestead(stage: SceneStage, finest: 'deck' | 'earth'): Promise<void> {
  const isDeck = finest === 'deck';
  const plank = await stage.bake('norse-plank', 2048);
  const loam = await stage.bake('norse-loam', isDeck ? 1024 : 2048);
  const tilled = await stage.bake('norse-tilled', isDeck ? 1024 : 2048);
  const crag = await stage.bake('norse-boulder', 512);
  const turf = await stage.bake('norse-turf', 512);
  stage.view({ position: [0, 2.35, 0], yaw: 45, pitch: -14, fov: 64 });

  const random = new Random(19);
  const style = { ...PLANK, spacing: isDeck ? 0.022 : 0.06 };
  const boards = new Sculpture();
  const start = EDGE - 0.7;
  const nails = new Sculpture();
  for (let column = -44; column < 12; column += 1) {
    // Each run of boards breaks where it likes, so no joints fall in line.
    let from = start - random.between(0, 1.6);
    while (from < start + DECK_METRES) {
      const length = random.between(1.7, 3);
      const [x, y, z] = [column * BOARD_WIDTH, -0.03 + random.around(0.0035), from + length / 2];
      const matrix = new Matrix4().makeRotationY(Math.PI / 2 + random.around(0.0012)).setPosition(x, y, z);
      matrix.multiply(new Matrix4().makeRotationX(-Math.PI / 2 + random.around(0.008)));
      addBlock(boards, matrix, [length - 0.008, BOARD_WIDTH - random.between(0.005, 0.011), 0.06], { ...style, hideBack: true, uvOffset: cutFrom(random) }, column * 31 + Math.round(from * 7) + 4700);
      for (const end of [-1, 1]) {
        for (const aside of [-1, 1]) {
          const head = new Vector3(end * (length / 2 - NAIL.inset), aside * BOARD_WIDTH / 2 * NAIL.aside, 0.0305).applyMatrix4(matrix);
          if (head.z > -8 && head.x > -10) addStone(nails, [head.x, head.y, head.z], random.between(0.0075, 0.0095), 6, column * 7 + end + 900, 0.35);
        }
      }
      from += length;
    }
  }
  for (let column = -44; column < 18; column += 1) {
    const matrix = new Matrix4().makeRotationZ(Math.PI / 2 + random.around(0.004))
      .setPosition(column * BOARD_WIDTH + 0.13, 0.27, EDGE - 0.12 + random.around(0.006));
    addBlock(boards, matrix, [0.68 + random.around(0.004), BOARD_WIDTH - 0.008, 0.08], { ...style, uvOffset: cutFrom(random) }, column + 1500);
  }
  for (let run = -9; run < 5; run += 1) {
    const matrix = new Matrix4().setPosition(run * 2 + 1.4, 0.085, EDGE - 0.02);
    addBlock(boards, matrix, [1.994, 0.17, 0.15], { ...style, bevel: 0.055, bevelSteps: 6, lumps: 0.006, uvOffset: cutFrom(random) }, run + 1700);
  }
  // Boarding behind the parapet, so no light leaks between its uprights.
  addBlock(boards, new Matrix4().setPosition(-5, 0.26, EDGE - 0.185), [26, 0.6, 0.04], { ...PLANK, spacing: 0.3, uvOffset: [1.2, 0.2] }, 1999);
  stage.add(boards.geometry(), deckBoards(carved(plank, isDeck ? 1.35 : 1.2)));
  stage.add(nails.geometry(), (material) => {
    material.colorNode = mix(vec3(0.05, 0.045, 0.045), vec3(0.16, 0.08, 0.045), smoothstep(float(-0.3), float(0.3), cloud(30)));
    material.roughness = 0.5;
    material.metalness = 0.6;
  });

  const seats = new Seats(2.6, 0.6);
  const stones = new Sculpture();
  const lumps = new Sculpture();
  for (let index = 0; index < 620; index += 1) {
    const [x, z] = [random.between(-18, 6), random.between(-18, EDGE - 0.3)];
    const radius = 0.02 + 0.09 * random.next() ** 4;
    addStone(stones, [x, turnedEarth(x, z) + radius * 0.12, z], radius, 16, index + 50, 0.75);
    seats.add(x, z, radius);
  }
  // Clods lie where the spade left them, not on the trodden ground.
  for (let index = 0; index < 5200; index += 1) {
    const [x, z] = [random.between(-18, 7), random.between(-17, EDGE - 0.25)];
    if (random.next() < trodden(x, z) * 0.93 || fractal(x * 0.9, 2, z * 0.9, 57, 2) < -0.12) continue;
    const radius = 0.02 + 0.085 * random.next() ** 3;
    addStone(lumps, [x, turnedEarth(x, z) + radius * 0.18, z], radius, radius > 0.045 ? 14 : 8, index + 7000, 0.7);
    if (radius > 0.03) seats.add(x, z, radius);
  }
  for (let index = 0; index < 7; index += 1) {
    addStone(lumps, [random.between(-7, 1), 0.004, random.between(EDGE + 0.1, -1.5)], random.between(0.006, 0.022), 12, index + 40);
  }

  // Earth: grey-brown dust, ochre subsoil and dark damp, each in its own broad patches.
  const packed = paint.y;
  const spot = cloud(0.42, 3).toVar();
  const hues = mix(
    mix(vec3(0.62, 0.66, 0.68), vec3(1.02, 0.96, 0.86), smoothstep(float(-0.4), float(0.1), spot)),
    vec3(1.2, 1.03, 0.8), smoothstep(float(0.08), float(0.5), spot.add(cloud(2.1, 5).mul(0.3)))
  ) as unknown as Vec3;
  const crumb = tinted(ground(tilled, 1.7), hues);
  const damp = tinted(ground(loam, 1.4), vec3(1.3, 1.3, 1.22) as unknown as Vec3);
  // Packed ground is paler, smoother and washed into faint fans.
  const wash = drift(1, 61, vec3(worldPosition.x.mul(1.3).add(drift(0.8, 63).mul(0.8)), 0, worldPosition.z.mul(6)) as unknown as Vec3);
  let smoothed = calmed(tinted(ground(loam, 1), hues), float(0.45) as unknown as Float);
  smoothed = raise(tinted(smoothed, wash.mul(0.22).add(1.75) as unknown as Float), wash.mul(0.006) as unknown as Float);
  const shaded = smoothstep(float(0.16), float(0.5), cloud(0.6, 2).add(cloud(3.4, 11).mul(0.3)));
  let soil = cover(mixLayers(crumb, damp, shaded as unknown as Float), smoothed, packed.add(cloud(3, 71).mul(0.3)) as unknown as Float, 0.2);
  soil = tinted(soil, paint.x.mul(-0.5).add(1) as unknown as Float);
  // Moss: soft cushions with their own light and shade, thickest where the ground lies damp.
  const moss = smoothstep(float(0.06), float(0.36), cloud(0.75, 2).add(cloud(4.2, 83).mul(0.42)).sub(packed.mul(0.12))).toVar() as unknown as Float;
  const mounds = hummocks(7, 87, moss).toVar() as unknown as Float;
  const lush = mix(vec3(0.05, 0.075, 0.018), vec3(0.17, 0.175, 0.055), smoothstep(float(0.1), float(0.75), mounds.add(cloud(1.7, 89).mul(0.25)))) as unknown as Vec3;
  const cushion: Layer = { ...calmed(ground(turf, 1.2), float(0.7) as unknown as Float), colour: lush, roughness: float(0.95) as unknown as Float };
  const dressed = raise(mixLayers(soil, cushion, smoothstep(float(0.12), float(0.42), moss) as unknown as Float), mounds.mul(0.05) as unknown as Float);
  stage.add(
    terrain({ x: [-26, 11], z: [-34, EDGE - 0.15] }, isDeck ? 700 : 1500, isDeck ? 600 : 1050, turnedEarth, 2, (x, z) => [seats.near(x, z), trodden(x, z), 0, 0]),
    dressed
  );
  stage.add(terrain({ x: [-30, 16], z: [EDGE - 1.2, 6] }, 4, 4, () => -0.068), tinted(damp, 0.75));

  const sunlit = tinted(wrapped(crag, 1.2, 1.3), mix(vec3(1.05, 0.98, 0.88), vec3(1.5, 1.5, 1.52), piece.x) as unknown as Vec3);
  const muddy = smoothstep(float(0.75), float(-0.1), worldNormal.y.add(cloud(9, 91).mul(0.4)));
  stage.add(stones.geometry(), mixLayers(sunlit, tinted(wrapped(loam, 1), hues), muddy.mul(0.75) as unknown as Float));
  stage.add(lumps.geometry(), tinted(tinted(wrapped(tilled, 1.2, 1.4), hues), piece.x.mul(0.5).add(0.78) as unknown as Float));

  // Rough pasture beyond the end of the deck.
  const pasture = (x: number, z: number): number => -0.5 + fractal(x * 0.09, 3, z * 0.09, 91, 3) * 1.1 + Math.max(-15.5 - x, 0) * 0.03;
  stage.add(terrain({ x: [-80, -16], z: [-70, 40] }, 260, 260, pasture), tinted(ground(turf, 1), vec3(1.5, 1.05, 0.7) as unknown as Vec3));

  const blades: Blade[] = [];
  for (let index = 0; index < 260000; index += 1) {
    const x = random.between(-26, 11);
    const z = random.between(-34, -9);
    const brow = -15.8 + x * 0.1 + fractal(x * 0.45, 0, 3, 8, 3) * 2.4;
    if (random.next() > step(0.5, -2.2, z - brow)) continue;
    blades.push({
      root: [x, turnedEarth(x, z) - 0.03, z], height: random.between(0.35, 0.85), heading: -0.6 + random.around(1.4),
      lean: random.between(0.15, 0.75), width: random.between(0.007, 0.013), tone: random.next()
    });
  }
  for (let index = 0; index < 90000; index += 1) {
    const x = -16.5 - 38 * random.next() ** 1.5;
    const z = random.between(-46, 14);
    if (fractal(x * 0.3, 0, z * 0.3, 95, 3) + random.around(0.3) < -0.15) continue;
    blades.push({
      root: [x, pasture(x, z) - 0.03, z], height: random.between(0.25, 0.7), heading: -0.6 + random.around(1.4), lean: random.between(0.15, 0.75), width: 0.016, tone: random.next()
    });
  }
  plantGrass(stage, blades, { root: [0.16, 0.1, 0.04], middle: [0.46, 0.3, 0.12], tip: [0.62, 0.43, 0.18], dry: [0.45, 0.29, 0.13], dryness: 0.5, glow: 0.08 });

  stage.sky('#4d78c4', '#d8b7ae', '#4a3828', 0.62, { colour: '#ffcf9c', direction: [0.5, 0.35, -1], strength: 0.6, tightness: 6 }, { colour: '#ffe3cf', shade: '#94809c', amount: 0.9, seed: 9 });
  raiseHills(stage, { near: 60, far: 120, foot: -3, rise: 17, hills: 0.12, from: 108, to: -20, low: '#4b4a26', high: '#94743c', trees: 380, treeMetres: 9, leaf: '#1d2a18', seed: 71 });
  raiseHills(stage, { near: 140, far: 250, foot: 0, rise: 52, hills: 0.13, from: 108, to: -20, low: '#4c5138', high: '#8a7450', trees: 700, treeMetres: 11, leaf: '#202c20', seed: 77 });
}

/** Boards with a trodden sheen, rust round their nails and dirt packed into the gaps. */
function deckBoards(grain: Layer): Layer {
  const [own, other] = [piece.x, piece.y];
  let board = calmed(grain, other.mul(0.6).add(0.55) as unknown as Float);
  board = tinted(board, own.sub(0.5).mul(0.24).add(1) as unknown as Float);
  board = tinted(board, mix(vec3(1.05, 0.97, 0.9), vec3(0.95, 1.01, 1.05), other) as unknown as Vec3);
  // Weather and feet do not stop at the edge of a board.
  const tread = smoothstep(float(-0.35), float(0.45), cloud(0.55, 3).add(cloud(2.3, 7).mul(0.3))).toVar();
  board = tinted(board, mix(vec3(0.66, 0.65, 0.66), vec3(1.14, 1.1, 1.04), tread) as unknown as Vec3);
  board = { ...board, roughness: board.roughness.sub(tread.mul(0.12)) as unknown as Float };
  const stain = smoothstep(float(0.25), float(0.55), cloud(1.5, 41).add(cloud(7, 43).mul(0.2)));
  board = tinted(board, mix(vec3(1), vec3(0.55, 0.5, 0.47), stain.mul(0.7)) as unknown as Vec3);
  // Scuffs run any way but along the grain.
  const scuff = smoothstep(float(0.44), float(0.6), drift(1, 47, vec3(worldPosition.x.mul(3).add(worldPosition.z.mul(5)), 0, worldPosition.z.mul(46).sub(worldPosition.x.mul(28))) as unknown as Vec3));
  board = tinted(board, scuff.mul(smoothstep(float(0), float(0.4), cloud(1.1, 49))).mul(0.1).add(1) as unknown as Float);
  const nail = vec2(abs(local.x).sub(local.z.sub(NAIL.inset)), abs(local.y).sub(local.w.mul(NAIL.aside))).toVar();
  const near = nail.length().add(drift(40, 5).mul(0.004)).toVar();
  const rust = smoothstep(float(0.034), float(0.008), near).mul(0.7).max(smoothstep(float(0.011), float(0.002), nail.y.abs()).mul(smoothstep(float(0.17), float(0), nail.x.abs())).mul(0.35));
  board = tinted(board, mix(vec3(1), vec3(0.3, 0.22, 0.17), rust) as unknown as Vec3);
  // Rubbed pale just inside the arris, dirty right in the joint, and more dirt in some corners than others.
  const arris = smoothstep(float(0.016), float(0.006), piece.z.add(cloud(8).mul(0.006))).mul(smoothstep(float(-0.1), float(0.3), cloud(2, 13)));
  board = { ...board, colour: mix(board.colour, board.colour.mul(1.15).add(vec3(0.03, 0.024, 0.018)), arris.mul(0.6)) as unknown as Vec3 };
  const grime = smoothstep(float(0.035), float(0.002), piece.z.add(cloud(5, 17).mul(0.03)).add(drift(24, 19).mul(0.008)));
  return tinted(board, mix(vec3(1), vec3(0.36, 0.31, 0.27), grime.mul(0.85)) as unknown as Vec3);
}
