import { mix, smoothstep, vec3, float } from 'three/tsl';
import type { Float, Vec3 } from '../surface/nodes/types';
import { hummocks } from './air';
import { plantGrass, type Blade } from './grass';
import { raiseHills } from './horizon';
import { calmed, carved, cloud, cover, drift, ground, mixLayers, piece, raise, tinted, worldNormal, worldPosition, wrapped } from './layers';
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
  const [stone, loam, turf] = [await stage.bake('norse-flagstone', 2048), await stage.bake('norse-loam', 2048), await stage.bake('norse-turf', 1024)];
  stage.view({ position: [0, 1.95, 0.6], yaw: 0, pitch: -1.5, fov: 65 });

  const random = new Random(41);
  const columns = Math.ceil((SPAN.x[1] - SPAN.x[0]) / SPACING[0]);
  const rows = Math.ceil((SPAN.z[1] - SPAN.z[0]) / SPACING[1]);
  const sites: Site[][] = Array.from({ length: rows }, (_, row) => Array.from({ length: columns }, (_, column) => ({
    x: SPAN.x[0] + (column + 0.5 + (row % 2) * 0.5 + random.around(0.36)) * SPACING[0],
    z: SPAN.z[0] + (row + 0.5 + random.around(0.36)) * SPACING[1],
    weight: random.around(0.1),
    isLaid: random.next() > 0.015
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
          const gap = -0.016 + 0.018 * random.next() ** 1.5;
          sides.push([Math.atan2(dz, dx), Math.max(span / 2 + (site.weight - other.weight) / (2 * span) - gap, 0.07)]);
        }
      }
      const isNear = site.z > -6;
      const sink = 0.026 + random.around(0.013);
      addFlagstone(paving, [site.x, groundHeight(site.x, site.z) + sink, site.z], sides, {
        bevel: random.between(0.045, 0.085), thickness: 0.085, lumps: random.between(0.008, 0.026), lumpMetres: random.between(0.25, 0.5), chips: random.between(0.02, 0.06), around: isNear ? 112 : 40, rings: isNear ? 30 : 10
      }, seed);
    }
  }
  for (let index = 0; index < 9000; index += 1) {
    const z = SPAN.z[1] - (SPAN.z[1] - SPAN.z[0]) * random.next() ** 1.6;
    const x = random.between(...SPAN.x);
    const radius = 0.006 + 0.022 * random.next() ** 3;
    if (sites.some((row) => row.some((site) => site.isLaid && Math.hypot(site.x - x, (site.z - z) * 1.2) < 0.2))) continue;
    addStone(grit, [x, groundHeight(x, z) + radius * 0.2, z], radius, 5, index + 900);
  }

  const earth = ground(loam, 1.4);
  const mossy = ground(turf, 1);
  // Moss and dust follow the damp, in drifts metres across.
  const damp = cloud(0.42, 19).add(cloud(1.9, 23).mul(0.3)).toVar();
  const green = mix(vec3(0.055, 0.075, 0.02), vec3(0.17, 0.2, 0.055), smoothstep(float(-0.3), float(0.4), cloud(7, 29))) as unknown as Vec3;
  mossy.colour = mix(mossy.colour, green, 0.6) as unknown as Vec3;

  const flat = carved(stone, 1.7);
  const steep = wrapped(stone, 1.3);
  let flag = mixLayers(steep, flat, smoothstep(float(0.55), float(0.85), worldNormal.y) as unknown as Float);
  const [own, other] = [piece.x, piece.y];
  const third = own.mul(6.1).add(other.mul(3.7)).fract().toVar();
  // Feet have polished some crowns smooth; others keep their split face.
  const crown = smoothstep(float(0.03), float(0.13), piece.z.add(flag.height.sub(0.5).mul(0.1))).toVar();
  flag = calmed(flag, mix(float(1), other.mul(1.1).add(0.08), crown) as unknown as Float);
  const mauve = mix(vec3(0.9, 0.93, 1), vec3(1.06, 1, 0.84), smoothstep(float(0.45), float(0.85), third));
  const hue = mix(mauve, vec3(0.72, 0.95, 1.08), smoothstep(float(0.3), float(0.1), third)) as unknown as Vec3;
  flag = tinted(tinted(flag, own.mul(0.75).add(0.58) as unknown as Float), hue);
  flag = tinted(flag, smoothstep(float(-0.45), float(0.4), cloud(3.1, 15)).mul(0.5).add(0.68) as unknown as Float);
  flag = tinted(flag, crown.mul(0.4).add(0.72) as unknown as Float);
  flag = { ...flag, roughness: flag.roughness.sub(crown.mul(other.oneMinus()).mul(0.24)) as unknown as Float };
  // Grit, and here and there a hairline break.
  const sandy = drift(85, 41).mul(0.6).add(drift(190, 43).mul(0.5));
  const coarse = smoothstep(float(-0.2), float(0.4), cloud(2.2, 51).add(other.sub(0.5).mul(0.6))).mul(crown.mul(-0.55).add(1)).toVar();
  const vein = drift(3.1, 45).add(drift(11, 47).mul(0.16)).add(drift(31, 49).mul(0.06));
  const hair = smoothstep(float(0.022), float(0.004), vein.abs()).mul(smoothstep(float(0.62), float(0.8), third)).toVar();
  flag = raise(tinted(flag, sandy.mul(0.18).mul(coarse).add(1).mul(hair.mul(-0.4).add(1)) as unknown as Float), sandy.mul(0.0011).mul(coarse) as unknown as Float);
  const creeping = smoothstep(float(0.05), float(0.008), piece.z.add(cloud(3.1).mul(0.045))).mul(0.85)
    .add(smoothstep(float(0.3), float(0.6), cloud(0.8, 9).add(cloud(4, 13).mul(0.3))).mul(0.6));
  let laid = cover(flag, earth, creeping.mul(1.35).sub(0.3) as unknown as Float, 0.16);
  const cushion = smoothstep(float(0.02), float(0.4), damp.sub(smoothstep(float(0.02), float(0.1), piece.z).mul(0.42)).add(drift(9, 31).mul(0.16))).toVar() as unknown as Float;
  laid = raise(mixLayers(laid, mossy, cushion), hummocks(12, 33, cushion).mul(0.012) as unknown as Float);
  stage.add(paving.geometry(), laid);

  let bed = tinted(ground(loam, 1.6), drift(0.8, 5).mul(0.35).add(0.95) as unknown as Float);
  const grown = smoothstep(float(-0.08), float(0.25), damp.add(drift(9, 31).mul(0.16))).toVar() as unknown as Float;
  bed = raise(mixLayers(bed, mossy, grown), hummocks(12, 33, grown).mul(0.014) as unknown as Float);
  stage.add(terrain({ x: [-22, 22], z: [-46, SPAN.z[1]] }, 1500, 900, (x, z) => groundHeight(x, z) + 0.002 + noise(x * 17, 1, z * 17, 3) * 0.009, 3), bed);
  stage.add(grit.geometry(), tinted(wrapped(stone, 0.8, 2), piece.x.mul(0.7).add(0.5) as unknown as Float));

  await fence(stage);

  stage.sky('#4a6cae', '#c79a9c', '#2a2c2e', 0.62, { colour: '#ffb08a', direction: [-1, 0.2, -0.75], strength: 0.75, tightness: 5 }, { colour: '#ffcdb4', shade: '#7a6488', amount: 0.9, seed: 4 });
  raiseHills(stage, { near: 38, far: 85, foot: -2, rise: 12, hills: 0.12, from: 65, to: -65, low: '#2f3324', high: '#5c5038', trees: 380, treeMetres: 9, leaf: '#141c18', seed: 31 });
  raiseHills(stage, { near: 120, far: 230, foot: 2, rise: 44, hills: 0.15, from: 65, to: -65, low: '#38403a', high: '#5b5550', trees: 700, treeMetres: 11, leaf: '#18221f', seed: 37 });
  stage.sun('#ffcbb4', 4.3, [-0.86, 0.42, -0.42], [0, 0, -4], 10, 2);
  stage.lamp('#8fa8ff', 5, [4.5, 2.2, 0.5], false);
  stage.haze('#a98390', 0.0095, 0.03, 5, 0.6);
  stage.compose({
    exposure: 0.98, shadows: [0.84, 0.98, 1.03], highlights: [1.02, 0.98, 1], lift: [0.012, 0.018, 0.028], contrast: 1.07, saturation: 1, occlusion: 0.9, occlusionMetres: 0.16
  });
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
  for (const y of [0.45, 1.05]) {
    for (let x = -15; x < 15; x += 3) {
      addBlock(posts, new Matrix4().makeRotationZ(random.around(0.012)).setPosition(x + 1.5, y, -11.36), [3.05, 0.13, 0.09], { bevel: 0.025, spacing: 0.1, lumps: 0.01, lumpMetres: 0.3, chips: 0.01, chipMetres: 0.08 }, Math.round(x * 10 + y * 100) + 5000);
    }
  }
  const grain = tinted(carved(timber, 1.2), piece.x.mul(0.6).add(0.55) as unknown as Float);
  const splash = smoothstep(float(0.5), float(0), worldPosition.y.add(cloud(3).mul(0.15)));
  stage.add(posts.geometry(), tinted(grain, mix(vec3(1), vec3(0.45, 0.45, 0.36), splash) as unknown as Vec3));

  // Weeds that nobody treads grow along its foot.
  const blades: Blade[] = [];
  for (let index = 0; index < 16000; index += 1) {
    const x = random.around(14);
    const z = -11.3 + 1.5 * random.next() ** 2.2;
    if (fractal(x * 0.9, 0, z * 1.4, 61, 3) + (z + 11) * -0.35 + random.around(0.3) < 0) continue;
    blades.push({ root: [x, groundHeight(x, z), z], height: random.between(0.12, 0.42), heading: random.between(0, 6.28), lean: random.between(0.2, 0.8), width: 0.008, tone: random.next() });
  }
  plantGrass(stage, blades, { root: [0.05, 0.06, 0.03], middle: [0.2, 0.22, 0.08], tip: [0.42, 0.38, 0.17], dry: [0.4, 0.28, 0.14], dryness: 0.35, glow: 0.15 });
}
