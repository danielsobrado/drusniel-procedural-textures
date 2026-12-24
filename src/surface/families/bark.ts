import { barkColourKernel, barkReliefKernel } from '../kernels/bark';
import type { SurfaceFamily } from '../SurfaceStage';

/** How far around a point its standing height is judged against, as a share of the tile. */
const STANDING_REACH = 0.05;

export const bark: SurfaceFamily = async (stage) => {
  const relief = await stage.one(barkReliefKernel, {});
  const broad = await stage.blur(relief, stage.recipe.tileMetres * STANDING_REACH);
  const [material, traits] = await stage.pass(barkColourKernel, { relief, broad });
  return { height: relief, material: material!, traits: traits! };
};
