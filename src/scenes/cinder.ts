import { Matrix4, Vector3 } from 'three/webgpu';
import { float, max, min, mix, smoothstep, vec2, vec3 } from 'three/tsl';
import type { Float, Vec2, Vec3 } from '../surface/nodes/types';
import { plume } from './air';
import type { Glow } from './atmosphere';
import { BEAM, timberBetween } from './carpentry';
import { addCrag, addSheaf } from './crags';
import { blow, heat } from './dust';
import { FIRE, flame } from './flame';
import { addTube } from './forms';
import { raiseHills } from './horizon';
import { carved, cloud, drift, ground, laid, mixLayers, paint, piece, tinted, worldNormal, worldPosition, wrapped, type Layer } from './layers';
import { addMasonry } from './masonry';
import { Random, fractal, smoothstep as step } from './noise';
import { Sculpture, addBlock, addStone, groundAndPatch, terrain } from './shapes';
import type { SceneStage, Triple } from './stage';
import { addLimbs, addRoot, addTrunk, type Trunk } from './wildwood';

const SUN = [0.62, 0.3, -0.72] as const;
/** The river's bed, from its far source to where it turns behind the viewer and goes off on his left: [x, z, half width, level]. */
const BED = [[-46, -92, 5, 3.4], [-26, -62, 3.6, 2.2], [-17, -44, 3, 1.4], [-7.6, -31, 2.6, 0.8], [-8.4, -21, 2.3, 0.35], [-3.2, -13.6, 2.1, 0.05], [1.4, -9.2, 1.75, -0.2], [5.8, -6.4, 1.5, -0.4], [9.8, -1.6, 1.7, -0.55], [11.4, 5.4, 2.1, -0.65], [6.4, 11.6, 2.5, -0.75], [-3.5, 14.6, 3.2, -0.85], [-16, 21, 3.6, -0.95], [-60, 40, 5, -1.1]] as const;
const KEEP = [7.4, -23.5, 2.1] as const;

interface Reach { away: number; along: number; side: number; half: number; level: number }

/** The nearest stretch of the river to a place. */
function river(x: number, z: number): Reach {
  let [best, run] = [{ away: Infinity, along: 0, side: 0, half: 1, level: 0 }, 0];
  for (let index = 0; index + 1 < BED.length; index += 1) {
    const [a, b] = [BED[index]!, BED[index + 1]!];
    const [dx, dz] = [b[0] - a[0], b[1] - a[1]];
    const length = Math.hypot(dx, dz);
    const t = Math.min(Math.max(((x - a[0]) * dx + (z - a[1]) * dz) / length ** 2, 0), 1);
    const [ox, oz] = [x - a[0] - dx * t, z - a[1] - dz * t];
    const away = Math.hypot(ox, oz);
    if (away < best.away) best = { away, along: run + t * length, side: Math.sign(ox * dz - oz * dx) * away, half: a[2] + (b[2] - a[2]) * t, level: a[3] + (b[3] - a[3]) * t };
    run += length;
  }
  return best;
}

const wander = (x: number, z: number): number => fractal(x * 0.35, 1, z * 0.35, 181, 3) * 0.95;
/** Metres from the lava's edge, less than 0 within it. */
const bank = (x: number, z: number, at: Reach): number => at.away - at.half + wander(x, z);

function lie(x: number, z: number): number {
  const at = river(x, z);
  const from = bank(x, z, at);
  const open = fractal(x * 0.07, 2, z * 0.07, 183, 4) * 1.5 + fractal(x * 0.4, 3, z * 0.4, 185, 3) * 0.24 + 0.55;
  const knoll = 2.1 * step(9.5, 5.2, Math.hypot(x - KEEP[0], z - KEEP[1]));
  const land = Math.max(at.level + 0.5, open * step(-1, 3, from) + at.level * 0.6) + knoll;
  // A lip of cooled crust stands along the edge, with the flow a little below it.
  const lip = 0.26 * Math.exp(-(((from - 0.45) / 0.5) ** 2)) * (1 + fractal(x * 0.9, 5, z * 0.9, 187, 2));
  return at.level + (land - at.level) * step(-0.12, 1.5, from) + lip - 0.14 * step(0.1, -0.3, from) + 0.05 * fractal(x * 1.4, 2, z * 1.4, 189, 2);
}

/** Burnt land under a red sky: a river of fire lights a broken keep from below, and ash comes down on all of it. */
export async function cinder(stage: SceneStage): Promise<void> {
  const [crust, flow, ash, bark, fortress, obsidian] = [
    await stage.bake('cinder-crust', 2048), await stage.bake('cinder-flow', 2048), await stage.bake('cinder-ash', 2048), await stage.bake('cinder-bark', 1024), await stage.bake('cinder-fortress', 2048), await stage.bake('cinder-obsidian', 1024)
  ];
  stage.view({ position: [-0.3, lie(-0.3, 0.4) + 2.05, 0.4], yaw: -5, pitch: 2.2, fov: 60, orbit: { ahead: 4.4, far: 1.25, sink: 1 } });
  const random = new Random(191);
  const glows: Glow[] = [];

  // Ground: grey ash, black crust along the fire, and the fire itself, which crawls.
  const masks = (x: number, z: number): readonly [number, number, number, number] => {
    const at = river(x, z);
    return [Math.min(Math.max(bank(x, z, at), -4), 6), at.along, at.side, 0];
  };
  const from = paint.x;
  const stream = vec2(paint.z.add(drift(0.35, 3).mul(0.5)), paint.y.sub(stage.clock.mul(0.12)).add(drift(0.3, 9).mul(0.6)));
  const molten = laid(flow, stream as unknown as Vec2, 1.2);
  const heart = smoothstep(float(0.2), float(-1.5), from.add(cloud(0.9, 5).mul(0.6)));
  // Cooled plates ride on the flow, crowded and thick by the banks and torn open where it runs fastest.
  const afloat = vec3(stream.x.add(drift(1.7, 31).mul(0.16)), 4.4, stream.y.mul(0.72).add(drift(1.7, 37).mul(0.16))) as unknown as Vec3;
  const seam = (scale: number, seed: number): Float => drift(scale, seed, afloat).abs() as unknown as Float;
  const torn = heart.mul(0.1).add(0.035);
  const plates = smoothstep(torn.mul(0.45), torn.mul(1.5), min(seam(0.8, 51), seam(1.9, 57).mul(1.5).add(0.02))).mul(heart.mul(-0.3).add(1)).toVar();
  const fire: Layer = {
    ...molten, colour: mix(molten.colour, vec3(0.022, 0.017, 0.017), plates) as unknown as Vec3, roughness: mix(molten.roughness, float(0.75), plates) as unknown as Float,
    glow: molten.glow!.mul(heart.mul(2.4).add(0.7)).mul(plates.mul(0.965).oneMinus()) as unknown as Vec3
  };
  const black = ground(crust, 1.6, 1, worldPosition, true);
  const near = smoothstep(float(2.4), float(0.1), from.add(cloud(0.8, 11).mul(0.8)));
  const cooled: Layer = { ...tinted(black, 0.7), glow: black.glow!.mul(near.pow(1.6).mul(1.7)) as unknown as Vec3 };
  let dust = tinted(ground(ash, 1.6), cloud(0.2, 5).mul(0.3).add(0.55) as unknown as Float);
  dust = { ...dust, metal: float(0) as unknown as Float, glow: vec3(0) as unknown as Vec3 };
  let floor = mixLayers(dust, cooled, smoothstep(float(2.9), float(1.9), from.add(cloud(0.55, 21).mul(1.5)).add(drift(4, 3).mul(0.12))) as unknown as Float);
  floor = mixLayers(floor, fire, smoothstep(float(0.14), float(-0.1), from.add(cloud(2.4, 23).mul(0.16))) as unknown as Float);
  for (const part of groundAndPatch({ x: [-90, 90], z: [-120, 2.6] }, [460, 420], 2, { x: [-9, 11], z: [-17, 2.4] }, [660, 680], lie, masks)) stage.add(part, floor);
  stage.add(terrain({ x: [-90, 90], z: [90, 2.4] }, 380, 300, lie, 2.2, masks, 1.7), floor);
  for (const [x, z, high, power] of [[2.2, -8.8, 1.15, 36], [-4.6, -15.6, 1.5, 48], [-8, -26, 2.2, 55], [7.6, -4.2, 0.9, 24], [8, 10, 1.1, 30], [-4, 14.6, 1.3, 40]] as const) stage.lamp('#ff5418', power, [x, river(x, z).level + high, z], false, 1.9);
  for (const [x, z, strength, core, reach] of [[2.4, -8.6, 0.05, 1.1, 3], [-4.4, -15, 0.05, 1.3, 4], [-8, -26, 0.05, 2, 6], [7.6, -4.2, 0.035, 0.9, 3], [-17, -44, 0.05, 3, 9], [8, 10, 0.04, 1.2, 4], [-4, 14.6, 0.04, 1.4, 5]] as const) glows.push({ at: [x, river(x, z).level + 0.2, z], colour: '#ff5a1c', strength, core, reach });

  // The keep: a round tower burst open towards the river, a stub of wall, and a gate with nothing behind it.
  const walls = new Sculpture();
  const base = lie(KEEP[0], KEEP[1]) - 0.7;
  const bond = [2.6 / 3, 0.52] as const;
  const round = 23 * bond[0];
  const radius = round / (Math.PI * 2);
  const tower = new Matrix4().makeRotationZ(0.03).setPosition(KEEP[0], base, KEEP[1]);
  const slit = (x: number, y: number): boolean => [[2.1, 4], [19.4, 6.4], [6, 7.2], [17.6, 3]].some(([sx, sy]) => Math.abs(x - sx!) < 0.45 && Math.abs(y - sy!) < 0.75);
  addMasonry(walls, tower, { width: round, height: 13, thick: 0.85, stone: bond, radius, bulge: 0.12, loose: 0.055, batter: 0.035, uneven: 0.3, keep: (x, y) => {
    const turn = (x / radius + 0.62) % (Math.PI * 2);
    const open = Math.min(turn, Math.PI * 2 - turn);
    const crown = 4.4 + 7.6 * step(0.35, 1.5, open) - 2.6 * step(2, 3, open) + 1.3 * fractal(x * 0.9, 3, 0, 193, 3);
    // Single stones have dropped out, more of them towards the break.
    if (y > 1.5 && fractal(x * 1.9, 11, y * 1.9, 194, 2) > 0.42 + 0.05 * (crown - y)) return false;
    return y < crown && !slit(x, y);
  } }, 701);
  const wing = (x: number, z: number, yaw: number, width: number, tall: number, seed: number, keep: (u: number, y: number) => boolean): void => {
    const turn = new Matrix4().makeRotationY(yaw);
    addMasonry(walls, turn.setPosition(x, lie(x, z) - 3.7, z), { width, height: tall + 2.6, thick: 1.1, stone: bond, bulge: 0.12, loose: 0.055, batter: 0.02, uneven: 0.3, keep: (u, y) => keep(u, y - 2.6) }, seed);
  };
  wing(-1.5, -24.4, 0.16, 6.1, 6.8, 711, (u, y) => {
    const arch = Math.hypot((u - 3) / 1.25, Math.max(y - 3.3, 0) / 1.25);
    if (Math.abs(u - 3) < 1.3 && (y < 3.3 || arch < 1)) return false;
    return y < 6.3 - 0.55 * Math.max(1.8 - u, 0) ** 1.8 + 0.8 * fractal(u, 5, 0, 195, 3);
  });
  wing(10.2, -22.6, -0.5, 9.5, 5.7, 712, (u, y) => y < 5.2 - 0.42 * u + 1.2 * fractal(u * 0.6, 7, 0, 197, 3));
  // Behind the viewer: what is left of an outwork, two leaning stumps and a fallen length between them.
  wing(4.4, 8.2, Math.PI - 0.25, 2.6, 5.2, 713, (u, y) => y < 4.9 - 1.1 * u + fractal(u, 9, 0, 198, 3));
  wing(-1.6, 9.4, Math.PI + 0.12, 3.5, 3.6, 714, (u, y) => y < 1.7 + 0.5 * u + 0.8 * fractal(u, 3, 0, 199, 3));
  // Fire has blackened all of it: only a cool ghost of the baked colour is left, and none of its orange joints.
  const sooty = (layer: Layer, most: number): Layer => ({ ...layer, colour: mix(vec3(layer.colour.b.mul(1.25)).mul(vec3(0.95, 0.94, 1.06)), layer.colour, 0.12).min(vec3(most)) as unknown as Vec3 });
  const burnt = tinted(sooty(carved(fortress, 1.5, 1, true), 0.05), mix(vec3(0.55, 0.55, 0.62), vec3(1.1, 1.06, 1.08), piece.x) as unknown as Vec3);
  const charred: Layer = { ...burnt, glow: burnt.glow!.mul(smoothstep(float(2.6), float(0.6), worldPosition.y.add(cloud(0.5, 7).mul(1.6))).mul(smoothstep(float(0.12), float(0.42), cloud(0.42, 41))).mul(0.7)) as unknown as Vec3 };
  const sooted = await stage.coat(charred, [{ layer: 'soot', amount: smoothstep(float(-0.1), float(0.6), cloud(0.35, 31).add(worldPosition.y.mul(0.03))).mul(0.65) as never }, { layer: 'sand', amount: 0.25 }]);
  stage.add(walls.geometry(), sooted);
  const rubble = new Sculpture();
  for (let index = 0; index < 46; index += 1) {
    const [angle, out] = [-0.62 + random.around(1.05), radius + random.next() ** 1.4 * 5.5];
    const [x, z] = [KEEP[0] + Math.sin(angle) * out, KEEP[1] + Math.cos(angle) * out];
    const size = random.between(0.28, 0.85) * (1.15 - (out - radius) / 9);
    if (bank(x, z, river(x, z)) < 0.4) continue;
    addBlock(rubble, new Matrix4().makeRotationY(random.between(0, 6)).multiply(new Matrix4().makeRotationX(random.around(0.6))).multiply(new Matrix4().makeRotationZ(random.around(0.6))).setPosition(x, lie(x, z) + size * 0.22 + 0.7 * Math.exp(-(out - radius)), z), [size * 1.4, size * 0.75, size], { bevel: 0.05, bevelSteps: 2, spacing: 0.07, lumps: 0.06, lumpMetres: 0.4, chips: 0.08, chipMetres: 0.2 }, 730 + index);
  }
  for (let index = 0; index < 90; index += 1) {
    const isLeft = index < 26;
    const t = random.next();
    const [x, z] = isLeft ? [-1.2 + t * 5.8, -23.3 - t * 0.9 + random.next() ** 1.6 * 2.2] : index < 70 ? [10 + t * 8.4, -20.6 + t * 4.4 + random.next() ** 1.6 * 2.6] : [-3 + t * 7.6, 8.7 - random.next() ** 1.5 * 2.2];
    const size = random.between(0.2, 0.75) * random.between(0.6, 1);
    if (bank(x, z, river(x, z)) < 0.3) continue;
    addBlock(rubble, new Matrix4().makeRotationY(random.between(0, 6)).multiply(new Matrix4().makeRotationX(random.around(0.5))).multiply(new Matrix4().makeRotationZ(random.around(0.7))).setPosition(x, lie(x, z) + size * 0.2, z), [size * random.between(1.1, 1.7), size * 0.75, size], { bevel: Math.min(0.05, size * 0.16), bevelSteps: 2, spacing: 0.08, lumps: 0.07, lumpMetres: 0.4, chips: 0.09, chipMetres: 0.2 }, 1400 + index);
  }
  stage.add(rubble.geometry(), sooted);
  // Its floors burn yet.
  const inside = (x: number, y: number, z: number): Triple => { const point = new Vector3(x, y, z).applyMatrix4(tower); return [point.x, point.y, point.z]; };
  for (const [x, y, z, high, seed] of [[-0.6, 1.4, 0.9, 1.9, 3], [0.5, 1.3, 0.2, 2.3, 6], [-1.3, 1.5, 0.1, 1.4, 8]] as const) flame(stage, inside(x, y, z), high, FIRE, seed);
  stage.lamp('#ff6a22', 75, inside(-0.4, 3.2, 0.5), true, 1.9);
  glows.push({ at: inside(-0.4, 2.8, 0.6), colour: '#ff7a2c', strength: 0.06, core: 0.8, reach: 5 });
  const beams = new Sculpture();
  for (const [ax, ay, az, bx, by, bz] of [[-2.2, 6.1, -1, 1.9, 5.8, 0.9], [-1.9, 6.3, -2, 2.3, 6, -0.6], [-1.2, 0.9, 2.4, 0.7, 5.4, -0.6], [1.1, 0.8, 2.9, -0.7, 3.4, 0.6]] as const) timberBetween(beams, inside(ax, ay, az), inside(bx, by, bz), 0.26, 0.3, Math.round(780 + ax * 10), { ...BEAM, spacing: 0.09, lumps: 0.04, chips: 0.08 });

  // Trees that burnt standing. The nearest leans over the path to the fire.
  const char = new Sculpture();
  const tree = (x: number, z: number, girth: number, tall: number, lean: readonly [number, number], isNear: boolean, seed: number, towards?: number): void => {
    const own = new Random(seed);
    const trunk: Trunk = { at: [x, lie(x, z), z], height: tall, girth, top: 0.38, lean, crook: girth * 1.7, ribs: 5, flare: 1, rise: 0.4, sharp: 3, around: isNear ? 64 : 24, rows: isNear ? 100 : 34, barkMetres: bark.tileMetres, broken: own.next() < 0.45 };
    const stem = addTrunk(char, trunk, seed);
    if (isNear) for (const [index, [heading, reach]] of stem.ribs.entries()) addRoot(char, [x + Math.cos(heading) * girth * 1.2, z + Math.sin(heading) * girth * 1.2], heading, girth * 2.6 * reach + 0.5, girth * 0.2, lie, seed * 3 + index);
    addLimbs(char, trunk, stem, { from: 0.36, to: 0.97, count: isNear ? 10 : 7, metres: tall * 0.42, shrink: 0.5, thick: 0.45, climb: 0.75, crook: 0.2, forks: isNear ? 2 : 1, ...(towards === undefined ? {} : { towards }) }, seed + 5);
  };
  tree(-4.3, -5.5, 0.42, 7.6, [1.7, -0.5], true, 801, -0.2);
  tree(-7.4, -8.4, 0.3, 5.2, [-0.9, 0.4], true, 812);
  tree(4.4, -14.2, 0.3, 6, [0.8, 0.3], false, 823);
  for (let index = 0, placed = 0; index < 200 && placed < 34; index += 1) {
    const [angle, away] = [random.between(0, 6.28), 9 + 40 * random.next() ** 0.8];
    const [x, z] = [Math.cos(angle) * away, Math.sin(angle) * away - 4];
    if (bank(x, z, river(x, z)) < 1.6 || Math.hypot(x - KEEP[0], z - KEEP[1]) < 6.5 || fractal(x * 0.08, 3, z * 0.08, 199, 2) < -0.12) continue;
    if (z < -5 && Math.abs(x / z + 0.33) < 0.18 && z > -24) continue;
    placed += 1;
    tree(x, z, random.between(0.18, 0.34), random.between(3.6, 7.5), [random.around(1), random.around(1)], false, 840 + index * 3);
  }
  const fallen = [[-3.6, -2.7], [-2.7, -3.1], [-1.5, -3.75], [-0.6, -4.5]] as const;
  addTube(char, fallen.map(([x, z], index) => new Vector3(x, lie(x, z) + 0.12 + index * 0.02, z)), (t) => 0.2 - t * 0.09, { around: 30, sawn: true, lumps: 0.03, lumpMetres: 0.3, flutes: 0.07, fluteCount: 5 }, 870);
  const coal = carved(bark, 1.5, 1, true, true);
  const scorched: Layer = coal.glow === undefined ? coal : { ...coal, glow: coal.glow.mul(smoothstep(float(1.7), float(0.2), worldPosition.y.add(cloud(0.8, 9))).mul(1.3)) as unknown as Vec3 };
  const burned = await stage.coat(tinted(scorched, 1.25), [{ layer: 'sand', amount: smoothstep(float(0.5), float(1), worldNormal.y).mul(0.35) as never }]);
  stage.add(char.geometry(), burned);
  stage.add(beams.geometry(), burned);

  // Volcanic glass has burst up through the ash at the viewer's right, and black crags stand off to either side.
  const [glass, crags] = [new Sculpture(), new Sculpture()];
  for (const [x, z, reach, tall, count, seed] of [[2.75, -3.05, 0.42, 0.95, 9, 1], [3.6, -3.7, 0.3, 0.55, 6, 2], [-1.9, -8.2, 0.35, 0.6, 6, 3], [6, 4, 0.6, 1.3, 8, 4]] as const) addSheaf(glass, [x, lie(x, z), z], reach, tall, count, [-0.3, 0.15], 0.03, 880 + seed, 0.11);
  stage.add(glass.geometry(), wrapped(obsidian, 1.2, 1.4, worldPosition, worldNormal, true));
  for (const [x, z, reach, tall, count, seed] of [[-15, -14, 3, 7.5, 9, 1], [-19, -24, 4, 12, 9, 2], [18, -13, 3.2, 7, 9, 3], [23, -30, 5, 15, 9, 4], [-12, 7, 2.8, 5, 8, 5], [13.5, 15.5, 3.4, 8.5, 9, 6], [-9, 25, 4.4, 10, 9, 9], [6, 27, 5, 14, 9, 10], [-26, 10, 5, 12, 9, 11], [26, 6, 5, 11, 9, 12], [-28, -48, 6, 20, 8, 7], [20, -58, 7, 20, 8, 8]] as const) addSheaf(crags, [x, lie(x, z) - 0.4, z], reach, tall, count, [random.around(0.2), random.around(0.1)], 0.15, 900 + seed, 0.13);
  for (let index = 0; index < 60; index += 1) {
    const t = random.between(4.4, 8.8);
    const [a, b] = [BED[Math.floor(t)]!, BED[Math.floor(t) + 1]!];
    const [x, z] = [a[0] + (b[0] - a[0]) * (t % 1) + random.around(3.6), a[1] + (b[1] - a[1]) * (t % 1) + random.around(3.6)];
    const size = random.between(0.08, 0.5) * random.next() ** 0.5 + 0.06;
    const off = bank(x, z, river(x, z));
    if (off < -0.5 || off > 2.2) continue;
    if (size > 0.3) addCrag(crags, new Matrix4().makeRotationY(random.between(0, 6)).multiply(new Matrix4().makeRotationX(random.around(0.5))).setPosition(x, lie(x, z) - 0.08, z), { size: [size * 1.8, size * 1.1, size * 1.3], sides: 6, taper: 0.25, cut: [random.around(0.6), random.around(0.6)], rough: 0.07, roughMetres: 0.25, spacing: 0.05 }, 920 + index);
    else addStone(crags, [x, lie(x, z) + size * 0.15, z], size, 22, 920 + index, 0.7);
  }
  const slag = wrapped(crust, 1.6, 0.8, worldPosition, worldNormal, true);
  stage.add(crags.geometry(), await stage.coat({ ...tinted(sooty(slag, 0.14), 1.1), glow: slag.glow!.mul(smoothstep(float(0.55), float(-0.1), worldPosition.y.add(cloud(0.6, 3).mul(0.5))).mul(0.35)) as unknown as Vec3 }, [{ layer: 'sand', amount: smoothstep(float(0.45), float(0.95), worldNormal.y).mul(0.4) as never }]));

  stage.sky('#1a1a26', '#5a4e5e', '#4a2a22', 0.75, { colour: '#82707c', direction: SUN, strength: 0.5, tightness: 5, veils: true }, { colour: '#7c6e7e', shade: '#211f2b', amount: 0.96, seed: 63 });
  raiseHills(stage, { near: 95, far: 210, foot: -2, rise: 58, hills: 0.1, from: 65, to: -65, low: '#17141a', high: '#2c262e', trees: 0, treeMetres: 1, leaf: '#000000', seed: 71 });
  stage.sun('#c0a8b8', 2.1, SUN, [1, 1, -10], 20, 2.2, 0.03);
  stage.fill('#6e6880', '#7a3418', 0.6);
  stage.haze('#453d4a', 0.0105, 0.012, 6, 0.45);
  plume(stage, [KEEP[0], base + 7.5, KEEP[1]], 17, 9, [0.12, 0.07, 0.065], 0.7, 7);
  plume(stage, [-46, 12, -92], 60, 20, [0.16, 0.07, 0.06], 0.75, 11);
  blow(stage, { count: 1300, centre: [0, 3, -7], box: [22, 8, 22], wind: [0.35, -0.42, 0.12], size: 0.0095, colour: [0.2, 0.18, 0.19], other: [6, 1.6, 0.3], otherShare: 0.1, opacity: 0.75, sway: 0.35, seed: 17 });
  stage.compose({ occlusionSamples: 8, occlusionScale: 0.6, exposure: 1.02, shadows: [0.98, 0.97, 1.05], highlights: [1.03, 1, 0.95], lift: [0.012, 0.01, 0.015], contrast: 1.1, saturation: 1.03, occlusion: 0.85, occlusionMetres: 0.4, bloom: 0.24, bloomThreshold: 1.1 }, {
    glows, mist: { colour: '#4c3e48', density: 0.013, height: 2.2, level: -0.5, banks: 0.08 }
  }, heat(stage, (at) => max(drift(1, 5, at), -1) as unknown as Float, 0.0016, 7, 16));
}
