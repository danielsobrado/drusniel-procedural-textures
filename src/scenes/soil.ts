import { homestead } from './homestead';
import type { SceneStage } from './stage';

/** Freshly turned earth on a slope, with straw-coloured grass standing along its brow. */
export async function soil(stage: SceneStage): Promise<void> {
  await homestead(stage, 'earth');
  stage.sun('#ffcb9c', 5, [0.4, 0.5, -0.7], [-5, 0.5, -10], 13, 1.5);
  stage.haze('#c49a80', 0.01, 0.1, 8);
  stage.compose({
    exposure: 1.15, shadows: [0.74, 1, 0.95], highlights: [1.03, 1, 0.94], lift: [0, 0.02, 0.018], contrast: 1.1, saturation: 1, occlusionMetres: 0.35
  });
}
