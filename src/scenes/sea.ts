import { type BufferGeometry, DoubleSide, Matrix4, Quaternion, Vector3, type Mesh } from 'three/webgpu';
import { abs, dot, float, max, mix, smoothstep, vec2, vec3 } from 'three/tsl';
import type { Float, Vec2, Vec3 } from '../surface/nodes/types';
import { addSheaf } from './crags';
import { blow } from './dust';
import { SHIP, Rigging, buildShip } from './longship';
import { calmed, carved, cloud, drift, mixLayers, piece, tinted, wear, worldNormal, worldPosition, wrapped } from './layers';
import { Random, fractal } from './noise';
import { collar, layOcean, surge, type Swell } from './ocean';
import { Sculpture, addStone } from './shapes';
import type { SceneStage } from './stage';
import { hangFronds, type Hung } from './wildwood';

const SUN = [0.9, 0.3, 0.02] as const;
const SWELLS: readonly Swell[] = [
  { heading: 0.35, length: 31, height: 1.35, phase: 2.6 }, { heading: 0.75, length: 19, height: 0.7, phase: 3.7 }, { heading: -0.1, length: 11.5, height: 0.44, phase: 4.4 },
  { heading: 1.15, length: 7.3, height: 0.28, phase: 1.3 }, { heading: 0.2, length: 4.4, height: 0.17, phase: 5.2 }, { heading: 1.6, length: 2.9, height: 0.1, phase: 0.8 }
];
/** Where the ship rides, and which way her prow points: turned from +z towards +x. */
const BERTH = [6.6, -17.5] as const;
const HEADING = -0.92;
const STACK = [-13.5, -30] as const;
/** Skerries awash: [x, z, reach]. */
const SKERRIES = [[-2.75, -4.6, 1.15], [-4.3, -5.7, 1.5], [-1.75, -5.4, 0.55], [-9.2, -26.5, 1.6], [-18, -27, 2], [9, 12, 2.4], [12, 15, 1.6]] as const;

/** Under sail in a following sea: a clinker ship drives past a stack that the swell breaks on. */
export async function sea(stage: SceneStage): Promise<void> {
  const [rock, planks, canvas, shingle, rope, weed] = [
    await stage.bake('sea-rock', 2048), await stage.bake('sea-hull', 2048), await stage.bake('sea-sail', 2048), await stage.bake('sea-shingle', 1024), await stage.bake('sea-rope', 1024), await stage.bake('sea-kelp', 1024)
  ];
  stage.view({ position: [0, 2.9, 0], yaw: -4, pitch: 2.6, fov: 54, orbit: { ahead: 5.5, far: 1.15, sink: 0.5, climb: 40 } });
  const random = new Random(211);

  // The ship, built where she rides at rest; the sea then lifts and tips her as one.
  const kit = new Rigging();
  const berth = new Matrix4().makeRotationY(HEADING).setPosition(BERTH[0], -SHIP.draught, BERTH[1]);
  buildShip(kit, berth, 1.25, 221);
  const wetted = smoothstep(float(1), float(0.1), worldPosition.y.add(cloud(1.2, 3).mul(0.35)));
  let strakes = tinted(tinted(carved(planks, 1.3), piece.x.mul(0.35).add(0.85) as unknown as Float), wetted.mul(-0.45).add(1) as unknown as Float);
  strakes = { ...strakes, roughness: mix(strakes.roughness, float(0.25), wetted.mul(0.8)) as unknown as Float };
  const timber = tinted(tinted(carved(planks, 0.7, 1.7), piece.x.mul(0.6).add(0.65) as unknown as Float), vec3(1.05, 0.98, 0.9) as unknown as Vec3);
  const pose: Mesh[] = [
    stage.add(kit.hull.geometry(), (material) => { wear(material, strakes); material.side = DoubleSide; }),
    stage.add(kit.timber.geometry(), timber), stage.add(kit.cargo.geometry(), timber),
    stage.add(kit.rope.geometry(), carved(rope, 1.2)),
    stage.add(kit.iron.geometry(), (material) => { material.colorNode = vec3(0.12, 0.11, 0.11); material.roughness = 0.45; material.metalness = 0.75; }),
    stage.add(kit.shields.geometry(), tinted(carved(planks, 0.8, 1.6), shieldPaint())),
    stage.add(kit.sail.geometry(), (material) => {
      const weave = carved(canvas, 1.2);
      wear(material, weave);
      // The low sun stands behind the wool and shows through it.
      material.emissiveNode = weave.colour.mul(vec3(0.42, 0.27, 0.15));
      material.side = DoubleSide;
    })
  ];
  const [centre, ahead, abeam] = [new Vector3(BERTH[0], 0, BERTH[1]), new Vector3(Math.sin(HEADING), 0, Math.cos(HEADING)), new Vector3(Math.cos(HEADING), 0, -Math.sin(HEADING))];
  const level = (along: number, across: number, seconds: number): number => surge(SWELLS, centre.x + ahead.x * along + abeam.x * across, centre.z + ahead.z * along + abeam.z * across, seconds);
  stage.follow((seconds) => {
    const [bow, waist, stern] = [level(5.5, 0, seconds), level(0, 0, seconds), level(-5.5, 0, seconds)];
    const [port, starboard] = [level(0, 1.6, seconds), level(0, -1.6, seconds)];
    const pitch = -Math.atan2(bow - stern, 11) * 0.75;
    const roll = Math.atan2(port - starboard, 3.2) * 0.45 - 0.035;
    const turn = new Quaternion().setFromAxisAngle(abeam, pitch).multiply(new Quaternion().setFromAxisAngle(ahead, roll));
    const matrix = new Matrix4().makeTranslation(centre.x, (bow + waist * 2 + stern) / 4, centre.z).multiply(new Matrix4().makeRotationFromQuaternion(turn)).multiply(new Matrix4().makeTranslation(-centre.x, 0, -centre.z));
    for (const mesh of pose) {
      mesh.matrixAutoUpdate = false;
      mesh.matrix.copy(matrix);
      mesh.matrixWorldNeedsUpdate = true;
    }
  }, true);

  // The stack: a splinter of a lost cliff, undercut by the sea, its lesser fragments about it.
  const [stack, skerries] = [new Sculpture(), new Sculpture()];
  addSheaf(stack, [STACK[0], -3, STACK[1]], 3.6, 20, 12, [0.05, 0.03], 0.16, 231, 0.12);
  addSheaf(stack, [STACK[0] + 5.6, -2, STACK[1] + 1.2], 1.4, 5.6, 7, [-0.16, 0.05], 0.11, 232, 0.12);
  addSheaf(stack, [-58, -4, -120], 11, 34, 9, [0.12, 0], 0.5, 233, 0.12);
  addSheaf(stack, [-78, -4, -128], 14, 22, 9, [0.05, 0], 0.5, 234, 0.12);
  addSheaf(stack, [30, -3, 46], 5, 17, 9, [-0.1, 0.05], 0.3, 235, 0.12);
  addSheaf(stack, [-34, -3, 38], 4, 11, 8, [0.12, 0.05], 0.3, 236, 0.12);
  for (const [index, [x, z, reach]] of SKERRIES.entries()) addStone(skerries, [x, reach * 0.12 - 0.12, z], reach, Math.round(60 + (z > -8 ? reach * 70 : reach * 16)), 240 + index, 0.5);
  for (const [x, z, size, y] of [[-3.35, -3.95, 0.3, 0.42], [-3, -3.8, 0.18, 0.32], [-2.2, -4.2, 0.24, 0.3], [-5.1, -4.9, 0.4, 0.4]] as const) addStone(skerries, [x, y, z], size, 34, Math.round(260 + x * 10), 0.7);
  const face = tinted(wrapped(rock, 1.5, 1), cloud(0.3, 5).mul(0.35).add(1.05) as unknown as Float);
  // Dark and weedy as far up as the tide comes; bleached by birds and salt above.
  const tide = smoothstep(float(1.7), float(0.5), worldPosition.y.add(cloud(0.8, 7).mul(0.6)));
  const wet = smoothstep(float(2.4), float(1), worldPosition.y.add(cloud(0.6, 9).mul(0.7)));
  const kelp = tinted(wrapped(weed, 1.4, 1), vec3(0.75, 0.75, 0.65) as unknown as Vec3);
  const draped = mixLayers(face, kelp, tide.mul(smoothstep(float(-0.25), float(0.25), cloud(0.9, 11).add(worldNormal.y.mul(0.35)))) as unknown as Float);
  const drenched = { ...tinted(draped, wet.mul(-0.4).add(1) as unknown as Float), roughness: mix(draped.roughness, float(0.18), wet.mul(0.85)) as unknown as Float };
  const lit = tinted(drenched, mix(vec3(1), vec3(1.3, 1.28, 1.22), smoothstep(float(0.2), float(0.7), worldNormal.y.add(cloud(0.5, 13).mul(0.4))).mul(wet.oneMinus())) as unknown as Vec3);
  stage.add(stack.geometry(), await stage.coat(lit, [{ layer: 'streaks', amount: 0.35 }, { layer: 'lichen', amount: smoothstep(float(4), float(9), worldPosition.y).mul(0.4) as never }]));
  const pebbled = mixLayers(lit, calmed(tinted(wrapped(shingle, 1.3, 1.6), 0.7), float(0.9) as unknown as Float), smoothstep(float(0.2), float(0.5), cloud(1.4, 15).add(worldNormal.y.mul(0.25)).sub(0.1)) as unknown as Float);
  stage.add(skerries.geometry(), pebbled);
  const fronds: Hung[] = [];
  for (let index = 0; index < 130; index += 1) {
    const [x0, z0, reach] = SKERRIES[index % 3]!;
    const angle = random.between(0, 6.28);
    const [x, z] = [x0 + Math.cos(angle) * reach * random.between(0.7, 0.92), z0 + Math.sin(angle) * reach * random.between(0.6, 0.85)];
    fronds.push({ at: [x, random.between(0.12, 0.42), z], heading: angle, size: random.between(0.3, 0.7) });
  }
  hangFronds(stage, 'veil', fronds, { dark: [0.02, 0.018, 0.006], light: [0.12, 0.085, 0.02], through: [0.3, 0.18, 0.03], strength: 1 }, 271);

  // White water: about everything that stands in the sea, along the ship's side, and in her wake.
  const place = (at: Vec2): { along: Float; across: Float } => {
    const off = at.sub(vec2(...BERTH));
    return { along: dot(off, vec2(ahead.x, ahead.z)) as unknown as Float, across: dot(off, vec2(abeam.x, abeam.z)) as unknown as Float };
  };
  const waist = (along: Float): Float => max(float(1).sub(abs(along.div(SHIP.long)).pow(2.4)), 0).pow(0.9).mul(SHIP.beam) as unknown as Float;
  const churned = (at: Vec2): Float => {
    let white = float(0) as unknown as Float;
    for (const [x, z, reach] of SKERRIES) white = max(white, collar(at.sub(vec2(x, z)).length().sub(reach * 0.82) as unknown as Float, reach * 0.75, at)) as unknown as Float;
    for (const [x, z, reach] of [[...STACK, 4.6], [STACK[0] + 5.6, STACK[1] + 1.2, 2], [30, 46, 6], [-34, 38, 5]] as const) white = max(white, collar(at.sub(vec2(x, z)).length().sub(reach) as unknown as Float, reach * 0.8, at)) as unknown as Float;
    const { along, across } = place(at);
    const aside = abs(across);
    const beside = collar(aside.sub(waist(along)) as unknown as Float, 0.75, at).mul(smoothstep(float(-SHIP.long - 0.5), float(-SHIP.long + 1), along)).mul(smoothstep(float(SHIP.long + 0.6), float(SHIP.long - 0.8), along));
    // Two waves open from her stem, and a road of broken water lies behind her.
    const back = float(SHIP.long).sub(along);
    const arms = smoothstep(float(0.95), float(0), abs(aside.sub(back.mul(0.27).add(0.15)))).mul(smoothstep(float(17), float(1), back)).mul(smoothstep(float(-0.5), float(0.4), back));
    const astern = float(-SHIP.long + 0.8).sub(along);
    const wake = smoothstep(astern.mul(0.075).add(1.5), float(0.2), aside).mul(smoothstep(float(0), float(1), astern)).mul(smoothstep(float(46), float(3), astern)).mul(0.85);
    return max(white, max(beside, max(arms, wake))) as unknown as Float;
  };
  layOcean(stage, {
    swells: SWELLS, centre: [0, 0], deep: [0.008, 0.032, 0.042], shallow: [0.02, 0.085, 0.09], through: [0.05, 0.3, 0.22], foam: [0.78, 0.83, 0.84], sun: SUN, churned,
    kept: () => {
      // Water is kept out of the hull itself, wherever the swell has carried it from.
      const { along, across } = place(worldPosition.xz as unknown as Vec2);
      return smoothstep(float(-0.02), float(0.02), waist(along).mul(0.93).sub(abs(across))) as unknown as Float;
    }
  });
  const spray = (x: number, y: number, z: number, box: readonly [number, number, number], count: number, size: number, wind: readonly [number, number, number], seed: number): void => {
    blow(stage, { count, centre: [x, y, z], box, wind, size, colour: [1.1, 1.05, 0.98], opacity: 0.42, sway: 0.2, seed });
  };
  const stem = centre.clone().addScaledVector(ahead, SHIP.long - 0.3);
  spray(stem.x, 0.5, stem.z, [2.6, 1.3, 2.6], 1200, 0.018, [0.9, 0.7, 0.6], 281);
  spray(STACK[0] + 1.5, 1.5, STACK[1] + 3.6, [9, 3.4, 2.6], 2600, 0.032, [0.8, 1.1, 0.3], 282);
  spray(-2.9, 0.55, -4.4, [2.8, 0.8, 1.6], 500, 0.009, [0.6, 0.5, 0.2], 283);

  const gulls = flock(random);
  const birds = stage.add(gulls, (material) => { material.colorNode = vec3(0.5, 0.52, 0.55); material.roughness = 0.9; material.side = DoubleSide; }, false);
  stage.follow((seconds) => { birds.position.set(Math.sin(seconds * 0.12) * 3, Math.sin(seconds * 0.2) * 0.5, Math.cos(seconds * 0.12) * 3 - 3); });

  stage.sky('#4a78a4', '#f0cfa4', '#1a3a44', 0.75, { colour: '#ffdba4', direction: SUN, strength: 0.95, tightness: 10, veils: true }, { colour: '#ffe4c4', shade: '#76839a', amount: 0.95, seed: 33 });
  stage.sun('#ffc27c', 6.6, SUN, [4.5, 2.5, -15], 17, 2, 0.03);
  stage.fill('#9cbcdc', '#1c4450', 0.7);
  stage.haze('#c9bda8', 0.0058, 0.012, 10, 0.7);
  const low = new Vector3(...SUN).normalize();
  stage.compose({ occlusionSamples: 8, occlusionScale: 0.6, exposure: 0.88, shadows: [0.94, 1, 1.07], highlights: [1.04, 1, 0.94], lift: [0.006, 0.012, 0.018], contrast: 1.1, saturation: 1.05, occlusion: 0.8, occlusionMetres: 0.35, bloom: 0.16, bloomThreshold: 1.15 }, {
    glows: [{ at: [low.x * 280, low.y * 280, low.z * 280], colour: '#ffd79a', strength: 6, core: 5, reach: 22 }], mist: { colour: '#dcd0bc', density: 0.008, height: 2, level: 0, banks: 0.05 }
  });
}

/** Each shield has its own two faded colours, quartered. */
function shieldPaint(): Vec3 {
  const field = mix(mix(vec3(0.95, 0.3, 0.16), vec3(0.9, 0.72, 0.32), smoothstep(float(0.33), float(0.34), piece.x)), vec3(0.3, 0.55, 0.62), smoothstep(float(0.66), float(0.67), piece.x));
  return mix(field, vec3(1.15, 1.08, 0.95), smoothstep(float(0.1), float(0.35), drift(3.1, 5).abs().add(piece.y.mul(0.2)))) as unknown as Vec3;
}

/** Gulls on the wind about the stack: a bent wing to either side of a slim body. */
function flock(random: Random): BufferGeometry {
  const birds = new Sculpture();
  const [along, up] = [new Vector3(1, 0, 0), new Vector3(0, 1, 0)];
  for (let bird = 0; bird < 15; bird += 1) {
    const spread = random.between(0.55, 0.8);
    const matrix = new Matrix4().makeRotationY(random.between(0, 6.28)).multiply(new Matrix4().makeRotationZ(random.around(0.6)))
      .setPosition(STACK[0] + random.around(8) + 2, 9 + random.next() * 9 + fractal(bird, 1, 0, 291, 2) * 2, STACK[1] + random.around(7));
    const lift = random.between(-0.1, 0.35);
    const [first, start] = [birds.vertexCount, birds.indexCount];
    for (const [s, y, front, back] of [[-1, lift, -0.02, 0.02], [-0.45, 0.22, -0.13, 0.08], [0, 0, -0.17, 0.2], [0.45, 0.22, -0.13, 0.08], [1, lift, -0.02, 0.02]] as const) {
      for (const z of [front, back]) birds.vertex(new Vector3(s * spread, y * spread * 0.6, z * spread + Math.abs(s) * 0.12).applyMatrix4(matrix), [s, z], along, up, [0.5, 0.5, 1, 0]);
    }
    for (let part = 0; part < 4; part += 1) birds.quad(first + part * 2, first + part * 2 + 1, first + part * 2 + 3, first + part * 2 + 2);
    birds.smooth(first, start);
  }
  return birds.geometry();
}
