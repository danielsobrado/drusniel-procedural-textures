import { mix, smoothstep, vec3, float } from 'three/tsl';
import { carved, cloud, cover, drift, ground, piece } from './layers';
import { Random, fractal, noise } from './noise';
import { Sculpture, addBlock, addFlagstone, addStone, terrain } from './shapes';
import type { SceneStage } from './stage';
import { Matrix4 } from 'three/webgpu';

const SPACING = [0.62, 0.46] as const;
const SPAN = { x: [-12, 12], z: [-13, 0.4] } as const;

interface Site { x: number; z: number; weight: number; isLaid: boolean }

function groundHeight(x: number, z: number): number {
  return fractal(x * 0.35, 0, z * 0.35, 5, 3) * 0.09 + fractal(x * 5, 2, z * 5, 9, 4) * 0.016;
}

/** Trodden flagstones half sunk in dark earth, under a low rosy sun. */
export async function cobble(stage: SceneStage): Promise<void> {
  const [stone, loam] = [await stage.bake('norse-flagstone', 2048), await stage.bake('norse-loam', 2048)];
  stage.view({ position: [0, 1.95, 0.6], yaw: 0, pitch: -1.5, fov: 65 });

  const random = new Random(41);
  const columns = Math.ceil((SPAN.x[1] - SPAN.x[0]) / SPACING[0]);
  const rows = Math.ceil((SPAN.z[1] - SPAN.z[0]) / SPACING[1]);
  const sites: Site[][] = Array.from({ length: rows }, (_, row) => Array.from({ length: columns }, (_, column) => ({
    x: SPAN.x[0] + (column + 0.5 + (row % 2) * 0.5 + random.around(0.3)) * SPACING[0],
    z: SPAN.z[0] + (row + 0.5 + random.around(0.32)) * SPACING[1],
    weight: random.around(0.075),
    isLaid: random.next() > 0.03
  })));

  const paving = new Sculpture();
  const grit = new Sculpture();
  for (let row = 0; row < rows; row += 1) {
    for (let column = 0; column < columns; column += 1) {
      const site = sites[row]![column]!;
      const seed = row * 97 + column * 13 + 7;
      if (!site.isLaid || row === 0 || column === 0 || row === rows - 1 || column === columns - 1) continue;
      const sides: Array<[number, number]> = [];
      for (let dr = -2; dr <= 2; dr += 1) {
        for (let dc = -2; dc <= 2; dc += 1) {
          const other = sites[row + dr]?.[column + dc];
          if (other === undefined || other === site) continue;
          const [dx, dz] = [other.x - site.x, other.z - site.z];
          const span = Math.hypot(dx, dz);
          const gap = 0.012 + 0.028 * random.next();
          sides.push([Math.atan2(dz, dx), Math.max(span / 2 + (site.weight - other.weight) / (2 * span) - gap, 0.07)]);
        }
      }
      const isNear = site.z > -6;
      const sink = 0.022 + random.around(0.02);
      addFlagstone(paving, [site.x, groundHeight(site.x, site.z) + sink, site.z], sides, {
        bevel: 0.075, thickness: 0.085, lumps: 0.03, lumpMetres: 0.3, chips: 0.06, around: isNear ? 112 : 40, rings: isNear ? 30 : 10
      }, seed);
    }
  }
  for (let index = 0; index < 5200; index += 1) {
    const z = SPAN.z[1] - (SPAN.z[1] - SPAN.z[0]) * random.next() ** 1.6;
    const x = random.between(...SPAN.x);
    const radius = 0.006 + 0.022 * random.next() ** 3;
    if (sites.some((row) => row.some((site) => site.isLaid && Math.hypot(site.x - x, (site.z - z) * 1.2) < 0.27))) continue;
    addStone(grit, [x, groundHeight(x, z) + radius * 0.2, z], radius, 5, index + 900);
  }

  const flag = carved(stone, 1.5);
  const tone = piece.x.sub(0.5);
  flag.colour = flag.colour.mul(tone.mul(0.55).add(1)).mul(mix(vec3(1.05, 0.98, 0.95), vec3(0.93, 0.99, 1.07), piece.y)) as typeof flag.colour;
  const patina = smoothstep(float(-0.4), float(0.35), cloud(4.2, 15).add(flag.height.sub(0.5).mul(0.6)));
  flag.colour = flag.colour.mul(patina.mul(0.75).add(0.5)) as typeof flag.colour;
  // Feet polish the crowns pale; damp earth creeps in from the joints.
  const crown = smoothstep(float(0.03), float(0.13), piece.z.add(flag.height.sub(0.5).mul(0.1)));
  flag.colour = flag.colour.mul(crown.mul(0.45).add(0.68));
  const earth = ground(loam, 1.4);
  const creeping = smoothstep(float(0.065), float(0.012), piece.z.add(cloud(3.1).mul(0.05))).mul(0.85)
    .add(smoothstep(float(0.32), float(0.6), cloud(1.7, 9)).mul(0.65));
  stage.add(paving.geometry(), cover(flag, earth, creeping.mul(1.35).sub(0.3), 0.16));

  const bed = ground(loam, 1.6);
  bed.colour = bed.colour.mul(drift(0.8, 5).mul(0.3).add(0.85));
  stage.add(terrain({ x: [-16, 16], z: SPAN.z }, 1500, 760, (x, z) => groundHeight(x, z) - 0.012 + noise(x * 17, 1, z * 17, 3) * 0.009, 1.5), bed);
  const pebble = ground(stone, 0.6, 2);
  pebble.colour = pebble.colour.mul(piece.x.mul(0.6).add(0.4));
  stage.add(grit.geometry(), pebble);

  await fence(stage);

  stage.sky('#4f74b0', '#a8949c', '#2a2c2e', 0.5, { colour: '#ffb890', direction: [-1, 0.25, -0.5], strength: 1.6, tightness: 6 }, { colour: '#d9b2ae', amount: 0.7 });
  stage.sun('#ffc2ae', 4.2, [-0.86, 0.42, -0.42], [0, 0, -4], 10, 2.5);
  stage.lamp('#8fa8ff', 6, [4.5, 2.2, 0.5], false);
  stage.haze('#8d6a78', 0.016, 0.2, 5);
  stage.compose({ exposure: 0.98, shadows: [0.7, 0.98, 1.02], highlights: [1.02, 0.98, 1], lift: [0.0, 0.018, 0.026], contrast: 1.12, saturation: 1, occlusion: 0.9, occlusionMetres: 0.22 });
}

async function fence(stage: SceneStage): Promise<void> {
  const timber = await stage.bake('norse-timber', 1024);
  const posts = new Sculpture();
  const random = new Random(77);
  for (let x = -15; x < 15; x += 0.27) {
    const tall = random.between(1.35, 1.65);
    const matrix = new Matrix4().makeRotationZ(random.around(0.03)).setPosition(x, tall / 2 - 0.1, -11.5 + random.around(0.06));
    addBlock(posts, matrix, [0.24, tall, 0.2], { bevel: 0.07, spacing: 0.12, lumps: 0.02, lumpMetres: 0.3, chips: 0.02, chipMetres: 0.08 }, Math.round(x * 100) + 2000);
  }
  const grain = carved(timber, 1.2);
  grain.colour = grain.colour.mul(piece.x.mul(0.5).add(0.5));
  stage.add(posts.geometry(), grain);
}
