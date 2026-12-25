import { BufferAttribute, BufferGeometry, Mesh, MeshStandardNodeMaterial, Vector3 } from 'three/webgpu';
import { abs, cameraPosition, cameraViewMatrix, cos, dot, float, max, mix, normalize, positionGeometry, positionWorld, sin, smoothstep, varying, vec2, vec3 } from 'three/tsl';
import type { Float, Vec2, Vec3 } from '../surface/nodes/types';
import { scatterField } from './field';
import { cloud, drift } from './layers';
import type { SceneStage, Triple } from './stage';

/** One train of waves: which way it runs, crest to crest and trough to crest in metres. */
export interface Swell { heading: number; length: number; height: number; phase: number }

export interface Sea {
  swells: readonly Swell[];
  centre: readonly [number, number];
  /** Looking down into it, and the light that comes through a crest. */
  deep: Triple;
  shallow: Triple;
  through: Triple;
  foam: Triple;
  /** Further foam at a place: about ships and rocks. 1 is unbroken white. */
  churned?: (at: Vec2) => Float;
  /** Metres by which something heavy lifts or sinks the water at a place in the world, over and above the swell. */
  pushed?: (at: Vec2) => Float;
  /** 1 where a hull keeps the water out. */
  kept?: (at: Vec2) => Float;
  /** Direction to the sun. */
  sun: Triple;
}

const GRAVITY = 9.81;
const RINGS = 310;
const SECTORS = 420;
const [NEAREST, FURTHEST] = [0.35, 420];
const waveNumber = (length: number): number => Math.PI * 2 / length;
const pace = (length: number): number => Math.sqrt(GRAVITY * waveNumber(length));

/** Height of the sea over a place, as the water's own shader has it. */
export function surge(swells: readonly Swell[], x: number, z: number, seconds: number): number {
  // Water moves sideways as it rises, so the place it came from has to be found first.
  let [px, pz] = [x, z];
  for (let turn = 0; turn < 3; turn += 1) {
    let [dx, dz] = [0, 0];
    for (const { heading, length, height, phase } of swells) {
      const angle = (Math.cos(heading) * px + Math.sin(heading) * pz) * waveNumber(length) - pace(length) * seconds + phase;
      dx -= Math.cos(heading) * height / 2 * Math.sin(angle);
      dz -= Math.sin(heading) * height / 2 * Math.sin(angle);
    }
    [px, pz] = [x - dx, z - dz];
  }
  let up = 0;
  for (const { heading, length, height, phase } of swells) up += height / 2 * Math.cos((Math.cos(heading) * px + Math.sin(heading) * pz) * waveNumber(length) - pace(length) * seconds + phase);
  return up;
}

/** Rings round `centre`, close together where the eye is and far apart at the horizon. */
function sheet([cx, cz]: readonly [number, number]): BufferGeometry {
  const points = new Float32Array((RINGS + 1) * SECTORS * 3);
  const indices = new Uint32Array(RINGS * SECTORS * 6);
  let at = 0;
  for (let ring = 0; ring <= RINGS; ring += 1) {
    const away = ring === 0 ? 0 : NEAREST * (FURTHEST / NEAREST) ** (ring / RINGS);
    for (let sector = 0; sector < SECTORS; sector += 1) {
      const angle = (sector + (ring % 2) * 0.5) / SECTORS * Math.PI * 2;
      points.set([cx + Math.cos(angle) * away, 0, cz + Math.sin(angle) * away], (ring * SECTORS + sector) * 3);
      if (ring === RINGS) continue;
      const next = (sector + 1) % SECTORS;
      const [a, b, c, d] = [ring * SECTORS + sector, ring * SECTORS + next, (ring + 1) * SECTORS + next, (ring + 1) * SECTORS + sector];
      indices.set([a, b, c, a, c, d], at);
      at += 6;
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(points, 3));
  geometry.setAttribute('normal', new BufferAttribute(new Float32Array(points.length).map((_, index) => index % 3 === 1 ? 1 : 0), 3));
  geometry.setIndex(new BufferAttribute(indices, 1));
  return geometry;
}

/** An open sea of rolling swells that carry foam on their crests. */
export function layOcean(stage: SceneStage, sea: Sea): Mesh {
  const { swells, centre, churned, pushed, kept } = sea;
  const rest = positionGeometry.xz as unknown as Vec2;
  const away = rest.sub(vec2(...centre)).length().toVar() as unknown as Float;
  let shift = vec3(0) as unknown as Vec3;
  for (const { heading, length, height, phase } of swells) {
    const angle = dot(rest, vec2(Math.cos(heading), Math.sin(heading))).mul(waveNumber(length)).sub(stage.clock.mul(pace(length))).add(phase);
    // A ring's own spacing cannot carry a wave much shorter than itself.
    const share = smoothstep(float(length * 9), float(length * 4.5), away).mul(height / 2);
    shift = shift.add(vec3(sin(angle).mul(-Math.cos(heading)), cos(angle), sin(angle).mul(-Math.sin(heading))).mul(share)) as unknown as Vec3;
  }
  const material = new MeshStandardNodeMaterial();
  if (pushed !== undefined) shift = shift.add(vec3(0, pushed(rest.add(shift.xz) as unknown as Vec2), 0)) as unknown as Vec3;
  material.positionNode = positionGeometry.add(shift);

  const at = varying(rest) as unknown as Vec2;
  const eye = cameraPosition.sub(positionWorld).toVar() as unknown as Vec3;
  const far = eye.length().toVar() as unknown as Float;
  let slope = vec2(0) as unknown as Vec2;
  let lift = float(0) as unknown as Float;
  let crowd = float(0) as unknown as Float;
  // Many trains seldom all crest at once: a high crest is so many times the usual rise, whatever their number.
  const tall = 2.65 * Math.sqrt(swells.reduce((sum, { height }) => sum + (height / 2) ** 2 / 2, 0));
  for (const { heading, length, height, phase } of swells) {
    const way = vec2(Math.cos(heading), Math.sin(heading));
    const angle = dot(at, way).mul(waveNumber(length)).sub(stage.clock.mul(pace(length))).add(phase).toVar();
    const steep = height / 2 * waveNumber(length);
    const share = smoothstep(float(length * 60), float(length * 14), far);
    slope = slope.sub(way.mul(sin(angle)).mul(share.mul(steep))) as unknown as Vec2;
    lift = lift.add(cos(angle).mul(height / 2)) as unknown as Float;
    crowd = crowd.add(cos(angle).mul(steep)) as unknown as Float;
  }
  let heaped = float(0) as unknown as Float;
  if (pushed !== undefined) {
    const here = positionWorld.xz as unknown as Vec2;
    heaped = pushed(here).toVar() as unknown as Float;
    slope = slope.add(vec2(pushed(here.add(vec2(0.12, 0)) as unknown as Vec2).sub(heaped), pushed(here.add(vec2(0, 0.12)) as unknown as Vec2).sub(heaped)).div(0.12)) as unknown as Vec2;
    lift = lift.add(heaped.mul(1.6)) as unknown as Float;
  }
  // Catspaws: small chop blown along the swell, stronger in some places than others.
  const run = stage.clock.mul(0.5);
  const flat = vec3(at.x.add(run), run.mul(0.35), at.y.sub(run.mul(0.6))) as unknown as Vec3;
  const gust = cloud(0.05, 31, flat).mul(0.6).add(0.75).clamp(0.25, 1.3);
  // Wavelets lie across the wind, much longer than they are deep.
  const [wx, wz] = [Math.cos(swells[0]!.heading + 0.3), Math.sin(swells[0]!.heading + 0.3)];
  const wind = vec3(flat.x.mul(wx).add(flat.z.mul(wz)), flat.y, flat.z.mul(wx).sub(flat.x.mul(wz)).mul(0.5)) as unknown as Vec3;
  const chop = (perMetre: number, offset: number, share: number): Vec2 => vec2(wx, wz).mul(drift(perMetre, offset, wind)).add(vec2(-wz, wx).mul(drift(perMetre, offset + 11, wind)).mul(0.5)).mul(share).mul(smoothstep(float(1100 / perMetre), float(200 / perMetre), far)) as unknown as Vec2;
  const ripple = chop(0.55, 1, 0.08).add(chop(1.1, 3, 0.11)).add(chop(2.6, 5, 0.13)).add(chop(6.1, 7, 0.2)).add(chop(15, 9, 0.27)).add(chop(37, 12, 0.26)).mul(gust);
  const bent = slope.add(ripple).toVar() as unknown as Vec2;
  const normal = normalize(vec3(bent.x.negate(), 1, bent.y.negate())).toVar() as unknown as Vec3;

  // Foam is a lace: whole where water has just broken, torn open into cells as it ages.
  const lace = scatterField(vec3(at.x.add(ripple.x.mul(2)).mul(2.6), run.mul(0.2), at.y.add(ripple.y.mul(2)).mul(2.6)) as unknown as Vec3).mul(0.8).add(scatterField(vec3(at.x.mul(8.3), 3.3, at.y.mul(8.3)) as unknown as Vec3).mul(0.4)).toVar();
  const patches = cloud(0.16, 41, flat);
  const breaking = smoothstep(float(0.12), float(0.42), crowd.add(patches.mul(0.42)).add(drift(1.1, 71, wind).mul(0.1)));
  const stale = smoothstep(float(0.02), float(0.6), crowd.add(patches.mul(0.7))).mul(0.42);
  // Even the whitest water has holes in it: nothing is ever covered whole.
  const torn = cloud(1.7, 45, wind).mul(0.3).add(drift(5.5, 47, flat).mul(0.16)).add(drift(19, 3, flat).mul(0.12));
  const white = max(breaking.mul(0.95), stale).max(churned?.(at) ?? 0).clamp(0, 1);
  const foam = smoothstep(float(0.94), float(1.26), white.mul(torn.add(1)).add(lace.mul(0.6))).toVar() as unknown as Float;

  // Sun behind a crest shines green through its thin top.
  const sun = new Vector3(...sea.sun).normalize();
  const sight = eye.div(far).toVar() as unknown as Vec3;
  const against = max(dot(sight, vec3(-sun.x, 0, -sun.z)), 0).pow(2);
  const thin = smoothstep(float(-0.1), float(1), lift.div(tall)).mul(max(dot(normal, sight).oneMinus(), 0).pow(1.5));
  const water = mix(vec3(...sea.deep), vec3(...sea.shallow), smoothstep(float(-0.5), float(0.9), lift.div(tall).add(patches.mul(0.3))));
  material.colorNode = mix(water, vec3(...sea.foam), foam);
  material.emissiveNode = vec3(...sea.through).mul(against.mul(0.85).add(0.15)).mul(thin).mul(foam.oneMinus());
  material.roughnessNode = mix(smoothstep(float(10), float(260), far).mul(0.2).add(0.21), float(0.85), foam);
  material.normalNode = normalize(cameraViewMatrix.transformDirection(normalize(mix(normal, normalize(normal.add(vec3(drift(5, 51, flat), 0, drift(5, 57, flat)).mul(0.5))), foam)))) as never;
  material.metalness = 0;
  if (kept !== undefined) {
    material.maskNode = kept(at).lessThan(0.5) as never;
  }
  const mesh = new Mesh(sheet(centre), material);
  mesh.userData.isBoundless = true;
  // Clear water takes no hard shadow on its skin; the light that would show one goes on down.
  stage.put(mesh, false, false);
  return mesh;
}

/** Foam thrown round something that stands in the sea: whole at its foot, thinning out over `reach` metres. */
export function collar(from: Float, reach: number, at: Vec2): Float {
  const wash = cloud(0.7, 13, vec3(at.x, 0, at.y) as unknown as Vec3);
  return smoothstep(float(reach), float(0), abs(from).add(wash.mul(reach * 0.55))) as unknown as Float;
}
