import type { SceneBuilder } from './stage';
import { boulder } from './boulder';
import { cobble } from './cobble';
import { deck } from './deck';
import { dungeon } from './dungeon';
import { hall } from './hall';
import { snow } from './snow';
import { soil } from './soil';

export const SCENES = { cobble, dungeon, hall, deck, soil, snow, boulder } as const satisfies Record<string, SceneBuilder>;

export function isSceneId(value: string): value is keyof typeof SCENES {
  return value in SCENES;
}
