import { Matrix4, MeshBasicNodeMaterial, Mesh, PlaneGeometry, Quaternion, Vector3 } from 'three/webgpu';
import { abs, dot, float, mix, normalize, smoothstep, vec2, vec3 } from 'three/tsl';
import type { Float, Vec2, Vec3 } from '../surface/nodes/types';
import { flakes } from './air';
import { hang, type Glow, type Shaft } from './atmosphere';
import { scatterField } from './field';
import { FIRE, cresset, flame } from './flame';
import { addTube, addTurned, curve, rounded } from '../shapes/tubes';
import { calmed, carved, cloud, drift, local, mixLayers, piece, raise, tinted, worldPosition, wrapped, type Layer } from './layers';
import { Random, fractal, smoothstep as step } from '../shapes/noise';
import { addIron, addWax, candle } from './props';
import { Sculpture, addBlock, addStone, terrain, type BlockCut, type BlockStyle } from '../shapes/sculpture';
import type { SceneStage, Triple } from './stage';
import { plantUndergrowth, type Plant } from './undergrowth';
import { SUBMERGED, mirrored } from './water';

/** The crypt: half its width, its ceiling, where its far wall stands, and the pillars that carry its arches. */
const HALF = 4.9;
const CEILING = 5.95;
const BACK = -11;
const ROW = 2.9;
const SPRING = 2.75;
const ARCHES = [-1.5, -5, -8.5] as const;
/** The tomb on its steps, and the hole in the roof that lights it. */
const TOMB = [0.55, 0.51, -6.7] as const;
const HOLE = [-0.95, CEILING, -7.05] as const;
const HOLE_RADIUS = 0.95;
/** Middles of the burial shelves along the right wall. */
const NICHES = [-1.4, -4.3] as const;
const AIM = [0.35, 0.9, -6.55] as const;
const MOONBEAM: Shaft = { from: [HOLE[0], HOLE[1] + 0.2, HOLE[2]], to: [AIM[0] + 0.25, 0, AIM[2] + 0.08], radius: 0.85, colour: '#a9d4ff', strength: 0.15 };

const moved = (x: number, y: number, z: number): Matrix4 => new Matrix4().setPosition(x, y, z);
const turned = (x: number, y: number, z: number, yaw: number): Matrix4 => new Matrix4().makeRotationY(yaw).setPosition(x, y, z);

const STYLE: BlockStyle = {
  bevel: 0.016, spacing: 0.014, lumps: 0.006, lumpMetres: 0.3, chips: 0.02, chipMetres: 0.07, hideBack: true, bevelSteps: 3, scars: 0.005, scarMetres: 0.16
};

interface Stone { x: number; y: number; width: number; height: number; cut: BlockCut }

/** Random rubble courses: whole stones, slivers, stacked pairs, slanting joints and the odd cracked block. */
function layCrypt(width: number, height: number, course: number, length: number, random: Random): Stone[] {
  const stones: Stone[] = [];
  let y = 0;
  while (y < height) {
    const rise = course * random.between(0.72, 1.3);
    let x = -random.between(0, length);
    while (x < width) {
      const run = length * random.between(0.7, 1.7);
      const kind = random.next();
      const whole = (cut: BlockCut = {}): void => { stones.push({ x, y, width: run, height: rise, cut }); };
      if (kind < 0.36) whole();
      else if (kind < 0.46) {
        const [from, to] = random.next() < 0.5 ? [-0.55, 0.35] : [0.5, -0.2];
        whole({ crack: { from: [from, 1.05], to: [to, -1.05], width: random.between(0.012, 0.019), depth: 0.03 } });
      } else if (kind < 0.62) {
        // A slanting joint between two stones cut to fit.
        const middle = run * random.between(0.36, 0.64);
        const slant = rise * random.between(0.25, 0.75) * (random.next() < 0.5 ? 1 : -1);
        stones.push({ x, y, width: middle, height: rise, cut: { corners: [[0, 0], [-slant / 2, 0], [slant / 2, 0], [0, 0]] } });
        stones.push({ x: x + middle, y, width: run - middle, height: rise, cut: { corners: [[-slant / 2, 0], [0, 0], [0, 0], [slant / 2, 0]] } });
      } else if (kind < 0.76) {
        const sliver = random.between(0.09, 0.17);
        stones.push({ x, y, width: sliver, height: rise, cut: {} });
        stones.push({ x: x + sliver, y, width: run - sliver, height: rise, cut: {} });
      } else if (kind < 0.9) {
        // A thin course beneath, its joint running slightly out of level.
        const share = random.between(0.22, 0.45) * rise;
        const tip = random.around(0.05);
        stones.push({ x, y, width: run, height: share, cut: { corners: [[0, 0], [0, 0], [0, tip], [0, -tip]] } });
        const split = run * random.between(0.35, 0.7);
        const mean = tip * (split / run * 2 - 1);
        stones.push({ x, y: y + share, width: split, height: rise - share, cut: { corners: [[0, -tip], [0, mean], [0, 0], [0, 0]] } });
        stones.push({ x: x + split, y: y + share, width: run - split, height: rise - share, cut: { corners: [[0, mean], [0, tip], [0, 0], [0, 0]] } });
      } else {
        const split = rise * random.between(0.4, 0.6);
        stones.push({ x, y, width: run, height: split, cut: {} }, { x, y: y + split, width: run, height: rise - split, cut: {} });
      }
      x += run;
    }
    y += rise;
  }
  return stones;
}

/** Vertices need lie no closer than the eye can tell: `finest` metres apart by the camera, wider further off. */
function spaced(finest: number, z: number): number {
  return finest * Math.min(Math.max((3 - z) / 2.8, 1), 4);
}

/** Builds a wall whose face looks along the matrix's +z, its lower left corner at the origin. */
function wall(
  into: Sculpture, at: Matrix4, width: number, height: number, course: number, length: number, seed: number, options: { trim?: boolean; depth?: number; spacing?: number; without?: (x: number, y: number) => boolean } = {}
): void {
  const { trim = false, depth = 0.3, spacing = STYLE.spacing, without } = options;
  const random = new Random(seed);
  for (const [index, stone] of layCrypt(width, height, course, length, random).entries()) {
    let { x, width: run } = stone;
    if (trim) {
      run = Math.min(x + run, width) - Math.max(x, 0);
      x = Math.max(x, 0);
      if (run < 0.08) continue;
    }
    if (without?.(x + run / 2, stone.y + stone.height / 2) === true) continue;
    // Some joints are tight and some gape.
    const joint = random.between(0.008, 0.026);
    const matrix = at.clone().multiply(new Matrix4().makeRotationZ(random.around(0.006)).setPosition(x + run / 2, stone.y + stone.height / 2, random.around(0.016) - depth / 2));
    matrix.multiply(new Matrix4().makeRotationY(random.around(0.008)));
    const wear = random.next();
    addBlock(into, matrix, [run - joint, stone.height - joint, depth], {
      ...STYLE, spacing: spaced(spacing, matrix.elements[14]!), bevelSteps: matrix.elements[14]! > -3 ? 3 : 1, bevel: 0.008 + 0.018 * wear, chips: 0.006 + 0.034 * random.next() ** 2, chipMetres: random.between(0.05, 0.12), scars: 0.009 * random.next()
    }, seed * 31 + index, stone.cut);
  }
}

/** Blocks each with its own colour, dressing, stains and broken arrises. */
function cryptStone(face: Layer): Layer {
  const [own, other] = [piece.x, piece.y];
  const third = own.mul(7.3).add(other.mul(3.1)).fract().toVar() as unknown as Float;
  let body = calmed(face, other.mul(0.9).add(0.25) as unknown as Float);
  body = tinted(body, own.mul(own).mul(0.8).add(0.54) as unknown as Float);
  body = tinted(body, mix(vec3(0.9, 0.99, 1.08), vec3(1.12, 1, 0.86), third) as unknown as Vec3);
  // Damp and soot lie in broad soft clouds that cross from stone to stone.
  const damp = smoothstep(float(-0.3), float(0.45), cloud(0.85, 4).add(cloud(3.2, 9).mul(0.35))).toVar() as unknown as Float;
  body = tinted(body, damp.mul(0.75).add(0.42) as unknown as Float);
  const runs = drift(1, 12, worldPosition.mul(vec3(8.5, 0.75, 8.5)) as unknown as Vec3).add(cloud(4, 14).mul(0.35));
  const runny = smoothstep(float(0.1), float(0.5), runs).mul(smoothstep(float(-0.1), float(0.35), cloud(1.1, 16)));
  body = tinted(body, runny.mul(-0.5).add(1) as unknown as Float);
  body = { ...body, roughness: body.roughness.sub(damp.oneMinus().mul(0.06)).sub(runny.mul(0.12)) as unknown as Float };
  // Ragged spalls struck off a few faces.
  const [warp, grit] = [drift(7, 7).toVar(), drift(25, 9).toVar()];
  const spall = scatterField(worldPosition.mul(3.6).add(vec3(warp, warp.mul(-0.7), warp.mul(0.8)).mul(0.5)) as unknown as Vec3).add(grit.mul(0.09));
  const flake = smoothstep(float(0.03), float(-0.04), spall).mul(smoothstep(float(0.55), float(0.3), third)).toVar();
  body = raise(tinted(body, flake.mul(0.3).mul(grit.add(1)).add(1) as unknown as Float), flake.mul(-0.006).add(flake.mul(grit).mul(0.004)) as unknown as Float);
  // Only some arrises are rubbed: mostly upper ones, thinly on uprights, never all the way along.
  const ragged = cloud(11).mul(0.013).add(grit.mul(0.006)).add(face.height.sub(0.5).mul(0.015)).toVar();
  const above = local.w.sub(local.y);
  const aside = local.z.sub(abs(local.x));
  const patchy = cloud(2.6, 21).toVar();
  const along = (share: Float): Float => smoothstep(float(0.02), float(0.32), patchy.add(share)) as unknown as Float;
  const lip = smoothstep(float(0.022), float(0.005), above.add(ragged)).mul(along(own.mul(0.9).sub(0.3) as unknown as Float));
  const upright = smoothstep(float(0.011), float(0.002), aside.add(ragged)).mul(along(other.mul(0.8).sub(0.55) as unknown as Float)).mul(0.7);
  const under = smoothstep(float(0.009), float(0.002), local.w.add(local.y).add(ragged)).mul(along(third.mul(0.6).sub(0.55) as unknown as Float)).mul(0.5);
  const rubbed = lip.max(upright).max(under).mul(smoothstep(float(0.05), float(0.02), piece.z)).toVar();
  body = mixLayers(body, { ...body, colour: body.colour.mul(0.8).add(vec3(0.27, 0.3, 0.32)) as unknown as Vec3, roughness: float(0.42) as unknown as Float }, rubbed as unknown as Float);
  // The arris falls into the joint, where dust and shadow collect.
  const deep = smoothstep(float(-0.004), float(0.012), piece.z.add(grit.mul(0.005)));
  body = tinted(body, deep.mul(0.45).add(0.55) as unknown as Float);
  return tinted(body, smoothstep(float(-2.3), float(-0.6), piece.w).mul(0.85).add(0.15) as unknown as Float);
}


const DRESSED: BlockStyle = { bevel: 0.02, spacing: 0.03, lumps: 0.008, lumpMetres: 0.3, chips: 0.03, chipMetres: 0.1, bevelSteps: 3, scars: 0.006, scarMetres: 0.16 };

/** A round pillar of drums on a square foot, with a cushion cap. `standing` is how many drums are left. */
function pillar(into: Sculpture, x: number, z: number, standing: number, seed: number, around: number): void {
  const random = new Random(seed);
  addBlock(into, moved(x, 0.1, z), [1.12, 0.3, 1.12], { ...DRESSED, bevel: 0.035 }, seed);
  addTurned(into, moved(x, 0.25, z), rounded([[0.55, 0], [0.55, 0.1], [0.47, 0.13], [0.5, 0.2], [0.5, 0.24], [0.42, 0.28]], 0.03), { around, lumps: 0.01, lumpMetres: 0.2 }, seed + 1);
  let y = 0.5;
  for (let drum = 0; drum < standing; drum += 1) {
    const tall = 0.43;
    const at = turned(x + random.around(0.014), y, z + random.around(0.014), random.between(0, 6));
    const broken = drum === standing - 1 && standing < 5;
    if (broken) shard(into, at, 0.41, 0.3, seed + 20);
    else addTurned(into, at, drumProfile(0.41, tall), { around, lumps: 0.02, lumpMetres: 0.24 }, seed + 3 + drum);
    y += tall;
  }
  if (standing < 5) return;
  addTurned(into, moved(x, SPRING - 0.12, z), rounded([[0.4, -0.02], [0.47, 0.02], [0.47, 0.07], [0.42, 0.1], [0.6, 0.3], [0.6, 0.32]], 0.02), { around, lumps: 0.01, lumpMetres: 0.2 }, seed + 12);
  addBlock(into, moved(x, SPRING + 0.28, z), [1.16, 0.2, 1.16], { ...DRESSED, bevel: 0.03 }, seed + 13);
}

function drumProfile(radius: number, tall: number): Array<readonly [number, number]> {
  const rows = Array.from({ length: 9 }, (_, row): readonly [number, number] => [radius, 0.02 + (tall - 0.04) * row / 8]);
  return [[radius - 0.03, 0.001], [radius - 0.009, 0.005], [radius - 0.002, 0.012], ...rows, [radius - 0.002, tall - 0.012], [radius - 0.009, tall - 0.005], [radius - 0.03, tall - 0.001], [0, tall - 0.001]];
}

/** A drum broken off on a slant. */
function shard(into: Sculpture, at: Matrix4, radius: number, tall: number, seed: number): void {
  const [around, rows] = [64, 22];
  const firstVertex = into.vertexCount;
  const firstIndex = into.indexCount;
  const weld: number[] = [];
  const [up, across, point] = [new Vector3(0, 1, 0).transformDirection(at), new Vector3(), new Vector3()];
  const crest = (x: number, z: number): number => tall * (0.62 + x * 0.9 + 0.55 * fractal(x * 3, seed, z * 3, seed, 4, 0.55));
  for (let row = 0; row <= rows; row += 1) {
    for (let turn = 0; turn <= around; turn += 1) {
      const angle = turn / around * Math.PI * 2;
      const share = row <= 10 ? 1 : 1 - ((row - 10) / (rows - 10)) ** 1.3;
      const [x, z] = [Math.cos(angle) * radius * share, Math.sin(angle) * radius * share];
      const top = Math.max(crest(x, z), 0.03);
      const y = row <= 10 ? top * row / 10 : top;
      point.set(x * (1 + 0.03 * fractal(angle * 2, y * 4, 0, seed, 3)), y, z).applyMatrix4(at);
      across.set(-Math.sin(angle), 0, Math.cos(angle)).transformDirection(at);
      into.vertex(point, [y + x, angle * radius + z], up, across, [0.5, 0.4, 0.08, 0], [angle * radius, y, 1, 1]);
      weld.push(row === rows ? 1 : row * 4096 + turn % around + 2);
    }
  }
  for (let row = 0; row < rows; row += 1) {
    for (let turn = 0; turn < around; turn += 1) {
      const a = firstVertex + row * (around + 1) + turn;
      const d = a + around + 1;
      into.quad(a, d, d + 1, a + 1);
    }
  }
  into.smooth(firstVertex, firstIndex, weld);
}

/** A half round arch of cut wedges facing along z; `keep` says which of them still stand, by their share of the way round from the right. */
function arch(into: Sculpture, x: number, y: number, z: number, radius: number, thick: number, deep: number, count: number, seed: number, spacing: number, keep: (share: number) => boolean = () => true): void {
  const random = new Random(seed);
  for (let index = 0; index < count; index += 1) {
    const share = (index + 0.5) / count;
    if (!keep(share)) continue;
    const angle = share * Math.PI;
    const middle = radius + thick / 2;
    const wide = middle * Math.PI / count - 0.012;
    const pinch = wide / 2 * (thick / 2 / middle);
    const matrix = new Matrix4().makeRotationZ(angle - Math.PI / 2).setPosition(x + Math.cos(angle) * middle, y + Math.sin(angle) * middle + random.around(0.008), z + random.around(0.012));
    addBlock(into, matrix, [wide, thick, deep], { ...DRESSED, spacing, chips: random.between(0.015, 0.05) }, seed + index, { corners: [[pinch, 0], [-pinch, 0], [pinch, 0], [-pinch, 0]] });
  }
}

/** Rings woven through one another, carved proud of a face that looks along the matrix's +z. */
function ringKnot(into: Sculpture, at: Matrix4, radius: number, girth: number, seed: number): void {
  const strand = (centre: readonly [number, number], reach: number, phase: number, waves: number): void => {
    const path = Array.from({ length: 97 }, (_, index) => {
      const angle = index / 96 * Math.PI * 2;
      return new Vector3(centre[0] + Math.cos(angle) * reach, centre[1] + Math.sin(angle) * reach, Math.cos(angle * waves + phase) * girth * 0.45).applyMatrix4(at);
    });
    addTube(into, path, () => girth, { around: 10, flat: 1, tone: 0.8, lumps: girth * 0.16, lumpMetres: 0.05 }, seed);
  };
  strand([0, 0], radius, 0, 8);
  strand([0, 0], radius * 0.42, 0.6, 8);
  for (let loop = 0; loop < 4; loop += 1) {
    const angle = loop / 4 * Math.PI * 2 + Math.PI / 4;
    strand([Math.cos(angle) * radius * 0.52, Math.sin(angle) * radius * 0.52], radius * 0.46, loop * 1.3, 6);
  }
}

/** Water stands where the floor has sunk. */
function floorHeight(x: number, z: number): number {
  const dip = step(3, 0.4, Math.hypot((x + 0.1) * 0.75, z + 2.1)) * 0.05;
  return 0.034 + fractal(x * 0.5, 3, z * 0.5, 131, 3) * 0.1 + step(2.6, 4.8, Math.abs(x)) * 0.05 - dip;
}

const TILT = new Quaternion();

/** A fallen piece, lying as it came to rest. */
function lying(x: number, y: number, z: number, seed: number, wild: number): Matrix4 {
  const random = new Random(seed);
  TILT.setFromAxisAngle(new Vector3(random.around(1), random.around(0.6), random.around(1)).normalize(), random.around(wild));
  return new Matrix4().makeRotationFromQuaternion(TILT).multiply(new Matrix4().makeRotationY(random.between(0, 6))).setPosition(x, y, z);
}

/** Flat dark water that mirrors the crypt where one looks along it, and shows its bed where one looks down. */
function pools(stage: SceneStage, shaft: Shaft): void {
  const mirror = mirrored(stage, 0, 0.3);
  const material = new MeshBasicNodeMaterial({ transparent: true, depthWrite: false, fog: false });
  // Slow rings and a skin of dust bend the image a little; it smears downwards, as in any still pool.
  const ripple = vec2(drift(2.3, 5).add(drift(6.1, 9).mul(0.4)), drift(2.3, 15).add(drift(6.1, 19).mul(0.4))) as unknown as Vec2;
  let image = vec3(0) as unknown as Vec3;
  for (const [down, weight] of [[-0.006, 0.24], [0, 0.34], [0.007, 0.24], [0.016, 0.18]] as const) {
    image = image.add((mirror.sample(mirror.uvNode!.add(ripple.mul(vec2(0.007, 0.016))).add(vec2(0, down)) as never).rgb as unknown as Vec3).min(6).mul(weight)) as unknown as Vec3;
  }
  const { position } = stage.camera;
  const sight = normalize(vec3(position.x, position.y, position.z).sub(worldPosition)).toVar();
  // The mirror's own picture has no air in it, so the beam is worked out again along the reflected ray.
  const bounced = normalize(vec3(sight.x.negate(), sight.y, sight.z.negate()).add(vec3(ripple.x, 0, ripple.y).mul(0.035)));
  image = hang({ shafts: [shaft] }, image, worldPosition, bounced as unknown as Vec3, float(9) as unknown as Float);
  const glance = float(1).sub(dot(sight, vec3(0, 1, 0)).clamp(0, 1)).pow(3.2).mul(0.86).add(0.07).toVar();
  const scum = smoothstep(float(0.05), float(0.5), cloud(1.3, 27).add(cloud(6, 29).mul(0.3))).mul(0.3);
  const murk = float(0.34).add(scum).toVar();
  const share = glance.add(glance.oneMinus().mul(murk)).toVar();
  material.colorNode = image.mul(glance).mul(scum.oneMinus()).add(vec3(0.004, 0.008, 0.008).add(vec3(0.012, 0.018, 0.012).mul(scum)).mul(glance.oneMinus()).mul(murk)).div(share);
  material.opacityNode = share;
  const mesh = new Mesh(new PlaneGeometry(HALF * 2 + 1, 18).rotateX(-Math.PI / 2).translate(0, 0, -5), material);
  stage.put(mesh, false, false);
}

/** A sealed crypt: a tomb on its steps under a break in the vault, candles about it and standing water before. */
export async function dungeon(stage: SceneStage): Promise<void> {
  const [stone, loam, bark] = [await stage.bake('norse-ashlar', 2048), await stage.bake('norse-loam', 1024), await stage.bake('norse-timber', 1024)];
  stage.view({ position: [-0.95, 1.42, 2.9], yaw: -6, pitch: 6.2, fov: 56, orbit: { ahead: 3.2, turn: 75, near: 0.4, far: 1.15 } });
  const random = new Random(23);
  // What stands in the room is drawn before the walls it hides.
  const [room, masonry, fine, iron, wax] = [new Sculpture(), new Sculpture(), new Sculpture(), new Sculpture(), new Sculpture()];

  // Side walls, a blind arch in every bay.
  wall(masonry, turned(-HALF, -0.1, 3, Math.PI / 2), 14.2, CEILING + 0.2, 0.42, 0.75, 14, { trim: true, spacing: 0.042 });
  wall(masonry, turned(HALF, -0.1, BACK, -Math.PI / 2), 14.2, CEILING + 0.2, 0.42, 0.75, 53, { trim: true, spacing: 0.042, without: (x, y) => NICHES.some((niche) => Math.abs(x + BACK - niche) < 0.62 && y > 1.3 && y < 2.2) });
  // Shelves for the lesser dead, let into the right wall.
  for (const [index, niche] of NICHES.entries()) {
    addBlock(masonry, moved(HALF + 0.5, 1.8, niche), [0.12, 1.3, 1.6], { ...DRESSED, hideBack: false, spacing: 0.05 }, 5800 + index);
    addBlock(masonry, moved(HALF + 0.1, 2.44, niche), [0.42, 0.34, 1.75], { ...DRESSED, hideBack: false, spacing: 0.04 }, 5810 + index);
    addBlock(masonry, moved(HALF + 0.08, 1.22, niche), [0.5, 0.17, 1.6], { ...DRESSED, hideBack: false, spacing: 0.04 }, 5820 + index);
    for (const side of [-1, 1]) addBlock(masonry, moved(HALF + 0.12, 1.79, niche + side * 0.68), [0.36, 0.98, 0.26], { ...DRESSED, hideBack: false, spacing: 0.04 }, 5830 + index * 2 + side);
  }
  const door = { x: 0.1, half: 1.32, spring: 2.35 };
  const inDoor = (x: number, y: number): boolean => Math.hypot(x - HALF - door.x, Math.max(y - 0.1 - door.spring, 0)) < door.half + 0.36;
  wall(masonry, moved(-HALF, -0.1, BACK), HALF * 2, CEILING + 0.2, 0.42, 0.75, 41, { trim: true, spacing: 0.042, without: inDoor });

  // Ceiling slabs, fallen in over the tomb.
  const fallen = (x: number, z: number): boolean => Math.hypot((x - HOLE[0]) * 0.9, z - HOLE[2]) < HOLE_RADIUS + 0.3 * fractal(x * 2, 1, z * 2, 77, 2);
  for (let z = 3; z > BACK; z -= 0.72) {
    let x = -HALF - random.between(0, 0.8);
    while (x < HALF) {
      const run = random.between(0.8, 1.5);
      const isGone = [0.1, 0.5, 0.9].some((t) => fallen(x + run * t, z - 0.36));
      if (isGone) {
        for (let part = 0; part < 4; part += 1) {
          const px = x + run * (part + 0.5) / 4;
          if (!fallen(px, z - 0.36)) addBlock(masonry, moved(px, CEILING + 0.2 + random.around(0.02), z - 0.36), [run / 4 - 0.012, 0.42, 0.7], { ...DRESSED, spacing: 0.06, chips: 0.07, chipMetres: 0.16 }, Math.round(px * 100) + 6100);
        }
      } else addBlock(masonry, moved(x + run / 2, CEILING + 0.2 + random.around(0.02), z - 0.36), [run - 0.014, 0.42, 0.706], { ...DRESSED, spacing: spaced(0.05, z), bevelSteps: 1, scars: 0.012 }, Math.round(x * 100 - z * 1000) + 6000);
      x += run;
    }
  }

  // Pillars and the arches between them; the nearest on the right came down long ago.
  for (const [index, z] of ARCHES.entries()) {
    const close = index === 0 ? 96 : 48;
    pillar(room, -ROW, z, 5, 700 + index * 40, close);
    pillar(room, ROW, z, index === 0 ? 2 : 5, 900 + index * 40, close);
    const spacing = spaced(0.03, z);
    arch(room, 0, SPRING + 0.38, z, ROW - 0.42, 0.5, 0.74, 17, 1100 + index * 30, spacing, index === 0 ? (share) => share > 0.76 : undefined);
    for (const side of [-1, 1]) {
      if (index === 0 && side > 0) continue;
      addBlock(room, moved(side * (ROW + 1.25), SPRING + 0.62, z), [1.75, 0.46, 0.66], { ...DRESSED, spacing }, 1300 + index * 5 + side);
    }
    // Spandrels carry the slabs.
    for (let row = 0; row < 7; row += 1) {
      const y = SPRING + 0.62 + row * 0.42;
      for (let x = -ROW - 0.3; x < ROW + 0.3; x += 0.62) {
        const clear = Math.hypot(x + 0.31, y - SPRING - 0.38) - (ROW + 0.1);
        if (clear < 0.12 || y > CEILING || (index === 0 && x > -2.2 + row * 0.16)) continue;
        addBlock(room, moved(x + 0.31, y, z), [0.606, 0.406, 0.6], { ...DRESSED, spacing: spaced(0.045, z), bevelSteps: 2, scars: 0.012 }, 1400 + index * 90 + row * 12 + Math.round(x * 7));
      }
    }
  }

  sealedDoor(fine, masonry, iron, door);
  tomb(fine, room);

  const fore = entrance(new Random(61));

  // What came down: slabs, wedges and drums, half sunk in soil and water.
  const strew = (x: number, z: number, size: readonly [number, number, number], seed: number, wild = 0.6, sink = 0.35): void => {
    addBlock(room, lying(x, floorHeight(x, z) + size[1] * (0.5 - sink * 0.4), z, seed, wild), size, { ...DRESSED, chips: 0.07, chipMetres: 0.16, scars: 0.02 }, seed);
  };
  strew(-2.0, -5.95, [0.85, 0.36, 0.62], 2001, 0.5);
  strew(-1.45, -5.2, [0.52, 0.3, 0.42], 2002, 0.9);
  strew(-2.25, -6.8, [0.7, 0.4, 0.5], 2003, 0.7);
  strew(-1.75, -6.4, [0.5, 0.34, 0.46], 2004, 1.1, -0.9);
  strew(1.75, -1.0, [0.62, 0.42, 0.5], 2005, 0.6);
  strew(2.35, -2.6, [0.5, 0.36, 0.44], 2006, 0.9);
  strew(0.62, -2.35, [0.42, 0.26, 0.36], 2007, 0.5);
  strew(3.7, -1.9, [0.7, 0.4, 0.5], 2008, 0.5);
  for (const [index, [x, z, yaw, lift]] of ([[1.62, -1.95, 0.5, 0.36], [3.2, -2.9, -0.7, 0.36]] as const).entries()) {
    const at = new Matrix4().makeRotationY(yaw).multiply(new Matrix4().makeRotationX(Math.PI / 2 + 0.06)).setPosition(x, lift, z);
    addTurned(room, at, [[0, 0.001], ...drumProfile(0.41, 0.45)], { around: 80, lumps: 0.026, lumpMetres: 0.24 }, 2020 + index);
  }
  const rubble = new Sculpture();
  for (let index = 0; index < 260; index += 1) {
    const heap = index % 2 === 0;
    const angle = random.between(0, Math.PI * 2);
    const away = random.next() ** 0.7 * (heap ? 1.7 : 2);
    const [x, z] = heap ? [-1.7 + Math.cos(angle) * away * 0.75, -6.1 + Math.sin(angle) * away] : [2.3 + Math.cos(angle) * away, -1.9 + Math.sin(angle) * away * 0.8];
    const radius = 0.02 + 0.12 * random.next() ** 3;
    addStone(rubble, [x, soilHeight(x, z) + radius * 0.3, z], radius, radius > 0.06 ? 26 : 9, 2100 + index, random.between(0.5, 0.9));
  }

  // Grave jars, left in twos and threes.
  const jars = new Sculpture();
  const profile = (r: number, h: number): Array<readonly [number, number]> => rounded([[0, 0], [r * 0.5, 0], [r * 0.98, h * 0.38], [r, h * 0.58], [r * 0.72, h * 0.8], [r * 0.42, h * 0.87], [r * 0.42, h * 0.93], [r * 0.56, h], [r * 0.46, h], [r * 0.34, h * 0.9], [0, h * 0.86]], 0.03);
  for (const [index, [x, z, r, h]] of ([[2.35, -5.35, 0.2, 0.52], [2.72, -5.75, 0.16, 0.38], [2.62, -7.6, 0.21, 0.58], [-1.0, -9.6, 0.2, 0.5], [2.25, -9.9, 0.17, 0.44], [-4.2, -5.7, 0.22, 0.6], [-3.85, -6.15, 0.16, 0.36], [3.95, -4.6, 0.21, 0.55], [4.96, -1.55, 0.13, 0.4], [4.98, -1.2, 0.1, 0.26], [4.98, -4.5, 0.13, 0.34]] as const).entries()) {
    addTurned(jars, lying(x, x > 4.5 ? 1.31 : floorHeight(x, z), z, 2300 + index, 0.05), profile(r, h), { around: 48, lumps: 0.006, lumpMetres: 0.12 }, 2310 + index);
  }
  addTurned(jars, new Matrix4().makeRotationY(0.7).multiply(new Matrix4().makeRotationX(1.5)).setPosition(1.05, 0.135, -3.55), profile(0.16, 0.42), { around: 48, lumps: 0.006, lumpMetres: 0.12 }, 2330);

  // Flagstones, each settled in its own way.
  const paving = new Sculpture();
  let z = 3;
  let row = 0;
  while (z > BACK) {
    const deep = random.between(0.62, 0.95);
    let x = -HALF - random.between(0, 0.9);
    while (x < HALF) {
      const wide = random.between(0.6, 1.25);
      const [cx, cz] = [x + wide / 2, z - deep / 2];
      const y = floorHeight(cx, cz);
      const at = new Matrix4().makeRotationFromQuaternion(TILT.setFromAxisAngle(new Vector3(random.around(1), 0, random.around(1)).normalize(), random.around(0.022)))
        .multiply(new Matrix4().makeRotationX(-Math.PI / 2)).setPosition(cx, y - 0.1, cz);
      const crack = random.next() < 0.3 ? { crack: { from: [random.around(0.8), 1.05], to: [random.around(0.8), -1.05], width: 0.012, depth: 0.02 } } as const : {};
      addBlock(paving, at, [wide - random.between(0.012, 0.035), deep - random.between(0.012, 0.035), 0.2], { ...STYLE, spacing: spaced(0.024, cz), bevel: 0.018, lumps: 0.012, lumpMetres: 0.4, chips: 0.035, chipMetres: 0.13 }, 3000 + row * 40 + Math.round(x * 10), crack);
      x += wide;
    }
    z -= deep;
    row += 1;
  }

  // Roots have come down through the break and along the vault.
  const roots = new Sculpture();
  for (let index = 0; index < 46; index += 1) {
    const stout = index < 11;
    const angle = random.between(0, Math.PI * 2);
    const rim = [HOLE[0] + Math.cos(angle) * (HOLE_RADIUS + 0.15), CEILING + 0.35, HOLE[2] + Math.sin(angle) * (HOLE_RADIUS + 0.15)] as const;
    const drop = stout ? random.between(1.3, 3.1) : random.between(0.5, 2.1);
    const [sx, sz] = [random.around(0.35), random.around(0.35)];
    const points: Triple[] = [[rim[0] + Math.cos(angle) * 0.4, rim[1] + 0.1, rim[2] + Math.sin(angle) * 0.4], [rim[0] - Math.cos(angle) * 0.12, rim[1] - 0.12, rim[2] - Math.sin(angle) * 0.12]];
    for (let knot = 1; knot <= 5; knot += 1) {
      const t = knot / 5;
      points.push([rim[0] - Math.cos(angle) * 0.2 + sx * t + random.around(0.11), CEILING + 0.1 - drop * t, rim[2] - Math.sin(angle) * 0.2 + sz * t + random.around(0.11)]);
    }
    const girth = stout ? random.between(0.028, 0.062) : random.between(0.006, 0.015);
    addTube(roots, curve(points, 7), (share) => girth * (1 - share * 0.86), { around: stout ? 12 : 6, lumps: girth * 0.35, lumpMetres: 0.13, flutes: stout ? 0.09 : 0, pointed: true }, 4000 + index);
  }
  for (let index = 0; index < 9; index += 1) {
    const reach = random.between(1.4, 3);
    const heading = random.between(0, Math.PI * 2);
    const points = Array.from({ length: 6 }, (_, knot): Triple => {
      const t = knot / 5;
      return [HOLE[0] + Math.cos(heading) * (HOLE_RADIUS - 0.1 + reach * t) + random.around(0.12), CEILING - 0.02 - random.next() * 0.05, HOLE[2] + Math.sin(heading) * (HOLE_RADIUS - 0.1 + reach * t) + random.around(0.12)];
    });
    addTube(roots, curve(points, 7), (share) => 0.034 * (1 - share * 0.9), { around: 9, lumps: 0.01, lumpMetres: 0.13, pointed: true }, 4100 + index);
  }

  const lit = smoothstep(float(3.1), float(0.6), worldPosition.xz.sub(vec2(-0.5, -6.5)).length()).toVar() as unknown as Float;
  const low = smoothstep(float(0.9), float(0), worldPosition.y);
  // Moss keeps to the damp: rank in some corners, none in others.
  const grown = smoothstep(float(-0.12), float(0.42), cloud(0.55, 63).add(cloud(1.9, 65).mul(0.4))).toVar();
  const green = lit.mul(0.5).add(low.mul(grown).mul(0.62)).add(grown.mul(0.05)) as unknown as Float;
  const moss = { layer: 'moss', deep: '#141c0d', body: '#2f401d', tip: '#61753a', dry: '#4c5030', dryness: 0.15 } as const;
  const body = tinted(cryptStone(carved(stone, 1.3)), vec3(1.12, 1.08, 1) as unknown as Vec3);
  const dress = await stage.coat(body, [
    { layer: 'dirt', amount: 0.3 }, { layer: 'damp', amount: 0.55, riseMetres: 0.8 }, { ...moss, amount: green as never }
  ]);
  stage.add(room.geometry(), dress);
  const worked = tinted(carved(stone, 0.8), piece.x.mul(0.25).add(1.2) as unknown as Float);
  const recess = smoothstep(float(-0.004), float(0.02), piece.z.add(cloud(11, 3).mul(0.008)));
  stage.add(fine.geometry(), await stage.coat(tinted(worked, recess.mul(0.4).add(0.6) as unknown as Float), [
    { layer: 'dirt', amount: 0.45 }, { layer: 'wear', amount: 0.4 }, { layer: 'streaks', amount: 0.45 }, { ...moss, amount: lit.mul(0.34).add(0.03) as never }
  ]));

  stage.add(masonry.geometry(), dress);
  stage.add(fore.walls.geometry(), dress, false);

  // Stone darkens and shines at the water's edge.
  let flag = tinted(cryptStone(carved(stone, 1.2)), vec3(1.15, 1.08, 0.98) as unknown as Vec3);
  const soaked = smoothstep(float(0.05), float(0.006), worldPosition.y.add(cloud(4, 61).mul(0.014))).toVar() as unknown as Float;
  flag = { ...tinted(flag, soaked.mul(-0.5).add(1) as unknown as Float), roughness: mix(flag.roughness, float(0.16), soaked.mul(0.85)) as unknown as Float };
  const flags = stage.add(paving.geometry(), await stage.coat(flag, [{ layer: 'dirt', amount: 0.4 }, { ...moss, amount: lit.mul(0.42).add(smoothstep(float(2.4), float(4.6), abs(worldPosition.x)).mul(grown).mul(0.6)).add(grown.mul(0.08)) as never }]));
  stage.add(fore.floor.geometry(), await stage.coat(flag, [{ layer: 'dirt', amount: 0.4 }]), false, SUBMERGED);
  const silt = tinted(wrapped(loam, 1.3), vec3(0.5, 0.55, 0.55) as unknown as Vec3);
  for (const part of flags) part.layers.set(SUBMERGED);
  const mud = stage.add(terrain({ x: [-HALF - 0.4, HALF + 0.4], z: [BACK - 0.4, 5.6] }, 300, 400, soilHeight, 1.4), await stage.coat(silt, [{ ...moss, amount: lit.mul(0.6).add(0.1) as never }]));
  for (const part of mud) part.layers.set(SUBMERGED);
  stage.add(rubble.geometry(), await stage.coat(tinted(wrapped(stone, 1.2, 1.4), piece.x.mul(0.6).add(0.75) as unknown as Float), [{ layer: 'dirt', amount: 0.45 }, { ...moss, amount: lit.mul(0.4).add(0.1) as never }]));
  stage.add(roots.geometry(), raise(tinted(carved(bark, 1.5, 1.5), vec3(0.5, 0.52, 0.52) as unknown as Vec3), drift(1, 5, worldPosition.mul(vec3(60, 9, 60)) as unknown as Vec3).mul(0.003) as unknown as Float));

  const glaze = smoothstep(float(0.4), float(0.52), local.y.add(cloud(9, 77).mul(0.05)));
  stage.add(jars.geometry(), await stage.coat(tinted(wrapped(loam, 0.5, 2), mix(vec3(2.6, 1.75, 1.2), vec3(1.1, 1, 0.9), glaze) as unknown as Vec3), [{ layer: 'dirt', amount: 0.55 }]));

  // Mortar and dark behind the faces.
  const backing = new Sculpture();
  const flat: BlockStyle = { bevel: 0.01, spacing: 0.5, lumps: 0, lumpMetres: 1, chips: 0, chipMetres: 1, bevelSteps: 1 };
  for (const [x, y, zz, w, h, d] of [[-HALF - 0.26, 3, -4, 0.4, 7, 15], [HALF + 0.72, 3, -4, 0.4, 7, 15], [-HALF - 0.26, 3, 5.6, 0.4, 7, 4.4], [HALF + 0.26, 3, 5.6, 0.4, 7, 4.4], [0, 3, 6, 11, 7, 0.4], [0, 3, BACK - 0.95, 11, 7, 0.4]] as const) addBlock(backing, moved(x, y, zz), [w, h, d], flat, 3);
  // The earth above, open only at the break.
  for (const [x0, x1, z0, z1] of [[-6, HOLE[0] - 0.95, BACK - 1, 12], [HOLE[0] + 0.95, 6, BACK - 1, 12], [HOLE[0] - 1, HOLE[0] + 1, BACK - 1, HOLE[2] - 0.9], [HOLE[0] - 1, HOLE[0] + 1, HOLE[2] + 0.9, 12]] as const) {
    addBlock(backing, moved((x0 + x1) / 2, CEILING + 0.62, (z0 + z1) / 2), [x1 - x0, 0.4, z1 - z0], { ...flat, spacing: 0.1, lumps: 0.1, lumpMetres: 0.4 }, 4);
  }
  stage.add(backing.geometry(), raise(tinted(wrapped(loam, 0.9), cloud(1.6, 40).mul(0.8).add(0.85) as unknown as Float), cloud(13, 44).mul(0.012) as unknown as Float));

  pools(stage, MOONBEAM);
  greenery(stage);
  await light(stage, iron, wax);
  addIron(stage, iron);
  addWax(stage, wax);
}

/** The end one comes in by, behind the viewer: an arch, long since walled up. */
function entrance(random: Random): { walls: Sculpture; floor: Sculpture } {
  const [walls, floor] = [new Sculpture(), new Sculpture()];
  const end = 5.3;
  const door = { half: 1.1, spring: 2.1 };
  const inDoor = (x: number, y: number): boolean => Math.hypot(x - HALF, Math.max(y - 0.1 - door.spring, 0)) < door.half + 0.36;
  wall(walls, turned(-HALF, -0.1, end, Math.PI / 2), end - 2.98, CEILING + 0.2, 0.42, 0.75, 141, { trim: true, spacing: 0.06 });
  wall(walls, turned(HALF, -0.1, 2.98, -Math.PI / 2), end - 2.98, CEILING + 0.2, 0.42, 0.75, 153, { trim: true, spacing: 0.06 });
  wall(walls, turned(HALF, -0.1, end, Math.PI), HALF * 2, CEILING + 0.2, 0.42, 0.75, 161, { trim: true, spacing: 0.06, without: inDoor });
  arch(walls, 0, door.spring, end + 0.02, door.half, 0.42, 0.56, 13, 7000, 0.04);
  for (const side of [-1, 1]) {
    for (let row = 0; row < 5; row += 1) addBlock(walls, moved(side * (door.half + 0.21), 0.24 + row * 0.42, end + 0.02), [0.43, 0.41, 0.56], { ...DRESSED, spacing: 0.04 }, 7030 + row * 2 + side);
  }
  wall(walls, turned(door.half + 0.1, 0, end + 0.3, Math.PI), door.half * 2 + 0.2, door.spring + door.half + 0.1, 0.34, 0.55, 171, { trim: true, spacing: 0.06 });
  for (let z = end; z > 3.01; z -= 0.72) {
    for (let x = -HALF - random.between(0, 0.8); x < HALF;) {
      const run = random.between(0.8, 1.5);
      addBlock(walls, moved(x + run / 2, CEILING + 0.2 + random.around(0.02), z - 0.36), [run - 0.014, 0.42, 0.706], { ...DRESSED, spacing: 0.08, bevelSteps: 1, scars: 0.012 }, Math.round(x * 100 - z * 1000) + 7200);
      x += run;
    }
  }
  for (let z = 3.01, row = 0; z < end; row += 1) {
    const deep = random.between(0.62, 0.9);
    for (let x = -HALF - random.between(0, 0.9); x < HALF;) {
      const wide = random.between(0.6, 1.25);
      addBlock(floor, new Matrix4().makeRotationX(-Math.PI / 2).setPosition(x + wide / 2, floorHeight(x + wide / 2, z + deep / 2) - 0.1, z + deep / 2), [wide - 0.02, deep - 0.02, 0.2], { ...STYLE, spacing: 0.04, bevel: 0.018, lumps: 0.012, lumpMetres: 0.4, chips: 0.035, chipMetres: 0.13 }, 7400 + row * 40 + Math.round(x * 10));
      x += wide;
    }
    z += deep;
  }
  return { walls, floor };
}

/** Soil under the flags, washed into a heap where the roof came in. */
function soilHeight(x: number, z: number): number {
  const heap = step(2.1, 0.1, Math.hypot((x + 1.75) * 1.15, z + 6.2));
  return -0.03 + heap * (0.36 + fractal(x * 2, 0, z * 2, 91, 4) * 0.22) + fractal(x * 4, 2, z * 4, 93, 3) * 0.015;
}

/** Two leaves of dressed stone under a carved arch, chained shut. */
function sealedDoor(fine: Sculpture, masonry: Sculpture, iron: Sculpture, door: { x: number; half: number; spring: number }): void {
  const { x, half, spring } = door;
  arch(fine, x, spring, BACK + 0.05, half, 0.42, 0.5, 15, 5000, 0.024);
  arch(fine, x, spring, BACK + 0.12, half + 0.42, 0.12, 0.46, 23, 5050, 0.03);
  for (const side of [-1, 1]) {
    for (let row = 0; row < 6; row += 1) addBlock(fine, moved(x + side * (half + 0.21), 0.2 + row * 0.392, BACK + 0.05), [0.43, 0.38, 0.5], { ...DRESSED, spacing: 0.024 }, 5100 + row * 2 + side);
    addBlock(fine, moved(x + side * (half + 0.25), spring + 0.02, BACK + 0.1), [0.66, 0.14, 0.62], { ...DRESSED, spacing: 0.024 }, 5130 + side);
    // Each leaf is cut to the arch, slab by slab.
    for (let slat = 0; slat < 3; slat += 1) {
      const from = side * (0.012 + slat * half / 3);
      const middle = from + side * half / 6;
      const tall = spring + Math.sqrt(Math.max((half + 0.1) ** 2 - middle * middle, 0));
      addBlock(fine, moved(x + middle, tall / 2, BACK - 0.36 - slat * 0.012), [half / 3 - 0.008, tall, 0.26], { ...DRESSED, bevel: 0.014, spacing: 0.03 }, 5140 + slat * 2 + side);
    }
    for (const y of [0.55, 1.35, 3.1]) {
      addBlock(iron, moved(x + side * half * 0.5, y, BACK - 0.2), [half * 0.92, 0.1, 0.035], { ...DRESSED, bevel: 0.008, spacing: 0.04, scars: 0 }, 5160 + side);
      for (const stud of [0.18, 0.5, 0.82]) addStone(iron, [x + side * half * stud, y, BACK - 0.175], 0.026, 8, 5170, 1);
    }
  }
  ringKnot(fine, moved(x, 2.25, BACK - 0.2), 0.62, 0.036, 5200);
  for (const width of [1.75, 1.5, 1.25]) addBlock(masonry, moved(x, 0.36 - width * 0.17, BACK + 0.2 + (1.75 - width) * -0.8 + 0.55), [width * 2, 0.2, 0.7], { ...DRESSED, spacing: 0.06 }, 5230 + Math.round(width * 10));
}

/** A stone coffin with a ridged lid pushed askew, on three worn steps. */
function tomb(fine: Sculpture, masonry: Sculpture): void {
  const [x, y, z] = TOMB;
  const turn = 0.16;
  const frame = turned(x, 0, z, turn);
  const put = (into: Sculpture, at: Triple, size: Triple, style: BlockStyle, seed: number): void => addBlock(into, frame.clone().multiply(moved(...at)), size, style, seed);
  for (const [step_, [w, d]] of ([[3.9, 2.9], [3.3, 2.3], [2.75, 1.75]] as const).entries()) {
    // Long kerbs, their joints staggered.
    const parts = 4 - (step_ % 2);
    for (let part = 0; part < parts; part += 1) {
      for (const side of [-1, 1]) put(masonry, [(-0.5 + (part + 0.5) / parts) * w, 0.085 + step_ * 0.17, side * d / 4], [w / parts - 0.01, 0.175, d / 2 - 0.006], { ...DRESSED, bevel: 0.03, chips: 0.05 }, 5300 + step_ * 20 + part * 2 + side);
    }
  }
  const smooth: BlockStyle = { bevel: 0.018, spacing: 0.02, lumps: 0.005, lumpMetres: 0.3, chips: 0.022, chipMetres: 0.09, bevelSteps: 3 };
  put(fine, [0, y + 0.08, 0], [2.3, 0.16, 1.08], { ...smooth, bevel: 0.03 }, 5400);
  put(fine, [0, y + 0.45, 0], [2.08, 0.62, 0.86], smooth, 5401);
  put(fine, [0, y + 0.8, 0], [2.24, 0.1, 1.02], { ...smooth, bevel: 0.03 }, 5402);
  // Pilasters and panels round the chest, with a carved ring in each.
  for (const side of [-1, 1]) {
    for (let index = 0; index < 5; index += 1) put(fine, [-0.98 + index * 0.49, y + 0.45, side * 0.445], [0.1, 0.6, 0.05], { ...smooth, bevel: 0.012 }, 5410 + index);
    for (let index = 0; index < 4; index += 1) {
      const at = frame.clone().multiply(new Matrix4().makeRotationY(side > 0 ? 0 : Math.PI).setPosition(-0.735 + index * 0.49, y + 0.45, side * 0.437));
      ringKnot(fine, at, 0.155, 0.013, 5430 + index);
    }
  }
  for (const end of [-1, 1]) {
    ringKnot(fine, frame.clone().multiply(new Matrix4().makeRotationY(end * Math.PI / 2).setPosition(end * 1.045, y + 0.45, 0)), 0.23, 0.018, 5440);
  }
  // The lid: a low hipped roof in two halves, slid out of true.
  const lid = frame.clone().multiply(new Matrix4().makeRotationY(0.09)).multiply(moved(0.07, y + 0.85, 0.06));
  addBlock(fine, lid.clone().multiply(moved(0, 0.055, 0)), [2.36, 0.11, 1.1], { ...smooth, bevel: 0.024 }, 5450);
  for (const side of [-1, 1]) {
    const slab = lid.clone().multiply(new Matrix4().makeRotationX(side * 0.42).setPosition(0, 0.175, side * 0.255));
    addBlock(fine, slab, [2.2, 0.13, 0.56], smooth, 5452 + side);
  }
  const ridge = [-1.08, -0.6, 0, 0.6, 1.08].map((at) => new Vector3(at, 0.305, 0).applyMatrix4(lid));
  addTube(fine, ridge, () => 0.05, { around: 12, lumps: 0.006, lumpMetres: 0.1, tone: 0.7 }, 5460);
  for (const side of [-1, 1]) {
    const face = lid.clone().multiply(new Matrix4().makeRotationX(side * 0.42).setPosition(0, 0.175, side * 0.255)).multiply(new Matrix4().makeRotationX(side > 0 ? -Math.PI / 2 : -Math.PI / 2)).multiply(moved(0, 0, 0.066));
    for (const at of [-0.72, 0, 0.72]) ringKnot(fine, face.clone().multiply(moved(at, 0, 0)), 0.17, 0.014, 5470 + side);
  }
}

/** Ferns and low leaves in the only light there is. */
function greenery(stage: SceneStage): void {
  const random = new Random(57);
  const [ferns, herbs]: [Plant[], Plant[]] = [[], []];
  for (let index = 0; index < 90; index += 1) {
    const angle = random.between(0, Math.PI * 2);
    const away = random.next() ** 0.6 * 1.75;
    const [x, z] = [-1.75 + Math.cos(angle) * away, -6.1 + Math.sin(angle) * away];
    const plant = { at: [x, soilHeight(x, z) - 0.01, z] as Triple, size: random.between(0.45, 1.05), turn: random.between(0, 6), tilt: [random.around(0.25), random.around(0.25)] as const };
    if (index % 5 === 0) ferns.push(plant);
    else herbs.push(plant);
  }
  plantUndergrowth(stage, 'fern', ferns, { dark: [0.02, 0.05, 0.015], light: [0.1, 0.19, 0.05], through: [0.12, 0.26, 0.05] }, 58);
  plantUndergrowth(stage, 'herb', herbs, { dark: [0.02, 0.05, 0.02], light: [0.09, 0.17, 0.06], through: [0.1, 0.22, 0.05] }, 59);
}

async function light(stage: SceneStage, iron: Sculpture, wax: Sculpture): Promise<void> {
  const glows: Glow[] = [];
  const cluster = (at: Triple, talls: readonly number[], strength: number, casts: boolean, seed: number, lamp: Triple = [at[0], at[1] + 0.42, at[2] + 0.05]): void => {
    for (const [index, tall] of talls.entries()) {
      const angle = index * 2.4 + seed;
      const out = index === 0 ? 0 : 0.05 + 0.028 * index;
      candle(stage, wax, [at[0] + Math.cos(angle) * out, at[1], at[2] + Math.sin(angle) * out * 0.8], tall, seed * 20 + index, 0.028);
    }
    if (strength > 0) stage.lamp('#ff9d55', strength, lamp, casts);
    glows.push({ at: [at[0], at[1] + 0.2, at[2]], colour: '#ff9548', strength: 0.014, core: 0.16, reach: 0.9 });
  };
  cluster([-0.72, 0.35, -5.35], [0.3, 0.2, 0.14, 0.24, 0.09, 0.17], 5, true, 3);
  cluster([1.72, 0.18, -5.0], [0.24, 0.13, 0.19, 0.08], 5, false, 7, [1.95, 0.75, -5.4]);
  cluster([2.0, 0.53, -6.3], [0.26, 0.17, 0.1], 0, false, 11);
  cluster([-1.62, 0.1, -10.0], [0.3, 0.2, 0.26, 0.12], 0, false, 13);
  cluster([1.85, 0.1, -10.0], [0.22, 0.28, 0.14], 11, false, 17, [0.1, 0.8, -9.3]);

  // Someone has set candles down by the near pillar, and they show its stone.
  cluster([-1.96, Math.max(floorHeight(-1.96, -1.05), 0.02) + 0.015, -1.05], [0.26, 0.17, 0.21, 0.1], 4.5, false, 19, [-1.7, 0.8, -0.35]);

  // A fire basket on three legs, against the left wall.
  const brazier = [-4.14, 1.02, -1.5] as const;
  cresset(stage, brazier, 0.27);
  for (let leg = 0; leg < 3; leg += 1) {
    const angle = leg / 3 * Math.PI * 2 + 0.5;
    addTube(iron, curve([[brazier[0] + Math.cos(angle) * 0.25, 1.05, brazier[2] + Math.sin(angle) * 0.25], [brazier[0] + Math.cos(angle) * 0.13, 0.55, brazier[2] + Math.sin(angle) * 0.13], [brazier[0] + Math.cos(angle) * 0.36, 0.02, brazier[2] + Math.sin(angle) * 0.36]], 6), () => 0.017, { around: 8 }, 5500);
  }
  for (const [dx, dz, tall, seed] of [[-0.06, 0, 0.46, 3], [0.06, -0.03, 0.66, 15]] as const) flame(stage, [brazier[0] + dx, brazier[1] - 0.05, brazier[2] + dz], tall, FIRE, seed);
  stage.lamp('#ff9850', 12, [brazier[0] + 0.1, brazier[1] + 0.4, brazier[2] + 0.05]);
  glows.push({ at: [brazier[0], brazier[1] + 0.25, brazier[2]], colour: '#ff8c40', strength: 0.06, core: 0.3, reach: 1.7 });

  // Moonlight through the break.
  const towards = [HOLE[0] - AIM[0], HOLE[1] - AIM[1], HOLE[2] - AIM[2]] as const;
  stage.sky('#5b92b8', '#335a74', '#1a2c36', 0.72);
  stage.sun('#b7dcff', 6, towards, [AIM[0], 2, AIM[2]], 12, 2);
  stage.lamp('#8ec4e6', 7, [HOLE[0] + 0.4, 3.4, HOLE[2] + 0.4], false);
  stage.lamp('#9bcbea', 17, [-0.3, 2.5, 2.3], false);
  stage.lamp('#8fc4e8', 14, [2.7, 2.7, 0.3], false);
  stage.haze('#16303c', 0.022, 0.02, 3);
  flakes(stage, 90, 3, 10, 0.006, [0.6, 0.8, 1], 7);
  stage.compose({
    exposure: 1.42, occlusionSamples: 8, occlusionScale: 0.6, shadows: [0.9, 1, 1.05], highlights: [1, 1, 1], lift: [0.004, 0.011, 0.018], contrast: 1.08, saturation: 1.05,
    bloom: 0.1, bloomThreshold: 1.2, occlusionMetres: 0.35, occlusion: 0.9, vignette: 0.32
  }, {
    glows, mist: { colour: '#5d8191', density: 0.09, height: 0.34, banks: 0.55 },
    shafts: [MOONBEAM]
  });
}
