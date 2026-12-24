import { growthBedKernel, growthColourKernel } from '../kernels/growth';
import { mossShootsKernel } from '../kernels/plants';
import { surfaceFields, type SurfaceFields, type SurfaceStage } from '../SurfaceStage';

/** How many times more numerous young shoots are than grown ones, along each side of the tile. */
const YOUNG_SHOOTS = 1.4;
/** How far around a point a hollow is judged, as a share of the tile. */
const HOLLOW_REACH = 0.05;

/** Plants moss over a finished rock where its recipe asks for some. */
export async function overgrown(stage: SurfaceStage, fields: SurfaceFields): Promise<SurfaceFields> {
  if (stage.number('growth') === 0) return fields;
  const broad = await stage.blur(fields.height, stage.recipe.tileMetres * HOLLOW_REACH);
  const bed = await stage.one(growthBedKernel, { height: fields.height, broad });
  const count = stage.number('growthCount');
  const tuftHeight = stage.number('growthTuft');
  const young = await stage.one(mossShootsKernel, { below: bed, bed }, { layer: 0, count: Math.round(count * YOUNG_SHOOTS), tuftHeight });
  const shoots = await stage.one(mossShootsKernel, { below: young, bed }, { layer: 31, count, tuftHeight });
  return surfaceFields(await stage.pass(growthColourKernel, { material: fields.material, traits: fields.traits, shoots, bed }));
}
