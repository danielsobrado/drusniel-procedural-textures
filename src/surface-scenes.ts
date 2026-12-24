import { Vector3, WebGPURenderer } from 'three/webgpu';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { SCENES, isSceneId } from './scenes';
import { SceneStage } from './scenes/stage';

interface SurfaceScenes {
  photograph(width: number, height: number, oversample: number): Promise<string>;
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
for (const id of Object.keys(SCENES)) {
  const link = document.createElement('a');
  link.href = `?scene=${id}${query.has('webgl') ? '&webgl' : ''}`;
  link.textContent = id;
  if (id === wanted) link.setAttribute('aria-current', 'page');
  links.append(link);
}

const renderer = new WebGPURenderer({ antialias: false, forceWebGL: query.has('webgl'), powerPreference: 'high-performance' });
await renderer.init();
const stage = new SceneStage(renderer);
await SCENES[wanted](stage);
window.ptlSurfaceScenes = { photograph: (width, height, oversample) => stage.photograph(width, height, oversample) };

if (!isCapture) {
  document.body.append(renderer.domElement);
  const fit = (): void => {
    stage.camera.aspect = innerWidth / innerHeight;
    stage.camera.updateProjectionMatrix();
    renderer.setPixelRatio(Math.max(devicePixelRatio, 1.5));
    renderer.setSize(innerWidth, innerHeight);
  };
  fit();
  addEventListener('resize', fit);
  // The controls turn the eye to the origin as they are made, so its aim is noted first.
  const aim = stage.camera.position.clone().add(stage.camera.getWorldDirection(new Vector3()).multiplyScalar(4));
  const controls = new OrbitControls(stage.camera, renderer.domElement);
  controls.target.copy(aim);
  await renderer.setAnimationLoop(() => {
    controls.update();
    stage.render();
  });
}
