import { Matrix4, Vector3 } from 'three/webgpu';
import { abs, float, mix, smoothstep, vec3 } from 'three/tsl';
import type { Float, Vec3 } from '../surface/nodes/types';
import { scatterField } from './field';
import { plantGrass, type Blade } from './grass';
import { raiseHills } from './horizon';
import { cloud, drift, ground, mixLayers, paint, piece, raise, tinted, worldNormal, worldPosition, wrapped, type Layer } from './layers';
import { Random, facets, fractal, noise, smoothstep as step } from './noise';
import { Seats } from './seats';
import { Sculpture, addBoulder, addStone, terrain, type Point } from './shapes';
import type { SceneStage } from './stage';

function lie(x: number, z: number): number {
  return fractal(x * 0.18, 0, z * 0.18, 12, 3) * 0.7 + Math.max(-z - 3, 0) * 0.015 + x * 0.03;
}

const PLANES: ReadonlyArray<readonly [Vector3, number]> = ([
  [[-0.2, 0.95, 0.35], 0.74], [[0.55, 0.8, -0.1], 0.8], [[-0.85, 0.45, 0.1], 0.86], [[0.12, 0.28, 0.95], 0.66], [[-0.5, 0.55, 0.65], 0.72],
  [[0.75, 0.35, 0.6], 0.78], [[-0.1, 0.75, -0.7], 0.8], [[0.3, 0.72, 0.62], 0.715]
] as const).map(([[x, y, z], distance]) => [new Vector3(x, y, z).normalize(), distance]);

/** How far out the rock lies: broken planes, each split and scarred again. */
function rockface([x, y, z]: Point): number {
  let reach = 0.92;
  for (const [plane, distance] of PLANES) {
    const facing = plane.x * x + plane.y * y + plane.z * z + fractal(x * 1.4, y * 1.4, z * 1.4, 95, 2) * 0.05;
    if (facing > 0) reach = Math.min(reach, distance / facing);
  }
  const scar = facets(x * 2.6 + 3, y * 1.9, z * 2.6, 61, 0.05) * 0.075 + facets(x * 6.5, y * 5, z * 6.5, 62, 0.06) * 0.026;
  const joint = Math.abs(noise(x * 1.25 + fractal(x * 4, y * 4, z * 4, 63, 3) * 0.16, y * 1.7 + 4, z * 1.25, 64));
  const open = step(-0.1, 0.35, noise(x * 1.3, y * 1.3 + 9, z * 1.3, 65));
  return reach + scar + fractal(x * 7, y * 7, z * 7, 97, 4, 0.5) * 0.012 - step(0.035, 0, joint) * open * 0.055;
}

/** Crusts of lichen: positive within a colony, running out raggedly across its rim. */
function colonies(perMetre: number, offset: number, reach: Float): Float {
  const at = worldPosition.mul(perMetre).add(offset);
  const ragged = vec3(drift(perMetre * 2.3, offset), drift(perMetre * 2.3, offset + 5), drift(perMetre * 2.3, offset + 9)).mul(0.3);
  // Close to, a rim is a crowd of separate granules.
  const granules = drift(perMetre * 8, offset + 2).mul(0.13).add(drift(95, offset + 4).mul(0.12)).add(drift(210, offset + 6).mul(0.07));
  return reach.sub(scatterField(at.add(ragged) as unknown as Vec3)).add(granules).toVar() as unknown as Float;
}

function crusted(below: Layer, crust: Layer, inside: Float, perMetre: number, colour: Vec3): Layer {
  const share = smoothstep(float(-0.015), float(0.07), inside).toVar() as unknown as Float;
  // Old crust thins to bare stone towards the middle; the growing rim is pale and stands up.
  const rim = smoothstep(float(0), float(0.06), inside).mul(smoothstep(float(0.26), float(0.09), inside));
  const grains = drift(230, 3).mul(0.5).add(drift(95, 8).mul(0.7)).toVar();
  const old = smoothstep(float(0.16), float(0.42), inside.add(drift(28, 12).mul(0.16))).mul(0.7);
  const worn = crust.colour.r.add(crust.colour.g).mul(0.5).div(0.42).clamp(0.4, 1.4);
  const skin: Layer = {
    ...crust,
    colour: colour.mul(worn.mul(0.55).add(0.42)).mul(rim.mul(0.3).add(0.82)).mul(grains.mul(0.4).add(1)) as unknown as Vec3,
    bend: mix(below.bend, crust.bend, 0.55) as unknown as Vec3
  };
  const thick = share.mul(0.3).add(rim.mul(0.6)).add(grains.mul(0.35).mul(share)).mul(0.0062 / Math.sqrt(perMetre));
  return raise(mixLayers(below, skin, share.mul(old.oneMinus()).mul(0.9) as unknown as Float), thick as unknown as Float, 0.9);
}

/** A great cracked boulder with lichen creeping over its shoulder, bedded in long meadow grass. */
export async function boulder(stage: SceneStage): Promise<void> {
  const [rock, crust, turf] = [await stage.bake('norse-boulder', 2048), await stage.bake('norse-lichen', 1024), await stage.bake('norse-turf', 1024)];
  stage.view({ position: [0, 1.45, 0], yaw: 0, pitch: -4, fov: 62 });

  const mass = new Sculpture();
  const lean = new Matrix4().makeRotationZ(0.38).multiply(new Matrix4().makeScale(3.05, 0.98, 1.4)).setPosition(2.02, -0.16, -1.75);
  addBoulder(mass, lean, 480, rockface, 7);
  const back = lean.clone().invert();
  const probe = new Vector3();
  /** Depth inside the great rock: above 1 is clear of it. */
  const clear = (x: number, y: number, z: number): number => {
    probe.set(x, y, z).applyMatrix4(back);
    const length = Math.max(probe.length(), 1e-6);
    return length > 1.6 ? length : length / rockface([probe.x / length, probe.y / length, probe.z / length]);
  };

  let face = wrapped(rock, 1.25);
  const broad = cloud(0.75, 3).toVar() as unknown as Float;
  face = tinted(face, broad.mul(0.42).add(0.92));
  face = tinted(face, mix(vec3(1.02, 0.98, 0.93), vec3(0.8, 0.94, 1.1), smoothstep(float(-0.35), float(0.4), cloud(0.9, 8))) as unknown as Vec3);
  // Mineral bands and damp hollows, soft and broad; no streaks.
  const band = drift(1, 21, worldPosition.mul(vec3(0.6, 5.2, 0.9)).add(cloud(0.8, 25).mul(0.9)) as unknown as Vec3);
  face = tinted(face, smoothstep(float(-0.3), float(0.5), band).mul(0.2).add(0.88) as unknown as Float);
  // Broken stone is hard: a coarse hackle on some planes, grit everywhere.
  const grit = drift(70, 131).mul(0.6).add(drift(170, 133).mul(0.5));
  const hackle = abs(drift(1, 135, worldPosition.mul(vec3(9, 15, 9)) as unknown as Vec3)).add(abs(drift(23, 137)).mul(0.5));
  const broken = smoothstep(float(-0.05), float(0.35), cloud(1.7, 139)).toVar();
  face = tinted(face, grit.mul(0.3).add(1).mul(hackle.mul(0.5).mul(broken).add(0.9)) as unknown as Float);
  face = raise(face, grit.mul(0.0022).add(hackle.mul(broken).mul(0.011)) as unknown as Float);
  // Hairline cracks that open and pinch out.
  const bedded = vec3(worldPosition.x.mul(0.75).sub(worldPosition.y.mul(0.5)), worldPosition.y.mul(3.1).sub(worldPosition.x.mul(1.25)), worldPosition.z.mul(1.5)) as unknown as Vec3;
  const wander = drift(1, 41, bedded).add(drift(6, 43).mul(0.09)).add(drift(19, 45).mul(0.045));
  const hair = smoothstep(float(0.02), float(0.003), abs(wander)).mul(smoothstep(float(0.02), float(0.3), cloud(1.3, 47))).toVar() as unknown as Float;
  face = raise(tinted(face, hair.mul(-0.72).add(1) as unknown as Float), hair.mul(-0.007) as unknown as Float);

  // Lichen gathers on the lit shoulder and thins to scattered outliers.
  const shoulder = smoothstep(float(0.3), float(0.92), worldNormal.y.add(cloud(1.3, 14).mul(0.25))).toVar();
  const gather = shoulder.mul(0.5).add(cloud(1.15, 17).mul(0.75)).toVar();
  const hue = cloud(2.3, 71).toVar();
  const ochre = mix(vec3(0.33, 0.185, 0.045), vec3(0.5, 0.36, 0.1), smoothstep(float(-0.3), float(0.35), hue.add(drift(14, 73).mul(0.4)))) as unknown as Vec3;
  const green = mix(vec3(0.23, 0.24, 0.1), vec3(0.42, 0.39, 0.15), smoothstep(float(-0.3), float(0.3), cloud(3.1, 77))) as unknown as Vec3;
  const grey = mix(vec3(0.25, 0.27, 0.22), vec3(0.42, 0.43, 0.36), smoothstep(float(-0.3), float(0.3), cloud(4.1, 83))) as unknown as Vec3;
  const skin = wrapped(crust, 1.2, 1.6);
  const reach = (base: number, gain: number): Float => gather.mul(gain).add(base).clamp(-0.4, 0.34) as unknown as Float;
  face = crusted(face, skin, colonies(9, 11, reach(-0.16, 0.6)), 9, grey);
  face = crusted(face, skin, colonies(6.1, 23, reach(-0.2, 0.85)), 6.1, ochre);
  face = crusted(face, skin, colonies(11, 37, reach(-0.24, 0.75)), 11, green);
  face = crusted(face, skin, colonies(23, 53, reach(-0.14, 0.5)), 23, ochre);
  // Soil and shade gather along the foot of the rock.
  const foot = smoothstep(float(0.42), float(0.02), worldPosition.y.sub(worldPosition.x.mul(0.03)).add(cloud(2.6, 91).mul(0.14)));
  face = tinted(face, mix(vec3(1), vec3(0.42, 0.36, 0.25), foot) as unknown as Vec3);
  stage.add(mass.geometry(), face);

  const random = new Random(3);
  const stones = new Sculpture();
  const seats = new Seats(2.1, 2);
  const strew = (x: number, z: number, radius: number, detail: number, seed: number, flatness = 0.65): void => {
    addStone(stones, [x, lie(x, z) + radius * 0.16, z], radius, detail, seed, flatness);
    seats.add(x, z, radius);
  };
  strew(1.75, -3.6, 0.34, 120, 51, 0.7);
  for (let index = 0; index < 30; index += 1) strew(random.between(-14, 10), random.between(-34, -7), random.between(0.15, 0.6), 30, index + 60);
  for (let index = 0; index < 60; index += 1) {
    const [x, z] = [random.between(-0.6, 3), random.between(-3.4, -0.6)];
    const gap = clear(x, lie(x, z), z);
    if (gap > 0.97 && gap < 1.25) strew(x, z, random.between(0.02, 0.07), 14, index + 160);
  }
  let mossy = tinted(wrapped(rock, 1.3), piece.x.mul(0.35).add(0.62));
  mossy = crusted(mossy, skin, colonies(9, 61, smoothstep(float(0.35), float(0.95), worldNormal.y).mul(0.4).sub(0.25) as unknown as Float), 9, mix(ochre, grey, smoothstep(float(-0.2), float(0.2), hue)) as unknown as Vec3);
  stage.add(stones.geometry(), mossy);

  const sod = ground(turf, 1.3);
  const bald = mix(vec3(0.1, 0.07, 0.045), vec3(0.2, 0.145, 0.09), smoothstep(float(-0.4), float(0.4), cloud(9, 5)));
  const near = paint.x;
  sod.colour = mix(sod.colour, bald, smoothstep(float(0.35), float(0.8), near.add(cloud(6, 3).mul(0.2)))).mul(near.mul(-0.55).add(1)) as unknown as Vec3;
  stage.add(terrain({ x: [-70, 70], z: [-90, 1] }, 900, 620, lie, 3, (x, z) => {
    const great = z > -4 && x > -2 && x < 6 ? step(1.42, 0.98, clear(x, lie(x, z), z)) : 0;
    return [Math.max(great, seats.near(x, z)), 0, 0, 0];
  }), sod);

  const blades: Blade[] = [];
  const plant = (count: number, from: number, to: number, width: number, tall: number): void => {
    for (let index = 0; index < count; index += 1) {
      const z = -from - (to - from) * random.next() ** 1.3;
      const x = random.around(1) * (-z * 1.25 + 1);
      const thick = fractal(x * 0.8, 0, z * 0.8, 44, 3);
      if (random.next() > 0.78 + thick * 1.1) continue;
      // Tussocks share a height and a heading, so the field has shape and not just noise.
      const tussock = fractal(x * 1.6, 4, z * 1.6, 46, 2);
      const patch = fractal(x * 0.33, 7, z * 0.33, 48, 3);
      const heading = 0.5 + tussock * 3 + random.around(1);
      let height = tall * random.between(0.62, 1.12) * (1 + tussock * 0.9 + patch * 0.5);
      const lean = random.between(0.12, 0.62);
      const y = lie(x, z);
      if (z > -4.2 && x > -1.5) {
        // Nothing grows through the rock, and what grows beside it is short.
        const [tipX, tipZ] = [x + Math.cos(heading) * lean * height, z + Math.sin(heading) * lean * height];
        const gap = Math.min(clear(x, y, z), clear(tipX, y + height * 0.85, tipZ), clear((x + tipX) / 2, y + height * 0.5, (z + tipZ) / 2));
        if (gap < 1.03) continue;
        height *= 0.45 + 0.55 * step(1.02, 1.3, gap);
      }
      if (seats.near(x, z) > 0.72) continue;
      blades.push({
        root: [x, y - 0.02, z], height, heading, lean, width: width * random.between(0.7, 1.3), tone: Math.min(Math.max(random.next() * 0.72 + 0.14 + patch * 0.9, 0), 1)
      });
    }
  };
  plant(125000, 1.2, 9, 0.0062, 0.29);
  plant(110000, 8, 34, 0.013, 0.31);
  plant(80000, 30, 80, 0.034, 0.42);
  plantGrass(stage, blades, { root: [0.07, 0.17, 0.05], middle: [0.27, 0.46, 0.085], tip: [0.5, 0.64, 0.17], dry: [0.62, 0.5, 0.2], dryness: 0.17, glow: 0.42 });

  stage.sky('#2f72c4', '#d9dcc4', '#5a6a38', 0.95, { colour: '#ffeabc', direction: [-0.7, 0.5, -0.7], strength: 0.55, tightness: 7 }, { colour: '#fffaf0', shade: '#aebccb', amount: 0.92 });
  raiseHills(stage, { near: 70, far: 125, foot: -3.5, rise: 17, hills: 0.13, from: 60, to: -60, low: '#47602a', high: '#8a9444', trees: 620, treeMetres: 9, leaf: '#1b2a19', seed: 5 });
  raiseHills(stage, { near: 150, far: 235, foot: 4, rise: 38, hills: 0.17, from: 62, to: -62, low: '#3f5a34', high: '#6d8050', trees: 900, treeMetres: 12, leaf: '#1a2622', seed: 9 });
  stage.sun('#ffe9bd', 5.6, [-0.7, 0.75, 0.42], [0.5, 0.3, -5], 11, 1.5);
  stage.haze('#c3ccc8', 0.0085, 0.012, 8, 0.6);
  stage.compose({ exposure: 0.8, shadows: [0.95, 1, 1.03], highlights: [1.03, 1, 0.95], lift: [0.008, 0.014, 0.016], contrast: 1.1, saturation: 1, occlusion: 0.8, occlusionMetres: 0.22 });
}
