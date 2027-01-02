import { beanFrame, cabbages, flax, gourds, grain, greens, leeks, type Fineness } from './crops';
import { clods, harvestBasket, scarecrow, shoots, spade, stook } from './fieldwork';
import type { FarmMesh } from './Growth';
import { grapevine, hedge, orchardTree, wattleLength } from './woody';

/** Raised whenever a shape changes, so that stored meshes are made again. */
export const FARM_GENERATOR_VERSION = '2';

type Make = (seed: number, fine: Fineness) => FarmMesh;

/** What a farm grows and what goes round it. Each gives other shapes for other seeds. */
const SHAPES = {
  cabbage: cabbages,
  leek: leeks,
  greens,
  gourd: gourds,
  bean: beanFrame,
  /** Wheat, barley and rye, by the seed's remainder to 3. */
  grain,
  flax,
  apple: (seed, fine) => orchardTree('apple', seed, fine),
  pear: (seed, fine) => orchardTree('pear', seed, fine),
  olive: (seed, fine) => orchardTree('olive', seed, fine),
  vine: grapevine,
  hedge,
  wattle: wattleLength,
  /** Young green corn. */
  shoots,
  /** Crumbs of earth, pale: whoever draws them tints them to the soil. */
  clods,
  stook,
  spade,
  basket: harvestBasket,
  scarecrow
} as const satisfies Record<string, Make>;

export type FarmShape = keyof typeof SHAPES;
export type FarmLevel = 'near' | 'middle' | 'far';
export type { FarmMesh } from './Growth';

export const FARM_SHAPES = Object.freeze(Object.keys(SHAPES)) as readonly FarmShape[];
export const FARM_LEVELS: readonly FarmLevel[] = Object.freeze(['near', 'middle', 'far'] as const);

/** One farm shape as plain arrays. It touches no page, GPU or clock, so a worker can make it. */
export function growFarmShape(shape: FarmShape, seed: number, level: FarmLevel): FarmMesh {
  const make = SHAPES[shape] as Make | undefined;
  if (make === undefined) throw new Error(`Unknown farm shape: ${String(shape)}.`);
  const fine = FARM_LEVELS.indexOf(level);
  if (fine < 0) throw new Error(`Unknown level of a farm shape: ${String(level)}.`);
  if (!Number.isInteger(seed) || seed < 0) throw new Error('A farm shape needs a whole number of 0 or more as its seed.');
  return make(seed, fine as Fineness);
}
