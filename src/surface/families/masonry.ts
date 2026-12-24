import { fissureKernel, inlayKernel } from '../kernels/dress';
import { slopeErodeKernel } from '../kernels/filters';
import {
  MASONRY_BONDS, coursedCellsKernel, rubbleCellsKernel, unitColourKernel, unitReliefKernel
} from '../kernels/masonry';
import { surfaceFields, type SurfaceFamily, type SurfaceFields } from '../SurfaceStage';

const RUBBLE = 'rubble';

export const masonry: SurfaceFamily = async (stage) => {
  const layout = stage.choice('bond', [...MASONRY_BONDS, RUBBLE]);
  const [cells, units] = layout === MASONRY_BONDS.length
    ? await stage.pass(rubbleCellsKernel, {})
    : await stage.pass(coursedCellsKernel, {}, { bond: layout });
  const laid = await stage.one(unitReliefKernel, { cells: cells!, units: units! });
  const relief = await stage.one(slopeErodeKernel, { source: laid, guide: laid }, {
    reach: stage.number('erosionReach') / stage.recipe.tileMetres * stage.size,
    amount: stage.number('erosion')
  });
  const [material, traits] = await stage.pass(unitColourKernel, { relief, units: units! });
  let fields: SurfaceFields = { height: relief, material: material!, traits: traits! };
  if (stage.number('inlay') > 0) fields = surfaceFields(await stage.pass(inlayKernel, { ...fields, cells: cells!, units: units! }));
  if (stage.number('fissures') > 0) fields = surfaceFields(await stage.pass(fissureKernel, { ...fields, cells: cells! }));
  return fields;
};
