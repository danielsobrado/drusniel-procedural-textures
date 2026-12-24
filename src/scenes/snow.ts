import { Matrix4 } from 'three/webgpu';
import { float, mix, smoothstep, vec3 } from 'three/tsl';
import { carved, cloud, cover, drift, ground, piece, worldNormal, wrapped } from './layers';
import { Random, fractal, smoothstep as step } from './noise';
import { Sculpture, addBlock, addStone, terrain } from './shapes';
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

/** Snow banks up on the windward side of a rock and is scoured out close against it. */
function banked(rocks: readonly Rock[]): (x: number, z: number) => number {
  return (x, z) => {
    let height = swell(x, z);
    for (const rock of rocks) {
      const [dx, dz] = [x - rock.x, z - rock.z];
      const distance = Math.hypot(dx, dz) / rock.radius;
      if (distance < 3.5) height += (step(3.3, 1.25, distance) * 0.2 - step(1.35, 0.9, distance) * 0.12) * rock.radius * (1 - 0.16 * dx / rock.radius);
    }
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
  const lie = banked(rocks);
  const white = ground(drifted, 0.9);
  white.colour = mix(white.colour, white.colour.mul(vec3(0.93, 0.97, 1.02)), smoothstep(float(0.1), float(0.6), cloud(0.5))) as typeof white.colour;
  stage.add(terrain({ x: [-16, 18], z: [-26, 0.5] }, 1200, 1100, lie, 1.8), white);

  const stones = new Sculpture();
  for (const [index, rock] of rocks.entries()) {
    addStone(stones, [rock.x, lie(rock.x, rock.z) + rock.radius * 0.24, rock.z], rock.radius, 80, index + 311, rock.flatness);
  }
  const random = new Random(88);
  for (let index = 0; index < 12; index += 1) {
    const [x, z] = [random.between(-10, 12), random.between(-14, -2)];
    addStone(stones, [x, lie(x, z), z], random.between(0.01, 0.04), 8, index + 500);
  }
  const bare = wrapped(crag, 1.5, 1.4);
  // Snow lies where the rock faces up, thinning out over its own roughness.
  const resting = smoothstep(float(0.5), float(0.92), worldNormal.y.add(cloud(2.4, 5).mul(0.32)).add(drift(11).mul(0.06)));
  const cap = wrapped(drifted, 0.8);
  stage.add(stones.geometry(), cover(bare, cap, resting, 0.09));

  const trunk = new Sculpture();
  const foot = stage.strike(1590, 690, swell);
  const log = new Matrix4().makeRotationZ(0.14).setPosition(foot.x - 1.6, foot.y + 0.62, foot.z);
  addBlock(trunk, log, [8.4, 0.56, 0.56], { bevel: 0.27, bevelSteps: 10, spacing: 0.06, lumps: 0.03, lumpMetres: 0.5, chips: 0, chipMetres: 1 }, 71);
  const prop = new Matrix4().setPosition(foot.x, foot.y + 0.1, foot.z);
  addBlock(trunk, prop, [0.17, 1.4, 0.17], { bevel: 0.07, spacing: 0.08, lumps: 0.02, lumpMetres: 0.3, chips: 0, chipMetres: 1 }, 72);
  const bark = carved(timber, 1.5);
  bark.colour = bark.colour.mul(piece.x.mul(0.3).add(0.4));
  stage.add(trunk.geometry(), cover(bark, wrapped(drifted, 0.6), smoothstep(float(0.55), float(0.9), worldNormal.y.add(cloud(3).mul(0.2))), 0.1));

  stage.sky('#74a6dc', '#e9dccf', '#b9bfc8', 0.85, { colour: '#ffe2bd', direction: [0.9, 0.35, -0.8], strength: 0.7, tightness: 5 }, { colour: '#f1dfd2', amount: 0.7 });
  stage.sun('#ffedd6', 3.6, [0.72, 0.42, -0.62], [1.5, 0.5, -7], 12, 2.5);
  stage.haze('#e6d6c8', 0.012, 0.15, 5);
  stage.compose({ exposure: 0.86, shadows: [0.94, 1, 1.05], highlights: [1.01, 1, 0.98], contrast: 1.08, saturation: 1, bloom: 0.1, bloomThreshold: 1.6, occlusionMetres: 0.4, occlusion: 0.7, vignette: 0.12 });
}
