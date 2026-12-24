import { boneColourKernel, boneReliefKernel, chitinColourKernel, chitinReliefKernel } from '../kernels/beast';
import type { SurfaceFamily } from '../SurfaceStage';

/** How far around a point its standing height is judged against, as a share of the tile. */
const STANDING_REACH = 0.05;

export const bone: SurfaceFamily = async (stage) => {
  const relief = await stage.one(boneReliefKernel, {});
  const broad = await stage.blur(relief, stage.recipe.tileMetres * STANDING_REACH);
  const [material, traits] = await stage.pass(boneColourKernel, { relief, broad });
  return { height: relief, material: material!, traits: traits! };
};

export const chitin: SurfaceFamily = async (stage) => {
  const [relief, place] = await stage.pass(chitinReliefKernel, {});
  const [material, traits] = await stage.pass(chitinColourKernel, { relief: relief!, place: place! });
  return { height: relief!, material: material!, traits: traits! };
};
