import { Mesh, MeshBasicNodeMaterial, PlaneGeometry, Vector3 } from 'three/webgpu';
import { float, smoothstep, uv, vec3 } from 'three/tsl';
import type { Float, Vec2, Vec3 } from '../surface/nodes/types';
import { cloud } from './layers';
import { facets, fractal, noise, smoothstep as step } from '../shapes/noise';
import type { Sculpture } from '../shapes/sculpture';
import type { SceneStage, Triple } from './stage';

export interface Stack {
  /** Middle of its foot, at the level of still water. */
  at: Triple;
  /** Half widths along x and z, and height over the water. */
  reach: readonly [number, number];
  tall: number;
  /** How far the top stands from the foot, and what share of its girth is left there. */
  lean: readonly [number, number];
  top: number;
  /** Metres from one bed of the rock to the next. */
  bed: number;
  spacing: number;
}

/** A pillar the sea has cut from a cliff: one mass, bedded in level courses that weather back unequally, split by a few great joints and undercut at the tide. */
export function addSeaStack(into: Sculpture, stack: Stack, seed: number): void {
  const { at: [cx, cy, cz], reach: [rx, rz], tall, lean, top, bed, spacing } = stack;
  const around = Math.max(48, Math.round(Math.PI * (rx + rz) / spacing));
  const [sink, caps] = [2.5, 22];
  const rows = Math.round((tall + sink) / spacing);
  const place = seed * 2.7;
  const [first, start] = [into.vertexCount, into.indexCount];
  const weld: number[] = [];
  const [along, up, point] = [new Vector3(), new Vector3(0, 1, 0), new Vector3()];
  /** Beds dip a little to one side. */
  const course = (y: number, dx: number, dz: number): readonly [number, number] => {
    const high = (y + dx * rx * 0.16 + dz * rz * 0.1) / bed + noise(y / bed * 0.35, 1, 0, seed + 1) * 1.1 + 60;
    return [Math.floor(high), high - Math.floor(high)];
  };
  const shoulder = (dx: number, dz: number): number => tall * (0.86 + 0.24 * fractal(dx * 1.1 + place, 2, dz * 1.1, seed + 3, 2) + 0.05 * facets(dx * 3, 1, dz * 3, seed + 4, 0.05));
  for (let row = 0; row <= rows + caps; row += 1) {
    const inwards = Math.max(row - rows, 0) / caps;
    for (let turn = 0; turn <= around; turn += 1) {
      const angle = turn / around * Math.PI * 2;
      const [dx, dz] = [Math.cos(angle), Math.sin(angle)];
      const crown = shoulder(dx, dz);
      const y = -sink + (crown + sink) * Math.min(row / rows, 1);
      const t = Math.max(y, 0) / tall;
      const [layer, within] = course(y, dx, dz);
      const [px0, pz0] = [dx * rx, dz * rz];
      const hard = noise(layer * 3.7, 5, 0, seed + 5);
      // A hard bed stands out as a ledge, its upper edge worn round; soft ones have gone back under it.
      const ledge = (hard * 0.5 + 0.1) * step(0, 0.07, within) * step(1, 0.93, within) * (0.6 + 1.1 * fractal(px0 * 0.3, layer, pz0 * 0.35, seed + 6, 2));
      const outline = 1 + 0.32 * fractal(dx * 0.9 + place, t * 1.1, dz * 0.9, seed + 7, 2) + 0.09 * facets(dx * 1.5 + place, y / tall * 3.6, dz * 1.5, seed + 8, 0.03);
      const foot = 0.2 * step(5, 1.6, y) - 0.27 * step(2, 0.7, y) * step(-1.6, 0.2, y) + 0.12 * step(0, -1.5, y);
      const girth = (1 - (1 - top) * t ** 0.85) * outline + foot * Math.min(4 / tall + 0.6, 1);
      const [px, pz] = [dx * rx * girth, dz * rz * girth];
      // A joint wanders, steps aside from bed to bed, and closes up for a stretch.
      const strayed = angle + 1.1 * fractal(y / bed * 0.17, 7, place, seed + 14, 3) + 0.35 * noise(layer * 2.3, 9, 0, seed + 15);
      const [jx, jz] = [Math.cos(strayed), Math.sin(strayed)];
      const gape = step(-0.04, 0.22, fractal(dx * 0.8, y / bed * 0.3, dz * 0.8 + place, seed + 16, 2));
      const joint = Math.exp(-((fractal(jx * 1.4 + place, y * 0.05, jz * 1.4, seed + 9, 2) / (0.03 + 0.03 * gape)) ** 2)) * gape;
      const scars = facets(px * 0.5 + place, y * 0.7, pz * 0.5, seed + 10, 0.012) * 0.75 + facets(px * 1.5, y * 2.1, pz * 1.5 + place, seed + 11, 0.015) * 0.13 + fractal(px * 2.6, y * 3.6, pz * 2.6, seed + 12, 3) * 0.035;
      const size = Math.min(Math.max((rx + rz) / 6, 0.62), 1.4);
      const out = (ledge * 0.95 + scars - joint * 0.5) * size;
      const share = 1 - inwards;
      const [x, z] = [(px + dx * out) * share, (pz + dz * out) * share];
      const lift = inwards > 0 ? (0.5 * inwards ** 0.6 + 0.35 * fractal(x * 0.6, 3, z * 0.6, seed + 13, 3)) * size + (tall * 0.93 - crown) * step(0, 0.75, inwards) : 0;
      point.set(cx + x + lean[0] * t, cy + y + lift, cz + z + lean[1] * t);
      along.set(-dz, 0, dx);
      into.vertex(point, [angle * (rx + rz) / 2, y], along, up, [hard * 0.5 + 0.5, joint, y, inwards], [angle, y, tall, inwards]);
      weld.push(row === rows + caps ? -1 : row * 4096 + turn % around);
      if (row === rows + caps || turn === around) continue;
      const a = first + row * (around + 1) + turn;
      into.quad(a, a + around + 1, a + around + 2, a + 1);
    }
  }
  into.smooth(first, start, weld);
}

/** Water thrown up where a wave has struck: a torn fan of spray that thins as it rises and drifts off to one side. */
export function burst(stage: SceneStage, foot: Triple, wide: number, high: number, drift: number, amount: number, seed: number): void {
  const material = new MeshBasicNodeMaterial({ transparent: true, depthWrite: false, fog: false });
  const at = uv() as unknown as Vec2;
  const x = at.x.sub(0.5).sub(at.y.pow(1.4).mul(drift)).mul(2);
  // Everything in it has flown out from the foot, so its streaks fan from there.
  const fan = x.div(at.y.mul(0.75).add(0.32));
  const pulse = stage.clock.mul(0.35);
  const streaks = cloud(1, seed, vec3(fan.mul(wide * 1.1), at.y.mul(high * 0.55).sub(pulse), seed) as unknown as Vec3);
  const puffs = cloud(1, seed + 7, vec3(x.mul(wide * 0.9), at.y.mul(high * 1.6).sub(pulse), seed + 3) as unknown as Vec3).add(cloud(2.6, seed + 9, vec3(x.mul(wide), at.y.mul(high * 1.5).sub(pulse), seed) as unknown as Vec3).mul(0.5));
  const crest = float(0.62).add(cloud(1, seed + 13, vec3(x.mul(wide * 0.7), seed, 2) as unknown as Vec3).mul(0.75));
  // Drops, not smoke: the sheet breaks up into grains that are finer the further they have flown.
  const grain = cloud(5, seed + 17, vec3(fan.mul(wide * 0.9), at.y.mul(high * 0.8).sub(pulse), seed + 5) as unknown as Vec3).mul(0.75).add(cloud(15, seed + 19, vec3(x.mul(wide * 0.7), at.y.mul(high * 0.9).sub(pulse), seed + 6) as unknown as Vec3).mul(at.y.mul(1.3).add(0.4)));
  const body = smoothstep(float(0.2), float(0.95), crest.sub(at.y).mul(1.35).add(streaks.mul(0.5)).add(puffs.mul(0.95)).add(grain).sub(fan.abs().pow(2).mul(0.75))) as unknown as Float;
  material.colorNode = vec3(0.86, 0.84, 0.8).mul(puffs.mul(0.3).add(0.95));
  // Its foot is as ragged as its crest, or the sheet it is painted on would show as a straight line on the water.
  const hem = smoothstep(float(0.02), float(0.2), at.y.sub(streaks.mul(0.09).add(grain.mul(0.05)).add(0.06).max(0)));
  material.opacityNode = body.mul(hem).mul(smoothstep(float(1), float(0.45), at.y)).mul(smoothstep(float(1), float(0.7), at.x.sub(0.5).abs().mul(2))).mul(smoothstep(float(0), float(0.38), at.y.add(puffs.mul(0.16)))).mul(amount);
  const mesh = new Mesh(new PlaneGeometry(wide, high), material);
  mesh.position.set(foot[0], foot[1] + high / 2, foot[2]);
  stage.face(mesh);
}
