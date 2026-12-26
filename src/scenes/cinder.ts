import { Matrix4, Vector3 } from 'three/webgpu';
import { float, max, min, mix, smoothstep, vec2, vec3 } from 'three/tsl';
import type { Float, Vec2, Vec3 } from '../surface/nodes/types';
import type { Glow } from './atmosphere';
import { BEAM, timberBetween } from './carpentry';
import { addCrag, addCrystals, addThorn, slabForm, type Druse, type Habit } from './crags';
import { blow, heat } from './dust';
import { FIRE, flame } from './flame';
import { addTube, curve } from './forms';
import { raiseHills } from './horizon';
import { calmed, carved, cloud, drift, ground, laid, mixLayers, paint, piece, tinted, worldNormal, worldPosition, wrapped, type Layer } from './layers';
import { Random, fractal, smoothstep as step } from './noise';
import { Sculpture, addBlock, addBoulder, addStone, groundAndPatch, terrain } from './shapes';
import type { SceneStage, Triple } from './stage';
import { smoke, wisp } from './vapour';
import { addLimbs, addRoot, addTrunk, type Trunk } from './wildwood';

const SUN = [0.62, 0.3, -0.72] as const;
/** The river's bed, from its far source to where it turns behind the viewer and goes off on his left: [x, z, half width, level]. */
const BED = [[-46, -92, 5, 3.4], [-26, -62, 3.6, 2.2], [-17, -44, 3, 1.4], [-7.6, -31, 2.6, 0.8], [-8.4, -21, 2.3, 0.35], [-3.2, -13.6, 2.1, 0.05], [1.4, -9.2, 1.75, -0.2], [5.8, -6.4, 1.5, -0.4], [9.8, -1.6, 1.7, -0.55], [11.4, 5.4, 2.1, -0.65], [6.4, 11.6, 2.5, -0.75], [-3.5, 14.6, 3.2, -0.85], [-16, 21, 3.6, -0.95], [-60, 40, 5, -1.1]] as const;
/** The middle of the gate, and the way it looks. */
const KEEP = [5.6, -20.5] as const;
const KEEP_YAW = -0.3;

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

/** How far a place lies from the nearest join between two plates, in metres, and which plate it is on. */
function shatter(x: number, z: number, size: number, seed: number): readonly [number, number] {
  const [px, pz] = [x / size + 0.3 * fractal(x * 0.8, seed, z * 0.8, seed, 3), z / size + 0.3 * fractal(x * 0.8, seed + 4, z * 0.8, seed + 1, 3)];
  const [cx, cz] = [Math.floor(px), Math.floor(pz)];
  let [first, second, own] = [9, 9, 0];
  for (let dx = -1; dx <= 1; dx += 1) for (let dz = -1; dz <= 1; dz += 1) {
    const [ix, iz] = [cx + dx, cz + dz];
    const hash = Math.sin(ix * 127.1 + iz * 311.7 + seed * 17.3) * 43758.5453;
    const [u, v] = [hash - Math.floor(hash), hash * 7.31 - Math.floor(hash * 7.31)];
    const away = Math.hypot(ix + 0.1 + u * 0.8 - px, iz + 0.1 + v * 0.8 - pz);
    if (away < first) [first, second, own] = [away, first, u];
    else second = Math.min(second, away);
  }
  return [(second - first) * size / 2, own];
}

/** Crust within sight is broken into plates: [how open the crack is here, how high its plate rides]. */
function broken(x: number, z: number, from: number): readonly [number, number] {
  const share = step(12.5, 9, Math.hypot(x - 1, z + 6)) * step(-0.05, 0.5, from) * step(7, 3.6, from);
  if (share <= 0) return [0, 0];
  const [wide, own] = shatter(x, z, 1.55, 201);
  const [narrow, other] = shatter(x + 40, z, 0.62, 207);
  // They gape at the river's edge, thin out inland, and some never opened.
  const heat = Math.exp(-Math.max(from, 0) / 1.5);
  const live = step(-0.42, 0.12, fractal(x * 0.42, 6, z * 0.42, 205, 2) + heat * 0.3);
  const main = step(0.045 + 0.028 * heat, 0.008, wide) * live;
  const twig = step(0.028 + 0.012 * heat, 0.004, narrow) * step(2.6, 0.5, from) * step(-0.1, 0.25, fractal(x * 0.9, 8, z * 0.9, 209, 2));
  return [Math.max(main, twig * 0.8) * share, ((own - 0.5) * 0.13 + (other - 0.5) * 0.045) * share];
}

function lie(x: number, z: number): number {
  const at = river(x, z);
  const from = bank(x, z, at);
  const open = fractal(x * 0.07, 2, z * 0.07, 183, 4) * 1.5 + fractal(x * 0.4, 3, z * 0.4, 185, 3) * 0.3 + 0.55;
  const knoll = 1.5 * step(11, 5.5, Math.hypot(x - KEEP[0], z - KEEP[1] + 1));
  const land = Math.max(at.level + 0.5, open * step(-1, 3, from) + at.level * 0.6) + knoll;
  // A lip of cooled crust stands along the edge, with the flow a little below it.
  const lip = 0.26 * Math.exp(-(((from - 0.45) / 0.5) ** 2)) * (1 + fractal(x * 0.9, 5, z * 0.9, 187, 2));
  const [crack, plate] = broken(x, z, from);
  // Slag lies in clods between the plates' joins, and ash has filled the hollows smooth.
  const clods = 0.07 * Math.max(fractal(x * 2.3, 2, z * 2.3, 189, 3), -0.1) + 0.03 * fractal(x * 7, 4, z * 7, 191, 2);
  return at.level + (land - at.level) * step(-0.12, 1.5, from) + lip - 0.14 * step(0.1, -0.3, from) + clods * step(0, 0.6, from) + plate - 0.1 * crack;
}

/** Pinnacles: a blade, a snapped stub, a bedded stack, and a horn. */
const PINNACLES: readonly Habit[] = [
  { flat: 0.42, bend: 0.22, slope: 1.2, snapped: 0.1 }, { snapped: 0.5, slope: 0.9, bend: 0.12 }, { beds: 6, snapped: 0.24, slope: 0.5, bend: 0.16 }, {}
];
/** Splinters of glass: straight, flat, and struck off at a slant. */
const SHARDS: readonly Habit[] = [{ flat: 0.38, bend: 0.12, snapped: 0.02 }, { flat: 0.55, bend: 0.2, snapped: 0.3, slope: 1.6 }, { flat: 0.3, bend: 0.4, snapped: 0.012 }];
/** How each growth of crystals differs, by its number. */
const GROWTHS: Readonly<Record<number, Druse & { leaning?: number }>> = {
  1: { mingled: 0.7, splay: 1.25, stout: 1.3 }, 2: { leaning: -0.3, splay: 0.8, stout: 1.1, broken: 0.25 }, 3: { broken: 0.35, stout: 1.35, mingled: 0.35, splay: 0.95 }, 4: { leaning: 0.35, splay: 1.15, broken: 0.2 },
  5: { mingled: 0.8, splay: 1.4, stout: 1.4 }, 6: { mingled: 0.6, splay: 1.3 }, 7: { mingled: 0.7, splay: 1.3, stout: 1.3, broken: 0.3 }, 8: { leaning: 0.5, splay: 0.5 }, 9: { broken: 0.6, stout: 1.6 }
};

/** Burnt land under a red sky: a river of fire lights a broken gatehouse from below, and ash comes down on all of it. */
export async function cinder(stage: SceneStage): Promise<void> {
  const [crust, flow, bark, obsidian] = [
    await stage.bake('cinder-crust', 2048), await stage.bake('cinder-flow', 2048), await stage.bake('cinder-bark', 1024), await stage.bake('cinder-obsidian', 1024)
  ];
  stage.view({ position: [-0.3, lie(-0.3, 0.4) + 2.05, 0.4], yaw: -5, pitch: 2.2, fov: 60, orbit: { ahead: 4.4, far: 1.25, sink: 1 } });
  const random = new Random(191);
  const glows: Glow[] = [];

  // Ground: grey ash, black crust along the fire, and the fire itself, which crawls.
  const masks = (x: number, z: number): readonly [number, number, number, number] => {
    const at = river(x, z);
    const edge = bank(x, z, at);
    return [Math.min(Math.max(edge, -4), 6), at.along, at.side, broken(x, z, edge)[0]];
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
  // Two cuts of the crust, turned and sized apart, are blended by a wandering mask, so neither can be followed.
  const [fineCut, broadCut] = [ground(crust, 1.35, 1, worldPosition, true), ground(crust, 0.8, 1.45, vec3(worldPosition.z.mul(0.8).add(worldPosition.x.mul(0.6)).add(7), worldPosition.y, worldPosition.x.mul(0.8).sub(worldPosition.z.mul(0.6))) as unknown as Vec3, true)];
  const slagged = mixLayers(fineCut, broadCut, smoothstep(float(-0.2), float(0.2), cloud(0.33, 27).add(drift(1.9, 29).mul(0.14))) as unknown as Float);
  const ember = cloud(0.7, 11).mul(0.5).add(0.75);
  const far = smoothstep(float(11), float(16), worldPosition.xz.sub(vec2(1, -6)).length());
  const closeness = smoothstep(float(3.6), float(-0.1), from);
  // The cracks are the scene's own: they branch between its plates, and burn whiter the nearer the river.
  const crack = paint.w.clamp(0, 1).mul(far.oneMinus()).toVar();
  const seamGlow = mix(vec3(1.1, 0.07, 0.012), vec3(5.2, 1.15, 0.13), crack.pow(1.8).mul(closeness)).mul(smoothstep(float(0.12), float(0.8), crack)).mul(closeness.mul(1.5).add(0.16)).mul(ember);
  const halo = vec3(0.6, 0.1, 0.015).mul(closeness.pow(2.4)).mul(ember).mul(0.16);
  const cooled: Layer = {
    ...tinted(slagged, mix(vec3(0.62, 0.6, 0.66), vec3(1.05, 0.98, 1.02), cloud(1.1, 15).add(0.5).clamp(0, 1)).mul(crack.mul(-0.8).add(1)) as unknown as Vec3), metal: float(0) as unknown as Float,
    glow: seamGlow.add(halo).add(slagged.glow!.mul(far).mul(closeness.pow(1.6)).mul(1.7)) as unknown as Vec3
  };
  // Fallen ash is a soft grey bloom that gathers in hollows and leaves the clods bare.
  const settled = cloud(0.45, 5).mul(0.6).add(drift(2.2, 7).mul(0.12)).add(worldNormal.y.sub(0.93).mul(4)).toVar();
  const dust: Layer = { ...calmed(slagged, float(0.72) as unknown as Float), colour: mix(vec3(0.075, 0.066, 0.075), vec3(0.2, 0.18, 0.195), settled.mul(0.7).add(0.5).add(drift(17, 8).mul(0.15)).clamp(0, 1)) as unknown as Vec3, roughness: float(0.96) as unknown as Float, metal: float(0) as unknown as Float, glow: vec3(0) as unknown as Vec3 };
  let floor = mixLayers(cooled, dust, smoothstep(float(-0.1), float(0.34), settled.add(from.sub(2.2).mul(0.16).clamp(-0.4, 0.34))).mul(crack.oneMinus()) as unknown as Float);
  floor = mixLayers(floor, fire, smoothstep(float(0.14), float(-0.1), from.add(cloud(2.4, 23).mul(0.16))) as unknown as Float);
  for (const part of groundAndPatch({ x: [-90, 90], z: [-120, 2.6] }, [460, 420], 2, { x: [-9, 11], z: [-17, 2.4] }, [660, 680], lie, masks)) stage.add(part, floor);
  stage.add(terrain({ x: [-90, 90], z: [90, 2.4] }, 380, 300, lie, 2.2, masks, 1.7), floor);
  for (const [x, z, high, power] of [[2.2, -8.8, 1.15, 36], [-4.6, -15.6, 1.5, 48], [-8, -26, 2.2, 55], [7.6, -4.2, 0.9, 24], [8, 10, 1.1, 30], [-4, 14.6, 1.3, 40]] as const) stage.lamp('#ff6e24', power * 0.8, [x, river(x, z).level + high, z], false, 1.9);
  for (const [x, z, strength, core, reach] of [[2.4, -8.6, 0.05, 1.1, 3], [-4.4, -15, 0.05, 1.3, 4], [-8, -26, 0.05, 2, 6], [7.6, -4.2, 0.035, 0.9, 3], [-17, -44, 0.05, 3, 9], [8, 10, 0.04, 1.2, 4], [-4, 14.6, 0.04, 1.4, 5]] as const) glows.push({ at: [x, river(x, z).level + 0.2, z], colour: '#ff6a28', strength: strength * 1.2, core, reach: reach * 1.2 });

  // The gatehouse. Its builders dragged up whatever stone they found; heat has rounded every edge and let one side slump.
  const walls = new Sculpture();
  const base = lie(KEEP[0], KEEP[1]) - 0.5;
  const keep = new Matrix4().makeRotationY(KEEP_YAW).setPosition(KEEP[0], base, KEEP[1]);
  const inside = (x: number, y: number, z: number): Triple => { const point = new Vector3(x, y, z).applyMatrix4(keep); return [point.x, point.y, point.z]; };
  const shift = (x: number, y: number, z: number): Matrix4 => new Matrix4().makeTranslation(x, y, z);
  const pile = (u: number, v: number, wide: number, deep: number, tall: number, tilt: number, ruin: number, seed: number): void => {
    const own = new Random(seed);
    const frame = keep.clone().multiply(shift(u, 0, v)).multiply(new Matrix4().makeRotationZ(tilt)).multiply(new Matrix4().makeRotationX(own.around(0.04)));
    addCrag(walls, frame.clone(), { size: [wide * 0.92, tall * 0.86, deep * 0.9], sides: 7, taper: 0.12, cut: [own.around(0.5), own.around(0.4)], rough: 0.25, roughMetres: 0.7, spacing: 0.2 }, seed);
    for (let y = -0.8; y < tall;) {
      const high = own.between(0.55, 1.75);
      const up = Math.max(y, 0) / tall;
      let from = -wide / 2;
      while (from < wide / 2 - 0.35) {
        let run = own.between(0.7, 2.6);
        if (wide / 2 - from - run < 0.55) run = wide / 2 - from;
        const u0 = from + run / 2;
        from += run;
        if (own.next() < ruin * up ** 1.6 * (1 + Math.abs(u0) / wide)) continue;
        const size: Triple = [run + 0.08, high + 0.1, deep * own.between(0.86, 1.16)];
        const form = slabForm(seed * 31 + Math.round(y * 50 + u0 * 7), [size[0] * 0.62, size[1] * 0.62, size[2] * 0.62], 6, true);
        const place = frame.clone().multiply(shift(u0 + own.around(0.12), y + high / 2 - 0.12 * up * own.next(), own.around(0.16))).multiply(new Matrix4().makeRotationY(own.around(0.1))).multiply(new Matrix4().makeRotationZ(own.around(0.07)));
        if (own.next() < 0.42) addBoulder(walls, place.multiply(new Matrix4().makeScale(size[0] * 0.62, size[1] * 0.62, size[2] * 0.62)), 30, form, seed * 7 + Math.round(y * 9));
        else addBlock(walls, place, size, { bevel: 0.17, bevelSteps: 4, spacing: 0.14, lumps: 0.2, lumpMetres: 0.8, chips: 0.26, chipMetres: 0.6 }, seed * 7 + Math.round(y * 90 + u0 * 13));
      }
      y += high;
    }
  };
  pile(-3.5, 0, 3, 2.8, 8.2, 0.035, 0.75, 21);
  pile(3.5, 0.2, 2.9, 2.6, 6.6, -0.21, 0.6, 22);
  pile(-7, -0.4, 4.4, 1.7, 4, 0.06, 0.9, 23);
  pile(8.2, -1, 5, 1.8, 3.1, -0.05, 1, 24);
  pile(-4.4, -6, 4.2, 3.8, 13.2, 0.09, 0.8, 25);
  pile(5.4, -7.5, 3.2, 3, 7.4, -0.06, 0.9, 26);
  // The lintel has cracked through and hangs by its left end.
  addBlock(walls, keep.clone().multiply(shift(-0.85, 6.25, 0)).multiply(new Matrix4().makeRotationZ(-0.2)), [4, 1.05, 1.9], { bevel: 0.2, bevelSteps: 4, spacing: 0.12, lumps: 0.16, lumpMetres: 0.7, chips: 0.24, chipMetres: 0.5 }, 727);
  for (let index = 0; index < 74; index += 1) {
    // A few great pieces, many small ones, thickest under the broken side.
    const [u, v] = [index % 3 === 0 ? random.between(-10, -2) : random.between(1.6, 11), 1.2 + random.next() ** 1.7 * 5.5];
    const [x, , z] = inside(u, 0, v);
    const size = 0.14 + 0.95 * random.next() ** 3;
    if (bank(x, z, river(x, z)) < 0.4) continue;
    const half: Triple = [size * random.between(0.8, 1.4), size * random.between(0.5, 0.85), size];
    addBoulder(walls, new Matrix4().makeRotationY(random.between(0, 6)).multiply(new Matrix4().makeRotationX(random.around(0.5))).multiply(new Matrix4().makeRotationZ(random.around(0.6))).multiply(new Matrix4().makeScale(...half)).setPosition(x, lie(x, z) + size * 0.16, z), Math.round(10 + size * 18), slabForm(1400 + index, half, 5), 1400 + index);
  }
  // Behind the viewer an outwork has gone the same way.
  for (const [x, z, wide, tall, tilt, seed] of [[3.4, 8.6, 2.2, 4.4, -0.16, 31], [-1.2, 9.7, 3.4, 2.4, 0.08, 32]] as const) {
    const own = new Random(seed);
    for (let y = -0.4; y < tall;) {
      const high = own.between(0.5, 1.2);
      const half: Triple = [wide * own.between(0.42, 0.62) * (1 - y / tall * 0.4), high * 0.66, own.between(0.6, 0.9)];
      addBoulder(walls, new Matrix4().makeRotationZ(tilt).setPosition(x, lie(x, z), z).multiply(shift(own.around(0.25), y + high / 2, own.around(0.2))).multiply(new Matrix4().makeRotationY(own.around(0.4))).multiply(new Matrix4().makeScale(...half)), 34, slabForm(seed * 40 + Math.round(y * 9), half, 6, true), seed + Math.round(y * 10));
      y += high;
    }
  }
  const sooty = (layer: Layer, most: number): Layer => ({ ...layer, colour: mix(vec3(layer.colour.g.mul(1.1)).mul(vec3(1.02, 0.95, 1.04)), layer.colour, 0.2).min(vec3(most)) as unknown as Vec3 });
  const stone = calmed(wrapped(crust, 1.7, 0.85), float(0.35) as unknown as Float);
  // Heat still lives in the feet of the walls.
  const scorchedStone: Layer = {
    ...tinted(sooty(stone, 0.12), mix(vec3(0.75, 0.72, 0.8), vec3(1.6, 1.42, 1.45), piece.x) as unknown as Vec3), metal: float(0) as unknown as Float,
    glow: vec3(1.3, 0.13, 0.016).mul(smoothstep(float(0.016), float(0.0), drift(1.1, 43).abs())).mul(smoothstep(float(3.2), float(0.6), worldPosition.y.add(cloud(0.5, 7).mul(1.8)))).mul(smoothstep(float(0.05), float(0.4), cloud(0.42, 41))) as unknown as Vec3
  };
  const sooted = await stage.coat(scorchedStone, [{ layer: 'soot', amount: smoothstep(float(-0.1), float(0.6), cloud(0.35, 31)).mul(0.4) as never }, { layer: 'sand', amount: smoothstep(float(0.55), float(0.95), worldNormal.y).mul(0.4) as never }]);
  stage.add(walls.geometry(), sooted);

  // The gate is a row of burnt timbers with a furnace behind them: the one place the eye is drawn to.
  const beams = new Sculpture();
  const charredBeam = { ...BEAM, spacing: 0.08, lumps: 0.05, chips: 0.1 };
  for (const [index, [u, high, lean, v]] of ([[-1.75, 5.2, 0.02, 0], [-1.33, 4.6, -0.03, 0.02], [-0.9, 3.4, 0.03, 0], [-0.46, 4.2, 0.0, 0.05], [0.42, 1.7, 0.1, 0.04], [0.86, 3.1, -0.05, 0], [1.32, 4.4, -0.16, 0.05], [1.8, 2.6, -0.2, 0.1]] as const).entries()) timberBetween(beams, inside(u, -0.4, 0.3 + v), inside(u - lean * high, high, 0.3 + v + random.around(0.12)), 0.36, 0.16, 760 + index, charredBeam);
  timberBetween(beams, inside(-2.1, 1.3, 0.48), inside(1.9, 1.05, 0.5), 0.2, 0.3, 771, charredBeam);
  timberBetween(beams, inside(-2.1, 3.5, 0.48), inside(-0.2, 3.2, 0.5), 0.2, 0.3, 772, charredBeam);
  timberBetween(beams, inside(2.6, 0.1, 2.6), inside(-0.6, 4.6, 0.7), 0.3, 0.34, 773, charredBeam);
  for (const [x, y, z, high, seed] of [[-1.1, 0.1, -1.6, 4.3, 3], [0.5, 0, -1.9, 5.2, 6], [1.5, 0.1, -1.3, 3.2, 8], [-0.2, 0, -1.2, 2.8, 9]] as const) flame(stage, inside(x, y, z), high, FIRE, seed);
  // Behind the timbers the whole opening is hot air, so that they stand black against it.
  wisp(stage, inside(0.1, 2.5, -2.9), 6.4, 7.2, [2.6, 0.78, 0.16], 0.62, 91);
  wisp(stage, inside(0, 1.5, -2.5), 4.4, 3.8, [4.2, 1.7, 0.42], 0.5, 92);
  stage.lamp('#ff7a2e', 230, inside(0.1, 2.6, -2.4), true, 1.8);
  // It spills out over the sill and down the knoll towards whoever comes.
  stage.lamp('#ff7e34', 135, inside(0.4, 2.1, 4), false, 1.85);
  glows.push({ at: inside(0, 2.4, -0.6), colour: '#ff7a2c', strength: 0.19, core: 1.3, reach: 7 });

  // Trees that burnt standing. The nearest leans over the path to the fire.
  const char = new Sculpture();
  const tree = (x: number, z: number, girth: number, tall: number, lean: readonly [number, number], isNear: boolean, seed: number, towards?: number): void => {
    const own = new Random(seed);
    const trunk: Trunk = { at: [x, lie(x, z), z], height: tall, girth, top: 0.24, lean, crook: girth * 2.3, ribs: 5, flare: 1, rise: 0.4, sharp: 3, around: isNear ? 64 : 24, rows: isNear ? 100 : 34, barkMetres: bark.tileMetres, broken: own.next() < 0.45 };
    const stem = addTrunk(char, trunk, seed);
    if (isNear) for (const [index, [heading, reach]] of stem.ribs.entries()) addRoot(char, [x + Math.cos(heading) * girth * 1.2, z + Math.sin(heading) * girth * 1.2], heading, girth * 2.6 * reach + 0.5, girth * 0.2, lie, seed * 3 + index);
    addLimbs(char, trunk, stem, { from: 0.3, to: 0.99, count: isNear ? 17 : 13, metres: tall * 0.36, shrink: 0.55, thick: 0.34, climb: 0.95, crook: 0.17, tip: 0.0025, onwards: 0.9, forks: 2, ...(towards === undefined ? {} : { towards }) }, seed + 5);
  };
  tree(-4.5, -5.7, 0.33, 7.8, [1.7, -0.5], true, 801, -0.2);
  tree(-7.4, -8.4, 0.3, 5.2, [-0.9, 0.4], true, 812);
  tree(10.4, -14.6, 0.3, 6.4, [1.2, 0.3], false, 823);
  tree(-0.9, -21.5, 0.26, 6.8, [-0.7, 0.2], false, 829);
  for (let index = 0, placed = 0; index < 200 && placed < 34; index += 1) {
    const [angle, away] = [random.between(0, 6.28), 9 + 40 * random.next() ** 0.8];
    const [x, z] = [Math.cos(angle) * away, Math.sin(angle) * away - 4];
    if (bank(x, z, river(x, z)) < 1.6 || Math.hypot(x - KEEP[0], z - KEEP[1]) < 10 || fractal(x * 0.08, 3, z * 0.08, 199, 2) < -0.12) continue;
    if (z < -5 && Math.abs(x / z + 0.33) < 0.18 && z > -24) continue;
    placed += 1;
    tree(x, z, random.between(0.18, 0.34), random.between(3.6, 7.5), [random.around(1), random.around(1)], false, 840 + index * 3);
  }
  const fallen = [[-3.6, -2.7], [-2.7, -3.1], [-1.5, -3.75], [-0.6, -4.5]] as const;
  addTube(char, fallen.map(([x, z], index) => new Vector3(x, lie(x, z) + 0.12 + index * 0.02, z)), (t) => 0.2 - t * 0.09, { around: 30, sawn: true, lumps: 0.03, lumpMetres: 0.3, flutes: 0.07, fluteCount: 5 }, 870);
  // Roots claw out of the ash where the soil has burnt from under them.
  for (const [cx, cz, reach, count, seed] of [[1.7, -3.2, 0.75, 7, 1], [-2.1, -5.4, 0.6, 6, 2], [-1.5, -1.7, 0.4, 5, 3], [2.2, -12.6, 0.9, 6, 4], [4.8, 2.6, 0.9, 7, 5], [-4, 3.6, 0.9, 7, 6]] as const) {
    const own = new Random(1500 + seed);
    for (let index = 0; index < count; index += 1) {
      const [angle, out, high] = [own.between(0, 6.28), reach * own.between(0.3, 1), reach * own.between(0.5, 1.35)];
      // Few curl over; most are crooked, and every third has burnt off short.
      const [curl, hook] = [own.around(1.3), own.between(-0.5, 1.1) * (index % 5 === 0 ? 0.8 : 0.15)];
      const isShort = index % 3 === 1;
      const crook = (knot: number): number => high * 0.34 * fractal(knot * 1.3, index, seed, 197, 2);
      const [x, z] = [cx + Math.cos(angle) * out, cz + Math.sin(angle) * out];
      const ground = lie(x, z);
      addTube(char, curve(([[0, -0.12], [0.18, 0.4], [0.2 + own.around(0.1), 0.75], [0.2 - 0.25 * hook, isShort ? 0.86 : 1], [0.2 - 0.62 * hook, isShort ? 0.95 : 1.25 - 0.25 * Math.abs(hook)]] as const).map(([along, up], knot): readonly [number, number, number] => [x + Math.cos(angle + curl * knot * 0.2) * along * high + crook(knot), ground + up * high, z + Math.sin(angle + curl * knot * 0.2) * along * high + crook(knot + 9)]), 5), (t) => high * (0.085 * (1 - t) ** 0.8 + (isShort ? 0.009 : 0)) + 0.002, { around: 10, lumps: 0.012, lumpMetres: 0.12, flutes: 0.1, fluteCount: 3 }, 1510 + seed * 10 + index);
    }
  }
  const coal = carved(bark, 1.5, 1, true, true);
  const scorched: Layer = coal.glow === undefined ? coal : { ...coal, glow: coal.glow.mul(smoothstep(float(1.7), float(0.2), worldPosition.y.add(cloud(0.8, 9))).mul(1.3)) as unknown as Vec3 };
  const burned = await stage.coat(tinted(scorched, 1.25), [{ layer: 'sand', amount: smoothstep(float(0.5), float(1), worldNormal.y).mul(0.35) as never }]);
  stage.add(char.geometry(), burned);
  stage.add(beams.geometry(), burned);

  // Black rock stands over the land, from splinters to peaks: blades, snapped stubs, bedded stacks, and here and there a horn that bends towards the fire.
  const [glass, crags, lit] = [new Sculpture(), new Sculpture(), new Sculpture()];
  for (const [x, z, reach, tall, count, seed] of [[3.05, -2.75, 0.42, 1, 8, 1], [-1.9, -8.2, 0.35, 0.6, 5, 3], [6, 4, 0.6, 1.3, 7, 4]] as const) for (let index = 0; index < count; index += 1) {
    const angle = index * 2.4 + random.around(0.5);
    const out = reach * (index / count) ** 0.7;
    const [px, pz] = [x + Math.cos(angle) * out, z + Math.sin(angle) * out];
    addThorn(glass, [px, lie(px, pz) - 0.08, pz], tall * (1.1 - index / count * 0.85) * random.between(0.7, 1.15), tall * random.between(0.09, 0.17) * (index % 3 === 0 ? 1.35 : 1), angle + random.around(0.6), random.between(0.25, 0.9), 880 + seed * 20 + index, 0.03, SHARDS[(index + seed) % SHARDS.length]!);
  }
  stage.add(glass.geometry(), wrapped(obsidian, 1.2, 1.4, worldPosition, worldNormal, true));
  for (const [x, z, tall, girth, hook, count, seed, first] of [[-13.5, -15, 11, 1.9, 1.15, 5, 1, 2], [-22, -31, 23, 3.6, 0.95, 5, 2, 0], [17.5, -14, 7.5, 1.3, -1.3, 5, 3, 1], [24, -37, 27, 4.2, -1.05, 5, 4, 2], [14.8, -31, 14, 1.7, -0.75, 3, 13, 3], [-12, 7, 6, 1.2, 1.2, 5, 5, 0], [13.5, 15.5, 11, 1.9, -1.1, 5, 6, 1], [-9, 25, 15, 2.6, 0.9, 4, 9, 2], [7, 29, 21, 3.2, -1, 4, 10, 0], [-27, 9, 17, 3, 1.1, 4, 11, 1], [27, 5, 16, 2.8, -1.2, 4, 12, 2], [-33, -56, 34, 5, 0.8, 4, 7, 1], [4, -70, 24, 4, -0.9, 4, 8, 0], [46, -66, 40, 6, -1, 3, 14, 2]] as const) {
    const towards = Math.atan2(-6 - z, 1 - x);
    for (let index = 0; index < count; index += 1) {
      const share = index === 0 ? 1 : random.between(0.12, 0.62);
      const [angle, out] = [random.between(0, 6.28), index === 0 ? 0 : girth * random.between(0.9, 2.6)];
      const [px, pz] = [x + Math.cos(angle) * out, z + Math.sin(angle) * out];
      const habit = PINNACLES[(first + index * (index % 2 === 0 ? 1 : 2)) % PINNACLES.length]!;
      const [stout, spacing] = [girth * share ** 0.8 * (habit.flat === undefined ? 1 : 1.25), Math.hypot(x, z) < 26 ? 0.13 : 0.3];
      const heading = (hook > 0 ? 0 : Math.PI) * 0.35 + towards + random.around(0.7);
      addThorn(crags, [px, lie(px, pz) - 0.5, pz], tall * share, stout, heading, Math.abs(hook) * random.between(0.6, 1.25), 900 + seed * 20 + index, spacing, habit);
      // Some have split from the foot, and the lesser half leans away.
      if (index % 4 === 1 || (index === 0 && first === 0)) addThorn(crags, [px - Math.cos(heading) * stout * 0.5, lie(px, pz) - 0.5, pz - Math.sin(heading) * stout * 0.5], tall * share * 0.56, stout * 0.7, heading + 2.6, 0.45, 1900 + seed * 20 + index, spacing, PINNACLES[(first + index + 1) % 3]!);
    }
  }
  // Crystals have grown where the heat comes through, and hold it like coals: a low crust of points, a leaning spear, a stand that something has trampled.
  for (const [x, z, reach, tall, count, seed] of [[-3.3, -9.4, 0.62, 0.95, 24, 1], [6.4, -12.6, 0.6, 2, 12, 2], [8.4, -9.6, 0.6, 1.3, 14, 3], [-10.5, -18.5, 1.15, 3, 15, 4], [14.2, -19, 1.1, 1.3, 22, 5], [2.35, -4.1, 0.2, 0.26, 9, 6], [4.2, 5.6, 0.7, 0.75, 20, 7], [-6, 9.8, 0.35, 1.7, 5, 8], [-9.6, 1.5, 0.55, 1.1, 9, 9]] as const) {
    addCrystals(lit, [x, lie(x, z) - tall * 0.06, z], reach, tall, count, [random.around(0.25) + (GROWTHS[seed]?.leaning ?? 0), random.around(0.2)], 1600 + seed, GROWTHS[seed]);
    stage.lamp('#ff5a1c', tall * tall * 0.9 + 0.35, [x, lie(x, z) + tall * 0.75, z + reach * 0.5], false, 2);
    glows.push({ at: [x, lie(x, z) + tall * 0.42, z], colour: '#ff5a24', strength: 0.009 + tall * 0.003, core: tall * 0.3, reach: tall * 1.5 });
  }
  const veinlet = smoothstep(float(0.14), float(0.0), drift(5, 91).abs()).mul(0.5);
  const inner = smoothstep(float(0.85), float(0.05), piece.y);
  stage.add(lit.geometry(), {
    ...wrapped(obsidian, 0.8, 1.2, worldPosition, worldNormal, true), metal: float(0) as unknown as Float, roughness: float(0.18) as unknown as Float, colour: vec3(0.35, 0.03, 0.02) as unknown as Vec3,
    glow: mix(vec3(0.1, 0.008, 0.008), vec3(1.3, 0.18, 0.018), inner.mul(cloud(3, 93).mul(0.8).add(0.5)).add(veinlet.mul(0.16)).add(piece.x.mul(0.12)).clamp(0, 1)).mul(piece.x.mul(0.5).add(0.6)).mul(worldNormal.dot(vec3(-0.55, 0.45, 0.6)).mul(0.6).add(0.62)) as unknown as Vec3
  } as Layer, false);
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
  // Clinker, from walnuts to loaves, lies in drifts and not evenly.
  for (let index = 0; index < 420; index += 1) {
    const [angle, away] = [random.between(0, 6.28), 1.4 + 9.5 * random.next()];
    const [x, z] = [Math.cos(angle) * away, Math.sin(angle) * away - 2.5];
    if (fractal(x * 0.7, 6, z * 0.7, 213, 2) < 0.06 || bank(x, z, river(x, z)) < 0.25) continue;
    const size = 0.018 + 0.13 * random.next() ** 3.4;
    addStone(crags, [x, lie(x, z) + size * 0.25, z], size, 9 + Math.round(size * 70), 2100 + index, random.between(0.55, 0.95));
  }
  const slag = wrapped(crust, 1.6, 0.8, worldPosition, worldNormal, true);
  stage.add(crags.geometry(), await stage.coat({ ...tinted(sooty(slag, 0.14), 1.1), glow: slag.glow!.mul(smoothstep(float(0.55), float(-0.1), worldPosition.y.add(cloud(0.6, 3).mul(0.5))).mul(0.35)) as unknown as Vec3 }, [{ layer: 'sand', amount: smoothstep(float(0.45), float(0.95), worldNormal.y).mul(0.4) as never }]));

  // A cold deck of ash hangs over the land. Only where the river runs out beneath it does it take any fire.
  stage.sky('#3b3946', '#5d5562', '#221d24', 0.8, { colour: '#d8683a', direction: [-0.42, 0.04, -0.9], strength: 0.5, tightness: 16, veils: true }, undefined, (colour, direction) => {
    const low = smoothstep(float(0.3), float(0.02), direction.y);
    const along = smoothstep(float(0.72), float(1), direction.x.mul(-0.42).add(direction.z.mul(-0.9)));
    // A heavy deck of smoke and cloud: torn, slate above, and burning underneath where it hangs low over the fire.
    const sheet = direction.div(direction.y.max(0.02).add(0.26));
    const flat = vec3(sheet.x.mul(0.8), 3.7, sheet.z.mul(1.25)) as unknown as Vec3;
    const curled = flat.add(vec3(drift(1.4, 81, flat), 0, drift(1.4, 87, flat)).mul(0.3)) as unknown as Vec3;
    const thick = cloud(0.95, 40, curled).add(cloud(3.1, 60, curled).mul(0.42)).add(cloud(9, 64, curled).mul(0.14)).toVar();
    const body = smoothstep(float(-0.55), float(0.4), thick);
    const belly = smoothstep(float(0.55), float(-0.3), thick);
    const slate = mix(vec3(0.03, 0.028, 0.04), vec3(0.185, 0.162, 0.205), belly);
    const burning = mix(vec3(0.055, 0.03, 0.034), vec3(0.62, 0.2, 0.08), belly);
    const deck = mix(slate, burning, low.mul(along));
    return mix(colour, deck, body.mul(0.88).mul(smoothstep(float(0), float(0.1), direction.y))) as unknown as Vec3;
  });
  raiseHills(stage, { near: 95, far: 210, foot: -2, rise: 46, hills: 0.1, from: 65, to: -65, low: '#1a1820', high: '#2e2a35', trees: 0, treeMetres: 1, leaf: '#000000', seed: 71 });
  stage.sun('#b4acd8', 2.9, SUN, [1, 1, -10], 20, 2.2, 0.03);
  stage.fill('#8583a0', '#43333a', 1.25);
  stage.haze('#4b4552', 0.0105, 0.014, 9, 0.4);
  // Glowing haze stands over the river, thick at the bends and thinner the further it drifts.
  for (const [x, z, up, wide, high, amount, seed] of [[1.2, -10.4, 0.9, 9, 2.6, 0.32, 1], [-3.6, -15.5, 1.3, 12, 3.6, 0.42, 2], [-8.4, -25, 1.9, 17, 5, 0.5, 3], [-11, -37, 2.8, 24, 7, 0.55, 4], [-22, -54, 4, 40, 11, 0.6, 5], [9.4, -4.6, 0.7, 7, 2, 0.28, 6], [16, -29, 2.6, 26, 7, 0.34, 7], [-20, -20, 2.4, 20, 6, 0.3, 8], [8.4, 9.6, 1, 12, 3.4, 0.4, 9], [-5, 14.6, 1.2, 15, 4, 0.45, 10], [2, -90, 7, 110, 20, 0.5, 11]] as const) wisp(stage, [x, river(x, z).level + up, z], wide, high, [0.46, 0.13, 0.04], amount * 0.42, 60 + seed);
  smoke(stage, inside(-4, 9, -6), 30, 24, 1, [0.5, 0.16, 0.045], [0.052, 0.047, 0.057], 0.85, 7);
  smoke(stage, [-40, 4, -88], 82, 60, 1, [0.26, 0.12, 0.07], [0.07, 0.058, 0.068], 0.9, 11);
  smoke(stage, [34, 2, -80], 60, 44, 1, [0.36, 0.13, 0.05], [0.07, 0.062, 0.076], 0.75, 15);
  // Ash comes down in slanting streaks at hand, a finer fall behind, and drifting curtains at the back.
  blow(stage, { count: 900, centre: [0, 2.6, -4], box: [13, 7, 13], wind: [1.5, -1.7, 0.4], size: 0.0075, long: 6, colour: [0.4, 0.37, 0.4], opacity: 0.6, sway: 0.2, seed: 17 });
  blow(stage, { count: 3600, centre: [0, 5, -18], box: [44, 13, 34], wind: [1.2, -1.3, 0.3], size: 0.017, long: 4, colour: [0.32, 0.29, 0.33], opacity: 0.55, sway: 0.3, seed: 18 });
  blow(stage, { count: 420, centre: [0, 2.6, -9], box: [20, 7, 20], wind: [0.5, 1.1, 0.1], size: 0.0062, long: 1.8, colour: [6, 1.4, 0.22], opacity: 0.9, sway: 0.5, adds: true, seed: 19 });
  stage.compose({ occlusionSamples: 8, occlusionScale: 0.6, exposure: 1.02, shadows: [0.98, 0.99, 1.07], highlights: [1.03, 1, 0.95], lift: [0.012, 0.01, 0.015], contrast: 1.1, saturation: 1.03, occlusion: 0.85, occlusionMetres: 0.4, bloom: 0.3, bloomThreshold: 1.05 }, {
    glows, mist: { colour: '#453d49', density: 0.012, height: 2.6, level: -0.5, banks: 0.08 }
  }, heat(stage, (at) => max(drift(1, 5, at), -1) as unknown as Float, 0.0016, 7, 16));
}
