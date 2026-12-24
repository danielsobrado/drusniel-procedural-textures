import { MeshBasicNodeMaterial, Mesh, PlaneGeometry, Vector2 } from 'three/webgpu';
import { dot, float, mix, normalize, reflector, vec2, vec3 } from 'three/tsl';
import type { Float, Vec2, Vec3 } from '../surface/nodes/types';
import { cloud, drift, worldPosition } from './layers';
import type { SceneStage, Triple } from './stage';

/** Camera layer of what is drawn for the eye, but not again for the water's mirror. */
export const SUBMERGED = 1;

export interface Water {
  level: number;
  /** Its middle and its size, in metres. */
  centre: readonly [number, number];
  size: readonly [number, number];
  /** How finely the mirror is drawn, as a share of the picture. */
  sharpness: number;
  /** Ripples by the metre, how much longer they are along x, and how far they bend the picture. */
  ripples: number;
  stretch?: number;
  bend: number;
  /** What the water itself looks like from above, and how much of its bed it hides: 0 clear, 1 opaque. */
  body: Triple;
  murk: number;
  /** Light the mirror returns looking straight down. */
  least?: number;
  /** 0 where something keeps the water out, such as a boat's hull. */
  kept?: Float;
  /** Further work on the mirrored picture, given the ripple. */
  finish?: (image: Vec3, sight: Vec3, ripple: Vec2) => Vec3;
}

/** The scene's own picture in a flat sheet of water. It is drawn afresh only while the eye moves, since nothing else does. */
export function mirrored(stage: SceneStage, level: number, sharpness: number): ReturnType<typeof reflector> {
  const mirror = reflector({ resolutionScale: sharpness, bounces: false });
  mirror.reflector.getVirtualCamera(stage.camera).layers.disable(SUBMERGED);
  stage.camera.layers.enable(SUBMERGED);
  mirror.target.rotateX(-Math.PI / 2);
  mirror.target.position.y = level;
  stage.scene.add(mirror.target);
  const redraw = mirror.reflector.updateBefore.bind(mirror.reflector);
  const size = new Vector2();
  let [seen, repeats] = ['', 0];
  mirror.reflector.updateBefore = (frame) => {
    const { matrixWorld, projectionMatrix } = stage.camera;
    const now = [...matrixWorld.elements, ...projectionMatrix.elements, ...stage.renderer.getDrawingBufferSize(size).toArray()].join();
    repeats = now === seen ? repeats + 1 : 0;
    seen = now;
    return repeats > 4 ? undefined : redraw(frame);
  };
  return mirror;
}

/** Lays a sheet of still or gently moving water that mirrors the scene above it. */
export function layWater(stage: SceneStage, water: Water): Mesh<PlaneGeometry, MeshBasicNodeMaterial> {
  const { level, centre, size, ripples, stretch = 1, bend, least = 0.04 } = water;
  const mirror = mirrored(stage, level, water.sharpness);
  const { position } = stage.camera;
  const offset = vec3(position.x, position.y, position.z).sub(worldPosition).toVar();
  const sight = normalize(offset).toVar();
  const at = worldPosition.mul(vec3(1 / stretch, 1, 1)) as unknown as Vec3;
  const calm = cloud(0.13, 71, at).mul(0.8).add(0.75).clamp(0.2, 1.4);
  const ripple = vec2(
    drift(ripples, 5, at).add(drift(ripples * 2.7, 9, at).mul(0.45)), drift(ripples, 15, at).add(drift(ripples * 2.7, 19, at).mul(0.45))
  ).mul(calm).toVar() as unknown as Vec2;
  // Ripples foreshorten with distance, and smear what they mirror up and down more than across.
  const near = float(6).div(offset.length().add(6));
  let image = vec3(0) as unknown as Vec3;
  for (const [down, weight] of [[-0.8, 0.24], [0, 0.34], [0.9, 0.24], [2, 0.18]] as const) {
    const shift = ripple.mul(vec2(0.4, 1)).add(vec2(0, down * 0.35)).mul(near.mul(0.75).add(0.25)).mul(bend);
    image = image.add((mirror.sample(mirror.uvNode!.add(shift) as never).rgb as unknown as Vec3).min(6).mul(weight)) as unknown as Vec3;
  }
  image = image.toVar() as unknown as Vec3;
  if (water.finish !== undefined) image = water.finish(image, sight as unknown as Vec3, ripple);
  const facing = dot(sight, normalize(vec3(ripple.x.mul(bend * 2), 1, ripple.y.mul(bend * 2)))).clamp(0, 1);
  const glance = facing.oneMinus().pow(4).mul(0.94).add(least).clamp(0, 1).toVar() as unknown as Float;
  const share = glance.add(glance.oneMinus().mul(water.murk)).toVar();
  const body = vec3(...water.body).mul(cloud(0.5, 37).mul(0.35).add(1));
  const material = new MeshBasicNodeMaterial({ transparent: true, depthWrite: false, fog: false });
  material.colorNode = mix(body, image, glance.div(share));
  material.opacityNode = share.mul(water.kept ?? 1);
  const mesh = new Mesh(new PlaneGeometry(...size).rotateX(-Math.PI / 2).translate(centre[0], level, centre[1]), material);
  stage.put(mesh, false, false);
  mesh.layers.set(SUBMERGED);
  return mesh;
}
