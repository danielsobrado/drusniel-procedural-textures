import { homestead } from './homestead';
import type { SceneStage } from './stage';

/** A sunlit deck of broad boards, with the low parapet's shadow lying across it. */
export async function deck(stage: SceneStage): Promise<void> {
  await homestead(stage, 'deck');
  stage.sun('#ffbb8a', 4.6, [0.22, 0.52, -0.88], [-3.5, 0, -4], 7, 2);
  stage.haze('#d0a890', 0.0075, 0.02, 8, 0.6);
  stage.compose({
    exposure: 0.9, shadows: [0.74, 0.98, 1.03], highlights: [1.04, 0.99, 0.94], lift: [0.01, 0.022, 0.03], contrast: 1.06, saturation: 1, occlusionMetres: 0.2
  });
}
