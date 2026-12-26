import { Matrix4, Mesh, MeshBasicNodeMaterial, MeshStandardNodeMaterial, PlaneGeometry, Vector3 } from 'three/webgpu';
import { float, max, mix, smoothstep, uv, vec2, vec3 } from 'three/tsl';
import type { Float, Vec2, Vec3 } from '../surface/nodes/types';
import { BEAM, timberBetween } from './carpentry';
import { blow } from './dust';
import { addTube, curve } from './forms';
import { plantGrass, strewn, type Blade } from './grass';
import { Yard, lantern } from './homestead';
import { carved, cloud, drift, ground, laid, mixLayers, paint, piece, tinted, wear, worldNormal, worldPosition, wrapped } from './layers';
import { addMasonry } from './masonry';
import { Random, fractal, smoothstep as step } from './noise';
import { addIron } from './props';
import { Sculpture, addBlock, addStone, terrain } from './shapes';
import type { SceneStage, Triple } from './stage';
import { SUBMERGED, layWater } from './water';
import { addLimbs, addRoot, addTrunk, hangFronds, type Hung, type Trunk } from './wildwood';

const GLOW = [-0.36, 0.2, -0.91] as const;
const HUT = [3.6, -13.2] as const;
const HUT_YAW = -0.42;
const [WIDE, DEEP] = [4.8, 5.4];
const DECK = 0.36;

/** Where the causeway runs, by metres from its near end. */
const WAY = curve([[-0.75, 0, 3.4], [0.1, 0, 0], [0.35, 0, -3.2], [-0.35, 0, -6], [0.5, 0, -8.6], [2, 0, -10.1]], 30);

/** Banks of peat that stand clear of the water: [x, z, reach, height]. */
const BANKS = [[-4.2, -4.6, 2, 0.5], [4.6, -4.9, 1.9, 0.42], [-3.4, -10.8, 2.2, 0.45], [-8.5, -9, 3, 0.7], [9.6, -9.5, 3.2, 0.8], [5.2, -15.5, 4.2, 0.4], [-7, -18, 4, 0.8], [1, -21, 4, 0.7], [11.5, -21, 5, 1], [-3.8, 3.6, 2.4, 0.6], [4.4, 4.6, 2.6, 0.6], [-10.5, 2, 3.5, 0.9], [11, 1.5, 3.6, 0.9], [5, -9.5, 2, 0.5], [0.7, -11.6, 1.6, 0.4], [6.6, -11.6, 2, 0.5], [0.5, 9.5, 3.4, 0.7], [-7, 11, 4, 1], [8, 12, 4.4, 1]] as const;

function lie(x: number, z: number): number {
  let bank = 0;
  for (const [cx, cz, reach, high] of BANKS) bank = Math.max(bank, (high + 0.5) * step(1.15, 0.2, Math.hypot(x - cx, z - cz) / reach + fractal(x * 0.7, cx, z * 0.7, 21, 3) * 0.34));
  const shore = step(26, 44, Math.hypot(x, z + 5)) * 1.7;
  const humps = Math.max(fractal(x * 0.9, 3, z * 0.9, 23, 3), 0) * 0.42;
  return -0.55 + bank + shore + humps + fractal(x * 3.1, 5, z * 3.1, 25, 3) * 0.05;
}

/** A drowned wood in the rain: a rotting causeway leads to a sunken stone hut where one lantern still burns. */
export async function swamp(stage: SceneStage): Promise<void> {
  const [bark, peat, weed, planks, stone, scrap] = [
    await stage.bake('swamp-bark', 2048), await stage.bake('swamp-peat', 1024), await stage.bake('swamp-duckweed', 1024), await stage.bake('swamp-planks', 2048), await stage.bake('swamp-masonry', 2048), await stage.bake('swamp-scrap', 1024)
  ];
  stage.view({ position: [-0.1, 1.72, 1.1], yaw: -6, pitch: 3.2, fov: 58, orbit: { ahead: 4.4, far: 1.25, sink: 1 } });
  const random = new Random(57);
  const yard = new Yard();

  // Black trees stand on buttresses in the water.
  const [near, far] = [new Sculpture(), new Sculpture()];
  const veils: Hung[] = [];
  const feet: Array<readonly [number, number, number]> = [];
  const tree = (x: number, z: number, girth: number, tall: number, lean: readonly [number, number], isNear: boolean, seed: number, towards?: number): void => {
    const own = new Random(seed);
    const isBroken = own.next() < 0.14;
    const trunk: Trunk = {
      at: [x, Math.min(lie(x, z), -0.1), z], height: tall, girth, top: isBroken ? 0.42 : 0.13, lean, crook: girth * 1.5, ribs: 6 + Math.floor(own.next() * 3), flare: 2.1, rise: 0.75 + girth * 0.5, sharp: 5,
      around: isNear ? 110 : 40, rows: isNear ? 130 : 46, barkMetres: bark.tileMetres, broken: isBroken
    };
    const into = isNear ? near : far;
    const stem = addTrunk(into, trunk, seed);
    feet.push([x, z, girth]);
    if (isNear) for (const [index, [heading, reach]] of stem.ribs.entries()) addRoot(into, [x + Math.cos(heading) * girth * 1.9, z + Math.sin(heading) * girth * 1.9], heading, girth * 3 * reach / 2 + 0.7, girth * 0.24, (px, pz) => Math.max(lie(px, pz), -0.12), seed * 3 + index);
    const perches = addLimbs(into, trunk, stem, {
      from: 0.34, to: 0.98, count: isNear ? 12 : 8, metres: tall * 0.44, shrink: 0.45, thick: 0.5, climb: 0.5, crook: 0.24, forks: isNear ? 2 : 1, ...(towards === undefined ? {} : { towards })
    }, seed + 5);
    for (const perch of perches) {
      if (perch.y < 2.1 || own.next() > (isNear ? 0.16 : 0.11)) continue;
      veils.push({ at: [perch.x, perch.y, perch.z], heading: own.between(0, 6.28), size: Math.min(own.between(0.7, 2.6), perch.y - 0.8) });
    }
  };
  tree(-3.7, -4.3, 0.56, 9.5, [1.5, -0.6], true, 501, 0.1);
  tree(5.6, -5.6, 0.68, 11, [-0.9, -0.4], true, 512, 3.4);
  tree(-6.4, -11.6, 0.62, 10.5, [1.2, 0.8], true, 523);
  tree(0.6, -19.4, 0.58, 10, [-1.4, 0.4], false, 534);
  tree(9.2, -14.8, 0.74, 12, [-1.6, 0.8], false, 545);
  tree(-4.6, 4.2, 0.6, 10, [0.8, 0.6], false, 556);
  tree(5.2, 5.4, 0.55, 9.4, [-0.8, 0.9], false, 567);
  for (let index = 0; index < 150 && feet.length < 46; index += 1) {
    const [angle, away] = [random.between(0, 6.28), 13 + 25 * random.next() ** 0.75];
    const [x, z] = [Math.cos(angle) * away, Math.sin(angle) * away - 3];
    if (feet.some(([fx, fz, girth]) => Math.hypot(x - fx, z - fz) < 2.6 + girth) || Math.hypot(x - HUT[0], z - HUT[1]) < 5) continue;
    // The light comes down an open lane of water.
    if (Math.abs(Math.atan2(-x, -z) - 0.375) < 0.1) continue;
    tree(x, z, random.between(0.3, 0.6), random.between(7, 12), [random.around(1.5), random.around(1.5)], false, 600 + index * 3);
  }
  let slick = carved(bark, 1.5, 1, false, true);
  slick = tinted(slick, vec3(1.35, 1.4, 1.3) as unknown as Vec3);
  const line = smoothstep(float(0.75), float(0.05), worldPosition.y.add(cloud(2.1, 5).mul(0.25)));
  const green = { layer: 'moss', deep: '#141d0c', body: '#36481c', tip: '#6d7a34', dryness: 0.15 } as const;
  const clad = await stage.coat(tinted(slick, line.mul(-0.5).add(1) as unknown as Float), [{ ...green, amount: smoothstep(float(0.1), float(0.8), worldNormal.y.mul(0.5).add(cloud(0.9, 7)).add(smoothstep(float(2), float(0.2), worldPosition.y).mul(0.35))).mul(0.8) as never }]);
  stage.add(near.geometry(), clad);
  stage.add(far.geometry(), slick);

  // The hut has gone down on one corner; half its front and most of its roof have fallen in.
  const walls = new Sculpture();
  const hut = new Matrix4().makeRotationY(HUT_YAW).multiply(new Matrix4().makeRotationZ(0.075)).multiply(new Matrix4().makeRotationX(-0.035)).setPosition(HUT[0], -0.75, HUT[1]);
  const put = (x: number, y: number, z: number, yaw = 0): Matrix4 => hut.clone().multiply(new Matrix4().makeRotationY(yaw).setPosition(x, y, z));
  const ragged = (x: number, seed: number, high: number): number => high + 0.5 * fractal(x * 0.7, seed, 0, 61, 3);
  const course = { thick: 0.5, stone: [0.62, 0.31], bulge: 0.1, loose: 0.025, uneven: 0.3 } as const;
  addMasonry(walls, put(-WIDE / 2, 0, DEEP / 2), { ...course, width: WIDE, height: 5.6, keep: (x, y) => {
    const u = x - WIDE / 2;
    if (Math.abs(u + 0.35) < 0.86 && y < 2.75) return false;
    // This gable still stands to its peak; only the far corner has shed its topmost stones.
    return y < 3.15 + 2.3 * (1 - Math.abs(u) / (WIDE / 2)) - (u > 1.5 ? 0.5 + 0.7 * fractal(x * 1.3, 3, 0, 61, 2) : 0);
  } }, 710);
  addMasonry(walls, put(WIDE / 2, 0, -DEEP / 2, Math.PI), { ...course, width: WIDE, height: 5.6, keep: (x, y) => y < Math.min(3.1 + 2.3 * (1 - Math.abs(x - WIDE / 2) / (WIDE / 2)), x < 2 ? ragged(x, 9, 1.7 + x * 1.1) : 9) }, 711);
  // Its end stands a little behind the front, where the lantern cannot pick out its edge.
  addMasonry(walls, put(-WIDE / 2, 0, -DEEP / 2 - 0.13, -Math.PI / 2), { ...course, width: DEEP, height: 3.2, keep: (x, y) => !(Math.abs(x - 2.9) < 0.4 && y > 1.6 && y < 2.5) }, 712);
  addMasonry(walls, put(WIDE / 2, 0, DEEP / 2, Math.PI / 2), { ...course, width: DEEP, height: 3.2, keep: (x, y) => y < ragged(x, 5, x < 1.1 ? 3 - x : 1.5 + 0.25 * Math.sin(x * 2)) }, 713);
  const masonry = tinted(carved(stone, 1.6), vec3(1.35, 1.38, 1.3) as unknown as Vec3);
  const mouldy = await stage.coat(masonry, [{ layer: 'damp', amount: 0.8, riseMetres: 1.1 }, { ...green, amount: smoothstep(float(-0.1), float(0.6), cloud(0.9, 23).add(worldNormal.y.mul(0.6))).mul(0.7) as never }]);
  stage.add(walls.geometry(), mouldy);
  const rubble = new Sculpture();
  for (const [x, z, size] of [[0.9, 3.6, 0.52], [1.7, 3.3, 0.4], [1.3, 4.3, 0.34], [2.5, 3.9, 0.48], [2.9, 2.9, 0.42], [0.4, 4.5, 0.26], [3.1, 1.2, 0.5], [3.5, 0.1, 0.36], [2, 5, 0.3]] as const) {
    const spot = new Vector3(x, 0, z).applyMatrix4(hut);
    addBlock(rubble, new Matrix4().makeRotationY(random.between(0, 6)).multiply(new Matrix4().makeRotationX(random.around(0.6))).multiply(new Matrix4().makeRotationZ(random.around(0.6))).setPosition(spot.x, Math.max(lie(spot.x, spot.z), -0.22) + size * 0.32, spot.z), [size * 1.5, size * 0.8, size], { bevel: 0.05, bevelSteps: 3, spacing: 0.04, lumps: 0.05, lumpMetres: 0.3, chips: 0.05, chipMetres: 0.18 }, 730 + Math.round(x * 10));
  }
  for (const [x, z, size] of [[-3.1, -3.4, 0.35], [3.6, -3.9, 0.42], [4.2, -3.5, 0.24], [-2.2, -9.6, 0.4], [6.6, -8.8, 0.6], [-5.5, -6.9, 0.5]] as const) addStone(rubble, [x, Math.max(lie(x, z), -0.1) + size * 0.2, z], size, 40, Math.round(x * 40) + 760, 0.7);
  stage.add(rubble.geometry(), await stage.coat(tinted(wrapped(stone, 1.1, 0.42), vec3(1.2, 1.25, 1.15) as unknown as Vec3), [{ ...green, amount: smoothstep(float(0), float(0.8), worldNormal.y.add(cloud(1.6, 25).mul(0.4))).mul(0.75) as never }]));

  // Rotten rafters, and the few boards that still hang on them.
  const wood = new Sculpture();
  const at = (x: number, y: number, z: number): Triple => { const point = new Vector3(x, y, z).applyMatrix4(hut); return [point.x, point.y, point.z]; };
  for (const [index, z] of [-2.3, -1.4, -0.5, 0.5, 1.5].entries()) {
    timberBetween(wood, at(-WIDE / 2 - 0.35, 2.8, z), at(0, 5.45, z), 0.14, 0.18, 740 + index);
    // On the right they have let go of the wall and lie with their feet in the mud.
    if (index === 0) timberBetween(wood, at(WIDE / 2 + 0.3, 2.85, z), at(0, 5.45, z), 0.14, 0.18, 750);
    else timberBetween(wood, at(WIDE / 2 + [0, 1.5, 0.7, 1.9, 1.2][index]!, 0.35, z + [0, 0.5, -0.4, 0.3, 0.9][index]!), at([0, 0.35, 0.9, 1.5, 0.7][index]!, [0, 4.9, 3.9, 2.7, 4.2][index]!, z + random.around(0.2)), 0.14, 0.18, 750 + index);
  }
  timberBetween(wood, at(0, 5.45, -2.7), at(0.02, 5.32, 2.95), 0.18, 0.22, 756);
  // Bargeboards still frame the front, crossed over the peak.
  timberBetween(wood, at(-WIDE / 2 - 0.55, 2.5, 2.86), at(0.42, 5.95, 2.86), 0.1, 0.34, 758);
  timberBetween(wood, at(1.75, 3.55, 2.96), at(-0.42, 5.95, 2.96), 0.1, 0.34, 759);
  // The rest of the right one has dropped and leans across the corner.
  timberBetween(wood, at(2.95, 0.4, 3.5), at(2, 3.2, 2.98), 0.1, 0.32, 757);
  for (const side of [-1, 1]) timberBetween(wood, at(-0.35 + side * 0.82, 0.2, 2.62), at(-0.35 + side * 0.8, 2.9, 2.62), 0.56, 0.34, 763 + side);
  for (let index = 0; index < 23; index += 1) {
    if (index >= 15) break;
    const [side, up] = [-1, index / 15 * 0.97];
    const [x, y] = [side * (WIDE / 2 + 0.4) * (1 - up), 2.86 + 2.75 * up];
    const [from, to] = [-2.75 + random.around(0.12), 2.75 - random.next() ** 4 * 2.6];
    if (random.next() < 0.14) continue;
    timberBetween(wood, at(x, y + random.around(0.02), from), at(x + random.around(0.04), y + random.around(0.05), to), 0.19, 0.035, 770 + index, { ...BEAM, spacing: 0.1, bevel: 0.01 });
  }
  timberBetween(wood, at(-1.25, 2.86, 2.74), at(0.55, 2.82, 2.74), 0.3, 0.26, 765);
  // Boards that slid off the broken side have piled against what is left of its wall.
  for (let index = 0; index < 9; index += 1) {
    const z = random.between(-2, 2.6);
    timberBetween(wood, at(WIDE / 2 + random.between(0.9, 2), 0.35 + random.next() * 0.2, z + random.around(0.9)), at(WIDE / 2 - random.between(0, 0.9), random.between(1.2, 2.1), z), 0.2, 0.035, 1100 + index, { ...BEAM, spacing: 0.1, bevel: 0.01 });
  }

  // The door hangs from its last hinge, one board short.
  for (const [index, u] of [0, 0.21, 0.43, 0.84].entries()) timberBetween(wood, at(-0.98 + u * 0.55, 0.42 + u * 0.16, 2.95 + u * 0.72), at(-0.93 + u * 0.52, 2.35 + u * 0.12 - (index === 2 ? 0.45 : 0), 2.86 + u * 0.74), 0.19, 0.045, 1130 + index, { ...BEAM, spacing: 0.08, bevel: 0.01 });
  for (const y of [0.85, 1.85]) timberBetween(wood, at(-1.02, y - 0.02, 2.99), at(-0.42, y + 0.12, 3.7), 0.12, 0.05, 1140 + y * 10);
  // Indoors it is night, but for what the lantern throws over the sill.
  const night = new MeshBasicNodeMaterial({ transparent: true, fog: false });
  night.colorNode = vec3(0.004, 0.005, 0.003);
  night.opacityNode = smoothstep(float(0.12), float(0.5), uv().y.add(cloud(2, 9).mul(0.08))).mul(0.96);
  const indoors = stage.put(new Mesh(new PlaneGeometry(1.75, 2.7), night), false);
  indoors.applyMatrix4(put(-0.35, 1.5, 1.7));
  // What broke the roof still lies on it: a dead tree, down from behind.
  const deadfall: Trunk = { at: [8.2, -0.3, -14.9], height: 6.6, girth: 0.36, top: 0.42, lean: [-4.6, 0.4], crook: 0.5, ribs: 5, flare: 0.9, rise: 0.5, sharp: 4, around: 44, rows: 70, barkMetres: bark.tileMetres, broken: true };
  const toppled = new Sculpture();
  const stem = addTrunk(toppled, deadfall, 1201);
  addLimbs(toppled, deadfall, stem, { from: 0.4, to: 0.97, count: 9, metres: 2.4, shrink: 0.4, thick: 0.42, climb: 0.35, crook: 0.24, forks: 2 }, 1203);
  // An older one has sunk to its back in the open water, and sedge has taken root along it.
  const sunken: Trunk = { at: [-3.9, -0.2, -8.3], height: 0.1, girth: 0.24, top: 0.2, lean: [1.7, 2.1], crook: 0.35, ribs: 4, flare: 0.7, rise: 0.2, sharp: 3, around: 44, rows: 60, barkMetres: bark.tileMetres, broken: true };
  const drowned = addTrunk(toppled, sunken, 1211);
  addLimbs(toppled, sunken, drowned, { from: 0.3, to: 0.95, count: 5, metres: 1.3, shrink: 0.4, thick: 0.4, climb: 0.7, crook: 0.26, forks: 2 }, 1213);
  stage.add(toppled.geometry(), clad);

  // The causeway: split boards on crooked piles, some gone, some sprung.
  const boards = new Sculpture();
  const heading = new Vector3();
  let travelled = 0;
  for (let index = 1; index < WAY.length - 1; index += 1) {
    const spot = WAY[index]!;
    heading.copy(WAY[index + 1]!).sub(WAY[index - 1]!).normalize();
    travelled += spot.distanceTo(WAY[index - 1]!);
    const turn = Math.atan2(heading.x, heading.z);
    const wide = spot.distanceTo(WAY[index + 1]!);
    const share = travelled * 0.9;
    const isGone = [31, 32, 58, 84, 85, 86, 109, 127].includes(index);
    const sag = 0.05 * Math.sin(share * 1.7) - 0.11 * step(4.5, 6, travelled) * step(8, 6.4, travelled) - 0.14 * step(12, 15, travelled);
    if (!isGone && index % 2 === 0) {
      const lifted = random.next() < 0.1 ? 0.12 : 0;
      addBlock(boards, new Matrix4().makeRotationY(turn + random.around(0.07)).multiply(new Matrix4().makeRotationZ(random.around(0.03) + lifted)).setPosition(spot.x + random.around(0.06), DECK + sag + lifted * 0.4, spot.z).multiply(new Matrix4().makeRotationX(-Math.PI / 2)),
        [random.between(1.15, 1.6), wide * 1.86 - random.between(0.01, 0.04), 0.055], { bevel: 0.014, bevelSteps: 2, spacing: index < 60 ? 0.03 : 0.07, lumps: 0.02, lumpMetres: 0.3, chips: 0.03, chipMetres: 0.09 }, 800 + index);
    }
    if (index % 17 === 9) {
      for (const side of [-1, 1]) {
        const [px, pz] = [spot.x + heading.z * side * 0.6, spot.z - heading.x * side * 0.6];
        const high = DECK + sag + (random.next() < 0.4 ? random.between(0.3, 0.75) : -0.02);
        addTube(wood, [-1.2, -0.2, 0.2, high].map((y) => new Vector3(px + random.around(0.02) + side * y * 0.05, y, pz)), () => 0.075, { around: 14, sawn: true, lumps: 0.016, lumpMetres: 0.15, flutes: 0.05, fluteCount: 5 }, 940 + index + side);
      }
      timberBetween(wood, [spot.x + heading.z * 0.78, DECK + sag - 0.1, spot.z - heading.x * 0.78], [spot.x - heading.z * 0.78, DECK + sag - 0.1, spot.z + heading.x * 0.78], 0.11, 0.12, 980 + index);
    }
  }
  const rotten = tinted(tinted(carved(planks, 1.5, 0.42), piece.x.mul(0.6).add(0.95) as unknown as Float), vec3(1.25, 1.2, 1.1) as unknown as Vec3);
  const slippery = await stage.coat(rotten, [{ ...green, amount: smoothstep(float(0.05), float(0.6), cloud(1.1, 41).add(worldNormal.y.mul(0.2))).mul(0.6) as never }, { layer: 'wet', amount: 0.3 }]);
  // Rain glistens on the boards, but no facet may throw the lantern back like a mirror.
  const soaked = (material: MeshStandardNodeMaterial): void => {
    slippery(material);
    material.roughnessNode = max(float(material.roughnessNode as never), 0.42);
  };
  stage.add(boards.geometry(), soaked);
  stage.add(wood.geometry(), soaked);

  // The lantern hangs from a crooked pole where the causeway ends.
  const pole = [3.35, -9.05] as const;
  addTube(yard.wood, curve([[pole[0] + 0.1, -0.8, pole[1]], [pole[0], 0.8, pole[1]], [pole[0] - 0.12, 2, pole[1] + 0.05], [pole[0] - 0.3, 2.55, pole[1] + 0.14], [pole[0] - 0.62, 2.62, pole[1] + 0.26]], 8), (t) => 0.06 - t * 0.028, { around: 12, lumps: 0.014, lumpMetres: 0.16 }, 1001);
  lantern(stage, yard, [pole[0] - 0.6, 2.6, pole[1] + 0.25], 0.2, 16, 1002, true);
  stage.lamp('#ff9c50', 9, at(-0.5, 1.7, 1), false);
  stage.add(yard.wood.geometry(), soaked);
  addIron(stage, yard.iron);

  // Old war gear rusts in the mud beside the way: a dump of blades, hoops and plates.
  let mud = tinted(ground(peat, 1.5), vec3(0.72, 0.8, 0.72) as unknown as Vec3);
  const heap = smoothstep(float(0.3), float(0.65), paint.x.add(cloud(1.6, 9).mul(0.3)));
  mud = mixLayers({ ...mud, metal: float(0) as unknown as Float }, ground(scrap, 1.5, 1, worldPosition, true), heap as unknown as Float);
  const shore = smoothstep(float(0.16), float(-0.02), worldPosition.y.add(cloud(3, 3).mul(0.05)));
  mud = { ...tinted(mud, shore.mul(-0.45).add(1) as unknown as Float), roughness: mix(mud.roughness, float(0.18), shore.mul(0.85)) as unknown as Float };
  const masks = (x: number, z: number): readonly [number, number, number, number] => [step(1.5, 0.5, Math.hypot(x - 4.1, z + 4.4)), 0, 0, 0];
  const damp = await stage.coat(mud, [{ ...green, amount: smoothstep(float(0.05), float(0.6), cloud(0.8, 11).add(worldPosition.y.mul(0.9))).mul(0.85) as never }]);
  stage.add(terrain({ x: [-55, 55], z: [-58, 2] }, 520, 460, lie, 2, masks, 1.6), damp);
  stage.add(terrain({ x: [-55, 55], z: [58, 2] }, 340, 280, lie, 2, masks, 1.6), damp);

  layWater(stage, { level: 0, centre: [0, 0], size: [116, 116], sharpness: 0.5, ripples: 2.6, bend: 0.012, body: [0.006, 0.011, 0.008], murk: 0.93, least: 0.05 });
  // Duckweed gathers in rafts in the slack water, and the way through it closes behind whatever passes.
  const raft = new MeshStandardNodeMaterial();
  const swirl = worldPosition.xz.add(vec2(drift(0.5, 3), drift(0.5, 9)).mul(0.5)) as unknown as Vec2;
  const leaves = laid(weed, swirl, 1.2, false);
  wear(raft, tinted(leaves, vec3(0.62, 0.72, 0.42) as unknown as Vec3));
  const slack = cloud(0.22, 71).add(cloud(0.9, 73).mul(0.42)).add(cloud(3.4, 75).mul(0.2)).toVar();
  const lane = smoothstep(float(3.4), float(0.6), worldPosition.x.add(worldPosition.z.mul(0.3)).add(2.6).abs()).mul(0.42);
  raft.maskNode = slack.sub(lane).sub(0.02).add(leaves.colour.g.mul(1.1).sub(0.14)).greaterThan(0.06).and(max(leaves.colour.g, 0).greaterThan(0.035)) as never;
  const mat = stage.put(new Mesh(new PlaneGeometry(90, 90).rotateX(-Math.PI / 2).translate(0, 0.006, -6), raft), false);
  mat.layers.set(SUBMERGED);

  // Sedge on the banks, reeds in the shallows.
  const [sedge, reeds]: [Blade[], Blade[]] = [[], []];
  for (const [x, z] of strewn(random, 90000, [0, -3], 1.2, 34, 0.85)) {
    const [y, patch] = [lie(x, z), fractal(x * 0.6, 7, z * 0.6, 47, 3)];
    if (Math.hypot(x - HUT[0] + 0.7, z - HUT[1] - 0.8) < 2.3) continue;
    if (y > 0.05 && patch > -0.1) sedge.push({ root: [x, y - 0.02, z], height: random.between(0.16, 0.5) * (1 + patch * 1.4), heading: patch * 7 + random.around(1.2), lean: random.between(0.3, 0.95), width: 0.006 + Math.max(Math.hypot(x, z) - 6, 0) * 0.0007, tone: random.next() });
    else if (y > -0.4 && y < 0.02 && patch > 0.16) reeds.push({ root: [x, y, z], height: random.between(0.6, 1.5) - y, heading: patch * 5 + random.around(0.9), lean: random.between(0.08, 0.6), width: 0.008 + Math.max(Math.hypot(x, z) - 8, 0) * 0.0005, tone: random.next() });
  }
  const dull = { root: [0.015, 0.028, 0.012], middle: [0.06, 0.1, 0.035], tip: [0.18, 0.23, 0.08], dry: [0.24, 0.19, 0.09], dryness: 0.34, glow: 0.02, through: [0.2, 0.26, 0.08] } as const;
  plantGrass(stage, sedge, dull, false, [0, -3]);
  plantGrass(stage, reeds, { ...dull, dryness: 0.5 }, false, [0, -3]);
  hangFronds(stage, 'beard', veils, { dark: [0.02, 0.03, 0.018], light: [0.11, 0.14, 0.075], through: [0.16, 0.21, 0.08], strength: 1 }, 91);

  stage.sky('#4f6660', '#9fb3a0', '#1c2620', 0.75, { colour: '#d2dcbc', direction: GLOW, strength: 0.75, tightness: 9, veils: true });
  stage.sun('#cfe0c0', 2.1, [GLOW[0], 0.5, GLOW[2]], [0.6, 0, -7], 15, 3.4, 0.03);
  stage.fill('#8fab9c', '#28332a', 0.85);
  stage.haze('#7d9486', 0.034, 0.05, 4, 0.5);
  const rain = blow(stage, { count: 2600, centre: [0, 3.4, -5], box: [17, 8, 17], wind: [-0.7, -8.5, 0.5], size: 0.005, long: 28, colour: [0.55, 0.66, 0.6], opacity: 0.13, seed: 5 });
  rain.layers.set(SUBMERGED);
  stage.compose({ occlusionSamples: 8, occlusionScale: 0.6, exposure: 1.02, shadows: [0.9, 1.03, 1], highlights: [1.02, 1.02, 0.94], lift: [0.008, 0.016, 0.014], contrast: 1.1, saturation: 1.06, occlusion: 0.85, occlusionMetres: 0.3, bloom: 0.18, bloomThreshold: 1 }, {
    glows: yard.glows.map((glow) => ({ ...glow, strength: 0.045, core: 0.2, reach: 1.8 })), mist: { colour: '#8ea392', density: 0.075, height: 1.1, level: 0, banks: 0.16 }
  });
}
