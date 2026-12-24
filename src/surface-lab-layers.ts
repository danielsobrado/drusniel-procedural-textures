import * as THREE from 'three/webgpu';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { float, mix, normalViewGeometry, positionWorldDirection, smoothstep, uv, vec3 } from 'three/tsl';
import type { BakedSurface } from './surface';
import {
  LAYER_IDS, LAYER_SET_IDS, bakeLayerTextures, bakedInputs, dressSurface, layerSet,
  type DressedSurface, type LayerId, type LayerTextures, type LayerUse, type SurfaceInputs
} from './layers';
import type { Float, Vec2, Vec3 } from './surface/nodes/types';

export interface LayerView {
  layers: LayerUse[];
  /** `metal` swaps the baked albedo for plain steel, which rust needs. */
  metal?: boolean;
  /** Replaces the bake by a host's own nodes: a plain colour and a normal it has already bent. */
  plain?: boolean;
  camera?: 'whole' | 'close' | 'top' | 'far';
}

/** Metres, seen from the side: floor, wall, slope and a flat top, then down the back. Corners are rounded. */
const PROFILE: ReadonlyArray<readonly [z: number, y: number]> = [
  [1.7, 0], [0.45, 0], [0.45, 1.05], [-0.25, 1.55], [-1.0, 1.55], [-1.0, 0]
];
const CORNER = 0.035;
const WIDTH = 2.5;
const CAMERAS = {
  whole: { from: [0.75, 1.95, 3.05], to: [0, 0.68, 0.2], fov: 38 },
  close: { from: [0.45, 1.75, 1.35], to: [0, 0.98, 0.25], fov: 38 },
  top: { from: [0.3, 2.2, 0.75], to: [0, 1.4, -0.3], fov: 38 },
  far: { from: [5, 5, 16], to: [0, 0.7, 0], fov: 30 }
} as const;

function profilePoints(): THREE.Vector2[] {
  const points: THREE.Vector2[] = [];
  PROFILE.forEach(([z, y], index) => {
    const here = new THREE.Vector2(z, y);
    const before = PROFILE[index - 1];
    const after = PROFILE[index + 1];
    if (before === undefined || after === undefined) { points.push(here); return; }
    const from = new THREE.Vector2(...before).sub(here).normalize().multiplyScalar(CORNER).add(here);
    const to = new THREE.Vector2(...after).sub(here).normalize().multiplyScalar(CORNER).add(here);
    points.push(...new THREE.QuadraticBezierCurve(from, here, to).getPoints(8));
  });
  return points;
}

/** The profile pulled sideways, with coordinates in metres. */
function shape(): THREE.BufferGeometry {
  const points = profilePoints();
  const position: number[] = [];
  const at: number[] = [];
  const index: number[] = [];
  let length = 0;
  points.forEach((point, row) => {
    if (row > 0) length += point.distanceTo(points[row - 1]!);
    for (const side of [-0.5, 0.5]) {
      position.push(side * WIDTH, point.y, point.x);
      at.push(side * WIDTH + WIDTH, length);
    }
    if (row > 0) {
      const base = row * 2;
      index.push(base - 2, base - 1, base, base - 1, base + 1, base);
    }
  });
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(at, 2));
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  return geometry;
}

/** A round post with a rounded shoulder and a flat top, its coordinates in metres. */
function postShape(): THREE.BufferGeometry {
  const radius = 0.2;
  const shoulder = 0.05;
  const height = 0.8;
  const outline = new THREE.Path().moveTo(radius, 0).lineTo(radius, height - shoulder);
  outline.quadraticCurveTo(radius, height, radius - shoulder, height);
  const side = new THREE.LatheGeometry(outline.getPoints(10), 64);
  const wrapped = side.getAttribute('uv');
  for (let vertex = 0; vertex < wrapped.count; vertex += 1) {
    const position = side.getAttribute('position');
    const reach = Math.hypot(position.getX(vertex), position.getZ(vertex));
    wrapped.setXY(vertex, wrapped.getX(vertex) * Math.PI * 2 * radius, position.getY(vertex) + radius - reach);
  }
  const top = new THREE.CircleGeometry(radius - shoulder, 64).rotateX(-Math.PI / 2).translate(0, height, 0);
  const flat = top.getAttribute('uv');
  for (let vertex = 0; vertex < flat.count; vertex += 1) {
    flat.setXY(vertex, top.getAttribute('position').getX(vertex), -top.getAttribute('position').getZ(vertex));
  }
  return mergeGeometries([side, top]);
}

/** The scene in which surfaces are judged under run-time layers. */
export class LayerStage {
  public readonly scene = new THREE.Scene();
  public readonly camera = new THREE.PerspectiveCamera(38, 1, 0.05, 60);
  public readonly ids = LAYER_IDS;
  public readonly sets = LAYER_SET_IDS;
  public readonly layerSet = layerSet;
  public dressed: DressedSurface | null = null;
  private readonly material = new THREE.MeshStandardNodeMaterial();
  private controls: OrbitControls | null = null;

  private constructor(private readonly textures: LayerTextures, renderer: THREE.WebGPURenderer) {
    const walls = new THREE.Mesh(shape(), this.material);
    // A post beside the wall shows what curved surfaces make of the projection.
    const post = new THREE.Mesh(postShape(), this.material);
    post.position.set(0.72, 0, 1.0);
    const sun = new THREE.DirectionalLight('#ffeed8', 2.7);
    sun.position.set(-2.6, 3.6, 2.9);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    sun.shadow.bias = -0.0005;
    sun.shadow.normalBias = 0.01;
    Object.assign(sun.shadow.camera, { left: -2.5, right: 2.5, top: 2.5, bottom: -2.5, near: 0.5, far: 10 });
    for (const mesh of [walls, post]) {
      mesh.castShadow = true;
      mesh.receiveShadow = true;
    }
    this.scene.add(walls, post, sun);
    this.lightSky(renderer);
  }

  public static async create(renderer: THREE.WebGPURenderer): Promise<LayerStage> {
    return new LayerStage(await bakeLayerTextures(renderer), renderer);
  }

  public show(surface: BakedSurface, { layers, metal = false, plain = false, camera = 'whole' }: LayerView): void {
    const at = (uv() as Vec2).div(surface.tileMetres) as Vec2;
    const inputs: SurfaceInputs = plain
      ? { color: vec3(0.45, 0.42, 0.38) as Vec3, normal: normalViewGeometry as Vec3 }
      : bakedInputs(surface, at);
    if (metal) {
      inputs.color = vec3(0.33, 0.34, 0.36) as Vec3;
      inputs.metalness = float(1) as Float;
      inputs.roughness = float(0.42) as Float;
    }
    this.dressed = dressSurface(inputs, { layers, textures: this.textures });
    this.dressed.applyTo(this.material);
    this.aim(camera);
  }

  public update(): void { this.controls?.update(); }

  /** Fills a fieldset with a set chooser and an amount slider for each layer. */
  public connect(form: HTMLElement, canvas: HTMLElement, onView: (view: LayerView | null) => void): void {
    this.controls = new OrbitControls(this.camera, canvas);
    this.controls.target.set(...CAMERAS.whole.to);
    this.controls.enabled = false;
    const sliders = document.createElement('div');
    const choose = document.createElement('select');
    choose.setAttribute('aria-label', 'Layer set');
    choose.append(new Option('No layers, flat', ''), new Option('Bare shape', 'bare'));
    for (const id of LAYER_SET_IDS) choose.append(new Option(id, id));
    choose.append(new Option('All layers, by hand', 'all'));
    choose.addEventListener('change', () => {
      sliders.replaceChildren();
      this.controls!.enabled = choose.value !== '';
      if (choose.value === '') { onView(null); return; }
      const layers = choose.value === 'bare' ? [] : choose.value === 'all'
        ? LAYER_IDS.map((layer) => ({ layer, amount: 0 }) as LayerUse)
        : layerSet(choose.value);
      onView({ layers });
      for (const { layer } of layers) sliders.append(this.slider(layer));
    });
    form.append(choose, sliders);
  }

  private slider(layer: LayerId): HTMLLabelElement {
    const amount = this.dressed!.uniforms[layer]!.amount!;
    const input = Object.assign(document.createElement('input'), { type: 'range', min: '0', max: '1', step: '0.01' });
    input.value = String(amount.value);
    input.addEventListener('input', () => { amount.value = input.valueAsNumber; });
    const label = document.createElement('label');
    label.append(layer, input);
    return label;
  }

  private aim(name: keyof typeof CAMERAS): void {
    const { from, to, fov } = CAMERAS[name];
    this.camera.fov = fov;
    this.camera.position.fromArray(from);
    this.camera.lookAt(new THREE.Vector3().fromArray(to));
    this.camera.updateProjectionMatrix();
  }

  private lightSky(renderer: THREE.WebGPURenderer): void {
    const height = positionWorldDirection.y;
    const above = mix(vec3(0.62, 0.68, 0.74), vec3(0.2, 0.33, 0.55), smoothstep(0, 0.6, height));
    const sky = mix(vec3(0.2, 0.18, 0.15), above, smoothstep(-0.04, 0.02, height));
    const material = new THREE.MeshBasicNodeMaterial({ side: THREE.BackSide });
    material.colorNode = sky;
    const dome = new THREE.Mesh(new THREE.SphereGeometry(20, 32, 16), material);
    const room = new THREE.Scene();
    room.add(dome);
    const generator = new THREE.PMREMGenerator(renderer);
    this.scene.environment = generator.fromScene(room).texture;
    this.scene.environmentIntensity = 0.75;
    this.scene.background = new THREE.Color('#9aa5ad');
  }
}
