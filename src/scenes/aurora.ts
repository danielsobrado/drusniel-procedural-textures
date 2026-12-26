import { Matrix4, Vector3 } from 'three/webgpu';
import { cameraPosition, dot, float, fract, max, mix, screenCoordinate, sin, smoothstep, vec2, vec3 } from 'three/tsl';
import type { Float, Vec3 } from '../surface/nodes/types';
import { plume } from './air';
import { addIcefall } from './icefall';
import { scatterField } from './field';
import { BEAM, moved, timberBetween, turned } from './carpentry';
import { blow } from './dust';
import { FIRE, flame } from './flame';
import { addTube, addTurned, curve } from './forms';
import { plantGrass, type Blade } from './grass';
import { Yard, buildHouse, lantern, raiseYard, slopes, type House, type Opening } from './homestead';
import { plantConifers, raiseHills } from './horizon';
import { calmed, carved, cloud, drift, ground, local, mixLayers, paint, piece, raise, tinted, wear, worldNormal, worldPosition, wrapped } from './layers';
import { Random, facets, fractal, smoothstep as step } from './noise';
import { Sculpture, addBlock, addSnowCap, addStone, groundAndPatch, terrain, type BlockStyle } from './shapes';
import type { SceneStage, Triple } from './stage';
import { woodpile } from './stores';
import { addLimbs, addTrunk, type Trunk } from './wildwood';

const MOON = [0.86, 0.4, 0.06] as const;
/** The hall: its middle, and which way its door looks. */
const HALL = [7.4, -15.6] as const;
const HALL_YAW = -0.95;
/** What stands on the ground there, seen from its middle: [across, along, half width, half depth]. */
const FLOORS = [[0, 0, 2.7, 5.4], [0, 6.4, 1.35, 1.1], [4.2, -1.7, 1.7, 1.9]] as const;
const PILLOW: BlockStyle = { bevel: 0.1, bevelSteps: 7, spacing: 0.06, lumps: 0.05, lumpMetres: 0.65, chips: 0.012, chipMetres: 0.2 };

/** The frozen stream, from the ice cliff past the hall to the viewer's left hand. */
const streamAt = (z: number): number => -1.5 + 1.5 * Math.sin(z * 0.24 + 0.9) - 1.6 * step(-13, -23, z) - 0.5 * step(-2, 4, z);
const halfAt = (z: number): number => 1.15 + 0.35 * Math.sin(z * 0.6) + 0.5 * step(-12, -20, z);
/** The way from the ice to the door, trodden daily. */
const pathAt = (z: number): number => 0.95 + 0.42 * Math.sin((z + 1) * 0.52) - 0.1 * step(-6, -11, z);

const byHall = (x: number, z: number): readonly [number, number] => {
  const [dx, dz] = [x - HALL[0], z - HALL[1]];
  return [dx * Math.cos(HALL_YAW) - dz * Math.sin(HALL_YAW), dx * Math.sin(HALL_YAW) + dz * Math.cos(HALL_YAW)];
};
const ROCKS = [[2.7, -2.3, 0.4, 0.62], [3.2, -2.75, 0.2, 0.7], [-3.5, -4.7, 0.45, 0.6], [-4, -5.4, 0.25, 0.7], [0.8, -8.4, 0.2, 0.7], [-4.3, -9.4, 0.62, 0.6], [-3, 4.6, 0.6, 0.6], [4.6, 5.2, 0.8, 0.6], [9.8, -9.4, 0.7, 0.6]] as const;
/** Where the sledge stands, and which way it looks. */
const SLEDGE = [2.35, -6.1, 0.42] as const;
const bankAt = (x: number, z: number): number => Math.abs(x - streamAt(z)) - halfAt(z) + fractal(x * 0.5, 1, z * 0.5, 301, 2) * 0.35;

/** What feet and runners have pressed into the snow on the way to the door. */
function tread(x: number, z: number): number {
  if (z < -10.8 || z > 6 || Math.abs(x - 1.6) > 3) return 0;
  const worn = Math.abs(x - pathAt(z) + fractal(z * 1.7, 0, 0, 309, 2) * 0.14);
  let deep = 0.045 * step(0.5, 0.2, worn) * step(-10.6, -9.8, z);
  // One pair of boots came out, another went back in a longer stride.
  for (const [stride, wide, aside, turn] of [[0.37, 0.095, 0, 0.12], [0.5, 0.085, 0.55, -0.16]] as const) {
    const near = Math.round(z / stride);
    for (let count = near - 1; count <= near + 1; count += 1) {
      const foot = count % 2 === 0 ? 1 : -1;
      const lot = (salt: number): number => { const far = Math.sin(count * 12.9898 + salt * 78.233 + aside * 37.7) * 43758.5453; return far - Math.floor(far); };
      const cz = count * stride + (lot(1) - 0.5) * 0.2;
      // The second walker wandered, and trod across the first one's line.
      const stray = aside * (1 + 0.75 * Math.sin(cz * 0.8 + 1.1)) + (lot(2) - 0.5) * 0.11;
      const [dx, dz] = [x - pathAt(cz) - stray - foot * wide, z - cz];
      if (Math.abs(dx) > 0.6 || Math.abs(dz) > 0.6) continue;
      const angle = turn * foot + (lot(3) - 0.5) * 0.75;
      const [across, onward] = [dx * Math.cos(angle) - dz * Math.sin(angle), dx * Math.sin(angle) + dz * Math.cos(angle)];
      // Some feet broke through, some hardly marked the crust; the walls have crumbled in, more on one side.
      const crumbled = 0.3 * fractal(x * 14, count, z * 14, 329, 3);
      const [u, v] = [across / (0.045 + 0.016 * lot(4)), onward / (0.125 + 0.03 * lot(5))];
      const away = Math.hypot(u * (1 + 0.18 * v), v) + crumbled;
      const press = 0.026 + 0.088 * lot(6) ** 1.3;
      const tip = (lot(7) - 0.5) * 0.5;
      deep += (press * (1 + tip * v + 0.25 * step(-0.2, 0.6, v)) * step(1.25, 0.6 + 0.25 * lot(8), away) - (0.006 + 0.012 * lot(9)) * Math.exp(-(((away - 1.45) / 0.32) ** 2)) * (1 + 1.6 * crumbled)) * step(-10.4, -9.8, z);
      // A tired foot drags: a shallow furrow trails behind, and a little snow is kicked on ahead.
      if (lot(10) > 0.45) deep += 0.03 * lot(11) * step(1.1, 0.3, Math.abs(across + 0.02 * Math.sin(onward * 9)) / 0.032) * step(0.62, 0.2, onward) * step(-0.05, 0.1, onward) - 0.016 * lot(12) * step(0.09, 0, Math.hypot(across, onward + 0.24) + crumbled * 0.08);
    }
  }
  const [dx, dz] = [x - SLEDGE[0], z - SLEDGE[1]];
  const [u, v] = [dx * Math.cos(SLEDGE[2]) - dz * Math.sin(SLEDGE[2]), dx * Math.sin(SLEDGE[2]) + dz * Math.cos(SLEDGE[2])];
  const runner = Math.abs(Math.abs(u + 0.1 * Math.min(v + 0.8, 0) ** 2 * 0.35) - 0.36);
  return deep + (0.05 * step(0.055, 0.03, runner) - 0.012 * Math.exp(-(((runner - 0.09) / 0.03) ** 2))) * step(-0.5, -0.8, v) * step(-3.4, -2.6, v);
}

function lie(x: number, z: number): number {
  const off = bankAt(x, z);
  let snow = 0.42 + fractal(x * 0.13, 2, z * 0.13, 303, 3) * 0.7 + fractal(x * 0.5, 3, z * 0.9, 305, 3) * 0.07 + 0.055 * Math.max(Math.hypot(x, z + 5) - 17, 0);
  snow += 0.6 * step(-6, -11.5, z) * step(-0.4, 2.4, x);
  const [u, v] = byHall(x, z);
  let wall = 9;
  for (const [cu, cv, wide, deep] of FLOORS) wall = Math.min(wall, Math.hypot(Math.max(Math.abs(u - cu) - wide, 0), Math.max(Math.abs(v - cv) - deep, 0)));
  const doorway = step(2.6, 1.3, Math.abs(u - 0.1)) * step(6.6, 7.3, v);
  snow += step(2.3, 0, wall) ** 1.35 * (1.42 + 0.7 * fractal(x * 0.5, 3, z * 0.5, 307, 2)) * (1 - doorway * 0.92);
  // Drifts have run up against the stones and trail away behind them.
  for (const [cx, cz, size] of ROCKS) {
    const [dx, dz] = [(x - cx) / size, (z - cz) / size];
    if (Math.abs(dx) > 5 || Math.abs(dz) > 5) continue;
    snow += size * (0.42 * step(2.6, 0.7, Math.hypot(dx, dz)) + 0.3 * step(0, 1, dx) * step(4.6, 1, dx) * step(1, 0.2, Math.abs(dz)));
  }
  // Wind has cut the open crust into low overlapping scales, steep on one side.
  if (Math.hypot(x, z + 5) < 22) {
    const [down, side] = [x * 0.8 + z * 0.6, z * 0.8 - x * 0.6];
    const scale = down * 1.5 + 1.1 * fractal(side * 0.55, 3, down * 0.35, 317, 3);
    const share = scale - Math.floor(scale);
    snow += 0.03 * share * step(1, 0.86, share) * step(-0.15, 0.25, fractal(x * 0.35, 5, z * 0.35, 319, 2)) + 0.012 * fractal(down * 2.2, 1, side * 7, 323, 2);
  }
  snow -= tread(x, z);
  // Ice lies dead level; the snow stops at it in a low rounded lip.
  const slab = 0.1 + 0.12 * fractal(x * 1.1, 4, z * 1.1, 325, 3);
  return off <= 0 ? 0 : Math.min(Math.max(snow, 0.14), Math.max(slab, 0.04) + off * 0.85 + (0.12 * fractal(x * 1.7, 6, z * 1.7, 327, 2) + 0.09 * facets(x * 2.3, 1, z * 2.3, 331, 0.06) + 0.08 * fractal(x * 4.5, 2, z * 4.5, 335, 4)) * step(0, 0.4, off) * step(1.1, 0.5, off)) * step(0, 0.07, off) ** 0.6;
}

/** Curtains of light hung in the high air: thin winding sheets, looked at through many levels, green at the hem and violet above. */
function curtains(direction: Vec3, seconds: Float): Vec3 {
  const up = max(direction.y, 0.02);
  let light = vec3(0) as unknown as Vec3;
  const layers = 19;
  // Each sheet is wide enough to reach the next level but one, so that the levels melt together; a trace of noise takes the last of the steps.
  const slow = seconds.mul(0.012);
  const middle = direction.xz.div(up.add(0.1)).mul(1.25).toVar();
  const ripple = drift(1.3, 9, vec3(middle.x, slow.mul(1.6), middle.y) as unknown as Vec3).mul(0.3).toVar();
  const patch = smoothstep(float(-0.35), float(0.3), cloud(0.42, 31, vec3(middle.x, 2, middle.y) as unknown as Vec3)).mul(0.95).add(0.18).toVar();
  const step0 = fract(fract(dot(screenCoordinate.xy.floor(), vec2(0.06711056, 0.00583715))).mul(52.9829189)).sub(0.5);
  for (let index = 0; index < layers; index += 1) {
    const high = index / (layers - 1);
    const at = direction.xz.div(up.add(0.1)).mul(step0.mul(0.34 / layers).add(1 + high * 0.62)).toVar();
    const bend = drift(0.42, 3, vec3(at.x, slow, at.y) as unknown as Vec3).mul(1.5).add(ripple);
    const line = at.y.mul(0.85).add(at.x.mul(0.42)).add(bend).toVar();
    // Three sheets one behind another.
    const sheet = (where: number, thick: number): Float => smoothstep(float(thick), float(0), line.sub(where).abs()).pow(1.25) as unknown as Float;
    const along = at.x.mul(0.9).sub(at.y.mul(0.42)).toVar();
    // Fine rays stand upright in the sheet, so they are cut across it at every level alike.
    const rays = drift(3.1, 21, vec3(along, slow.mul(5), 0) as unknown as Vec3).mul(0.85).add(drift(15, 25, vec3(along, slow.mul(8), 0) as unknown as Vec3).mul(0.5).mul(ripple.mul(2.6).add(0.7))).add(0.66).clamp(0.05, 1.6);
    const strength = sheet(-1.62, 0.125).mul(1.22).add(sheet(-2.75, 0.16).mul(0.7)).add(sheet(1.6, 0.14).mul(0.7)).mul(rays).mul(patch);
    const hue = new Vector3(0.05, 1, 0.42).lerp(new Vector3(0.12, 0.55, 0.75), Math.min(high * 1.7, 1)).lerp(new Vector3(0.62, 0.16, 0.75), Math.max(high * 1.7 - 0.7, 0) * 0.9);
    light = light.add(vec3(hue.x, hue.y, hue.z).mul(strength.mul((1 - high) ** 1.15 * 0.36))) as unknown as Vec3;
  }
  return light.mul(smoothstep(float(0.03), float(0.2), direction.y)) as unknown as Vec3;
}

/** A hall snowed in for the winter below an ice cliff, its windows lit, while the sky burns green. */
export async function aurora(stage: SceneStage): Promise<void> {
  stage.divide(160_000);
  const [ice, bark, crust, turf, stone, shingle, timber] = [
    await stage.bake('aurora-ice', 2048), await stage.bake('aurora-bark', 1024), await stage.bake('aurora-crust', 2048), await stage.bake('aurora-turf', 1024), await stage.bake('aurora-stone', 1024), await stage.bake('aurora-shingle', 1024), await stage.bake('norse-timber', 1024)
  ];
  stage.view({ position: [0.3, lie(0.3, 1.2) + 1.65, 1.2], yaw: -3, pitch: 7.2, fov: 60, orbit: { ahead: 4.2, far: 1.2, sink: 1 } });
  const random = new Random(321);

  // Snow, with the stream's ice swept clear by the wind and blown over in tongues.
  let white = calmed(ground(crust, 1, 1.7), cloud(0.4, 7).mul(0.3).add(0.3).clamp(0.08, 0.6) as unknown as Float);
  // The baked crust is deeply carved. Fresh powder has filled it, and only its fine grain is left to see.
  white = { ...white, colour: mix(white.colour, vec3(0.74, 0.79, 0.85), 0.62) as unknown as Vec3 };
  white = tinted({ ...white, occlusion: mix(float(1), white.occlusion, 0.2) as unknown as Float }, mix(vec3(0.86, 0.93, 1.02), vec3(1.02), smoothstep(float(-0.35), float(0.4), cloud(0.4, 3))) as unknown as Vec3);
  white = raise(white, drift(160, 5).mul(0.0003).add(cloud(2.2, 21).mul(0.0025)).add(drift(1, 27, vec3(worldPosition.x.mul(3.1).add(worldPosition.z.mul(1.2)), 0, worldPosition.z.mul(8.5).sub(worldPosition.x.mul(3))) as unknown as Vec3).mul(0.0045)) as unknown as Float);
  // Grains turned just so catch a light: each facet of crust has its own angle, and only a few answer the eye.
  const look = worldPosition.sub(cameraPosition).toVar();
  const reach = look.length().toVar();
  const glint = (perMetre: number, from: number, to: number): Float => {
    const grain = worldPosition.mul(perMetre).floor().toVar();
    const lot = fract(sin(dot(grain, vec3(12.99, 78.23, 37.72))).mul(43758.5453)).toVar();
    const facing = fract(lot.mul(91.7).add(dot(look.div(reach), vec3(3.1, 5.3, 2.7)).mul(1.7)));
    const inside = smoothstep(float(0.5), float(0.12), worldPosition.mul(perMetre).fract().sub(0.5).length());
    return smoothstep(float(0.985), float(1), lot).mul(smoothstep(float(0.6), float(1), facing)).mul(inside).mul(smoothstep(float(to), float(from), reach)) as unknown as Float;
  };
  const sparkle = glint(230, 2.5, 5).add(glint(85, 6, 13)).toVar();
  // A little of the light goes in and comes out blue, most of it where the snow is thin or pressed.
  white = { ...white, roughness: white.roughness.max(0.78) as unknown as Float, glow: vec3(0.55, 0.8, 0.95).mul(sparkle).mul(1.5).add(vec3(0.002, 0.012, 0.022)).add(vec3(0.004, 0.05, 0.028).mul(dot(worldNormal, vec3(-0.25, 0.5, -0.83)).max(0).pow(1.6))) as unknown as Vec3 };
  const lens = ground(ice, 1);
  /** The same place seen through some depth of ice, shifted as the eye moves. */
  const under = (depth: number): Vec3 => {
    const slide = look.xz.div(look.y.negate().max(0.05).add(reach.mul(0.62))).mul(depth);
    return vec3(worldPosition.x.add(slide.x), 0, worldPosition.z.add(slide.y)) as unknown as Vec3;
  };
  const [shallow, deepDown] = [under(0.14).toVar() as unknown as Vec3, under(0.55).toVar() as unknown as Vec3];
  const flat = vec3(worldPosition.x, 0, worldPosition.z) as unknown as Vec3;
  // Straight fractures run out from one another; each is a pale plane going down into the ice beside its bright edge.
  let cracks = float(0) as unknown as Float;
  for (const [index, [turn, apart, wide]] of ([[0.3, 2.3, 0.03], [1.25, 3.1, 0.034], [2.2, 1.9, 0.02], [0.85, 1.2, 0.012]] as const).entries()) {
    const across = worldPosition.x.mul(Math.cos(turn)).add(worldPosition.z.mul(Math.sin(turn))).add(drift(0.8, index * 5, flat).mul(0.16)).add(drift(4.5, index * 3, flat).mul(0.018)).div(apart).add(index * 0.37);
    const off = across.fract().sub(0.5).mul(apart).toVar();
    const lives = smoothstep(float(-0.16), float(0.02), drift(0.42, 70 + index * 9, vec3(worldPosition.x, across.floor().mul(7.3), worldPosition.z) as unknown as Vec3));
    const edge = smoothstep(float(wide), float(wide * 0.25), off.abs());
    const plane = smoothstep(float(0.17), float(0), off).mul(smoothstep(float(-0.004), float(0.004), off)).mul(0.24).mul(drift(7, index, flat).mul(0.5).add(0.6));
    cracks = max(cracks, edge.mul(0.8).add(plane).mul(lives)) as unknown as Float;
  }
  const crowded = smoothstep(float(0.05), float(0.45), cloud(0.55, 31, flat));
  const bubbles = max(smoothstep(float(0.2), float(0.12), scatterField(shallow.mul(11) as unknown as Vec3)).mul(0.22), smoothstep(float(0.22), float(0.1), scatterField(deepDown.mul(17) as unknown as Vec3)).mul(0.35)).mul(crowded);
  // Milky ice floats in the clear, sheets of old fracture hang below, and under them the bed is black.
  const cloudy = smoothstep(float(-0.1), float(0.5), cloud(0.6, 41, shallow).add(drift(5, 43, shallow).mul(0.12))).mul(0.45).toVar();
  const veils = smoothstep(float(0.07), float(0), drift(0.7, 47, deepDown).abs()).mul(0.5).add(smoothstep(float(0), float(0.5), cloud(0.8, 49, deepDown)).mul(0.5)).toVar();
  const clear = mix(mix(vec3(0.003, 0.014, 0.022), vec3(0.012, 0.1, 0.13), veils), lens.colour.mul(vec3(0.34, 0.6, 0.7)), cloudy);
  const sheet = {
    ...calmed(lens, float(0.03) as unknown as Float), colour: mix(clear, vec3(0.5, 0.68, 0.76), max(cracks, bubbles).clamp(0, 1)) as unknown as Vec3,
    roughness: mix(float(0.07), float(0.3), max(cracks, cloudy)) as unknown as Float, occlusion: float(1) as unknown as Float
  };
  // Dry snow blows along the ice in tongues and lodges against the banks.
  const blown = cloud(0.5, 11, vec3(worldPosition.x.mul(0.8).add(worldPosition.z.mul(0.5)), 0, worldPosition.z.mul(2.1).sub(worldPosition.x)) as unknown as Vec3).add(drift(6, 13, flat).mul(0.09)).add(paint.w.mul(0.32));
  const swept = smoothstep(float(0.52), float(0.48), paint.x).mul(smoothstep(float(0.44), float(0.33), blown.add(drift(23, 15, flat).mul(0.05))).mul(0.95).add(0.05));
  const turfy = tinted(ground(turf, 1.3), 0.9);
  let floor = mixLayers(white, turfy, smoothstep(float(0.62), float(0.85), paint.y.add(cloud(1.6, 15).mul(0.4))).mul(0.85) as unknown as Float);
  floor = tinted(floor, paint.z.mul(-0.16).add(1) as unknown as Float);
  floor = mixLayers(floor, sheet, swept as unknown as Float);
  const masks = (x: number, z: number): readonly [number, number, number, number] => [
    step(-0.25, 0.25, bankAt(x, z)), step(0.35, 0.8, fractal(x * 0.5, 7, z * 0.5, 315, 3) + 0.35 * step(1.3, 0.3, bankAt(x, z))) * step(0.2, 0.7, bankAt(x, z)), step(0.42, 0.25, Math.abs(x - pathAt(z))) * step(-10.6, -9.8, z), step(-0.6, 0, bankAt(x, z))
  ];
  for (const part of groundAndPatch({ x: [-60, 60], z: [-70, 3.2] }, [420, 380], 2.1, { x: [-6, 7.5], z: [-14, 3] }, [640, 760], lie, masks)) stage.add(part, floor);
  stage.add(terrain({ x: [-60, 60], z: [64, 3] }, 360, 260, lie, 2.2, masks, 1.8), floor, false);

  // The glacier's end: leaning seracs, blue where they have split.
  const [cliff, fallen, stones, caps, icicles] = [new Sculpture(), new Sculpture(), new Sculpture(), new Sculpture(), new Sculpture()];
  const front = curve([[-19.5, 0, -5], [-15.6, 0, -9.4], [-12.6, 0, -14.2], [-9.4, 0, -18.6], [-5.2, 0, -21.6], [0.4, 0, -25.4], [7, 0, -30], [16, 0, -36], [30, 0, -42]], 14);
  addIcefall(cliff, fallen, icicles, { foot: front, lie, tall: (along) => 0.4 + 8.2 * step(0, 9, along) * (1 + 0.26 * fractal(along * 0.13, 1, 0, 343, 2)) }, 347);
  const blue = carved(ice, 1.2, 0.8);
  const steepness = smoothstep(float(0.85), float(0.35), worldNormal.y);
  const deepIn = piece.x.clamp(0, 1);
  // Weather has whitened the skin of the ice; blue shows where it has lately split, and in bands of clear ice.
  const strata = drift(1, 61, vec3(worldPosition.x.mul(0.12), worldPosition.y.mul(1.5).add(cloud(0.3, 63).mul(0.8)), worldPosition.z.mul(0.12)) as unknown as Vec3);
  const fresh = smoothstep(float(-0.1), float(0.5), cloud(0.28, 25).add(strata.mul(0.5))).mul(0.65).add(deepIn.mul(0.6)).clamp(0, 1);
  // Old ice is laid down in leaves, squeezed upright and streaked with grit; it breaks in dry white cracks, and its skin is rotten and granular.
  const leaf = worldPosition.x.mul(0.75).sub(worldPosition.z.mul(0.65)).add(worldPosition.y.mul(0.32)).add(cloud(0.5, 65).mul(0.7)).toVar();
  const leaves = drift(1, 67, vec3(leaf.mul(5.5), worldPosition.y.mul(0.45), 3) as unknown as Vec3).add(drift(1, 69, vec3(leaf.mul(15), worldPosition.y.mul(1.1), 7) as unknown as Vec3).mul(0.6)).toVar();
  const rotten = drift(6.5, 71).mul(0.7).add(drift(21, 73).mul(0.45)).toVar();
  const crazed = drift(1.7, 75, worldPosition.add(rotten.mul(0.05)) as unknown as Vec3).abs();
  const crack = smoothstep(float(0.03), float(0.004), crazed).mul(smoothstep(float(-0.1), float(0.25), leaves.add(0.15))).toVar();
  const dirt = smoothstep(float(0.28), float(0.6), strata.add(leaves.mul(0.3))).mul(0.55);
  // Two kinds of ice lie bedded together, tilted: milky, full of old air, and clear, which is dark and lets the eye in. Which of them shows
  // changes from one broken face to the next, and across a bed in a line.
  const bedding = worldPosition.y.mul(0.93).add(worldPosition.x.mul(0.3)).sub(worldPosition.z.mul(0.2)).add(cloud(0.22, 81).mul(0.55)).toVar();
  const beds = drift(1, 83, vec3(bedding.mul(1.15), 5, worldPosition.x.mul(0.05)) as unknown as Vec3).add(drift(1, 85, vec3(bedding.mul(3.4), 9, worldPosition.x.mul(0.08)) as unknown as Vec3).mul(0.45)).toVar();
  const clearness = smoothstep(float(-0.13), float(0.13), beds.mul(0.5).add(piece.w.sub(0.5).mul(1.35)).add(deepIn.mul(0.4)).add(strata.mul(0.25)).add(rotten.mul(0.035))).toVar();
  // Within the clear ice hang the pale planes of older breaks; the milky ice is full of bubbles drawn out along the bed.
  const planes = smoothstep(float(0.09), float(0), drift(0.55, 87, vec3(worldPosition.x.add(worldPosition.y.mul(0.8)), worldPosition.y.mul(0.35), worldPosition.z) as unknown as Vec3).abs()).mul(0.34);
  const beaded = smoothstep(float(0.15), float(0.55), drift(1, 89, vec3(worldPosition.x.mul(5), bedding.mul(17), worldPosition.z.mul(5)) as unknown as Vec3));
  const milky = mix(vec3(0.42, 0.53, 0.59), vec3(0.64, 0.74, 0.78), beaded).mul(blue.colour.g.mul(0.4).add(0.8));
  const glassy = mix(vec3(0.035, 0.16, 0.245), vec3(0.17, 0.38, 0.47), planes.add(fresh.oneMinus().mul(0.22)));
  // Grit lies on the beds in thin lines, and every sharp edge is bruised white.
  const grit = smoothstep(float(0.035), float(0.008), beds.abs()).mul(smoothstep(float(-0.1), float(0.3), cloud(0.6, 91))).mul(0.6);
  const bruise = smoothstep(float(0.075), float(0.0), local.z.add(rotten.mul(0.03))).mul(smoothstep(float(0.02), float(0), piece.z)).mul(0.6);
  const clean = mix(milky, glassy, clearness).mul(leaves.mul(mix(float(0.3), float(0.27), clearness)).add(1)).mul(rotten.mul(clearness.oneMinus()).mul(0.4).add(1));
  const body = mix(mix(clean, vec3(0.14, 0.17, 0.18), max(dirt.mul(0.6), grit)), vec3(0.62, 0.73, 0.78), max(crack.mul(0.6), bruise));
  const split = raise({ ...calmed(blue, mix(float(0.3), float(0.08), clearness) as unknown as Float), colour: body as unknown as Vec3, roughness: mix(float(0.78), float(0.29), clearness).add(max(crack, bruise).mul(0.35)).add(rotten.mul(0.12)).clamp(0.12, 1) as unknown as Float }, leaves.mul(mix(float(0.013), float(0.004), clearness)).add(rotten.mul(mix(float(0.009), float(0.001), clearness))).sub(crack.mul(0.02)).add(beds.mul(0.02)) as unknown as Float);
  const laden = smoothstep(float(0.44), float(0.62), worldNormal.y.add(cloud(1.1, 9).mul(0.18)).add(drift(7, 3).mul(0.05)));
  const capped = max(laden, smoothstep(float(0.05), float(0.11), piece.z.add(drift(1.3, 77).mul(0.03))));
  const glacier = mixLayers(split, white, capped as unknown as Float);
  stage.add(cliff.geometry(), (material) => {
    wear(material, glacier);
    // Light that has gone some way into old ice comes out of it blue, and the sky's own light catches along the brink.
    const rim = smoothstep(float(0.86), float(1), piece.y).mul(smoothstep(float(0.02), float(0), piece.z)).mul(steepness);
    material.emissiveNode = vec3(0.002, 0.042, 0.075).mul(deepIn.mul(1.3).add(clearness.mul(0.45)).add(fresh.mul(0.15))).mul(leaves.mul(0.9).add(rotten.mul(0.5)).add(0.85).clamp(0.1, 1.7)).add(vec3(0.02, 0.16, 0.1).mul(rim)).mul(capped.oneMinus()).add(vec3(0.001, 0.02, 0.032).mul(capped));
  });
  // The fallen pieces are clear old ice, dusted on top, with a paler bruise here and there.
  const bruised = smoothstep(float(-0.15), float(0.35), cloud(1.6, 29)).mul(0.75).add(0.1);
  const lump = mixLayers({ ...calmed(blue, float(0.5) as unknown as Float), colour: mix(vec3(0.06, 0.2, 0.29), vec3(0.45, 0.57, 0.63), bruised).mul(blue.colour.g.mul(0.6).add(0.7)).mul(drift(19, 79).mul(0.5).add(1)) as unknown as Vec3, roughness: float(0.5) as unknown as Float, glow: vec3(0.001, 0.022, 0.04) as unknown as Vec3 }, white, laden as unknown as Float);
  stage.add(fallen.geometry(), lump);
  for (const [x, z, size, flat] of ROCKS) {
    const at = [x, lie(x, z) - size * 0.12, z] as const;
    const detail = Math.round(size * 110 + 32);
    addStone(stones, at, size, detail, Math.round(x * 30) + 400, flat);
    addSnowCap(caps, at, size, detail, Math.round(x * 30) + 400, flat, 0.02 + size * 0.07, 0.6);
  }
  // Bits of the bank have broken off and lie on the ice under it.
  for (let index = 0; index < 150; index += 1) {
    const z = random.between(-15, 3);
    const side = random.next() < 0.5 ? -1 : 1;
    const x = streamAt(z) + side * (halfAt(z) - random.next() ** 2 * 0.6 + 0.12);
    if (fractal(z * 0.8, side * 3, 0, 333, 2) < 0) continue;
    const size = 0.02 + 0.075 * random.next() ** 2.5;
    if (lie(x, z) > 0.12) continue;
    addStone(caps, [x, lie(x, z) + size * 0.12, z], size, 10 + Math.round(size * 90), 1700 + index, random.between(0.4, 0.65));
  }
  stage.add(stones.geometry(), await stage.coat(wrapped(stone, 1.5, 1.3), [{ layer: 'frost', amount: 0.5 }]));

  // The hall. Snow has come up to its sills and lies a metre thick along its roof.
  const yard = new Yard();
  const base = lie(2.4, -11.4) - 0.72;
  const frame = new Matrix4().makeRotationY(HALL_YAW).setPosition(HALL[0], base, HALL[1]);
  const spot = (x: number, y: number, z: number): Triple => { const point = new Vector3(x, y, z).applyMatrix4(frame); return [point.x, point.y, point.z]; };
  const common = { plinth: 0.4, walls: 'logs', roof: 'bare', carved: true } as const;
  const window = (face: 'front' | 'left' | 'right', x: number, y: number, width = 0.56): Opening => ({ face, x, y, width, height: 0.64, light: 1 });
  const house: House = {
    ...common, at: spot(0, 0, 0), yaw: HALL_YAW, width: 5.4, depth: 10.8, wall: 2.9, rise: 3.5, over: [0.95, 0.8], coarse: 1.3, seed: 411,
    openings: [window('front', -1.98, 1.35, 0.5), window('front', 1.98, 1.35, 0.5), window('right', 3.6, 1.35), window('right', 1.7, 1.35), window('right', -4.4, 1.35), window('left', 2.6, 1.35), window('left', -1.6, 1.35)]
  };
  // A porch before the door, and a wing for the beasts, each under a lower roof of its own.
  const porch: House = { ...common, at: spot(0, 0, 6.4), yaw: HALL_YAW, width: 2.7, depth: 2.2, wall: 2.15, rise: 1.75, over: [0.5, 0.45], coarse: 1, seed: 421, openings: [{ face: 'front', x: 0, y: 0.32, width: 1.1, height: 1.8, isDoor: true }] };
  const wing: House = { ...common, at: spot(4.2, 0, -1.7), yaw: HALL_YAW + Math.PI / 2, width: 3.8, depth: 3.4, wall: 1.95, rise: 2.2, over: [0.7, 0.6], coarse: 1.15, seed: 431, openings: [window('front', 0.1, 1.05, 0.7)] };
  const roof = new Sculpture();
  for (const [which, part] of [house, porch, wing].entries()) {
  buildHouse(yard, part);
  const own = new Matrix4().makeRotationY(part.yaw).setPosition(...part.at as Triple);
  const thick = which === 0 ? 0.36 : 0.26;
  for (const [side, { matrix, run, long }] of slopes(own, part).entries()) {
    const index = side + which * 10;
    addBlock(roof, matrix.clone().multiply(moved(0, run / 2, 0.05)), [long, run, 0.12], { bevel: 0.02, bevelSteps: 2, spacing: 0.1, lumps: 0.03, lumpMetres: 1.2, chips: 0.04, chipMetres: 0.2 }, 420 + index);
    // The lower courses have been swept by wind; above them a winter's falls lie in one quilt.
    addBlock(caps, matrix.clone().multiply(new Matrix4().makeRotationX(0.04).setPosition(0, run * 0.53, 0.1 + thick / 2)), [long + 0.16, run * 0.99, thick], { ...PILLOW, bevel: thick * 0.42, lumps: 0.075, lumpMetres: 1.3 }, 430 + index);
    let x = -long / 2 + 0.1;
    while (x < long / 2) {
      const cluster = fractal(x * 0.9, index, 0, 433, 2);
      const drop = random.between(0.08, 0.32) * (1 + cluster * 2.2);
      if (cluster > -0.12 && (which === 0 || drop > 0.1)) {
        const top = new Vector3(x, 0.02, 0.02).applyMatrix4(matrix);
        addTurned(icicles, moved(top.x, top.y - drop, top.z), [[0, 0], [0.004, drop * 0.1], [0.01, drop * 0.45], [0.022, drop], [0.01, drop + 0.05]], { around: 8, lumps: 0.003, lumpMetres: 0.05 }, 440 + Math.round(x * 30));
      }
      x += random.between(0.06, 0.2);
    }
  }
  addBlock(caps, own.clone().multiply(moved(0, part.wall + part.rise + thick * 0.8, 0)), [thick * 2.3, thick * 0.95, part.depth + part.over![0] * 2 + 0.1], { ...PILLOW, bevel: thick * 0.4, lumps: 0.06 }, 436 + which);
  // Heavy beams cross over each gable and stand up beyond it.
  for (const end of [1, -1]) {
    const z = end * (part.depth / 2 + part.over![0] - 0.08);
    const beyond = which === 0 ? 1.15 : 0.6;
    const slant = part.rise / (part.width / 2);
    for (const side of [-1, 1]) {
      const eave = part.width / 2 + 0.55;
      const at = (x: number, y: number): Triple => new Vector3(x, y, z + side * 0.07 * end).applyMatrix4(own).toArray() as Triple;
      timberBetween(yard.wood, at(side * eave, part.wall + part.rise - eave * slant + 0.1), at(-side * beyond * 0.55, part.wall + part.rise + beyond * 0.55 * slant + 0.1), which === 0 ? 0.17 : 0.12, which === 0 ? 0.3 : 0.2, 437 + which * 4 + side + end * 30, { ...BEAM, spacing: 0.08, bevel: 0.025 });
    }
  }
  }
  for (const [x, y, z, isSide] of [[-1.98, 1.36, 5.5, 0], [1.98, 1.36, 5.5, 0], [2.8, 1.36, -3.6, 1], [2.8, 1.36, -1.7, 1]] as const) if (isSide === 0) addBlock(caps, frame.clone().multiply(moved(x, y, z)), [0.68, 0.1, 0.17], { ...PILLOW, bevel: 0.035, lumps: 0.02, lumpMetres: 0.2, spacing: 0.03 }, 450 + Math.round(x));
  const scales = tinted(carved(shingle, 1.4), 1.05);
  stage.add(roof.geometry(), await stage.coat(scales, [{ layer: 'snow', amount: smoothstep(float(-0.2), float(0.5), cloud(1.3, 19)).mul(0.5) as never }, { layer: 'frost', amount: 0.4 }]));
  lantern(stage, yard, spot(0.82, 2.1, 7.86), 0.19, 7, 460, true);
  timberBetween(yard.wood, spot(0.82, 2.15, 7.4), spot(0.82, 2.15, 7.95), 0.06, 0.07, 461, { ...BEAM, spacing: 0.05, bevel: 0.012 });
  stage.lamp('#ff9a4a', 5, spot(3.3, 1.6, 2.6), false);
  stage.lamp('#ff9a4a', 4, spot(6.4, 1.35, -1.8), false);
  woodpile(yard, frame.clone().multiply(new Matrix4().makeRotationY(Math.PI / 2).setPosition(3.05, 0.75, 1)), 1.7, 0.95, 0.45, 470);
  plume(stage, spot(0, 6.6, -1.2), 8, 3.4, [0.2, 0.24, 0.26], 0.45, 5);

  // Somebody has just come in with wood: the sledge stands by the path, a torch stuck in the drift beside it.
  const sledge = turned(SLEDGE[0], lie(SLEDGE[0], SLEDGE[1]) + 0.03, SLEDGE[1], SLEDGE[2]);
  const on = (x: number, y: number, z: number): Vector3 => new Vector3(x, y, z).applyMatrix4(sledge);
  for (const side of [-1, 1]) {
    addTube(yard.wood, curve([[side * 0.36, 0.03, -0.85], [side * 0.36, 0.03, 0.55], [side * 0.36, 0.14, 0.85], [side * 0.33, 0.42, 1.02], [side * 0.3, 0.5, 0.9]], 8).map((point) => point.applyMatrix4(sledge)), () => 0.032, { around: 10 }, 480 + side);
    for (const z of [-0.6, 0, 0.5]) timberBetween(yard.wood, on(side * 0.36, 0.04, z).toArray() as Triple, on(side * 0.33, 0.28, z).toArray() as Triple, 0.05, 0.05, 484 + side, { ...BEAM, spacing: 0.05, bevel: 0.01 });
  }
  for (const [index, x] of [-0.3, -0.1, 0.1, 0.3].entries()) timberBetween(yard.wood, on(x, 0.3, -0.8).toArray() as Triple, on(x, 0.3, 0.68).toArray() as Triple, 0.17, 0.03, 488 + index, { ...BEAM, spacing: 0.05, bevel: 0.008 });
  for (let log = 0; log < 11; log += 1) {
    const [row, side] = [log < 5 ? 0 : log < 9 ? 1 : 2, log < 5 ? log - 2 : log < 9 ? log - 6.5 : log - 9.5];
    addTube(yard.wood, [on(side * 0.145 + random.around(0.015), 0.385 + row * 0.12, -0.66 + random.around(0.09)), on(side * 0.145 + random.around(0.015), 0.385 + row * 0.12, 0.4 + random.around(0.09))], () => 0.068, { around: 14, sawn: true, lumps: 0.01, lumpMetres: 0.15 }, 495 + log);
  }
  addTube(yard.straw, curve([[0.28, 0.45, 0.95], [0.1, 0.12, 1.5], [-0.1, 0.05, 1.9], [0.25, 0.04, 2.3]], 8).map((point) => { const at = point.applyMatrix4(sledge); return at.setY(Math.max(at.y, lie(at.x, at.z) + 0.02)); }), () => 0.013, { around: 6 }, 510);
  const [tx, tz] = [1.72, -5.6];
  addTube(yard.wood, [new Vector3(tx, lie(tx, tz) - 0.2, tz), new Vector3(tx + 0.05, lie(tx, tz) + 0.7, tz), new Vector3(tx + 0.12, lie(tx, tz) + 1.3, tz + 0.02)], () => 0.028, { around: 9, sawn: true }, 512);
  addTube(yard.straw, Array.from({ length: 50 }, (_, index) => new Vector3(tx + 0.115 + Math.cos(index * 0.7) * 0.045, lie(tx, tz) + 1.16 + index * 0.0036, tz + 0.02 + Math.sin(index * 0.7) * 0.045)), () => 0.016, { around: 5 }, 513);
  const torch = [tx + 0.13, lie(tx, tz) + 1.3, tz + 0.02] as const;
  flame(stage, torch, 0.42, FIRE, 5);
  stage.lamp('#ff9446', 11, [torch[0], torch[1] + 0.22, torch[2]], true);
  yard.glows.push({ at: [torch[0], torch[1] + 0.2, torch[2]], colour: '#ff9446', strength: 0.05, core: 0.16, reach: 1.6 });
  await raiseYard(stage, yard, { timber, stone, loam: turf }, {
    wood: [{ layer: 'snow', amount: smoothstep(float(-0.3), float(0.5), cloud(1.6, 93)).mul(0.35) as never }, { layer: 'frost', amount: 0.3 }], stone: [{ layer: 'snow', amount: 0.5 }], woodTint: [0.8, 0.72, 0.66]
  });
  const settled = raise(calmed(wrapped(crust, 0.6), float(0.12) as unknown as Float), cloud(7, 13).mul(0.004).add(drift(160, 5).mul(0.0003)) as unknown as Float);
  stage.add(caps.geometry(), { ...settled, colour: mix(settled.colour, vec3(0.74, 0.79, 0.85), 0.8) as unknown as Vec3, occlusion: float(1) as unknown as Float });
  stage.add(icicles.geometry(), (material) => { material.colorNode = mix(vec3(0.35, 0.52, 0.66), vec3(0.75, 0.87, 0.95), smoothstep(float(-0.3), float(0.4), cloud(14, 5))); material.roughness = 0.12; });

  // Birches, furred with rime.
  const birches = new Sculpture();
  const birch = (x: number, z: number, girth: number, tall: number, lean: readonly [number, number], isNear: boolean, seed: number): void => {
    const trunk: Trunk = { at: [x, lie(x, z), z], height: tall, girth, top: 0.22, lean, crook: 0.55, ribs: 4, flare: 0.5, rise: 0.25, sharp: 2.5, around: isNear ? 44 : 16, rows: isNear ? 90 : 30, barkMetres: bark.tileMetres };
    const stem = addTrunk(birches, trunk, seed);
    addLimbs(birches, trunk, stem, { from: 0.3, to: 0.98, count: isNear ? 22 : 13, metres: tall * 0.34, shrink: 0.6, thick: 0.24, climb: 0.8, crook: 0.1, tip: 0.0025, onwards: 1.3, forks: isNear ? 3 : 2 }, seed + 5);
  };
  birch(-3.15, -3.4, 0.16, 7.4, [1.1, -0.4], true, 521);
  birch(-3.75, -3.9, 0.12, 6, [-0.8, 0.3], true, 532);
  birch(-5.4, -7.2, 0.14, 7, [0.6, 0.4], true, 543);
  for (const [index, [x, z]] of ([[1.7, -17.6], [9.8, -7.2], [11.4, -8.6], [-8.4, -3.6], [-7.6, 3.4], [-5.2, 6.8], [6.4, 4.4], [8.2, 7.6], [1.4, 9.4], [-11, 8]] as const).entries()) birch(x, z, random.between(0.09, 0.15), random.between(4.6, 7.4), [random.around(1), random.around(1)], false, 560 + index * 7);
  const pale = carved(bark, 1.3, 1, false, true);
  stage.add(birches.geometry(), await stage.coat(mixLayers(pale, { ...pale, colour: vec3(0.72, 0.8, 0.88) as unknown as Vec3, roughness: float(0.8) as unknown as Float }, smoothstep(float(2.4), float(4), worldPosition.y.add(cloud(1.3, 7))).mul(0.65) as unknown as Float), [{ layer: 'frost', amount: 0.6 }, { layer: 'snow', amount: smoothstep(float(0.3), float(0.8), worldNormal.y).mul(0.6) as never }]));

  const plant = (list: ReadonlyArray<readonly [number, number, number]>): Array<readonly [number, number, number, number]> => list.map(([x, z, tall]) => [x, lie(x, z) - 0.2, z, tall] as const);
  plantConifers(stage, plant([[15.6, -13.4, 8.8], [14.2, -9.2, 7], [15.4, -21.4, 10.6], [1.2, -19.4, 7.2], [3.4, -21.6, 9.4], [7, -3.9, 4.6], [8.7, -5.2, 6.8], [-6.9, -10.4, 3.2]]), '#2c4648', 571, true, 0.75, true);
  plantConifers(stage, plant([[18.5, -9.6, 9.4], [20.4, -14, 11], [8.2, -25.6, 10.6], [20, -23, 11.6], [-12, 1.5, 8.6], [-9.8, 11, 9], [-3, 13, 8], [4.2, 14.4, 10], [11.4, 11, 9.4], [14.6, 2.6, 9.8], [-15.6, 7, 11], [20, -4, 11.4], [0.6, 19, 11], [10.8, 1.2, 2.2]]), '#2c4648', 577, false, 0.75, true, undefined, 0.3);

  const straws: Blade[] = [];
  for (const [cx, cz, spread, count] of [[1.95, -1.9, 0.4, 70], [-2.9, -3.5, 0.5, 80], [-0.05, -4.4, 0.4, 60], [-3.1, -6.6, 0.6, 70], [1.4, -8.6, 0.5, 60], [2.9, -5.2, 0.4, 40], [-2.6, 3.4, 0.7, 80], [3.8, 3.6, 0.8, 80]] as const) {
    for (let index = 0; index < count; index += 1) {
      const [angle, out] = [random.between(0, 6.28), spread * random.next() ** 0.8];
      const [x, z] = [cx + Math.cos(angle) * out, cz + Math.sin(angle) * out];
      if (bankAt(x, z) < 0.2) continue;
      straws.push({ root: [x, lie(x, z) - 0.03, z], height: random.between(0.12, 0.46), heading: 0.4 + random.around(0.9), lean: random.between(0.2, 0.9), width: 0.0048, tone: random.next() });
    }
  }
  plantGrass(stage, straws, { root: [0.2, 0.2, 0.2], middle: [0.42, 0.44, 0.45], tip: [0.7, 0.76, 0.82], dry: [0.6, 0.56, 0.5], dryness: 0.5, glow: 0.02, through: [0.3, 0.4, 0.36] });

  const towards = new Vector3(0.1, 0.4, -1).normalize();
  stage.sky('#071326', '#1d4a55', '#28444e', 1, undefined, undefined, (colour, direction) => {
    // Stars: scattered points, few of them bright.
    const far = direction.mul(58).toVar();
    const cell = far.floor().toVar();
    const chance = (a: number, b: number, c: number): Float => fract(sin(dot(cell, vec3(a, b, c))).mul(43758.5453)) as unknown as Float;
    const spot = cell.add(vec3(chance(12.99, 78.23, 37.72), chance(39.35, 11.14, 83.16), chance(73.16, 52.24, 9.15)).mul(0.6).add(0.2)).toVar();
    const aside = spot.sub(direction.mul(dot(spot, direction))).length();
    const rank = chance(26.65, 61.7, 47.13).pow(7).toVar();
    const stars = smoothstep(rank.mul(0.08).add(0.042), float(0.01), aside).mul(rank.mul(3).add(0.16)).mul(smoothstep(float(0.68), float(0.8), chance(5.19, 91.7, 23.4))).mul(smoothstep(float(0.02), float(0.3), direction.y));
    const band = max(dot(direction, vec3(towards.x, towards.y, towards.z)), 0).pow(4);
    return colour.add(vec3(0.012, 0.075, 0.05).mul(band).mul(0.22)).add(vec3(0.75, 0.86, 1).mul(stars)).add(curtains(direction, stage.clock)) as unknown as Vec3;
  });
  raiseHills(stage, { near: 62, far: 120, foot: 0, rise: 17, hills: 0.12, from: 65, to: -65, low: '#5b7688', high: '#8fa9b6', trees: 380, treeMetres: 8, leaf: '#14262c', seed: 81, snow: 0.35 });
  raiseHills(stage, { near: 140, far: 260, foot: 0, rise: 74, hills: 0.085, from: 65, to: -65, low: '#40586c', high: '#9bb4c2', trees: 0, treeMetres: 1, leaf: '#000000', seed: 87 });
  stage.sun('#a9dce4', 1.05, MOON, [0.8, 1, -8], 17, 2.6, 0.02);
  stage.fill('#5cb0a8', '#40567c', 0.5);
  stage.haze('#1f4450', 0.0088, 0.02, 8, 0.35);
  blow(stage, { count: 260, centre: [0, 2.2, -5], box: [15, 6, 15], wind: [0.22, -0.18, 0.08], size: 0.007, colour: [0.7, 0.9, 0.95], opacity: 0.6, sway: 0.25, seed: 19 });
  stage.compose({ occlusionSamples: 5, occlusionScale: 0.5, exposure: 1.18, shadows: [0.92, 1, 1.07], highlights: [1.03, 1, 0.96], lift: [0.006, 0.012, 0.02], contrast: 1.08, saturation: 1.06, occlusion: 0.8, occlusionMetres: 0.35, bloom: 0.2, bloomThreshold: 0.95, vignette: 0.2 }, {
    glows: yard.glows, mist: { colour: '#3c7078', density: 0.014, height: 1.2, level: 0.3, banks: 0.1 }
  });
}
