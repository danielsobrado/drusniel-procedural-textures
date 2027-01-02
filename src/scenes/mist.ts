import { Matrix4, Vector3, type BufferGeometry } from 'three/webgpu';
import { cos, dot, float, max, mix, normalize, sin, smoothstep, uv, vec3 } from 'three/tsl';
import type { Float, Vec3 } from '../surface/nodes/types';
import type { Glow } from './atmosphere';
import { addRib } from './bones';
import { addCrag, addSheaf, slabForm } from './crags';
import { blow } from './dust';
import { scatterField } from './field';
import { COLD_FIRE, flame } from './flame';
import { addTurned, curve } from '../shapes/tubes';
import { plantGrass, strewn, type Blade } from './grass';
import { calmed, carved, cloud, drift, ground, local, mixLayers, paint, piece, tinted, worldNormal, worldPosition, wrapped, type Layer } from './layers';
import { Random, fractal, noise, smoothstep as step } from '../shapes/noise';
import { Sculpture, addBlock, addBoulder, addStone, groundAndPatch, terrain, type BlockStyle } from '../shapes/sculpture';
import type { SceneStage, Triple } from './stage';
import { plantUndergrowth, type Plant } from './undergrowth';
import { wisp } from './vapour';
import { addLimbs, addRoot, addTrunk, footholds, hangFronds, type Hung, type Trunk } from './wildwood';

const SUN = [-0.5, 0.17, -0.85] as const;
const CLOUDS = -5.4;
/** The ruined gate at the far end of the ledge. */
const GATE = [2.1, -17.4] as const;
const GATE_YAW = -0.14;

const pathAt = (z: number): number => -0.35 + 2.4 * step(-2.5, -15.5, z) + 0.45 * Math.sin(z * 0.38) * step(-16, -11, z) - 0.9 * step(1, 10, z);

/** How far inside the brink a place lies, in metres. */
function inland(x: number, z: number): number {
  const [dx, dz] = [x - 0.8, z + 5.6];
  const angle = Math.atan2(dx, -dz);
  const reach = 11.4 + 2.6 * Math.cos(angle) ** 2 + 3.4 * fractal(Math.cos(angle) * 1.4, Math.sin(angle) * 1.4, 3, 121, 3);
  return reach - Math.hypot(dx, dz) + fractal(x * 0.6, 3, z * 0.6, 123, 3) * 0.8;
}

function lie(x: number, z: number): number {
  const deep = inland(x, z);
  const top = fractal(x * 0.16, 1, z * 0.16, 125, 3) * 0.75 + fractal(x * 0.7, 2, z * 0.7, 127, 3) * 0.14 + 1.5 * step(3, 12, z) * step(2, 9, Math.abs(x + 1));
  const way = step(1.7, 0.7, Math.abs(x - pathAt(z))) * step(-19.5, -17, z);
  // The whole isle leans down towards its far brink, so that the clouds stand open beyond it.
  const fall = 3 * step(-5, -19, z) + 0.9 * step(-1, -7, z);
  return top * (1 - way * 0.75) - fall - Math.max(-deep + 0.4, 0) * 2.1 - 0.5 * step(1.5, -0.2, deep);
}

/** Isles of black slate in a sea of cloud: an old paved way runs under the ribs of something vast to a gate that opens on nothing. */
export async function mist(stage: SceneStage): Promise<void> {
  const [slab, moss, carvedStone, bone, chitin, turf, bark] = [
    await stage.bake('mist-slab', 2048), await stage.bake('mist-moss', 2048), await stage.bake('mist-carved', 2048), await stage.bake('mist-bone', 2048), await stage.bake('mist-chitin', 1024), await stage.bake('mist-turf', 1024), await stage.bake('pinewood-bark', 1024)
  ];
  stage.view({ position: [-0.5, lie(-0.5, 0.6) + 1.65, 0.6], yaw: -5, pitch: 3.6, fov: 60, orbit: { ahead: 4.6, far: 1.2, sink: 1 } });
  const random = new Random(131);
  const glows: Glow[] = [];

  // The cloud sea: slow billows piled on long swells.
  const billow = (x: number, z: number, metres: number, seed: number): number => 1 - Math.abs(noise(x / metres, 0.5, z / metres, seed)) * 2;
  const top = (x: number, z: number): number => {
    const [px, pz] = [x + fractal(x * 0.03, 1, z * 0.03, 141, 2) * 14, z + fractal(x * 0.03, 5, z * 0.03, 143, 2) * 14];
    const swell = fractal(x * 0.012, 2, z * 0.012, 145, 3);
    return CLOUDS + swell * 5.5 * step(12, 60, Math.hypot(x, z)) + 1.5 * billow(px, pz, 17, 147) + 0.75 * billow(px, pz, 6.5, 149) + 0.28 * billow(px, pz, 2.6, 151) - 0.9;
  };
  const vapour = (material: Parameters<Extract<Parameters<SceneStage['add']>[1], (material: never) => void>>[0]): void => {
    const crest = smoothstep(float(CLOUDS - 1.6), float(CLOUDS + 2.4), worldPosition.y.add(cloud(0.25, 3).mul(0.7)));
    // Billows turned to the low sun are gilded; the hollows between them lie in blue shade.
    const lit = smoothstep(float(-0.15), float(0.55), worldNormal.x.mul(-0.5).add(worldNormal.z.mul(-0.75)));
    material.colorNode = mix(vec3(0.17, 0.27, 0.34), vec3(0.74, 0.78, 0.78), crest);
    material.emissiveNode = mix(vec3(0.015, 0.04, 0.055), vec3(0.1, 0.1, 0.1), crest).add(vec3(0.3, 0.17, 0.07).mul(lit).mul(crest));
    material.roughness = 1;
  };
  stage.add(terrain({ x: [-280, 280], z: [-280, 3] }, 420, 380, top, 2.1, undefined, 1.9), vapour, false);
  stage.add(terrain({ x: [-280, 280], z: [280, 3] }, 360, 300, top, 2.1, undefined, 1.9), vapour, false);

  // Slab spires, in crowds with gaps between; the nearest grow from the ledge itself.
  const [spires, distant] = [new Sculpture(), new Sculpture()];
  for (const [x, z, reach, tall, count, seed] of [[-6.6, -9.4, 1.9, 8.6, 11, 1], [-9.2, -13.4, 2.2, 12.5, 9, 2], [-4.7, -6.6, 0.7, 1.9, 7, 3], [10.8, -7.4, 1.8, 6.2, 10, 4], [12.8, -12, 2.1, 9.8, 8, 5], [-10.6, -1.4, 1.9, 6.8, 9, 6], [-5.6, 8.6, 1.6, 5.2, 9, 7], [7.6, 6.8, 1.8, 7.4, 9, 8], [5.9, -4.4, 0.45, 0.8, 5, 9]] as const) {
    addSheaf(spires, [x, lie(x, z) - 0.2, z], reach, tall, count, [0.07 * Math.sign(-x), 0.05], 0.09, 160 + seed, 0.1);
  }
  for (let index = 0; index < 70; index += 1) {
    // Under the brink the rock goes on down into the cloud.
    const angle = index / 70 * Math.PI * 2 + random.around(0.04);
    let away = 8;
    while (inland(0.8 + Math.sin(angle) * away, -5.6 - Math.cos(angle) * away) > 0.2) away += 0.2;
    const [x, z] = [0.8 + Math.sin(angle) * away, -5.6 - Math.cos(angle) * away];
    const tall = random.between(4.2, 5.6);
    addCrag(spires, new Matrix4().makeRotationY(-angle).multiply(new Matrix4().makeRotationX(random.around(0.12))).setPosition(x, lie(x, z) - tall + random.between(-0.3, 0.45), z), {
      size: [random.between(1.2, 2.6), tall, random.between(1, 1.9)], sides: 6, taper: 0.12, cut: [random.around(0.3), random.around(0.3)], rough: 0.16, roughMetres: 0.7, spacing: 0.13
    }, 200 + index);
  }
  type Form = (direction: Triple) => number;
  /** How a summit has broken: 0 a whole peak, 1 one flank sheared off steeply from the tip, 2 a tall horn and a short one, 3 a fang, broken aslant, above a high shoulder, 4 a stump. */
  const summits = (form: Form, kind: number, own: Random): Form => {
    const [turn, notch] = [(own.next() < 0.5 ? 0 : Math.PI) + own.around(0.5), own.between(0.04, 0.14)];
    const [tx, tz] = [Math.cos(turn), Math.sin(turn)];
    const cuts: ReadonlyArray<readonly [number, number]> = kind === 1 ? [[own.between(1.7, 2.6), own.between(0.62, 0.78)]] : kind === 2 ? [[0.7, 0.86]] : kind === 3 ? [[-own.between(0.7, 1.1), own.between(0.6, 0.7)]] : kind === 4 ? [[0.3, own.between(0.4, 0.5)]] : [];
    const [ledge, wall] = [own.between(0.36, 0.56), own.between(-0.02, 0.1)];
    return ([x, y, z]) => {
      let reach = form([x, y, z]);
      const side = x * tx + z * tz;
      const ragged = 0.05 * fractal(x * 4, 2, z * 4, 907, 3);
      for (const [slope, high] of cuts) {
        const facing = (y + side * slope) / Math.hypot(1, slope);
        if (facing > 0.02) reach = Math.min(reach, (high / Math.hypot(1, slope) * 1.25 + ragged) / facing);
      }
      if (kind === 2) reach *= 1 - 0.34 * Math.exp(-(((side - notch) / 0.12) ** 2)) * step(0.55, 0.9, y);
      if (kind === 3 && side > 0.02) {
        // Past the wall nothing is left above the ledge, which falls away a little.
        // The wall is roughened where it stands, not along the ray, or it would be fluted from top to bottom.
        const near = Math.min((wall + 0.05) / side, 1.4);
        const rough = 0.07 * fractal(x * near * 5, y * near * 5, z * near * 5, 909, 3);
        const [across, up] = [(wall + 0.05 + rough) / side, (ledge + rough) / Math.max(y + side * 0.35, 0.02)];
        reach = Math.min(reach, Math.max(across, up));
      }
      return reach;
    };
  };
  // Far isles: broken fins of rock, each crowd leaning one way, with moss and trees on their shoulders.
  const crowns: Array<readonly [number, number, number, number]> = [];
  for (const [x, z, reach, tall, count, seed] of [
    [-17, -36, 6, 21, 4, 1], [-30, -52, 7, 34, 4, 2], [-9, -66, 5, 17, 3, 3], [13, -40, 5, 13, 4, 4], [31, -43, 7, 32, 4, 5], [22, -78, 7.5, 43, 4, 6], [2, -98, 7, 20, 3, 7], [-50, -92, 11, 52, 4, 8], [54, -96, 12, 44, 4, 9], [-14, -150, 12, 38, 4, 10], [40, -160, 14, 58, 4, 11],
    [-37, -8, 8, 25, 4, 12], [-54, 24, 10, 38, 4, 13], [-25, 36, 7, 18, 4, 14], [7, 42, 8, 27, 4, 15], [35, 27, 7, 20, 4, 16], [43, -7, 8, 30, 4, 17], [22, 80, 12, 44, 4, 18], [-48, 78, 12, 40, 4, 19]
  ] as const) {
    const lean = random.around(0.16);
    for (let part = 0; part < count; part += 1) {
      const share = part / (count - 1);
      const size: Triple = [reach * random.between(0.42, 0.75) * (1 - share * 0.35), tall * (1 - share * 0.72) * random.between(0.8, 1.15) * 0.62, reach * random.between(0.2, 0.42)];
      const [px, pz] = [x + (part === 0 ? 0 : Math.cos(part * 2.2 + seed) * reach * random.between(0.5, 0.95)), z + (part === 0 ? 0 : Math.sin(part * 2.2 + seed) * reach * random.between(0.4, 0.8))];
      const matrix = new Matrix4().makeRotationZ(lean * random.between(0.5, 1.5)).multiply(new Matrix4().makeRotationX(random.around(0.1))).multiply(new Matrix4().makeRotationY(random.around(0.9))).multiply(new Matrix4().makeScale(...size)).setPosition(px, CLOUDS - 3 + size[1] * 0.62, pz);
      const detail = Math.hypot(x, z) < 60 ? 110 : 60;
      const kind = part === 0 ? [3, 1, 0, 1, 3, 0, 2, 0, 1, 4, 1, 3, 0, 2, 1, 0, 3, 1, 0][seed - 1]! : [0, 1, 0, 3, 1][(seed * 2 + part) % 5]!;
      const form = summits(slabForm(300 + seed * 7 + part, size, 6, true), kind, new Random(910 + seed * 11 + part));
      const first = distant.vertexCount;
      addBoulder(distant, matrix, detail, form, 300 + seed * 7 + part);
      // Nothing out here throws a shadow, so a lone ledge turned to the sun would shine through the rock.
      for (let side = 0; side < 6; side += 1) distant.settle(first + side * (detail + 1) ** 2, detail + 1);
      const summit = new Vector3(0, form([0, 1, 0]), 0).applyMatrix4(matrix);
      if (part > 0 && Math.hypot(x, z) < 70) crowns.push([summit.x, summit.y, summit.z, reach * 0.5]);
    }
  }
  // Joints of the slate are pale in the bake; on so tall a face they would read as courses of brick, so they are only half shown.
  const slate = (layer: Layer, joint: number): Layer => ({ ...layer, colour: mix(vec3(0.045, 0.055, 0.062), layer.colour, joint) as unknown as Vec3, bend: layer.bend.mul(0.75) as unknown as Vec3 });
  const wetSlab = tinted(slate(wrapped(slab, 1.1, 0.5), 0.35), piece.x.mul(0.5).add(1.1) as unknown as Float);
  const growth = tinted(wrapped(moss, 1.2), mix(vec3(0.95, 1.15, 1.2), vec3(1.75, 1.75, 1.05), smoothstep(float(-0.3), float(0.4), cloud(0.5, 71))) as unknown as Vec3);
  const clothed = smoothstep(float(-0.02), float(0.3), worldNormal.y.mul(0.85).add(cloud(0.42, 11).mul(0.75)).add(drift(3.4, 3).mul(0.16)).add(smoothstep(float(3), float(-1), worldPosition.y).mul(0.12)));
  stage.add(spires.geometry(), await stage.coat(mixLayers(wetSlab, growth, clothed as unknown as Float), [{ layer: 'streaks', amount: 0.35 }, { layer: 'wet', amount: 0.35 }]));
  stage.add(distant.geometry(), mixLayers(tinted(slate(wrapped(slab, 1, 0.24), 0.4), 1.25), tinted(wrapped(moss, 0.6, 0.4), vec3(0.8, 1, 0.95) as unknown as Vec3), smoothstep(float(0.1), float(0.5), worldNormal.y.add(cloud(0.12, 11).mul(0.7)).add(drift(1.3, 3).mul(0.15))) as unknown as Float), false);

  // Ribs. The first still stands whole over the way; time has had the others.
  const [bones, shell] = [new Sculpture(), new Sculpture()];
  const rib = (points: ReadonlyArray<readonly [number, number, number]>, breadth: number, end: number, turn: readonly [number, number], headed: boolean, snapped: boolean, seed: number): void => {
    const path = curve(points.map(([x, y, z]): readonly [number, number, number] => [x, y, z]), 22);
    addRib(bones, { path, breadth, end, flat: 0.4, turn, headed, snapped, around: 72 }, seed);
  };
  const on = (x: number, z: number, up: number): Triple => [x, lie(x, z) + up, z];
  rib([on(-3.7, -9.6, -0.35), [-4.4, 2.1, -9.8], [-4.1, 4.7, -10.1], [-2.5, 6.9, -10.6], [0.4, 7.7, -11.2], [3.6, 6.4, -11.8], [6, 3.7, -12.3], [7.2, 0.9, -12.6], on(7.5, -12.7, -0.7)], 0.66, 0.42, [0.75, 0.5], true, false, 401);
  rib([on(-4.9, -13.4, -0.3), [-5.3, 0.6, -13.6], [-4.6, 3.1, -14], [-2.8, 4.9, -14.4], [-1.4, 5.5, -14.7]], 0.52, 0.72, [0.9, 0.3], true, true, 402);
  rib([on(8, -15.6, -0.5), [8.7, -0.6, -15.8], [8.6, 1.4, -16], [8, 2.6, -16.1]], 0.46, 0.8, [0.5, 0.3], true, true, 403);
  // One lies where it fell, its head pushed up the bank and moss grown over its middle.
  rib([on(7.9, -10.2, -0.2), on(7.2, -9, 0.2), on(6.1, -7.6, 0.4), on(4.7, -6.5, 0.3), on(3.4, -5.7, 0.02)], 0.4, 0.75, [1.2, 0.3], true, true, 405);
  // Behind the viewer two more stand up from the turf.
  rib([on(3.6, 7.4, -0.3), [4.6, 2.6, 7.7], [4.3, 4.7, 8.1], [2.9, 6.1, 8.5]], 0.5, 0.7, [0.8, 0.3], true, true, 406);
  rib([on(-1.2, 9.8, -0.4), [-2, 2.6, 10], [-1.9, 3.7, 10.2]], 0.44, 0.85, [0.7, 0.2], true, true, 407);
  const dryBone = carved(bone, 1.1, 0.8, false, false);
  // The bake is spattered with lichen; at this size only its tone and grain are wanted.
  const worn = mix(mix(vec3(0.25, 0.2, 0.135), vec3(0.72, 0.62, 0.45), smoothstep(float(-0.5), float(0.5), cloud(0.45, 5).add(drift(1, 9, vec3(uv().x.mul(0.35), uv().y.mul(9), piece.x) as unknown as Vec3).mul(0.4)))), dryBone.colour, 0.16);
  // Along and round the bone, without a seam: grain, and cracks that open along it and branch across.
  const [round, flank] = [cos(local.y), sin(local.y)];
  const lengthwise = (along: number, about: number, offset: number): Float => drift(1, offset, vec3(local.x.mul(along).add(piece.x.mul(40)), round.mul(about), flank.mul(about * 0.5)) as unknown as Vec3);
  const grain = lengthwise(0.5, 8, 3).add(lengthwise(1.1, 19, 5).mul(0.7)).toVar() as unknown as Float;
  const wander = drift(2.4, 41).mul(0.1);
  const split = lengthwise(0.3, 3, 7).add(wander).abs().toVar() as unknown as Float;
  const near = smoothstep(float(0.42), float(0.04), split).toVar() as unknown as Float;
  const branches = smoothstep(float(0.055), float(0.012), lengthwise(3.4, 0.9, 9).add(wander.mul(0.6)).abs()).mul(near.pow(2)).mul(0.75);
  const crazed = smoothstep(float(0.05), float(0.01), cloud(3.1, 47).abs()).mul(smoothstep(float(0), float(0.35), cloud(0.6, 49))).mul(0.35);
  const clefts = max(smoothstep(float(0.05), float(0.012), split), max(branches, crazed)).toVar() as unknown as Float;
  // Broken ends show the honeycomb of the marrow.
  const pores = smoothstep(float(0.34), float(0.16), scatterField(worldPosition.mul(15) as unknown as Vec3));
  const marrow = mix(vec3(0.33, 0.24, 0.14), vec3(0.03, 0.022, 0.015), pores);
  const foot = smoothstep(float(2.3), float(-1.2), worldPosition.y.add(cloud(0.9, 7).mul(1.3)).add(grain.mul(0.4))).toVar() as unknown as Float;
  const pitted = smoothstep(float(0.3), float(0.12), scatterField(worldPosition.mul(27) as unknown as Vec3)).mul(max(smoothstep(float(0.05), float(0.4), cloud(0.7, 53)), foot.mul(0.55))).toVar() as unknown as Float;
  // Rain has carried stain down the grooves; the edges that stand proud are rubbed pale.
  const stain = smoothstep(float(0.1), float(0.75), flank.abs().pow(14).mul(0.6).add(near.mul(0.35)).add(grain.mul(0.3)));
  const rubbed = smoothstep(float(0.72), float(1), round.abs().add(grain.mul(0.08)));
  let skin = worn.mul(grain.mul(0.3).add(1)) as unknown as Vec3;
  skin = mix(skin, skin.mul(vec3(0.5, 0.4, 0.27)), stain.mul(0.6)) as unknown as Vec3;
  skin = mix(skin, vec3(0.78, 0.7, 0.54), rubbed.mul(0.5)) as unknown as Vec3;
  skin = mix(skin, skin.mul(vec3(0.42, 0.4, 0.3)), foot.mul(0.7)) as unknown as Vec3;
  const cracked = mix(skin, vec3(0.035, 0.03, 0.022), max(piece.y.mul(0.95), max(clefts.mul(0.78), pitted.mul(0.45))));
  let hoary: Layer = { ...calmed(dryBone, float(0.7) as unknown as Float), colour: mix(cracked, marrow, piece.w) as unknown as Vec3 };
  const grown = smoothstep(float(0.3), float(0.62), worldNormal.y.mul(0.55).add(cloud(0.8, 21).mul(0.6)).add(drift(6, 23).mul(0.08)));
  stage.add(bones.geometry(), mixLayers(hoary, growth, grown as unknown as Float));
  // Cast shells of the things that gnawed them, heaped in the lee.
  for (const [index, [x, z, size]] of ([[3.2, -4.75, 0.3], [3.75, -4.65, 0.2], [2.95, -5.2, 0.16], [-2.3, -5.4, 0.22], [-6.9, -4.4, 0.4]] as const).entries()) {
    addTurned(shell, new Matrix4().makeRotationY(random.between(0, 6)).multiply(new Matrix4().makeRotationZ(random.around(0.5))).setPosition(x, lie(x, z) - size * 0.1, z), Array.from({ length: 12 }, (_, turn) => { const t = turn / 11; return [size * Math.cos(t * Math.PI / 2) ** 0.7 * (1 + (turn % 2) * 0.05), size * 0.75 * Math.sin(t * Math.PI / 2)] as const; }), { around: 44, lumps: size * 0.09, lumpMetres: size * 0.7 }, 420 + index);
  }
  stage.add(shell.geometry(), carved(chitin, 1.3, 1.6, true));

  // The paved way: slabs of inlaid stone, sunk, split and shifted, more of them lost towards the viewer.
  const paving = new Sculpture();
  for (let z = 3.6; z > -18.2;) {
    // Courses are of any depth, and each is cut into two, three or four stones as they came.
    const deep = random.between(0.55, 1.1);
    const middle = pathAt(z - deep / 2);
    const turn = Math.atan2(pathAt(z - deep) - pathAt(z), deep);
    let from = -1.3 + random.around(0.12);
    while (from < 1.15) {
      const wide = Math.min(random.between(0.6, 1.35), 1.42 - from);
      const u = from + wide / 2;
      from += wide + 0.025;
      const isLost = random.next() < 0.1 + 0.34 * step(0.5, 1.2, Math.abs(u)) + 0.12 * step(-6, 2, z) || fractal(u * 0.7, 3, z * 0.4, 499, 2) > 0.36;
      if (isLost) continue;
      const [x, pz] = [middle + u * Math.cos(turn), z - deep / 2 + u * Math.sin(turn)];
      // Each has sunk on its own bed; those at the edge have slid down and out.
      const slope = [Math.atan2(lie(x + 0.4, pz) - lie(x - 0.4, pz), 0.8), Math.atan2(lie(x, pz + 0.4) - lie(x, pz - 0.4), 0.8)] as const;
      const matrix = new Matrix4().makeRotationZ(slope[0] + random.around(0.02)).multiply(new Matrix4().makeRotationX(-slope[1] + random.around(0.025))).multiply(new Matrix4().makeRotationY(-turn + random.around(0.03))).multiply(new Matrix4().makeRotationX(-Math.PI / 2)).setPosition(x, lie(x, pz) + random.between(-0.16, -0.1), pz);
      addBlock(paving, matrix, [wide, deep - 0.02, 0.36], { bevel: 0.03, bevelSteps: 3, spacing: 0.055, lumps: 0.004, lumpMetres: 0.5, chips: 0.11, chipMetres: 0.16 }, Math.round(500 + z * 40 + u * 10));
    }
    z -= deep + 0.02;
  }
  // Feet and weather have taken most of the carving; it is left in patches, and its metal inlay in fewer still.
  const inlaid = (strength: number, left: number): Layer => {
    const cut = carved(carvedStone, strength, 0.8, true);
    const plain = calmed(slate(wrapped(slab, 1.1, 1.5), 0.3), float(0.5) as unknown as Float);
    const keeps = smoothstep(float(0.3 - left), float(0.55 - left), cloud(0.8, 35).add(drift(3, 37).mul(0.15))) as unknown as Float;
    const faint: Layer = { ...cut, colour: mix(vec3(cut.colour.g.mul(0.9)).mul(vec3(0.95, 1, 1.04)), cut.colour, 0.35) as unknown as Vec3 };
    return tinted(mixLayers({ ...plain, metal: float(0) as unknown as Float, glow: vec3(0) as unknown as Vec3 }, faint, keeps), piece.x.mul(0.55).add(0.75) as unknown as Float);
  };
  const joints = smoothstep(float(0.09), float(0), piece.z).mul(0.3);
  const trodden = mixLayers(inlaid(0.9, 0.12), growth, smoothstep(float(0.28), float(0.5), cloud(0.75, 31).add(drift(5, 33).mul(0.12)).add(joints)) as unknown as Float);
  stage.add(paving.geometry(), trodden);

  // The gate: two leaning pylons, and what is left of the lintel.
  const walls = new Sculpture();
  const frame = new Matrix4().makeRotationY(GATE_YAW).setPosition(GATE[0], lie(...GATE) - 0.25, GATE[1]);
  const at = (x: number, y: number, z: number, yaw = 0): Matrix4 => frame.clone().multiply(new Matrix4().makeRotationY(yaw).setPosition(x, y, z));
  const hewn: BlockStyle = { bevel: 0.05, bevelSteps: 3, spacing: 0.075, lumps: 0.02, lumpMetres: 0.5, chips: 0.14, chipMetres: 0.22 };
  /**
   * One stage of a pylon, on a filled core: courses of unequal height, every stone cut by itself. Its walls lean in by `lean` metres
   * a metre at its left, its right, and front and back. The end stones of a course run through to the corner, on one pair of walls
   * and then on the other, so the corners are bonded. `crest` is how high it still stands, across its front.
   */
  const pylon = (x: number, z: number, wide: number, deep: number, tall: number, lean: readonly [number, number, number], seed: number, crest: (u: number) => number): void => {
    const own = new Random(seed);
    const thick = 0.46;
    const heights: number[] = [];
    for (let sum = 0; sum < tall - 0.3;) {
      const high = Math.min(own.between(0.36, 0.76), tall - sum);
      heights.push(high);
      sum += high;
    }
    const stretch = tall / heights.reduce((sum, high) => sum + high, 0);
    /** Which parts of each wall have come down: nothing stands above them. */
    const down: Array<Array<readonly [number, number]>> = [[], [], [], []];
    let low = 0;
    for (const [course, plain] of heights.entries()) {
      const high = plain * stretch;
      const [left, right] = [x - wide / 2 + lean[0] * low, x + wide / 2 - lean[1] * low];
      const [front, back] = [z + deep / 2 - lean[2] * low, z - deep / 2 + lean[2] * low];
      const walls4 = [
        { from: [left, front], yaw: 0, length: right - left, tilt: lean[2], ends: [lean[0], lean[1]] },
        { from: [right, front], yaw: Math.PI / 2, length: front - back, tilt: lean[1], ends: [lean[2], lean[2]] },
        { from: [right, back], yaw: Math.PI, length: right - left, tilt: lean[2], ends: [lean[1], lean[0]] },
        { from: [left, back], yaw: -Math.PI / 2, length: front - back, tilt: lean[0], ends: [lean[2], lean[2]] }
      ] as const;
      for (const [side, wall] of walls4.entries()) {
        const isThrough = (course + side) % 2 === 0;
        const [start, stop] = isThrough ? [0, wall.length] : [thick, wall.length - thick];
        const count = Math.max(isThrough ? 2 : 1, Math.round((stop - start) / own.between(0.72, 1.02)));
        const shares = Array.from({ length: count }, (_, index) => own.between(0.6, 1.35) * (isThrough && (index === 0 || index === count - 1) ? 1.2 : 1));
        const whole = shares.reduce((sum, share) => sum + share, 0);
        const [cos, sin] = [Math.cos(wall.yaw), Math.sin(wall.yaw)];
        let along = start;
        for (const [index, share] of shares.entries()) {
          const run = share / whole * (stop - start);
          const middle = along + run / 2;
          along += run;
          const isCorner = isThrough && (index === 0 || index === count - 1);
          const [jitter, gone, slip, proud, turn, roll] = [own.around(0.32), own.next(), own.next(), own.around(0.035), own.around(0.012), own.around(0.008)];
          const inset = lean[2] * high / 2;
          const [px, pz] = [wall.from[0] + cos * middle, wall.from[1] - sin * middle];
          const u = Math.min(Math.max(px - x + wide / 2, 0), wide);
          const isDown = low + high * 0.6 > crest(u) + (course < 3 ? 0 : jitter) || down[side]!.some(([a, b]) => middle > a && middle < b);
          if (isDown) {
            down[side]!.push([middle - run * 0.55, middle + run * 0.55]);
            continue;
          }
          // Here and there one has dropped out of the face, or works its way out of it.
          if (!isCorner && course > 1 && gone < 0.07) continue;
          const isSlipped = !isCorner && course > 0 && slip < 0.09;
          const out = proud + (isCorner ? 0.045 : 0) + (isSlipped ? 0.13 : 0) - thick / 2 - (side % 2 === 0 ? inset : wall.tilt * high / 2);
          const matrix = at(px + sin * out, low + high / 2 - 1.2 - (isSlipped ? 0.025 : 0), pz + cos * out, wall.yaw + turn + (isSlipped ? 0.09 * Math.sign(turn) : 0))
            .multiply(new Matrix4().makeRotationX(-wall.tilt)).multiply(new Matrix4().makeRotationZ(isSlipped ? roll * 5 : roll));
          const [first, last] = [isThrough && index === 0 ? wall.ends[0] * high : 0, isThrough && index === count - 1 ? wall.ends[1] * high : 0];
          // The baked bond is cut so that one of its own stones lies in the middle of this one.
          const column = Math.floor(own.next() * 8);
          addBlock(walls, matrix, [run - 0.02, high - 0.02, thick + (isCorner ? 0.03 : 0)], {
            bevel: isCorner ? 0.085 : 0.055, bevelSteps: 2, spacing: 0.11, lumps: 0.03, lumpMetres: 0.45, chips: isCorner ? 0.12 : 0.09, chipMetres: 0.24,
            uvOffset: [(column + 0.25 + (course % 2 === 0 ? 0 : 0.5)) * 0.92, (course + 0.5) * 0.56], hideBack: low + high < crest(u) - 1.3
          }, seed * 100 + course * 40 + side * 10 + index, { corners: [[0, 0], [0, 0], [-last, 0], [first, 0]] });
        }
      }
      low += high;
    }
  };
  // Left: whole to its capstone, with two stepped buttresses. Right: burst open and slumped outwards.
  pylon(-2.85, 0, 3, 2.7, 7.2, [0.05, 0.04, 0.045], 520, (u) => u > 1.15 ? 9 : 5.5 + 1.2 * step(0.3, 1.15, u) + 0.9 * fractal(u * 0.9, 0, 0, 521, 2));
  pylon(-4.55, 0.1, 1.8, 2.1, 5.1, [0.07, 0, 0.05], 524, (u) => 3.6 + 1.1 * step(0.2, 1.4, u) + 1.4 * fractal(u * 1.1, 4, 0, 525, 2));
  pylon(-5.75, 0.15, 1.5, 1.7, 3.4, [0.09, 0, 0.06], 528, (u) => 1.5 + 0.9 * step(0.2, 1.2, u) + 1.2 * fractal(u * 1.3, 4, 0, 529, 2));
  pylon(2.85, 0, 3, 2.7, 6.7, [0.04, 0.05, 0.045], 532, (u) => 6.1 - 2.3 * step(0.9, 2, u) + 1.5 * fractal(u * 0.9, 3, 0, 533, 2));
  pylon(4.6, 0.1, 1.9, 2.1, 3.9, [0, 0.07, 0.05], 536, (u) => 3 - 1.3 * step(0.5, 1.7, u) + 1.3 * fractal(u * 1.2, 3, 0, 537, 2));
  // Rubble and mortar fill the walls, and stand up ragged where the facing has gone.
  for (const [x, wide, deep, high, seed] of [[-2.85, 1.8, 1.55, 6.9, 1], [-4.45, 1.15, 1.25, 4, 2], [-5.6, 0.95, 0.95, 1.9, 3], [2.6, 1.7, 1.55, 4.7, 4], [4.4, 1.15, 1.25, 2.2, 5]] as const) addCrag(walls, at(x, -1.2, 0), { size: [wide * 1.15, high, deep * 1.15], sides: 8, taper: 0.03, cut: [random.around(0.3), random.around(0.2)], rough: 0.13, roughMetres: 0.45, spacing: 0.09 }, 1500 + seed);
  // Of the capstone one half still lies true, and the other has dropped with the corner that bore it.
  const heavy: BlockStyle = { ...hewn, bevel: 0.09, lumps: 0.045, chips: 0.14, chipMetres: 0.3 };
  addBlock(walls, at(-2.3, 6.26, 0, 0.03), [2.1, 0.56, 2.6], heavy, 539, { corners: [[0.16, 0], [0, 0], [0, 0], [-0.1, -0.03]] });
  addBlock(walls, at(-3.82, 5.86, 0.12, -0.09).multiply(new Matrix4().makeRotationZ(0.24)), [1.15, 0.5, 2.3], heavy, 542, { corners: [[0.1, 0.06], [-0.12, 0], [0.06, 0], [0.2, -0.1]] });
  // The lintel is a single great beam, cracked through near the wall and snapped aslant where the rest fell away.
  addBlock(walls, at(-0.8, 5.36, 0.05).multiply(new Matrix4().makeRotationZ(-0.055)), [3.3, 1.2, 1.75], { ...heavy, spacing: 0.032 }, 540, { corners: [[0, 0], [-0.3, 0.12], [0.05, -0.08], [0, 0]], crack: { from: [0.02, 1.05], to: [0.2, -1.05], width: 0.05, depth: 0.14 } });
  // The rest of the lintel broke its back on the sill, and blocks have gone down the slope towards the viewer.
  addBlock(walls, at(1.1, 0.35, 0.9, 0.5).multiply(new Matrix4().makeRotationZ(0.46)), [2.5, 1.15, 1.65], heavy, 541, { corners: [[0.4, 0], [0, 0], [0, 0], [-0.1, -0.06]] });
  for (let index = 0; index < 34; index += 1) {
    const isRight = index < 23;
    const [u, v] = isRight ? [random.between(1.2, 6), 1.2 + random.next() ** 1.6 * 3.4] : [-random.between(2.2, 6.4), 1.2 + random.next() ** 1.6 * 1.7];
    const spot = new Vector3(u, 0, v).applyMatrix4(frame);
    const size = random.between(0.28, 0.95) * random.between(0.6, 1);
    addBlock(walls, new Matrix4().makeRotationY(random.between(0, 6)).multiply(new Matrix4().makeRotationX(random.around(0.45))).multiply(new Matrix4().makeRotationZ(random.around(0.5))).setPosition(spot.x, lie(spot.x, spot.z) + size * 0.14, spot.z), [size * random.between(1, 1.6), size * 0.72, size], { ...hewn, bevel: Math.min(0.05, size * 0.14) }, 1540 + index);
  }
  const old = mixLayers(inlaid(1.1, 0.2), growth, smoothstep(float(0.2), float(0.55), worldNormal.y.mul(0.7).add(cloud(0.5, 41).mul(0.75)).add(drift(4, 43).mul(0.14))) as unknown as Float);
  // The sky is brightest round the low sun, behind the gate and to its left: that glow rims whatever stands proud there, more the higher it stands.
  const arris = smoothstep(float(0.075), float(0.02), piece.z.add(drift(5, 45).mul(0.025)));
  const weathered = tinted(old, arris.mul(0.8).add(1) as unknown as Float);
  const rake = dot(normalize(worldNormal.add(old.bend.mul(0.7))), vec3(-0.87, 0.36, -0.33)).max(0);
  const reach = smoothstep(float(-2.6), float(2.4), worldPosition.y.add(cloud(0.35, 55).mul(1.4))).mul(old.occlusion);
  const dawn = vec3(0.95, 0.56, 0.29).mul(weathered.colour.add(0.035)).mul(rake).mul(reach).mul(2.6);
  stage.add(walls.geometry(), { ...weathered, glow: (weathered.glow ?? vec3(0)).add(dawn) as unknown as Vec3 });

  // Cold lights still stand in their bowls along the way.
  const bowls = new Sculpture();
  const light = (x: number, y: number, z: number, size: number, power: number, casts: boolean, seed: number): void => {
    addTurned(bowls, new Matrix4().setPosition(x, y, z), [[0, 0], [size * 0.45, 0], [size * 0.5, size * 0.12], [size * 0.2, size * 0.3], [size * 0.22, size * 0.5], [size * 0.9, size * 0.9], [size, size * 1.15], [size * 0.86, size * 1.12], [size * 0.5, size * 0.85], [0, size * 0.8]], { around: 32 }, seed);
    flame(stage, [x, y + size * 0.85, z], size * 2.3, COLD_FIRE, seed);
    stage.lamp('#4fc4ff', power, [x, y + size * 1.9, z], casts);
    glows.push({ at: [x, y + size * 1.9, z], colour: '#4fbcff', strength: 0.028, core: 0.18, reach: 1.7 });
  };
  const upon = (x: number, y: number, z: number): Triple => { const point = new Vector3(x, y, z).applyMatrix4(frame); return [point.x, point.y, point.z]; };
  for (const [x, z, seed] of [[-1.95, -4.9, 3], [2.95, -8.2, 5]] as const) {
    const y = lie(x, z);
    light(x, y + 0.62, z, 0.15, 5, seed === 3, seed);
  }
  for (const [u, v, power, seed] of [[-1.1, 1.75, 12, 7], [0.55, -1.7, 14, 9]] as const) {
    const [x, , z] = upon(u, 0, v);
    light(x, lie(x, z) - 0.02, z, 0.24, power, false, seed);
  }
  const plinths = new Sculpture();
  for (const [x, z, seed] of [[-1.95, -4.9, 3], [2.95, -8.2, 5]] as const) addCrag(plinths, new Matrix4().setPosition(x, lie(x, z) - 0.1, z), { size: [0.52, 0.74, 0.46], sides: 6, taper: 0.1, cut: [0, 0], rough: 0.05, roughMetres: 0.2, spacing: 0.04 }, 560 + seed);
  stage.add(plinths.geometry(), await stage.coat(tinted(carved(slab, 1.3, 1.4), 1.1), [{ layer: 'moss', amount: 0.4 }]));
  stage.add(bowls.geometry(), tinted(wrapped(slab, 0.6, 2.5), 0.8), false);

  // The ledge: slate where the wind keeps it bare, moss everywhere else.
  const bare = ground(slab, 1.5);
  const banked = smoothstep(float(0.62), float(0.3), paint.y.add(cloud(0.7, 3).mul(0.3)).add(drift(4, 7).mul(0.06)));
  let floor = mixLayers(tinted(bare, 1.15), growth, banked as unknown as Float);
  floor = mixLayers(floor, tinted(ground(turf, 1.3), vec3(0.8, 0.98, 0.95) as unknown as Vec3), smoothstep(float(0.05), float(0.4), cloud(0.45, 17)).mul(banked).mul(0.85) as unknown as Float);
  floor = tinted(calmed(floor, float(1) as unknown as Float), max(paint.x.mul(-0.5).add(1), 0) as unknown as Float);
  const masks = (x: number, z: number): readonly [number, number, number, number] => {
    const way = step(1.5, 0.9, Math.abs(x - pathAt(z))) * step(-19, -17, z);
    return [way * 0.5, Math.max(step(1.8, 0.2, inland(x, z)), step(0.12, 0.45, fractal(x * 0.35, 9, z * 0.35, 171, 3))), 0, 0];
  };
  const dress = await stage.coat(floor, [{ layer: 'wet', amount: 0.25 }]);
  for (const part of groundAndPatch({ x: [-24, 24], z: [-28, 2.4] }, [260, 220], 1.2, { x: [-6, 7.5], z: [-13.5, 2.2] }, [560, 640], lie, masks)) stage.add(part, dress);
  stage.add(terrain({ x: [-24, 24], z: [22, 2.2] }, 300, 230, lie, 1.5, masks, 1.3), dress);
  const rubble = new Sculpture();
  for (const [x, z, size] of [[-1.7, -2.5, 0.16], [-2.05, -2.9, 0.3], [2.2, -3, 0.24], [2.6, -3.4, 0.13], [-3.7, -4.6, 0.42], [3.6, -10, 0.45], [4.4, -10.8, 0.3], [-1.6, -11.6, 0.26], [5.6, -14, 0.5], [-0.7, -15.8, 0.3], [3.2, 3.8, 0.4], [-3.4, 5, 0.5]] as const) addStone(rubble, [x, lie(x, z) + size * 0.2, z], size, 44, Math.round(x * 60) + 600, 0.6);
  stage.add(rubble.geometry(), await stage.coat(mixLayers(wrapped(slab, 1.4, 0.9), growth, smoothstep(float(0.4), float(0.8), worldNormal.y.add(cloud(1.7, 51).mul(0.5))) as unknown as Float), [{ layer: 'wet', amount: 0.3 }]));

  // Low trees hold on at the brink, bent by the same wind, their crowns pressed flat.
  const wood = new Sculpture();
  const leaves: Plant[] = [];
  const tree = (x: number, y: number, z: number, tall: number, lean: readonly [number, number], isNear: boolean, seed: number): void => {
    const girth = tall * 0.062;
    const trunk: Trunk = { at: [x, y, z], height: tall, girth, top: 0.45, lean, crook: tall * 0.2, ribs: 4, flare: 0.9, rise: tall * 0.09, sharp: 2, around: isNear ? 40 : 14, rows: isNear ? 60 : 20, barkMetres: bark.tileMetres };
    const stem = addTrunk(wood, trunk, seed);
    if (isNear) for (const [index, [heading, reach]] of stem.ribs.entries()) addRoot(wood, [x + Math.cos(heading) * girth, z + Math.sin(heading) * girth], heading, tall * 0.3 * reach + 0.3, girth * 0.3, lie, seed * 3 + index);
    const perches = addLimbs(wood, trunk, stem, { from: 0.42, to: 0.98, count: isNear ? 9 : 6, metres: tall * 0.62, shrink: 0.45, thick: 0.5, climb: 0.42, crook: 0.3, forks: isNear ? 2 : 1, tip: 0.004, towards: Math.atan2(lean[1], lean[0]) }, seed + 5);
    const own = new Random(seed + 9);
    for (const perch of perches) for (let leaf = 0; leaf < (isNear ? 3 : 4); leaf += 1) if (own.next() < 0.8) leaves.push({ at: [perch.x + own.around(tall * 0.05), perch.y + own.between(-0.02, 0.05) * tall, perch.z + own.around(tall * 0.05)], size: tall * own.between(0.055, 0.1) * (isNear ? 1 : 1.35), turn: own.between(0, 6.28), tilt: [own.around(0.7), own.around(0.7)] });
  };
  for (const [x, z, tall, lx, lz, seed] of [[8.3, -8.6, 3.4, 1.7, -0.3, 821], [-7.9, -4.6, 2.6, -0.7, 0.8, 834], [6.6, 3.4, 3, 1.4, 0.5, 847], [-6.2, 4.6, 3.6, -1.1, 0.9, 853], [1.2, 9.8, 2.8, 0.7, 1, 866]] as const) tree(x, lie(x, z) - 0.1, z, tall, [lx, lz], true, seed);
  for (const [index, [x, y, z, size]] of crowns.entries()) if (index % 2 === 0) tree(x, y - 0.25, z, size * 0.7 + 1.2, [random.around(1.4), random.around(0.8)], false, 880 + index * 7);
  stage.add(wood.geometry(), mixLayers(tinted(carved(bark, 1.3, 1, false, true), vec3(0.5, 0.56, 0.55) as unknown as Vec3), growth, smoothstep(float(0.1), float(0.5), worldNormal.y.mul(0.5).add(cloud(1.6, 61).mul(0.6))) as unknown as Float));
  // Moss hangs in beards wherever an edge drips: from the arch, the broken gate and the lee of the spires.
  const beards: Hung[] = [];
  const on3 = (geometry: BufferGeometry, count: number, long: number, seed: number, takes: (at: Vector3, normal: Vector3) => boolean): void => {
    for (const { at, normal } of footholds(geometry, count, seed, takes)) beards.push({ at: [at.x + normal.x * 0.02, at.y, at.z + normal.z * 0.02], heading: random.between(0, 6.28), size: long * random.between(0.35, 1.15) });
  };
  const patchy = (at: Vector3, scale: number, least: number): boolean => fractal(at.x * scale, at.y * scale, at.z * scale, 873, 2) > least;
  on3(bones.geometry(), 170, 1.1, 1, (at, normal) => normal.y < -0.55 && at.y > 1.2 && patchy(at, 0.7, 0));
  on3(walls.geometry(), 210, 1, 2, (at, normal) => at.y > -1.5 && Math.abs(normal.y) < 0.5 && patchy(at, 0.55, 0.12));
  on3(spires.geometry(), 330, 1.3, 3, (at, normal) => at.y > 0.8 && normal.y < 0.15 && patchy(at, 0.4, 0.13));
  hangFronds(stage, 'beard', beards, { dark: [0.02, 0.04, 0.025], light: [0.08, 0.125, 0.065], through: [0.15, 0.2, 0.07], strength: 0.9 }, 875);
  plantUndergrowth(stage, 'herb', leaves, { dark: [0.02, 0.05, 0.03], light: [0.13, 0.2, 0.07], through: [0.42, 0.5, 0.14], strength: 1.6 }, 871);

  // Mist lies between the spires in banks and spills over the brink.
  for (const [x, y, z, wide, high, amount, seed] of [[-9, -2.4, -21, 20, 5, 0.75, 3], [9, -3, -23, 22, 4.6, 0.7, 4], [-13, 1.5, -29, 26, 6, 0.5, 5], [20, 0.5, -34, 30, 8, 0.5, 6], [0, -2, -46, 50, 9, 0.6, 7], [-26, 5, -43, 34, 9, 0.4, 8], [26, 7, -62, 50, 12, 0.4, 9], [-13, -0.4, -12, 9, 3, 0.4, 10], [13.5, -1.8, -9, 9, 3, 0.45, 11], [-15, -1, 6, 14, 4, 0.55, 12], [14, -1, 8, 14, 4, 0.55, 13], [0, -1.6, 19, 26, 5, 0.6, 14], [-20, 3, 27, 26, 7, 0.45, 15], [18, 4, 30, 26, 7, 0.45, 16]] as const) wisp(stage, [x, y, z], wide, high, [0.6, 0.63, 0.6], amount, seed);

  // Fern and leaf crowd the edges of the paving, the feet of the stones and the fallen rib.
  const [ferns, herbs]: [Plant[], Plant[]] = [[], []];
  for (const [cx, cz, reach, count] of [[-2.5, -2.4, 0.7, 12], [-2.6, -5.4, 0.9, 14], [1.7, -2.9, 0.6, 10], [3.6, -5.3, 1.1, 16], [5.6, -8.2, 1.2, 14], [-4.1, -8.6, 1, 14], [2.2, -1.2, 0.5, 7], [-1.9, -0.6, 0.5, 7], [3.4, -8.8, 0.6, 8], [-5.4, -3.4, 1.6, 16], [4.6, 2.4, 1.7, 18], [-4, 4, 1.8, 18], [2.6, 7.2, 1.4, 14], [-1.6, 10, 1.4, 12]] as const) {
    for (let index = 0; index < count; index += 1) {
      const [angle, away] = [random.between(0, 6.28), reach * random.next() ** 0.7];
      const [x, z] = [cx + Math.cos(angle) * away, cz + Math.sin(angle) * away];
      if (Math.abs(x - pathAt(z)) < 1.25 || inland(x, z) < 0.5) continue;
      (index % 3 === 0 ? herbs : ferns).push({ at: [x, lie(x, z) - 0.02, z], size: random.between(0.22, 0.62) * (1.2 - away / reach * 0.5), turn: random.between(0, 6.28), tilt: [random.around(0.2), random.around(0.2)] });
    }
  }
  const leaf = { dark: [0.012, 0.045, 0.028], light: [0.07, 0.17, 0.075], through: [0.2, 0.36, 0.11], strength: 1.3 } as const;
  plantUndergrowth(stage, 'fern', ferns, { ...leaf, dark: [...leaf.dark], light: [...leaf.light], through: [...leaf.through] }, 877);
  plantUndergrowth(stage, 'herb', herbs, { ...leaf, dark: [...leaf.dark], light: [...leaf.light], through: [...leaf.through] }, 878);

  const blades: Blade[] = [];
  for (const [x, z] of strewn(random, 120000, [0, -4], 0.8, 18, 0.9)) {
    const patch = fractal(x * 0.55, 7, z * 0.55, 173, 3);
    if (patch < -0.08 || inland(x, z) < 0.7 || Math.abs(x - pathAt(z)) < 1 + patch) continue;
    blades.push({ root: [x, lie(x, z) - 0.02, z], height: random.between(0.1, 0.3) * Math.max(1 + patch * 2, 0.4), heading: 0.6 + patch * 2 + random.around(0.7), lean: random.between(0.35, 1), width: 0.005 + Math.max(Math.hypot(x, z) - 7, 0) * 0.0005, tone: random.next() });
  }
  plantGrass(stage, blades, { root: [0.014, 0.045, 0.03], middle: [0.06, 0.16, 0.08], tip: [0.18, 0.31, 0.14], dry: [0.34, 0.31, 0.17], dryness: 0.16, glow: 0.03, through: [0.3, 0.46, 0.18] }, false, [0, -4]);

  stage.sky('#4d7488', '#c9b9a0', '#6d8790', 0.72, { colour: '#ffd3a0', direction: SUN, strength: 0.85, tightness: 14, veils: true }, { colour: '#e6d8c6', shade: '#728c98', amount: 0.55, seed: 41 });
  stage.sun('#ffcb94', 5.4, SUN, [0.8, 1.5, -9], 17, 2.2, 0.03);
  stage.fill('#a4c4cc', '#5c6f68', 1);
  stage.haze('#a3b1b0', 0.0105, 0.022, 7, 0.55);
  blow(stage, { count: 140, centre: [0, 1.8, -6], box: [16, 5, 14], wind: [0.4, 0.02, 0.1], size: 0.007, colour: [0.8, 0.95, 1], opacity: 0.4, sway: 0.25, seed: 13 });
  const ahead = new Vector3(...SUN).normalize();
  glows.push({ at: [ahead.x * 280, ahead.y * 280, ahead.z * 280], colour: '#ffcf96', strength: 5, core: 5, reach: 26 });
  stage.compose({ occlusionSamples: 8, occlusionScale: 0.6, exposure: 0.95, shadows: [0.92, 1.01, 1.06], highlights: [1.03, 1, 0.95], lift: [0.008, 0.014, 0.018], contrast: 1.1, saturation: 1.05, occlusion: 0.85, occlusionMetres: 0.4, bloom: 0.17, bloomThreshold: 1.05 }, {
    glows, mist: { colour: '#b4c6c9', density: 0.05, height: 1.4, level: CLOUDS + 0.4, banks: 0.07 }
  });
}
