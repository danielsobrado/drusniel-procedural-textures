import { Matrix4 } from 'three/webgpu';
import { float, mix, smoothstep, vec3 } from 'three/tsl';
import { plantGrass, type Blade } from './grass';
import { cloud, cover, drift, ground, piece, worldNormal, worldPosition, wrapped } from './layers';
import { Random, fractal, ridged, smoothstep as step } from './noise';
import { Sculpture, addBoulder, addStone, terrain } from './shapes';
import type { SceneStage } from './stage';

function lie(x: number, z: number): number {
  return fractal(x * 0.18, 0, z * 0.18, 12, 3) * 0.7 + Math.max(-z - 3, 0) * 0.015 + x * 0.03;
}

/** A great boulder crusted with golden lichen, shouldering out of long meadow grass. */
export async function boulder(stage: SceneStage): Promise<void> {
  const [rock, crust, turf] = [await stage.bake('norse-boulder', 2048), await stage.bake('norse-lichen', 2048), await stage.bake('norse-turf', 1024)];
  stage.view({ position: [0, 1.45, 0], yaw: 0, pitch: -4, fov: 62 });

  const mass = new Sculpture();
  const lean = new Matrix4().makeRotationZ(0.38).multiply(new Matrix4().makeScale(2.7, 0.8, 1.2)).setPosition(2.02, -0.16, -1.75);
  addBoulder(mass, lean, 420, ([x, y, z]) => {
    const folds = ridged(x * 1.1 + 3, y * 2.4, z * 1.1, 91, 4);
    return 1 + fractal(x * 1.3, y * 1.3, z * 1.3, 95, 3) * 0.16 + (folds - 0.6) * 0.2 + fractal(x * 6, y * 6, z * 6, 97, 5, 0.55) * 0.035
      - step(-0.05, 0.12, z - 0.18 + x * 0.22 + fractal(x * 2.2, 3, 0, 99, 3) * 0.18) * 0.1;
  }, 7);
  const bare = wrapped(rock, 1.6);
  bare.colour = bare.colour.mul(cloud(1.2, 3).mul(0.5).add(0.8)).mul(mix(vec3(1.04, 0.98, 0.92), vec3(0.95, 0.99, 1.03), drift(0.9, 8).add(0.5)));
  // Rain leaves long brown runs down the bare flank.
  const runs = drift(1, 33, worldPosition.mul(vec3(1.1, 2.2, 5.5)).add(cloud(0.9, 35).mul(1.4)));
  bare.colour = bare.colour.mul(mix(vec3(1.06, 1.03, 1), vec3(0.52, 0.45, 0.39), smoothstep(float(-0.05), float(0.6), runs)));
  const gold = wrapped(crust, 1.5, 1.2);
  gold.colour = gold.colour.mul(cloud(3.5, 6).mul(0.55).add(0.82)).mul(mix(vec3(1.05, 0.98, 0.9), vec3(0.9, 1.04, 0.85), cloud(1.9, 27).add(0.4)));
  // Lichen keeps to the sunny upper shoulder and breaks into islands at its margin.
  const spread = smoothstep(float(0.62), float(0.95), worldNormal.y).mul(0.85)
    .add(cloud(1.6, 14).mul(0.5)).add(cloud(6.5, 19).mul(0.32)).add(0.12)
    .sub(smoothstep(float(-2.0), float(-1.72), worldPosition.z.add(worldPosition.x.mul(0.3)).sub(0.62).add(cloud(1.4, 23).mul(0.22))).mul(0.95));
  stage.add(mass.geometry(), cover(bare, gold, spread as never, 0.14));

  const sod = ground(turf, 1.3);
  stage.add(terrain({ x: [-24, 24], z: [-60, 1] }, 500, 500, lie, 2.4), sod);

  const random = new Random(3);
  const stones = new Sculpture();
  addStone(stones, [1.75, lie(1.75, -3.6) - 0.02, -3.6], 0.3, 90, 51, 0.7);
  for (let index = 0; index < 26; index += 1) {
    const [x, z] = [random.between(-14, 10), random.between(-34, -7)];
    const radius = random.between(0.15, 0.6);
    addStone(stones, [x, lie(x, z) + radius * 0.2, z], radius, 24, index + 60);
  }
  const mossy = wrapped(rock, 1.4);
  mossy.colour = mossy.colour.mul(piece.x.mul(0.3).add(0.55));
  stage.add(stones.geometry(), mossy);

  const blades: Blade[] = [];
  const plant = (count: number, near: number, far: number, width: number): void => {
    for (let index = 0; index < count; index += 1) {
      const z = -near - (far - near) * random.next() ** 1.3;
      const x = random.around(1) * (-z * 1.25 + 1);
      const thick = fractal(x * 0.8, 0, z * 0.8, 44, 3);
      if (random.next() > 0.75 + thick * 1.2) continue;
      // Tussocks share a height and a heading, so the field has shape and not just noise.
      const tussock = fractal(x * 2.2, 4, z * 2.2, 46, 2);
      blades.push({
        root: [x, lie(x, z) - 0.02, z], height: random.between(0.2, 0.36) * (1 + tussock * 0.8), heading: 0.5 + tussock * 3 + random.around(1.1),
        lean: random.between(0.12, 0.6), width: width * random.between(0.75, 1.3), tone: random.next()
      });
    }
  };
  plant(110000, 1.2, 9, 0.0062);
  plant(90000, 8, 34, 0.012);
  plantGrass(stage, blades, { root: [0.055, 0.17, 0.05], middle: [0.3, 0.54, 0.1], tip: [0.66, 0.84, 0.28], dry: [0.5, 0.48, 0.18], dryness: 0.08, glow: 0.75 });

  stage.sky('#3f86d8', '#d6dcc8', '#5a6a38', 0.95, { colour: '#fff0c8', direction: [-0.7, 0.5, -0.7], strength: 0.9, tightness: 5 }, { colour: '#f3ecd8', amount: 0.85 });
  stage.sun('#ffeec6', 5.4, [-0.7, 0.75, 0.42], [0.5, 0.3, -3], 8, 1.5);
  stage.haze('#a9c4b8', 0.012, 0.05, 6);
  stage.compose({ exposure: 0.8, shadows: [0.92, 1, 1.02], highlights: [1.03, 1, 0.94], contrast: 1.12, saturation: 1, occlusion: 0.5, occlusionMetres: 0.25 });
}
