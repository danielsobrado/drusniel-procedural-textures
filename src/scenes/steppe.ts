import { DoubleSide, Matrix4, Vector3 } from 'three/webgpu';
import { float, max, mix, smoothstep, vec3 } from 'three/tsl';
import type { Float, Vec3 } from '../surface/nodes/types';
import { plume } from './air';
import type { Glow } from './atmosphere';
import { BEAM, barrel, shield, timberBetween, turned } from './carpentry';
import { rockForm } from './crags';
import { blow } from './dust';
import { FIRE, flame } from './flame';
import { addTube, curve } from './forms';
import { plantGrass, strewn, type Blade } from './grass';
import { raiseHills } from './horizon';
import { carved, cloud, drift, ground, mixLayers, paint, piece, tinted, worldPosition, wrapped } from './layers';
import { Random, fractal, smoothstep as step } from './noise';
import { Sculpture, addBoulder, addStone, groundAndPatch, terrain } from './shapes';
import type { SceneStage, Triple } from './stage';
import { woodpile } from './stores';
import { Yard } from './homestead';

const SUN = [0.72, 0.24, -0.6] as const;
const TAR = [3.7, -5.4, 1.75] as const;
const FIREPLACE = [0.7, -12.2] as const;

interface Standing { x: number; z: number; size: Triple; yaw: number; lean: readonly [number, number]; seed: number; detail: number }

/** The stones: one that dwarfs the camp beneath it, its fellows, and one that fell. */
const STONES: readonly Standing[] = [
  { x: -4.3, z: -15.6, size: [2.5, 7.4, 1.75], yaw: 0.45, lean: [0.13, 0.05], seed: 21, detail: 230 },
  { x: -9.6, z: -19.6, size: [1.7, 4.7, 1.35], yaw: 1.5, lean: [-0.09, 0.04], seed: 24, detail: 150 },
  { x: -7.6, z: -13.6, size: [3, 1.05, 1.2], yaw: 0.75, lean: [0.1, -0.05], seed: 29, detail: 170 },
  { x: 9.8, z: -30, size: [2, 5.4, 1.6], yaw: 2.4, lean: [-0.17, 0], seed: 33, detail: 100 },
  { x: 25, z: -58, size: [3.4, 9.5, 2.8], yaw: 0.8, lean: [0.06, 0], seed: 37, detail: 70 },
  { x: 34, z: -66, size: [2.6, 6, 2.2], yaw: 2, lean: [-0.12, 0], seed: 38, detail: 60 },
  { x: -34, z: -62, size: [3.6, 8.5, 2.6], yaw: 1.2, lean: [0.1, 0], seed: 39, detail: 60 },
  { x: -19, z: 12, size: [2.2, 5.8, 1.8], yaw: 1.9, lean: [0.12, -0.06], seed: 44, detail: 90 },
  { x: 14, z: 17, size: [2.4, 6.6, 1.7], yaw: 0.3, lean: [-0.07, 0.1], seed: 47, detail: 90 }
];

/** The beaten way from the viewer to the fire. */
const pathAt = (z: number): number => -0.35 + 0.95 * step(-3, -11.5, z) + 0.8 * Math.sin(z * 0.33) * step(-12, -7, z) + 1.4 * Math.sin((z - 1) * 0.12) * step(1, 9, z);

function lie(x: number, z: number): number {
  const rolling = fractal(x * 0.045, 1, z * 0.045, 71, 3) * 2.6 * step(6, 40, Math.hypot(x, z + 8)) + fractal(x * 0.3, 3, z * 0.3, 73, 3) * 0.22;
  let heaped = 0;
  for (const { x: sx, z: sz, size } of STONES) heaped = Math.max(heaped, 0.34 * step(1.9, 0.7, Math.hypot(x - sx, z - sz) / Math.max(size[0], size[2]) + fractal(x, 2, z, 75, 2) * 0.3));
  const pool = Math.hypot((x - TAR[0]) * 0.8, z - TAR[1]) + fractal(x * 0.8, 5, z * 0.8, 77, 3) * 0.55;
  const dip = 0.42 * step(TAR[2] + 0.55, TAR[2] - 0.4, pool) - 0.09 * Math.exp(-(((pool - TAR[2] - 0.35) / 0.35) ** 2));
  const camp = step(5.4, 3, Math.hypot(x - 1.6, z + 13.4));
  return rolling * (1 - camp * 0.7) + heaped * (1 - camp * 0.4) - dip - 0.05 * step(0.6, 0.2, Math.abs(x - pathAt(z))) * step(-13, -11, z);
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
    addBoulder(tall, matrix, detail, rockForm(seed, 12, 0.05, 0.7), seed);
  }
  let pale = wrapped(monolith, 1.5, 0.7);
  pale = tinted(pale, cloud(0.35, 3).mul(0.32).add(0.95) as unknown as Float);
  const banded = drift(1, 21, worldPosition.mul(vec3(0.35, 1.7, 0.35)).add(cloud(0.5, 25).mul(0.6)) as unknown as Vec3);
  pale = tinted(pale, mix(vec3(0.74, 0.7, 0.68), vec3(1.05, 1.02, 0.97), smoothstep(float(-0.4), float(0.35), banded)) as unknown as Vec3);
  stage.add(tall.geometry(), await stage.coat(pale, [{ layer: 'streaks', amount: 0.4, stain: '#4a3a2a' }, { layer: 'lichen', amount: 0.35 }, { layer: 'dirt', amount: smoothstep(float(1.4), float(0), worldPosition.y.sub(lie(-4.3, -14))).mul(0.6) as never }]));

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
  const corners = [[-2.9, 2.95, -14.4], [-0.35, 2.35, -14.9], [-0.55, 1.95, -12.55], [-2.75, 2.1, -12.3]].map(([x, y, z]) => new Vector3(x, y! + lie(-1.5, -13.5), z)) as [Vector3, Vector3, Vector3, Vector3];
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
    if (index === 0) continue;
    const lean = index === 3 ? -0.12 : 0.1;
    addTube(yard.wood, [new Vector3(corner.x + lean, lie(corner.x, corner.z) - 0.2, corner.z), corner.clone().lerp(new Vector3(corner.x + lean, 0, corner.z), 0.4), corner.clone().add(new Vector3(0, 0.16, 0))], () => 0.042, { around: 10, lumps: 0.012, lumpMetres: 0.2 }, 120 + index);
    const peg = new Vector3(corner.x + (index === 3 ? -0.7 : 1), 0, corner.z + (index === 1 ? -0.7 : 0.9));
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
  stage.add(stones.geometry(), await stage.coat(tinted(wrapped(monolith, 1.3, 1.2), piece.x.mul(0.4).add(0.7) as unknown as Float), [{ layer: 'dirt', amount: 0.45 }]));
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
  const pitch = ground(tar, 1.6, 1.1);
  plain = mixLayers(plain, { ...pitch, roughness: pitch.roughness.mul(0.75) as unknown as Float }, smoothstep(float(0.42), float(0.55), paint.y.add(cloud(3.2, 9).mul(0.12))) as unknown as Float);
  const masks = (x: number, z: number): readonly [number, number, number, number] => {
    const pool = Math.hypot((x - TAR[0]) * 0.8, z - TAR[1]) + fractal(x * 0.8, 5, z * 0.8, 77, 3) * 0.55;
    const camp = step(3.4, 1.6, Math.hypot((x - 1.1) * 0.8, z + 12.9));
    return [Math.max(step(0.75, 0.3, Math.abs(x - pathAt(z) + fractal(x, 3, z, 79, 2) * 0.4)) * step(-14, -12, z), camp), step(TAR[2] + 0.35, TAR[2] - 0.35, pool), step(TAR[2] + 1.4, TAR[2] + 0.2, pool), 0];
  };
  const dusted = await stage.coat(plain, [{ layer: 'dirt', amount: 0.25 }]);
  for (const part of groundAndPatch({ x: [-120, 120], z: [-140, 2.2] }, [460, 380], 2.4, { x: [-6, 8.5], z: [-17, 2] }, [560, 660], lie, masks)) stage.add(part, dusted);
  stage.add(terrain({ x: [-120, 120], z: [130, 2] }, 360, 260, lie, 2.4, masks, 1.8), dusted);

  // Wind has combed the grass one way; long gusts lie across it as paler bands.
  const [fore, round]: [Blade[], Blade[]] = [[], []];
  const sow = (x: number, z: number, into: Blade[], width: number, high: number): void => {
    const [open, tarred, bare] = masks(x, z);
    if (random.next() < Math.max(open, bare * 1.1) * 1.4 || tarred > 0.05) return;
    if (STONES.some((stone) => Math.hypot(x - stone.x, z - stone.z) < Math.max(stone.size[0], stone.size[2]) * 0.62) || Math.hypot(x - 3.7, z + 15.2) < 2.1 || Math.hypot(x + 0.4, z + 17.6) < 1.7) return;
    const clump = fractal(x * 0.9, 1, z * 0.9, 101, 3);
    const gust = fractal(x * 0.09 + z * 0.04, 3, z * 0.13, 103, 3);
    if (random.next() > 0.78 + clump * 1.3) return;
    const height = high * random.between(0.65, 1.15) * (1 + clump * 1.1 + gust * 0.5) * (1 - 0.72 * Math.max(open, bare));
    into.push({ root: [x, lie(x, z) - 0.02, z], height, heading: 2.75 + gust * 1.6 + random.around(0.42), lean: Math.min(Math.max(0.5 + gust * 0.75 + random.around(0.2), 0.1), 1), width: width * random.between(0.7, 1.35), tone: Math.min(Math.max(0.4 + gust * 0.9 + random.around(0.32), 0), 1) });
  };
  for (const [count, from, to, width, high] of [[120000, 1, 9, 0.0062, 0.5], [130000, 7, 34, 0.014, 0.58], [80000, 30, 95, 0.045, 0.72]] as const) {
    for (let index = 0; index < count; index += 1) {
      const z = 0.2 - from - (to - from) * random.next() ** 1.25;
      sow(random.around(1) * (-z * 1.05 + 1.7), z, fore, width, high);
    }
  }
  for (const [count, from, to, width, high] of [[120000, 0.8, 10, 0.009, 0.5], [110000, 8, 40, 0.024, 0.6], [50000, 34, 95, 0.06, 0.75]] as const) {
    for (const [x, z] of strewn(random, count, [0, 0.2], from, to, 1.1)) if (z > -0.8 || Math.abs(x) > -z * 1.05 + 1.7) sow(x, z, round, width, high);
  }
  const straw = { root: [0.12, 0.075, 0.025], middle: [0.4, 0.27, 0.08], tip: [0.72, 0.52, 0.2], dry: [0.62, 0.38, 0.13], dryness: 0.3, glow: 0.05, through: [0.95, 0.6, 0.16] } as const;
  plantGrass(stage, fore, straw);
  plantGrass(stage, round, straw, false, [0, 0.2]);

  plume(stage, [fx, lie(fx, fz) + 0.7, fz - 0.2], 6.5, -3.2, [0.62, 0.52, 0.46], 0.26, 5);
  stage.sky('#5d86b8', '#f3c98e', '#7a5a34', 0.72, { colour: '#ffd899', direction: SUN, strength: 0.95, tightness: 13, veils: true }, { colour: '#ffe2b8', shade: '#a98f94', amount: 0.75, seed: 23 });
  raiseHills(stage, { near: 125, far: 190, foot: -1, rise: 15, hills: 0.11, from: 62, to: -62, low: '#a8803c', high: '#c79c52', trees: 60, treeMetres: 5, leaf: '#4d4526', seed: 61 });
  raiseHills(stage, { near: 200, far: 290, foot: 0, rise: 52, hills: 0.17, from: 62, to: -62, low: '#8d7a6a', high: '#b59a88', trees: 0, treeMetres: 1, leaf: '#444444', seed: 67 });
  stage.sun('#ffb565', 7.2, SUN, [-0.4, 1, -10], 19, 1.8, 0.03);
  stage.fill('#9db8dc', '#8a6430', 0.8);
  stage.haze('#e2bd8a', 0.0052, 0.015, 9, 0.65);
  blow(stage, { count: 320, centre: [0, 2, -7], box: [18, 4, 18], wind: [-0.9, 0.05, 0.25], size: 0.016, colour: [1.5, 1.1, 0.55], opacity: 0.55, sway: 0.2, seed: 9 });
  const ahead = new Vector3(...SUN).normalize();
  glows.push({ at: [ahead.x * 280, ahead.y * 280, ahead.z * 280], colour: '#ffd592', strength: 6, core: 5, reach: 20 });
  stage.compose({ occlusionSamples: 8, occlusionScale: 0.6, exposure: 0.86, shadows: [0.95, 0.99, 1.07], highlights: [1.04, 1, 0.93], lift: [0.012, 0.012, 0.018], contrast: 1.1, saturation: 1.05, occlusion: 0.82, occlusionMetres: 0.35, bloom: 0.15, bloomThreshold: 1.1 }, {
    glows, mist: { colour: '#f0c996', density: 0.006, height: 1.6, level: -0.6, banks: 0.06 }
  });
}
