import { FACET_FORMS, facetBedKernel, facetColourKernel, scoopKernel, slabFaceKernel, slabsKernel } from '../kernels/facet';
import type { SurfaceFamily, SurfaceStage } from '../SurfaceStage';
import { overgrown } from './growth';

/** How far around a point its standing height is judged against, as a share of the tile. */
const STANDING_REACH = 0.05;
/** Slabs are laid from the smallest and most numerous to the largest, twice over at the full size. */
const SLAB_LAYERS = [2.6, 1.7, 1, 1] as const;

async function slabs(stage: SurfaceStage) {
  const bed = await stage.one(facetBedKernel, {});
  const count = stage.number('slabCount');
  let laid = bed;
  for (const [index, share] of SLAB_LAYERS.entries()) {
    laid = await stage.one(slabsKernel, { below: laid, bed }, { layer: index * 31, count: Math.round(count * share) });
  }
  return stage.one(slabFaceKernel, { slabs: laid });
}

export const facet: SurfaceFamily = async (stage) => {
  const relief = stage.choice('form', FACET_FORMS) === 0 ? await slabs(stage) : await stage.one(scoopKernel, {});
  const broad = await stage.blur(relief, stage.recipe.tileMetres * STANDING_REACH);
  const [material, traits] = await stage.pass(facetColourKernel, { relief, broad });
  return overgrown(stage, { height: relief, material: material!, traits: traits! });
};
