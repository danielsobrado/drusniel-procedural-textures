import type { LayerBuilder, LayerId } from '../Layer';
import { damp, dirt, soot, streaks } from './grime';
import { lichen, litter, moss } from './growth';
import { bleach, rust, wear } from './wear';
import { frost, sand, snow, wet } from './weather';

export const LAYERS: { readonly [Id in LayerId]: LayerBuilder<Id> } = {
  moss, lichen, litter, dirt, streaks, damp, soot, wear, bleach, rust, snow, frost, wet, sand
};
