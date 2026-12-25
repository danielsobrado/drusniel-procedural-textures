import type { SceneBuilder } from './stage';
import { aurora } from './aurora';
import { boulder } from './boulder';
import { cinder } from './cinder';
import { cobble } from './cobble';
import { deck } from './deck';
import { dungeon } from './dungeon';
import { hall } from './hall';
import { mist } from './mist';
import { pinewood } from './pinewood';
import { sea } from './sea';
import { snow } from './snow';
import { soil } from './soil';
import { steppe } from './steppe';
import { swamp } from './swamp';

export const SCENES = {
  cobble, dungeon, hall, deck, soil, snow, boulder, pinewood, swamp, steppe, mist, cinder, sea, aurora
} as const satisfies Record<string, SceneBuilder>;

type SceneId = keyof typeof SCENES;

/** The scenes as a visitor finds them listed. */
export const SCENE_GROUPS: ReadonlyArray<{ label: string; scenes: Partial<Record<SceneId, string>> }> = [
  { label: 'Homestead', scenes: { cobble: 'Village lane', dungeon: 'Crypt', hall: 'Great hall', deck: 'Jetty', soil: 'Garden', snow: 'Winter cabin', boulder: 'Meadow' } },
  { label: 'Lands', scenes: { pinewood: 'Pinewood', swamp: 'Drowned wood', steppe: 'Golden steppe', mist: 'Mist isles', cinder: 'Cinder land', sea: 'Open sea', aurora: 'Frozen north' } }
];

export function isSceneId(value: string): value is SceneId {
  return value in SCENES;
}
