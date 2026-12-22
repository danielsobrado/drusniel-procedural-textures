import { slopeErodeKernel } from '../kernels/filters';
import {
  MASONRY_BONDS, coursedCellsKernel, rubbleCellsKernel, unitColourKernel, unitReliefKernel
} from '../kernels/masonry';
import type { SurfaceFamily } from '../SurfaceStage';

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
  return { height: relief, material: material!, traits: traits! };
};
