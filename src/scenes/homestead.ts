import { Matrix4 } from 'three/webgpu';
import { float, mix, smoothstep, vec3 } from 'three/tsl';
import { plantGrass, type Blade } from './grass';
import { carved, cloud, cover, drift, ground, piece } from './layers';
import { Random, fractal, ridged, smoothstep as step } from './noise';
import { Sculpture, addBlock, addStone, terrain, type BlockStyle } from './shapes';
import type { SceneStage } from './stage';

const BOARD_WIDTH = 0.38;
const PANEL = 2;
const TILE = 2.4;
const TILE_COURSES = 6;
/** Where the parapet's foot stands. The deck lies nearer than this, the turned earth beyond. */
const EDGE = -5.25;
const PLANK: BlockStyle = { bevel: 0.012, spacing: 0.022, lumps: 0.004, lumpMetres: 0.5, chips: 0.008, chipMetres: 0.07, bevelSteps: 3 };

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

export function turnedEarth(x: number, z: number): number {
  const clods = Math.max(fractal(x * 2.1, 3, z * 2.6, 33, 5, 0.56), -0.2);
  const furrow = ridged(x * 0.7, 1, z * 1.1, 35, 3) - 0.6;
  return lie(x, z) + clods * 0.13 + furrow * 0.12;
}

/** A sunlit board deck with a low parapet, and beyond it turned earth running up to dry grass. */
export async function homestead(stage: SceneStage, finest: 'deck' | 'earth'): Promise<void> {
  const isDeck = finest === 'deck';
  const plank = await stage.bake('norse-plank', 2048);
  const loam = await stage.bake('norse-loam', isDeck ? 1024 : 2048);
  const tilled = await stage.bake('norse-tilled', isDeck ? 1024 : 2048);
  stage.view({ position: [0, 2.35, 0], yaw: 45, pitch: -14, fov: 64 });

  const random = new Random(19);
  const style = { ...PLANK, spacing: isDeck ? 0.022 : 0.06 };
  const boards = new Sculpture();
  const start = EDGE - 0.7;
  for (let row = 0; row < 4; row += 1) {
    for (let column = -44; column < 12; column += 1) {
      const matrix = new Matrix4().makeRotationY(Math.PI / 2 + random.around(0.0015))
        .setPosition(column * BOARD_WIDTH, -0.03 + random.around(0.004), start + PANEL * (row + 0.5));
      matrix.multiply(new Matrix4().makeRotationX(-Math.PI / 2 + random.around(0.01)));
      addBlock(boards, matrix, [PANEL - 0.007, BOARD_WIDTH - 0.006, 0.06], { ...style, hideBack: true, uvOffset: cutFrom(random) }, row * 71 + column + 700);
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
  const grain = carved(plank, 1.2);
  const tone = piece.x.sub(0.5).mul(0.6).add(1);
  grain.colour = grain.colour.mul(tone).mul(mix(vec3(1.07, 0.96, 0.9), vec3(0.95, 1.01, 1.04), piece.y)).mul(cloud(1.3).mul(0.32).add(1)) as typeof grain.colour;
  // Trodden pale just inside the arris, dark with dirt right in the joint.
  const arris = smoothstep(float(0.024), float(0.008), piece.z.add(cloud(8).mul(0.007)));
  grain.colour = mix(grain.colour, grain.colour.mul(1.2).add(vec3(0.035, 0.026, 0.018)), arris.mul(0.7)) as typeof grain.colour;
  grain.colour = grain.colour.mul(smoothstep(float(-0.002), float(0.009), piece.z).mul(0.78).add(0.22));
  stage.add(boards.geometry(), grain);

  const bright = ground(tilled, 1.7);
  bright.colour = bright.colour.mul(drift(0.4, 3).mul(0.35).add(1)).mul(mix(vec3(1.05, 0.97, 0.9), vec3(0.95, 1.02, 1.02), cloud(0.6, 4).add(0.5)));
  const damp = ground(loam, 1.6);
  damp.colour = damp.colour.mul(vec3(0.85, 1.05, 0.85));
  const patches = cloud(0.7, 2).mul(1.25).add(cloud(3.4, 11).mul(0.55)).add(0.34);
  stage.add(
    terrain({ x: [-26, 11], z: [-34, EDGE - 0.15] }, isDeck ? 600 : 1500, isDeck ? 500 : 1000, turnedEarth, 2),
    cover(bright, damp, patches as never, 0.12)
  );
  stage.add(terrain({ x: [-30, 16], z: [EDGE - 1.2, 6] }, 4, 4, () => -0.16), damp);

  const stones = new Sculpture();
  for (let index = 0; index < 900; index += 1) {
    const x = random.between(-18, 6);
    const z = random.between(-18, EDGE - 0.3);
    const radius = 0.014 + 0.07 * random.next() ** 4;
    addStone(stones, [x, turnedEarth(x, z) + radius * 0.25, z], radius, 9, index + 50);
  }
  for (let index = 0; index < 14; index += 1) {
    addStone(stones, [random.between(-7, 1), 0.004, random.between(EDGE + 0.1, -1.5)], random.between(0.006, 0.022), 12, index + 40);
  }
  const pebble = ground(loam, 0.8, 1.7);
  pebble.colour = pebble.colour.mul(piece.x.mul(0.8).add(0.5));
  stage.add(stones.geometry(), pebble);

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
  plantGrass(stage, blades, { root: [0.16, 0.1, 0.04], middle: [0.46, 0.3, 0.12], tip: [0.76, 0.56, 0.27], dry: [0.55, 0.38, 0.18], dryness: 0.4, glow: 0.08 });

  stage.sky('#5d86c8', '#cdb0b4', '#4a3828', 0.55, { colour: '#ffd0a0', direction: [0.5, 0.4, -1], strength: 1, tightness: 5 }, { colour: '#e8c9cc', amount: 0.75 });
}
