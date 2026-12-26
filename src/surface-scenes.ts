import { MathUtils, Vector3, WebGPURenderer } from 'three/webgpu';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { SCENES, SCENE_GROUPS, isSceneId } from './scenes';
import { SceneStage } from './scenes/stage';

interface SurfaceScenes {
  photograph(width: number, height: number, oversample: number): Promise<string>;
  /** Turns the eye by degrees from the opening view and sets its distance as a share of the opening one, within the controls' limits. */
  orbit(turn: number, distance: number): { turn: number; distance: number };
  /** Waits until the scene is drawn as lightly as it will be. */
  settled(): Promise<void>;
  drawn(): { triangles: number; calls: number };
}

declare global {
  interface Window { ptlSurfaceScenes?: SurfaceScenes; }
}

const query = new URLSearchParams(location.search);
const isCapture = query.has('capture');
const wanted = query.get('scene') ?? 'cobble';
if (!isSceneId(wanted)) throw new Error(`Unknown scene: ${wanted}.`);

const links = document.getElementById('scenes');
if (links === null) throw new Error('The scenes page has no #scenes.');
links.hidden = isCapture;
for (const { label, scenes } of SCENE_GROUPS) {
  const row = document.createElement('div');
  const title = document.createElement('span');
  title.textContent = label;
  row.append(title);
  for (const [id, name] of Object.entries(scenes)) {
    const link = document.createElement('a');
    link.href = `?scene=${id}${query.has('webgl') ? '&webgl' : ''}`;
    link.textContent = name;
    if (id === wanted) link.setAttribute('aria-current', 'page');
    row.append(link);
  }
  links.append(row);
}

const renderer = new WebGPURenderer({ antialias: false, forceWebGL: query.has('webgl'), powerPreference: 'high-performance' });
await renderer.init();
const stage = new SceneStage(renderer);
await SCENES[wanted](stage);
if (!query.has('whole')) stage.simplify();

// The controls turn the eye to the origin as they are made, so its aim is noted first.
const { camera, orbit } = stage;
const aim = camera.position.clone().add(camera.getWorldDirection(new Vector3()).multiplyScalar(orbit.ahead));
const opening = camera.position.clone();
const controls = new OrbitControls(camera, renderer.domElement);
controls.target.copy(aim);
controls.update();
const [azimuth, polar] = [controls.getAzimuthalAngle(), controls.getPolarAngle()];
if (orbit.turn < 180) {
  controls.minAzimuthAngle = azimuth - MathUtils.degToRad(orbit.turn);
  controls.maxAzimuthAngle = azimuth + MathUtils.degToRad(orbit.turn);
}
controls.minPolarAngle = polar - MathUtils.degToRad(orbit.climb);
controls.maxPolarAngle = polar + MathUtils.degToRad(orbit.sink);
controls.minDistance = orbit.ahead * orbit.near;
controls.maxDistance = orbit.ahead * orbit.far;
// Sliding the point looked at would carry the eye through walls.
controls.enablePan = false;

window.ptlSurfaceScenes = {
  photograph: (width, height, oversample) => stage.photograph(width, height, oversample),
  settled: () => stage.settled(),
  drawn: () => stage.drawn(),
  orbit: (turn, distance) => {
    camera.position.copy(opening).sub(aim).multiplyScalar(distance).applyAxisAngle(new Vector3(0, 1, 0), MathUtils.degToRad(turn)).add(aim);
    controls.update();
    return { turn: MathUtils.radToDeg(controls.getAzimuthalAngle() - azimuth), distance: controls.getDistance() / orbit.ahead };
  }
};

if (!isCapture) {
  document.body.append(renderer.domElement);
  const fit = (): void => stage.resize(innerWidth, innerHeight, Math.max(devicePixelRatio, 1.5));
  fit();
  addEventListener('resize', fit);
  let before: number | null = null;
  await renderer.setAnimationLoop((milliseconds: number) => {
    if (before !== null && !query.has('steady')) stage.pass(milliseconds - before);
    before = milliseconds;
    stage.advance(milliseconds / 1000);
    controls.update();
    stage.render();
  });
}
