import { Matrix4 } from 'three/webgpu';
import { float, mix, smoothstep, vec3 } from 'three/tsl';
import type { Float, Vec3 } from '../surface/nodes/types';
import { flakes, veil } from './air';
import { plantConifers, raiseHills } from './horizon';
import { calmed, carved, cloud, drift, ground, local, piece, raise, tinted, worldNormal, wrapped } from './layers';
import { Random, fractal, smoothstep as step } from './noise';
import { Sculpture, addBlock, addSnowCap, addStone, terrain } from './shapes';
import type { SceneStage } from './stage';

interface Rock { x: number; z: number; radius: number; flatness: number }

/** Where each rock shows in the picture, its size and how flat it lies. */
const PLACES = [
  [1758, 768, 0.47, 0.68], [1362, 742, 0.15, 0.85], [1351, 730, 0.12, 0.8], [1428, 700, 0.16, 0.6], [1416, 694, 0.13, 0.6],
  [1524, 718, 0.15, 0.45], [1490, 688, 0.42, 0.62], [700, 720, 0.45, 0.7], [900, 690, 0.5, 0.6], [330, 700, 0.4, 0.7]
] as const;

/** The open lie of the snow: long swells and wind-cut lips. */
function swell(x: number, z: number): number {
  const away = -z;
  let height = away * 0.045 - Math.max(away - 13, 0) ** 2 * 0.02 + fractal(x * 0.17, 0, z * 0.2, 71, 3, 0.45) * 0.85;
  const run = (x * 0.35 + z) * 0.5 + fractal(x * 0.35, 1, z * 0.35, 73, 3) * 1.7;
  const wave = run - Math.floor(run);
  const lens = step(0, 0.35, fractal(x * 0.3, 5, z * 0.4, 75, 2));
  height += step(0, 0.82, wave) * step(1, 0.82, wave) * lens * 0.09;
  return height + fractal(x * 1.1, 2, z * 2, 77, 4, 0.45) * 0.04;
}

/** Snow heaps against the windward side of a rock, wraps its foot, and trails away in its lee. */
function banked(rocks: readonly Rock[]): (x: number, z: number) => number {
  const wind = [-0.93, 0.36] as const;
  return (x, z) => {
    let height = swell(x, z);
    let raised = 0;
    for (const { x: cx, z: cz, radius } of rocks) {
      const [dx, dz] = [(x - cx) / radius, (z - cz) / radius];
      const away = Math.hypot(dx, dz);
      if (away > 9) continue;
      const lee = dx * wind[0] + dz * wind[1];
      const aside = Math.abs(dx * wind[1] - dz * wind[0]);
      const collar = step(2.5, 0.7, away) * (0.42 + 0.16 * lee / Math.max(away, 0.3)) * (1 + 0.5 * fractal(dx * 1.4, cx, dz * 1.4, 79, 2));
      const tail = step(-0.2, 1, lee) * step(8, 1, lee) * step(1.05 - lee * 0.07, 0.15, aside) * 0.42;
      raised = Math.max(raised, Math.max(collar, tail) * radius);
    }
    height += raised;
    return height;
  };
}

/** Wind-worked mountain snow against a pale sky, with dark stones breaking through. */
export async function snow(stage: SceneStage): Promise<void> {
  const [drifted, crag, timber] = [await stage.bake('norse-drift', 2048), await stage.bake('norse-crag', 1024), await stage.bake('norse-timber', 1024)];
  stage.view({ position: [0, 2.1, 0], yaw: 0, pitch: 3, fov: 62 });

  const rocks = PLACES.map(([pixelX, pixelY, radius, flatness]): Rock => {
    const { x, z } = stage.strike(pixelX, pixelY, swell);
    return { x, z, radius, flatness };
  });
  const foot = stage.strike(1590, 690, swell);
  const lie = banked([...rocks, { x: foot.x, z: foot.z, radius: 0.3, flatness: 1 }, { x: foot.x - 4.6, z: foot.z, radius: 0.5, flatness: 1 }]);
  // Wind has carved some reaches into ripples and left others smooth as poured cream.
  const carvedByWind = smoothstep(float(-0.1), float(0.45), cloud(0.33, 7).add(cloud(1.3, 11).mul(0.25)));
  let white = calmed(ground(drifted, 1.1), carvedByWind.mul(1.1).add(0.12) as unknown as Float);
  white = tinted(white, mix(vec3(0.9, 0.95, 1.03), vec3(1.01, 1, 0.985), smoothstep(float(-0.35), float(0.4), cloud(0.4, 3))) as unknown as Vec3);
  const soft = cloud(2.2, 21).mul(0.012).add(drift(160, 5).mul(0.0002)).add(drift(330, 9).mul(0.00015));
  white = raise({ ...white, occlusion: mix(float(1), white.occlusion, 0.5) as unknown as Float }, soft as unknown as Float);
  stage.add(terrain({ x: [-30, 32], z: [-42, 0.5] }, 1300, 1200, lie, 2.3), white);

  const stones = new Sculpture();
  const caps = new Sculpture();
  for (const [index, rock] of rocks.entries()) {
    const at = [rock.x, swell(rock.x, rock.z) + rock.radius * 0.6, rock.z] as const;
    addStone(stones, at, rock.radius, 110, index + 311, rock.flatness);
    addSnowCap(caps, at, rock.radius, 90, index + 311, rock.flatness, 0.02 + rock.radius * 0.12, 0.66);
  }
  const random = new Random(88);
  for (let index = 0; index < 9; index += 1) {
    const [x, z] = [random.between(-10, 12), random.between(-14, -2)];
    addStone(stones, [x, lie(x, z), z], random.between(0.01, 0.04), 8, index + 500);
  }
  let bare = tinted(wrapped(crag, 1.5, 1.4), cloud(2.4, 3).mul(0.6).add(1.55) as unknown as Float);
  // Rime and blown dust cling in the grain of the rock, more towards its foot.
  const rime = smoothstep(float(0.25), float(0.75), worldNormal.y.mul(0.5).add(cloud(5, 5).mul(0.5)).add(bare.height.sub(0.5).mul(-0.5)));
  bare = { ...bare, colour: mix(bare.colour, vec3(0.62, 0.66, 0.72), rime.mul(0.55)) as unknown as Vec3 };
  stage.add(stones.geometry(), bare);

  const trunk = new Sculpture();
  const tilt = new Matrix4().makeRotationZ(0.14).setPosition(foot.x - 1.6, foot.y + 0.62, foot.z);
  addBlock(trunk, tilt, [8.4, 0.5, 0.5], {
    bevel: 0.235, bevelSteps: 10, spacing: 0.03, lumps: 0.03, lumpMetres: 0.6, chips: 0.02, chipMetres: 0.3, scars: 0.012, scarMetres: 0.35, uvOffset: [0.3, 0.4]
  }, 71);
  addBlock(trunk, new Matrix4().setPosition(foot.x, foot.y + 0.1, foot.z), [0.17, 1.4, 0.17], { bevel: 0.05, spacing: 0.04, lumps: 0.02, lumpMetres: 0.3, chips: 0.01, chipMetres: 0.1 }, 72);
  // The snow lying along the log: one smooth roll, thick in places and pinched in others.
  for (let roll = 0; roll < 3; roll += 1) {
    const [middle, length, deep] = ([[-2.75, 2.7, 0.2], [0.05, 3.1, 0.24], [2.95, 2.4, 0.17]] as const)[roll]!;
    addBlock(caps, tilt.clone().multiply(new Matrix4().makeTranslation(middle, 0.2, 0)), [length, deep, 0.4], {
      bevel: deep / 2, bevelSteps: 8, spacing: 0.03, lumps: 0.045, lumpMetres: 0.7, chips: 0, chipMetres: 1
    }, 81 + roll);
  }
  let wood = carved(timber, 1.7);
  // Long weathered splits, grey on the outside and dark within.
  const along = local.x.add(drift(1.3, 7).mul(0.1));
  const split = drift(1, 51, vec3(along.mul(0.9), local.y.mul(15), piece.x.mul(20)) as unknown as Vec3).add(drift(1, 53, vec3(along.mul(3), local.y.mul(52), 3) as unknown as Vec3).mul(0.35)).toVar();
  const open = smoothstep(float(0.16), float(0.42), split);
  wood = raise(tinted(wood, mix(vec3(0.72, 0.68, 0.64), vec3(0.15, 0.13, 0.12), open) as unknown as Vec3), split.mul(-0.007) as unknown as Float);
  wood = { ...wood, colour: mix(wood.colour, vec3(0.13, 0.12, 0.115), smoothstep(float(-0.2), float(0.4), cloud(1.4, 9)).mul(0.55)) as unknown as Vec3 };
  stage.add(trunk.geometry(), wood);
  const settled = raise({ ...calmed(wrapped(drifted, 0.5), float(0.3) as unknown as Float) }, cloud(7, 13).mul(0.004) as unknown as Float);
  stage.add(caps.geometry(), { ...settled, occlusion: float(1) as unknown as Float });

  stage.sky('#5f97d6', '#e6d6c8', '#b9bfc8', 0.85, { colour: '#ffdcae', direction: [0.9, 0.35, -0.8], strength: 0.5, tightness: 6 }, { colour: '#fff1e2', shade: '#a9b6cc', amount: 0.9, seed: 2 });
  raiseHills(stage, { near: 48, far: 95, foot: -4, rise: 17, hills: 0.12, from: 62, to: -62, low: '#c9d2de', high: '#eef0f2', trees: 260, treeMetres: 8, leaf: '#26343a', seed: 51, snow: 0.35 });
  raiseHills(stage, { near: 130, far: 250, foot: 0, rise: 88, hills: 0.09, from: 62, to: -62, low: '#8f9cb0', high: '#eef1f5', trees: 420, treeMetres: 10, leaf: '#2c3c46', seed: 57, snow: 0 });
  const firs = ([[-9.5, -13, 4.6], [-7.2, -17, 5.6], [-13, -19, 6.4], [3.4, -21, 5.2], [11.5, -19, 6.1], [14.5, -23, 7]] as const).map(([x, z, tall]) => [x, lie(x, z) - 0.15, z, tall] as const);
  plantConifers(stage, firs, '#2b3b38', 61, true, 0.75, true);
  stage.sun('#ffe9cf', 3.6, [0.72, 0.42, -0.62], [1.5, 0.5, -8], 16, 2.5);
  stage.haze('#e2d8d0', 0.011, 0.02, 5, 0.7);
  veil(stage, [2, 1.7, -13.5], 34, 2.6, [0.86, 0.87, 0.9], 0.32, 5);
  veil(stage, [-3, 2.4, -19], 44, 4, [0.88, 0.88, 0.9], 0.45, 9);
  veil(stage, [4, 3.2, -30], 70, 7, [0.9, 0.88, 0.87], 0.6, 14);
  flakes(stage, 520, 1.5, 16, 0.017, [1, 1, 1], 7);
  stage.compose({ exposure: 0.86, shadows: [0.95, 1, 1.04], highlights: [1.01, 1, 0.98], contrast: 1.06, saturation: 1, bloom: 0.12, bloomThreshold: 1.4, occlusionMetres: 0.4, occlusion: 0.8, vignette: 0.12 });
}
