import * as THREE from 'three/webgpu';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { float, positionLocal, texture, uv, vec3 } from 'three/tsl';
import { runNumericChecks, type NumericCheck } from './surface-lab-checks';
import { LayerStage, type LayerView } from './surface-lab-layers';
import { SURFACE_PRESET_GROUPS, SURFACE_PRESET_IDS, SurfaceBaker, surfacePreset, type BakedSurface } from './surface';

const REPEATS = 2;
const SEGMENTS = 384;
const GLOW_INTENSITY = 2.5;
const MAP_NAMES = ['color', 'normal', 'arm', 'masks'] as const;
type MapName = (typeof MAP_NAMES)[number];

interface SurfaceLab {
  presets: readonly string[];
  show(id: string, size?: number, seed?: number): Promise<{ milliseconds: number; kernels: number }>;
  /** The lit surface drawn off screen, as a PNG data URL. Software WebGPU cannot present to a canvas. */
  photograph(edge: number): Promise<string>;
  /** Puts the shown surface on walls, a slope and floors under layers; null goes back to the flat plane. */
  layer(view: LayerView | null): Promise<void>;
  /** Milliseconds of GPU time a full-screen view takes, or null where the browser cannot tell. */
  time(width: number, height: number): Promise<number | null>;
  /** Shaders compiled and still in use. */
  programs(): number;
  layers: LayerStage;
  read(map: MapName): Promise<{ size: number; values: number[] }>;
  check(): Promise<NumericCheck[]>;
}

declare global {
  interface Window { ptlSurfaceLab?: SurfaceLab; }
}

function element<Type extends HTMLElement>(id: string): Type {
  const value = document.getElementById(id);
  if (value === null) throw new Error(`Surface lab page has no #${id}.`);
  return value as Type;
}

const query = new URLSearchParams(location.search);
const renderer = new THREE.WebGPURenderer({ antialias: true, forceWebGL: query.has('webgl'), trackTimestamp: query.has('time') });
await renderer.init();
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = true;
renderer.toneMapping = THREE.NeutralToneMapping;
document.body.append(renderer.domElement);
if (query.has('capture')) element('controls').hidden = true;

const scene = new THREE.Scene();
scene.background = new THREE.Color('#8d979f');
const camera = new THREE.PerspectiveCamera(32, innerWidth / innerHeight, 0.05, 50);
camera.position.set(0.2, -0.45, 2.35);
const controls = new OrbitControls(camera, renderer.domElement);
const sun = new THREE.DirectionalLight('#fff1dc', 3.6);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
sun.shadow.bias = -0.0004;
Object.assign(sun.shadow.camera, { left: -1.6, right: 1.6, top: 1.6, bottom: -1.6, near: 0.5, far: 8 });
scene.add(sun, new THREE.HemisphereLight('#c9d8ea', '#6b6255', 1.3));

const material = new THREE.MeshStandardNodeMaterial();
const layers = await LayerStage.create(renderer);
let layerView: LayerView | null = null;
const plane = new THREE.Mesh(new THREE.PlaneGeometry(2, 2, SEGMENTS, SEGMENTS), material);
plane.castShadow = true;
plane.receiveShadow = true;
scene.add(plane);

const baker = new SurfaceBaker(renderer);
let shown: BakedSurface | null = null;
let shownSize = 0;

function placeSun(degrees: number): void {
  const angle = THREE.MathUtils.degToRad(degrees);
  sun.position.set(Math.cos(angle) * 3, Math.sin(angle) * 3, 1.9);
}

function wear(surface: BakedSurface): void {
  const at = uv().mul(REPEATS);
  const arm = texture(surface.arm, at);
  const metresToWorld = 2 / (surface.tileMetres * REPEATS);
  material.colorNode = texture(surface.color, at).rgb;
  material.normalMap = surface.normal;
  surface.normal.repeat.set(REPEATS, REPEATS);
  material.aoNode = arm.r;
  material.roughnessNode = arm.g;
  material.metalnessNode = arm.b;
  const masks = texture(surface.masks, at);
  material.emissiveNode = vec3(...surface.glowColour).mul(masks.b).mul(GLOW_INTENSITY);
  const isCutout = surface.cutout;
  material.opacityNode = isCutout ? masks.a : null;
  material.alphaTest = isCutout ? 0.5 : 0;
  const height = texture(surface.arm, at).level(float(0)).a.sub(0.5).mul(surface.heightRange * metresToWorld);
  material.positionNode = vec3(positionLocal.xy, height);
  material.needsUpdate = true;
}

async function show(id: string, size = 512, seed?: number): Promise<{ milliseconds: number; kernels: number }> {
  const recipe = surfacePreset(id);
  if (seed !== undefined) recipe.seed = seed;
  const started = performance.now();
  const surface = await baker.bake(recipe, { size, anisotropy: 8 });
  wear(surface);
  const previous = shown;
  shown = surface;
  if (layerView !== null) layers.show(surface, layerView);
  shownSize = size;
  previous?.dispose();
  return { milliseconds: performance.now() - started, kernels: baker.kernelCount };
}

async function layer(view: LayerView | null): Promise<void> {
  if (view !== null && shown === null) throw new Error('No surface has been baked.');
  layerView = view;
  if (view !== null) layers.show(shown!, view);
}

function draw(): void {
  if (layerView === null) renderer.render(scene, camera);
  else renderer.render(layers.scene, layers.camera);
}

async function time(width: number, height: number): Promise<number | null> {
  const target = new THREE.RenderTarget(width, height, { type: THREE.HalfFloatType });
  layers.camera.aspect = width / height;
  layers.camera.updateProjectionMatrix();
  const samples: number[] = [];
  renderer.setRenderTarget(target);
  for (let frame = 0; frame < 60; frame += 1) {
    draw();
    const spent = await renderer.resolveTimestampsAsync(THREE.TimestampQuery.RENDER);
    if (frame >= 20 && typeof spent === 'number' && spent > 0) samples.push(spent);
  }
  renderer.setRenderTarget(null);
  target.dispose();
  samples.sort((a, b) => a - b);
  return samples[Math.floor(samples.length / 2)] ?? null;
}

async function photograph(edge: number): Promise<string> {
  const target = new THREE.RenderTarget(edge, edge, { samples: 4, colorSpace: THREE.SRGBColorSpace });
  camera.aspect = 1;
  camera.updateProjectionMatrix();
  camera.lookAt(0, 0, 0);
  layers.camera.aspect = 1;
  layers.camera.updateProjectionMatrix();
  renderer.setRenderTarget(target);
  draw();
  renderer.setRenderTarget(null);
  const pixels = await renderer.readRenderTargetPixelsAsync(target, 0, 0, edge, edge);
  target.dispose();
  const canvas = document.createElement('canvas');
  canvas.width = edge;
  canvas.height = edge;
  const context = canvas.getContext('2d');
  if (context === null) throw new Error('The browser has no 2D canvas.');
  const image = context.createImageData(edge, edge);
  // WebGL reads a target back from its bottom row up.
  const isFlipped = (renderer.backend as { isWebGLBackend?: boolean }).isWebGLBackend === true;
  for (let index = 0; index < image.data.length; index += 4) {
    const row = Math.floor(index / 4 / edge);
    const source = isFlipped ? index + (edge - 1 - 2 * row) * edge * 4 : index;
    for (let channel = 0; channel < 3; channel += 1) image.data[index + channel] = pixels[source + channel]!;
    image.data[index + 3] = 255;
  }
  context.putImageData(image, 0, 0);
  return canvas.toDataURL('image/png');
}

async function read(map: MapName): Promise<{ size: number; values: number[] }> {
  if (shown === null) throw new Error('No surface has been baked.');
  const target = (shown[map] as THREE.Texture & { renderTarget?: THREE.RenderTarget }).renderTarget;
  if (target === undefined) throw new Error('Baked map lost its render target.');
  const raw = await renderer.readRenderTargetPixelsAsync(target, 0, 0, shownSize, shownSize, MAP_NAMES.indexOf(map));
  return { size: shownSize, values: Array.from(raw, (value) => value / 255) };
}

const preset = element<HTMLSelectElement>('preset');
const seed = element<HTMLInputElement>('seed');
const light = element<HTMLInputElement>('light');
const status = element<HTMLOutputElement>('status');
for (const group of SURFACE_PRESET_GROUPS) {
  const options = document.createElement('optgroup');
  options.label = group.label;
  options.append(...group.presets.map((id) => new Option(surfacePreset(id).label, id)));
  preset.append(options);
}

async function refresh(resetSeed: boolean): Promise<void> {
  if (resetSeed) seed.value = String(surfacePreset(preset.value).seed);
  status.value = 'Baking…';
  try {
    const { milliseconds } = await show(preset.value, 1024, seed.valueAsNumber);
    status.value = `Baked in ${Math.round(milliseconds)} ms`;
  } catch (error) {
    status.value = error instanceof Error ? error.message : String(error);
  }
}

preset.addEventListener('change', () => { void refresh(true); });
seed.addEventListener('change', () => { void refresh(false); });
light.addEventListener('input', () => { placeSun(light.valueAsNumber); });
addEventListener('resize', () => {
  layers.camera.aspect = innerWidth / innerHeight;
  layers.camera.updateProjectionMatrix();
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
});

placeSun(light.valueAsNumber);
window.ptlSurfaceLab = { presets: SURFACE_PRESET_IDS, layers, show, layer, time, programs: () => renderer.info.memory.programs, photograph, read, check: () => runNumericChecks(renderer) };
if (!query.has('capture')) {
  layers.connect(element('layers'), renderer.domElement, (view) => {
    controls.enabled = view === null;
    void layer(view);
  });
  await refresh(true);
  await renderer.setAnimationLoop(() => {
    controls.update();
    layers.update();
    draw();
  });
}
