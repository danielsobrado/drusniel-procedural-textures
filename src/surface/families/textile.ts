import { WEAVES, WEAVE_REPEATS, clothColourKernel, ropeColourKernel, ropeKernel, weaveKernel } from '../kernels/textile';
import type { SurfaceFamily } from '../SurfaceStage';

/** How far around a point its standing height is judged against, as a share of the tile. */
const STANDING_REACH = 0.03;

export const cloth: SurfaceFamily = async (stage) => {
  const weave = await stage.one(weaveKernel, {}, { repeat: WEAVE_REPEATS[stage.choice('weave', WEAVES)]! });
  const broad = await stage.blur(weave, stage.recipe.tileMetres * STANDING_REACH);
  const [material, traits] = await stage.pass(clothColourKernel, { weave, broad });
  return { height: weave, material: material!, traits: traits! };
};

export const rope: SurfaceFamily = async (stage) => {
  const relief = await stage.one(ropeKernel, {});
  const [material, traits] = await stage.pass(ropeColourKernel, { rope: relief });
  return { height: relief, material: material!, traits: traits! };
};
