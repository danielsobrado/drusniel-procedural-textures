import { type BufferGeometry, DoubleSide, Matrix4, Quaternion, Vector3 } from 'three/webgpu';
import { abs, dot, float, max, mix, sin, smoothstep, uniform, vec2, vec3, vec4 } from 'three/tsl';
import type { Float, Vec2, Vec3 } from '../surface/nodes/types';
import { blow } from './dust';
import { SHIP, Rigging, buildShip } from './longship';
import { calmed, carved, cloud, drift, mixLayers, piece, tinted, type Layer, wear, worldNormal, worldPosition, wrapped } from './layers';
import { Random, fractal } from '../shapes/noise';
import { collar, layOcean, surge, type Swell } from './ocean';
import { addSeaStack, burst } from './seastack';
import { Sculpture, addBoulder, addStone } from '../shapes/sculpture';
import type { SceneStage } from './stage';
import { hangFronds, type Hung } from './wildwood';

const SUN = [0.9, 0.3, 0.02] as const;
/** Each train runs with others of nearly its length and heading, so that waves come in groups and no crest runs on for long. They fall in step about the ship. */
const SWELLS: readonly Swell[] = [
  { heading: 0.35, length: 31, height: 0.945, phase: 1.57 }, { heading: -0.08, length: 27, height: 0.567, phase: 2.04 }, { heading: 0.8, length: 36, height: 0.567, phase: 4.4 },
  { heading: 0.75, length: 19, height: 0.462, phase: 3.93 }, { heading: 1.25, length: 16.2, height: 0.308, phase: 5.65 }, { heading: 0.3, length: 22.5, height: 0.308, phase: 2.67 },
  { heading: -0.1, length: 11.5, height: 0.29, phase: 4.4 }, { heading: -0.55, length: 10.1, height: 0.198, phase: 0.79 }, { heading: 0.36, length: 13.2, height: 0.198, phase: 1.26 },
  { heading: 1.15, length: 7.3, height: 0.168, phase: 1.26 }, { heading: 0.62, length: 6.5, height: 0.14, phase: 1.57 }, { heading: 1.68, length: 8.3, height: 0.14, phase: 1.26 },
  { heading: 0.2, length: 4.4, height: 0.119, phase: 5.18 }, { heading: -0.3, length: 4.9, height: 0.085, phase: 1.26 }, { heading: 1.6, length: 2.9, height: 0.07, phase: 0.63 }, { heading: 1.05, length: 3.3, height: 0.06, phase: 3.14 }
];
/** Where the ship rides, and which way her prow points: turned from +z towards +x. */
const BERTH = [6.6, -17.5] as const;
const HEADING = -0.92;
const STACK = [-13.5, -30] as const;
/** Rock that stands clear of the sea: [x, z, half widths, height, lean x and z, share of girth at the top, bed, spacing, seed]. */
const STACKS = [
  [-13.8, -30, 3.7, 3.1, 16.5, 1.1, 0, 0.55, 1.15, 0.1, 231], [-17.4, -31.2, 2.7, 2.6, 8.6, -0.5, 0, 0.62, 1, 0.1, 232], [-7.4, -28.4, 1.7, 1.2, 3.5, 1.3, 0.2, 0.5, 0.62, 0.08, 243],
  [-58, -122, 11, 9, 31, 5, 0, 0.6, 3, 0.45, 234], [-79, -130, 15, 10, 19, 0, 0, 0.75, 2.6, 0.5, 235],
  [31, 47, 5, 4, 15, -2, 0, 0.55, 1.6, 0.22, 236], [37.5, 49, 3.4, 3, 6.5, 1, 0, 0.6, 1.2, 0.22, 237], [-30, 40, 3.2, 3.6, 8.5, 0.8, 0, 0.6, 1.2, 0.2, 238],
  [-95, 190, 70, 26, 24, 0, 0, 0.72, 5, 1.6, 239], [20, 230, 60, 24, 13, 0, 0, 0.75, 4, 1.6, 240]
] as const;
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
  buildShip(kit, berth, 1.95, 221);
  const wetted = smoothstep(float(1), float(0.1), worldPosition.y.add(cloud(1.2, 3).mul(0.35)));
  let strakes = tinted(tinted(carved(planks, 1.3), piece.x.mul(0.35).add(0.85) as unknown as Float), wetted.mul(-0.45).add(1) as unknown as Float);
  strakes = { ...strakes, roughness: mix(strakes.roughness, float(0.25), wetted.mul(0.8)) as unknown as Float };
  const timber = tinted(tinted(carved(planks, 0.7, 1.7), piece.x.mul(0.6).add(0.65) as unknown as Float), vec3(1.05, 0.98, 0.9) as unknown as Vec3);
  const pose = [
    stage.add(kit.hull.geometry(), (material) => { wear(material, strakes); material.side = DoubleSide; }),
    stage.add(kit.timber.geometry(), timber), stage.add(kit.cargo.geometry(), timber),
    stage.add(kit.rope.geometry(), carved(rope, 1.2)),
    stage.add(kit.iron.geometry(), (material) => { material.colorNode = vec3(0.12, 0.11, 0.11); material.roughness = 0.45; material.metalness = 0.75; }),
    stage.add(kit.shields.geometry(), shieldPaint(carved(planks, 0.8, 1.6))),
    stage.add(kit.sail.geometry(), (material) => {
      const weave = carved(canvas, 1.2);
      wear(material, weave);
      // The low sun stands behind the wool and shows through it.
      // More of it where the cloth is square to the sun, less where a fold or the turn of the belly lies along it: that is what shows it to be full.
      const square = smoothstep(float(0.1), float(0.85), worldNormal.dot(vec3(...SUN).normalize()).abs());
      material.emissiveNode = weave.colour.mul(vec3(0.42, 0.27, 0.15)).mul(square.mul(1.05).add(0.22));
      material.side = DoubleSide;
    })
  ].flat();
  const [centre, ahead, abeam] = [new Vector3(BERTH[0], 0, BERTH[1]), new Vector3(Math.sin(HEADING), 0, Math.cos(HEADING)), new Vector3(Math.cos(HEADING), 0, -Math.sin(HEADING))];
  const level = (along: number, across: number, seconds: number): number => surge(SWELLS, centre.x + ahead.x * along + abeam.x * across, centre.z + ahead.z * along + abeam.z * across, seconds);
  /** From the world to the ship as she was built, lying level. */
  const righted = uniform(new Matrix4());
  stage.follow((seconds) => {
    const [bow, waist, stern] = [level(5.5, 0, seconds), level(0, 0, seconds), level(-5.5, 0, seconds)];
    const [port, starboard] = [level(0, 1.6, seconds), level(0, -1.6, seconds)];
    const pitch = -Math.atan2(bow - stern, 11) * 0.75;
    const roll = Math.atan2(port - starboard, 3.2) * 0.85 - 0.02;
    const turn = new Quaternion().setFromAxisAngle(abeam, pitch).multiply(new Quaternion().setFromAxisAngle(ahead, roll));
    const matrix = new Matrix4().makeTranslation(centre.x, (bow + waist * 2 + stern) / 4 - 0.14, centre.z).multiply(new Matrix4().makeRotationFromQuaternion(turn)).multiply(new Matrix4().makeTranslation(-centre.x, 0, -centre.z));
    righted.value.copy(matrix).invert();
    for (const mesh of pose) {
      mesh.matrixAutoUpdate = false;
      mesh.matrix.copy(matrix);
      mesh.matrixWorldNeedsUpdate = true;
    }
  }, true);

  // The stack: a splinter of a lost cliff, undercut by the sea, its lesser fragments about it.
  const [stack, skerries] = [new Sculpture(), new Sculpture()];
  for (const [x, z, rx, rz, tall, lx, lz, top, bed, spacing, seed] of STACKS) addSeaStack(stack, { at: [x, 0, z], reach: [rx, rz], tall, lean: [lx, lz], top, bed, spacing }, seed);
  for (const [index, [x, z, reach]] of SKERRIES.entries()) addStone(skerries, [x, reach * 0.12 - 0.12, z], reach, Math.round(60 + (z > -8 ? reach * 70 : reach * 16)), 240 + index, 0.5);
  for (const [x, z, size, y] of [[-3.35, -3.95, 0.3, 0.42], [-3, -3.8, 0.18, 0.32], [-2.2, -4.2, 0.24, 0.3], [-5.1, -4.9, 0.4, 0.4]] as const) addStone(skerries, [x, y, z], size, 34, Math.round(260 + x * 10), 0.7);
  // Two cuts of the rock at unlike sizes take turns, so that neither can be counted up the stack.
  const slid = vec3(worldPosition.x.mul(0.86).add(worldPosition.z.mul(0.5)), worldPosition.y.add(3.7), worldPosition.z.mul(0.86).sub(worldPosition.x.mul(0.5))) as unknown as Vec3;
  const twice = mixLayers(wrapped(rock, 1.5, 1), wrapped(rock, 1.7, 0.41, slid), smoothstep(float(-0.16), float(0.16), cloud(0.31, 35).add(drift(1.9, 37).mul(0.12))) as unknown as Float);
  const barnacled = tinted(twice, cloud(0.3, 5).mul(0.35).add(1.05) as unknown as Float);
  // Barnacles keep to the reach of the waves. Above it the beds of the rock show, each a little different.
  const beds = mix(vec3(0.15, 0.125, 0.105), vec3(0.32, 0.25, 0.185), smoothstep(float(0.2), float(0.8), piece.x.add(cloud(0.22, 27).mul(0.45)).add(drift(1, 29, vec3(worldPosition.x.mul(0.2), worldPosition.y.mul(2.4), worldPosition.z.mul(0.2)) as unknown as Vec3).mul(0.3))));
  const dry = smoothstep(float(2.2), float(4.2), worldPosition.y.add(cloud(0.7, 25).mul(1.2)));
  const face = { ...barnacled, colour: mix(barnacled.colour, beds.mul(barnacled.colour.g.mul(1.6).add(0.6)), dry.mul(0.85)) as unknown as Vec3 };
  // Dark and weedy as far up as the tide comes; bleached by birds and salt above.
  const tide = smoothstep(float(1.7), float(0.5), worldPosition.y.add(cloud(0.8, 7).mul(0.6)));
  const wet = smoothstep(float(2.4), float(1), worldPosition.y.add(cloud(0.6, 9).mul(0.7)));
  const kelp = tinted(wrapped(weed, 1.4, 1), vec3(0.75, 0.75, 0.65) as unknown as Vec3);
  const draped = mixLayers(face, kelp, tide.mul(smoothstep(float(-0.25), float(0.25), cloud(0.9, 11).add(worldNormal.y.mul(0.35)))) as unknown as Float);
  const drenched = { ...tinted(draped, wet.mul(-0.62).add(1) as unknown as Float), roughness: mix(draped.roughness, float(0.18), wet.mul(0.85)) as unknown as Float };
  // Birds have whitened the ledges, and thin salt grass holds on the top.
  const level0 = worldNormal.y.add(cloud(0.9, 13).mul(0.3)).add(drift(3.1, 17).mul(0.12)).toVar();
  const white = smoothstep(float(0.42), float(0.78), level0).mul(smoothstep(float(3.5), float(6), worldPosition.y)).mul(0.75);
  const green = smoothstep(float(0.55), float(0.8), level0).mul(smoothstep(float(0.02), float(0.2), piece.w)).mul(dry);
  const topped = mix(mix(drenched.colour, vec3(0.56, 0.54, 0.48), white), mix(vec3(0.07, 0.085, 0.02), vec3(0.17, 0.15, 0.045), cloud(1.1, 33).add(0.5).clamp(0, 1)), green);
  const lit = { ...drenched, colour: topped as unknown as Vec3 };
  stage.add(stack.geometry(), await stage.coat(lit, [{ layer: 'streaks', amount: 0.3 }]));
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
  /** Half width where she meets the water: a share of her beam, and less of it where the keel sweeps up. */
  const drawn = (along: Float): Float => waist(along).mul(max(float(1).sub(abs(along.div(SHIP.long)).pow(5)), 0)).mul(0.78) as unknown as Float;
  const churned = (at: Vec2): Float => {
    let white = float(0) as unknown as Float;
    for (const [x, z, reach] of SKERRIES) white = max(white, collar(at.sub(vec2(x, z)).length().sub(reach * 0.82) as unknown as Float, reach * 0.75, at)) as unknown as Float;
    for (const [x, z, reach] of [[-13.8, -30, 3.8], [-17.4, -31.2, 2.9], [-7.6, -28.6, 1.25], [31, 47, 5], [37.5, 49, 3.6], [-30, 40, 3.7]] as const) white = max(white, collar(at.sub(vec2(x, z)).length().sub(reach) as unknown as Float, reach * 0.35 + 1.1, at).mul(1.25)) as unknown as Float;
    // Water that has moved sideways with the swell foams where it is now, not where it came from.
    const { along, across } = place(worldPosition.xz as unknown as Vec2);
    const aside = abs(across);
    const fray = cloud(0.5, 53, vec3(along.mul(0.45), 0, across.mul(1.5)) as unknown as Vec3).toVar();
    const beside = collar(aside.sub(drawn(along)) as unknown as Float, 1.05, at).mul(fray.mul(0.9).add(1.25)).mul(smoothstep(float(-SHIP.long - 0.5), float(-SHIP.long + 1), along)).mul(smoothstep(float(SHIP.long + 0.6), float(SHIP.long - 0.8), along));
    // Two waves open from her stem, and a road of broken water lies behind her.
    const back = float(SHIP.long).sub(along);
    const arms = smoothstep(back.mul(0.07).add(0.7), float(0), abs(aside.sub(back.mul(0.27).add(0.3)))).mul(fray.mul(0.9).add(1.2)).mul(smoothstep(float(17), float(1), back)).mul(smoothstep(float(-0.5), float(0.4), back));
    const astern = float(-SHIP.long + 0.8).sub(along);
    const wake = smoothstep(astern.mul(0.075).add(1.5), float(0.2), aside).mul(smoothstep(float(0), float(1), astern)).mul(smoothstep(float(46), float(3), astern)).mul(fray.mul(1.1).add(0.72));
    return max(white, max(beside, max(arms, wake))) as unknown as Float;
  };
  // She weighs tons: water piles up at her stem, falls away along her waist and closes in a heap behind the sternpost.
  const pushed = (at: Vec2): Float => {
    const { along, across } = place(at);
    const aside = abs(across);
    const clear = max(aside.sub(drawn(along)), 0);
    const bell = (from: Float): Float => from.mul(from).negate().exp() as unknown as Float;
    const back = max(float(SHIP.long).sub(along), 0);
    const near = smoothstep(float(SHIP.long + 1.6), float(SHIP.long + 0.1), along);
    const heap = bell(along.sub(SHIP.long - 0.9).div(1.35) as unknown as Float).mul(bell(clear.div(0.75) as unknown as Float)).mul(0.5);
    const arm = bell(aside.sub(back.mul(0.27).add(0.45)).div(back.mul(0.035).add(0.42)) as unknown as Float).mul(back.div(-7.5).exp()).mul(near).mul(0.36);
    const trough = bell(along.add(0.6).div(3.4) as unknown as Float).mul(bell(clear.sub(0.1).div(1) as unknown as Float)).mul(-0.1);
    const close = bell(along.add(SHIP.long + 0.7).div(1.3) as unknown as Float).mul(bell(across.div(1.3) as unknown as Float)).mul(0.3);
    return heap.add(arm).add(trough).add(close) as unknown as Float;
  };
  layOcean(stage, {
    swells: SWELLS, centre: [0, 0], deep: [0.008, 0.032, 0.042], shallow: [0.02, 0.085, 0.09], through: [0.05, 0.3, 0.22], foam: [0.78, 0.83, 0.84], sun: SUN, churned, pushed,
    kept: () => {
      // Water is kept out of the hull itself, however she heels: her own section is asked for at the height where the water stands.
      const inside = righted.mul(vec4(worldPosition, 1)).xyz.toVar();
      const { along, across } = place(inside.xz as unknown as Vec2);
      const t = along.div(SHIP.long).abs().clamp(0, 1).toVar();
      const keel = t.pow(5).mul(0.95).toVar();
      const share = inside.y.add(SHIP.draught).sub(keel).div(t.pow(3.2).mul(1.15).add(SHIP.deep).sub(keel)).clamp(0, 1);
      const half = waist(along).mul(sin(share.pow(0.6).mul(Math.PI / 2)));
      return smoothstep(float(-0.02), float(0.02), half.mul(1.02).sub(0.021).sub(abs(across))) as unknown as Float;
    }
  });
  const spray = (x: number, y: number, z: number, box: readonly [number, number, number], count: number, size: number, wind: readonly [number, number, number], seed: number): void => {
    blow(stage, { count, centre: [x, y, z], box, wind, size, colour: [1.1, 1.05, 0.98], opacity: 0.42, sway: 0.2, seed });
  };
  const stem = centre.clone().addScaledVector(ahead, SHIP.long - 0.3);
  spray(stem.x, 0.5, stem.z, [2.6, 1.3, 2.6], 1500, 0.011, [0.9, 0.7, 0.6], 281);
  burst(stage, [stem.x + 0.25, 0, stem.z + 0.9], 3.4, 1.7, 0.16, 0.75, 41);
  burst(stage, [stem.x + 2, -0.1, stem.z + 1.7], 3.2, 0.95, 0.2, 0.6, 42);
  for (const [x, z, wide, high, amount, seed] of [[-15.9, -27, 6.5, 4.2, 0.8, 43], [-11, -26.6, 5, 2.6, 0.7, 44], [-8.2, -27.2, 3, 1.6, 0.6, 45], [-19.8, -28.4, 4, 2, 0.6, 46], [29, 42.5, 8, 4.4, 0.7, 47], [-29, 36, 6, 3, 0.7, 48], [10.6, 10.2, 3.4, 1.5, 0.6, 49]] as const) burst(stage, [x, -0.3, z], wide, high, 0.14, amount, seed);
  // Her consort follows, hull half down behind the swell.
  const [fx, fz] = [-17, 58];
  const consort = new Matrix4().makeTranslation(fx, 0, fz).multiply(new Matrix4().makeRotationY(0.5)).multiply(new Matrix4().makeTranslation(-BERTH[0], 0, -BERTH[1]));
  for (const mesh of pose) {
    const other = mesh.clone();
    other.matrixAutoUpdate = false;
    other.castShadow = false;
    stage.scene.add(other);
    stage.follow((seconds) => {
      other.matrix.copy(consort).setPosition(new Vector3().setFromMatrixPosition(consort).setY(surge(SWELLS, fx, fz, seconds)));
      other.matrixWorldNeedsUpdate = true;
    });
  }

  const gulls = flock(random);
  const birds = stage.add(gulls, (material) => { material.colorNode = mix(vec3(0.72, 0.72, 0.7), vec3(0.04, 0.04, 0.045), smoothstep(float(0.78), float(0.88), piece.x)); material.roughness = 0.9; material.side = DoubleSide; }, false);
  stage.follow((seconds) => { for (const part of birds) part.position.set(Math.sin(seconds * 0.12) * 3, Math.sin(seconds * 0.2) * 0.5, Math.cos(seconds * 0.12) * 3 - 3); });

  stage.sky('#3a6c9c', '#d9c3a6', '#1a3a44', 0.72, { colour: '#ffdba4', direction: SUN, strength: 0.95, tightness: 10, veils: true }, { colour: '#ffe4c4', shade: '#76839a', amount: 0.95, seed: 33 });
  stage.sun('#ffc27c', 6.6, SUN, [4.5, 2.5, -15], 17, 2, 0.03);
  stage.fill('#9cbcdc', '#1c4450', 0.7);
  stage.haze('#c9bda8', 0.0058, 0.012, 10, 0.7);
  const low = new Vector3(...SUN).normalize();
  stage.compose({ occlusionSamples: 8, occlusionScale: 0.6, exposure: 0.88, shadows: [0.94, 1, 1.07], highlights: [1.04, 1, 0.94], lift: [0.006, 0.012, 0.018], contrast: 1.1, saturation: 1.05, occlusion: 0.8, occlusionMetres: 0.35, bloom: 0.16, bloomThreshold: 1.15 }, {
    glows: [{ at: [low.x * 280, low.y * 280, low.z * 280], colour: '#ffd79a', strength: 6, core: 5, reach: 22 }], mist: { colour: '#dcd0bc', density: 0.008, height: 2, level: 0, banks: 0.05 }
  });
}

/** Each shield has its own two faded colours, quartered. */
function shieldPaint(boards: Layer): Layer {
  const pick = (from: number, share: Float): Float => smoothstep(float(from), float(from + 0.01), share) as unknown as Float;
  const own = piece.x.mul(7.3).fract() as unknown as Float;
  const field = mix(mix(mix(vec3(0.3, 0.035, 0.02), vec3(0.42, 0.26, 0.05), pick(0.3, own)), vec3(0.035, 0.12, 0.16), pick(0.55, own)), vec3(0.42, 0.38, 0.3), pick(0.8, own));
  // Weather has rubbed the paint through to the boards, most of all on some.
  const worn = smoothstep(float(0.1), float(0.5), drift(4.1, 5).abs().add(piece.y.mul(0.22)).add(drift(17, 9).mul(0.12)));
  return { ...boards, colour: mix(field.mul(boards.colour.r.mul(2).add(0.55)), boards.colour, worn) as unknown as Vec3 };
}

/** Gulls on the wind about the stack: a slim body, and wings that arch at the wrist and taper to dark tips. `piece.x` is 1 at a tip. */
function flock(random: Random): BufferGeometry {
  const birds = new Sculpture();
  const [along, up] = [new Vector3(1, 0, 0), new Vector3(0, 1, 0)];
  for (let bird = 0; bird < 11; bird += 1) {
    const spread = random.between(0.55, 0.72);
    const matrix = new Matrix4().makeRotationY(random.between(0, 6.28)).multiply(new Matrix4().makeRotationZ(random.around(0.4))).multiply(new Matrix4().makeRotationX(random.around(0.15)))
      .setPosition(STACK[0] + random.around(9) + 3, 7 + random.next() * 8 + fractal(bird, 1, 0, 291, 2) * 2, STACK[1] + random.around(6));
    addBoulder(birds, matrix.clone().multiply(new Matrix4().makeScale(spread * 0.12, spread * 0.1, spread * 0.42)), 8, () => 1, 300 + bird);
    const beat = random.between(-0.12, 0.3);
    const [first, start] = [birds.vertexCount, birds.indexCount];
    const steps = 16;
    for (let step = 0; step <= steps; step += 1) {
      const s = step / steps * 2 - 1;
      const out = Math.abs(s);
      const y = 0.2 * Math.sin(Math.min(out / 0.45, 1) * Math.PI / 2) + (beat - 0.2) * Math.max(out - 0.45, 0) / 0.55 * out;
      const sweep = -0.1 * Math.sin(Math.min(out / 0.45, 1) * Math.PI / 2) + 0.34 * Math.max(out - 0.45, 0);
      const chord = 0.23 * (1 - out ** 2.6) + 0.012;
      for (const [share, camber] of [[-0.4, -0.012], [0, 0.02], [0.6, 0]] as const) birds.vertex(new Vector3(s * spread, (y + camber) * spread, (sweep + share * chord) * spread).applyMatrix4(matrix), [s, share], along, up, [out, 0, 1, 0]);
    }
    for (let step = 0; step < steps; step += 1) for (const row of [0, 1]) birds.quad(first + step * 3 + row, first + step * 3 + row + 1, first + step * 3 + row + 4, first + step * 3 + row + 3);
    birds.smooth(first, start);
  }
  return birds.geometry();
}
