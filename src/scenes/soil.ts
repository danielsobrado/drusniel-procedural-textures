import { homestead } from './homestead';
import type { SceneStage } from './stage';

/** Freshly turned earth on a slope, with straw-coloured grass standing along its brow. */
export async function soil(stage: SceneStage): Promise<void> {
  await homestead(stage, 'earth');
  stage.sun('#ffcb9c', 5, [0.4, 0.5, -0.7], [-5, 0.5, -10], 13, 1.5);
  stage.haze('#d0a890', 0.0075, 0.02, 8, 0.6);
  stage.compose({
    exposure: 1.15, shadows: [0.86, 1, 1], highlights: [1.03, 1, 0.94], lift: [0.014, 0.022, 0.022], contrast: 1.06, saturation: 1, occlusionMetres: 0.35
  });
}
