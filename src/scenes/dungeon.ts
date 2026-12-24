import { Matrix4 } from 'three/webgpu';
import { abs, float, mix, smoothstep, vec3 } from 'three/tsl';
import type { Float, Vec3 } from '../surface/nodes/types';
import { scatterField } from './field';
import { COLD_FIRE, FIRE, cresset, flame } from './flame';
import { calmed, carved, cloud, drift, local, mixLayers, piece, raise, tinted, worldPosition, wrapped, type Layer } from './layers';
import { Random } from './noise';
import { Sculpture, addBlock, type BlockCut, type BlockStyle } from './shapes';
import type { SceneStage } from './stage';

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

/** Builds a wall whose face looks along the matrix's +z, its lower left corner at the origin. */
function wall(
  into: Sculpture, at: Matrix4, width: number, height: number, course: number, length: number, seed: number, options: { trim?: boolean; depth?: number; spacing?: number } = {}
): void {
  const { trim = false, depth = 0.3, spacing = STYLE.spacing } = options;
  const random = new Random(seed);
  for (const [index, stone] of layCrypt(width, height, course, length, random).entries()) {
    let { x, width: run } = stone;
    if (trim) {
      run = Math.min(x + run, width) - Math.max(x, 0);
      x = Math.max(x, 0);
      if (run < 0.08) continue;
    }
    // Some joints are tight and some gape.
    const joint = random.between(0.008, 0.026);
    const matrix = at.clone().multiply(new Matrix4().makeRotationZ(random.around(0.006)).setPosition(x + run / 2, stone.y + stone.height / 2, random.around(0.016) - depth / 2));
    matrix.multiply(new Matrix4().makeRotationY(random.around(0.008)));
    const wear = random.next();
    addBlock(into, matrix, [run - joint, stone.height - joint, depth], {
      ...STYLE, spacing, bevel: 0.008 + 0.018 * wear, chips: 0.006 + 0.034 * random.next() ** 2, chipMetres: random.between(0.05, 0.12), scars: 0.009 * random.next()
    }, seed * 31 + index, stone.cut);
  }
}

/** Blocks each with its own colour, dressing, stains and broken arrises. */
function cryptStone(face: Layer): Layer {
  const [own, other] = [piece.x, piece.y];
  const third = own.mul(7.3).add(other.mul(3.1)).fract().toVar() as unknown as Float;
  let body = calmed(face, other.mul(0.9).add(0.25) as unknown as Float);
  body = tinted(body, own.mul(own).mul(0.75).add(0.42) as unknown as Float);
  body = tinted(body, mix(vec3(0.9, 0.99, 1.08), vec3(1.12, 1, 0.86), third) as unknown as Vec3);
  // Damp and soot lie in broad soft clouds that cross from stone to stone.
  const damp = smoothstep(float(-0.3), float(0.45), cloud(0.85, 4).add(cloud(3.2, 9).mul(0.35))).toVar() as unknown as Float;
  body = tinted(body, damp.mul(0.75).add(0.42) as unknown as Float);
  const runs = drift(1, 12, worldPosition.mul(vec3(8.5, 0.75, 8.5)) as unknown as Vec3).add(cloud(4, 14).mul(0.35));
  const runny = smoothstep(float(0.1), float(0.5), runs).mul(smoothstep(float(-0.1), float(0.35), cloud(1.1, 16)));
  body = tinted(body, runny.mul(-0.5).add(1) as unknown as Float);
  body = { ...body, roughness: body.roughness.sub(damp.oneMinus().mul(0.06)).sub(runny.mul(0.12)) as unknown as Float };
  // Strokes of the mason's punch, on some faces only.
  const strokes = drift(1, 31, vec3(
    worldPosition.x.add(worldPosition.z).mul(34).add(worldPosition.y.mul(26)), worldPosition.y.mul(7).sub(worldPosition.x.add(worldPosition.z).mul(5)), third.mul(40)
  ) as unknown as Vec3);
  body = raise(body, strokes.mul(smoothstep(float(0.5), float(0.85), third)).mul(0.0011) as unknown as Float);
  // Ragged spalls struck off a few faces.
  const spall = scatterField(worldPosition.mul(3.6).add(vec3(drift(7, 7), drift(7, 17), drift(7, 27)).mul(0.4)) as unknown as Vec3).add(drift(31, 7).mul(0.09));
  const flake = smoothstep(float(0.03), float(-0.04), spall).mul(smoothstep(float(0.55), float(0.3), third)).toVar();
  body = raise(tinted(body, flake.mul(0.3).mul(drift(24, 9).add(1)).add(1) as unknown as Float), flake.mul(-0.006).add(flake.mul(drift(26, 11)).mul(0.004)) as unknown as Float);
  // Only some arrises are rubbed: mostly upper ones, thinly on uprights, never all the way along.
  const ragged = cloud(11).mul(0.013).add(drift(38, 3).mul(0.006)).add(face.height.sub(0.5).mul(0.015)).toVar();
  const above = local.w.sub(local.y);
  const aside = local.z.sub(abs(local.x));
  const along = (offset: number, share: Float): Float => smoothstep(float(0.02), float(0.32), cloud(2.6, offset).add(share)) as unknown as Float;
  const lip = smoothstep(float(0.022), float(0.005), above.add(ragged)).mul(along(21, own.mul(0.9).sub(0.3) as unknown as Float));
  const upright = smoothstep(float(0.011), float(0.002), aside.add(ragged)).mul(along(25, other.mul(0.8).sub(0.55) as unknown as Float)).mul(0.7);
  const under = smoothstep(float(0.009), float(0.002), local.w.add(local.y).add(ragged)).mul(along(29, third.mul(0.6).sub(0.55) as unknown as Float)).mul(0.5);
  const rubbed = lip.max(upright).max(under).mul(smoothstep(float(0.05), float(0.02), piece.z)).toVar();
  body = mixLayers(body, { ...body, colour: body.colour.mul(0.8).add(vec3(0.27, 0.3, 0.32)) as unknown as Vec3, roughness: float(0.42) as unknown as Float }, rubbed as unknown as Float);
  // The arris falls into the joint, where dust and shadow collect.
  const deep = smoothstep(float(-0.004), float(0.012), piece.z.add(drift(22, 5).mul(0.005)));
  body = tinted(body, deep.mul(0.45).add(0.55) as unknown as Float);
  return tinted(body, smoothstep(float(-2.3), float(-0.6), piece.w).mul(0.85).add(0.15) as unknown as Float);
}

/** Shade where one wall runs into another. */
function corners(): Float {
  const { x, y, z } = worldPosition;
  const meets = (edge: number, reach: number, side: 1 | -1): Float => smoothstep(float(0), float(reach), x.sub(edge).mul(side)) as unknown as Float;
  const left = mix(float(1), meets(-2.92, 0.62, -1).mul(0.72).add(0.28), smoothstep(float(-4.2), float(-4.3), z).mul(smoothstep(float(-2.8), float(-2.95), x)));
  const recess = smoothstep(float(-1.72), float(-1.66), x).mul(smoothstep(float(-3.9), float(-5.2), z));
  const back = mix(float(1), meets(-1.68, 0.7, 1).min(meets(1.75, 0.7, -1)).mul(0.6).add(0.4), recess);
  const roof = smoothstep(float(4.5), float(3.3), y).mul(0.65).add(0.35);
  return left.mul(back).mul(roof) as unknown as Float;
}

/** A crypt wall and buttress in cold brazier light, with torchlight catching the far arrises. */
export async function dungeon(stage: SceneStage): Promise<void> {
  const [stone, loam] = [await stage.bake('norse-ashlar', 2048), await stage.bake('norse-loam', 1024)];
  stage.view({ position: [0, 1.25, 0], yaw: 0, pitch: 9.6, fov: 65 });

  const masonry = new Sculpture();
  const place = (x: number, y: number, z: number, turn = 0): Matrix4 => new Matrix4().makeRotationY(turn).setPosition(x, y, z);
  wall(masonry, place(-6.4, -1.05, -4.35), 3.6, 5.9, 0.33, 0.6, 14);
  // The buttress's stones run right through, so its arris is one solid corner.
  wall(masonry, place(-2.92, -1.05, -3.75), 1.24, 5.9, 0.37, 0.72, 26, { trim: true, depth: 1.6 });
  wall(masonry, place(-1.7, -1.05, -5.3), 3.6, 7, 0.4, 0.8, 41, { spacing: 0.02 });
  wall(masonry, place(1.75, -1.05, -5.3, -Math.PI / 2), 5.5, 5.9, 0.4, 0.75, 53, { spacing: 0.02 });
  const ceiling = new Matrix4().makeRotationX(Math.PI / 2).setPosition(-6.4, 4.45, -5.7);
  wall(masonry, ceiling, 9, 6.4, 0.75, 1.3, 67, { spacing: 0.03 });
  for (const [index, z] of [-4.95, -2.75].entries()) {
    for (let x = -6.4; x < 2.4; x += 1.15) {
      addBlock(masonry, place(x + 0.57, 4.32, z), [1.13, 0.42, 0.44], { ...STYLE, spacing: 0.025, hideBack: false, scars: 0.012 }, Math.round(x * 100) + index * 77 + 4000);
    }
  }
  const shade = corners();
  stage.add(masonry.geometry(), tinted(cryptStone(carved(stone, 1.3)), shade));
  // Mortar, set a little behind the faces.
  const backing = new Sculpture();
  const flat: BlockStyle = { bevel: 0.01, spacing: 0.4, lumps: 0, lumpMetres: 1, chips: 0, chipMetres: 1, bevelSteps: 1 };
  for (const [x, y, z, w, h, d] of [
    [-4.6, 2, -4.6, 3.6, 6.2, 0.4], [-2.3, 2, -4.6, 1.15, 6.2, 1.6], [0, 3, -5.56, 4, 8, 0.44], [2.02, 2, -2.6, 0.44, 6.2, 5.6], [-2, 4.7, -2.6, 9, 0.4, 6.4]
  ] as const) addBlock(backing, place(x, y, z), [w, h, d], flat, 3);
  let mortar = tinted(wrapped(loam, 0.9), cloud(1.6, 40).mul(0.8).add(0.75) as unknown as Float);
  mortar = tinted(mortar, vec3(0.95, 1.1, 1.15).mul(1.05) as unknown as Vec3);
  stage.add(backing.geometry(), raise(tinted(mortar, shade), cloud(13, 44).mul(0.012) as unknown as Float));

  // Cold fire hangs on the buttress, and an ordinary torch burns in the recess.
  cresset(stage, [-2.36, 3.02, -3.38], 0.2);
  flame(stage, [-2.36, 2.98, -3.38], 0.62, COLD_FIRE, 4);
  flame(stage, [-2.46, 2.98, -3.34], 0.42, COLD_FIRE, 9);
  cresset(stage, [0.55, 2.3, -4.95], 0.11);
  flame(stage, [0.55, 2.26, -4.93], 0.5, FIRE, 6);
  stage.sky('#2a6c98', '#1c4258', '#101c24', 0.62);
  stage.lamp('#7fccf2', 9, [-2.5, 3.2, -2.85]);
  stage.lamp('#7cc6ee', 15, [-4.3, 3.75, -3.35]);
  stage.lamp('#8cc8dc', 7, [-3.6, 1.6, -1.2], false);
  stage.lamp('#ffb07c', 5.5, [-0.35, 1.2, -2.7]);
  stage.lamp('#ff9a55', 5, [0.5, 2.55, -4.6]);
  stage.haze('#123c52', 0.03, 0, 2);
  stage.compose({
    exposure: 0.95, shadows: [0.74, 1, 1.04], highlights: [0.98, 1, 1.03], lift: [0.004, 0.018, 0.032], contrast: 1.08, saturation: 1.05,
    bloom: 0.26, bloomThreshold: 0.9, occlusionMetres: 0.2, occlusion: 0.9
  });
}
