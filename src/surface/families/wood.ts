import { MASONRY_BONDS, coursedCellsKernel } from '../kernels/masonry';
import { WOOD_CUTS, woodColourKernel, woodKernel } from '../kernels/wood';
import type { SurfaceFamily } from '../SurfaceStage';

export const wood: SurfaceFamily = async (stage) => {
  const [cells, units] = await stage.pass(coursedCellsKernel, {}, {
    bond: stage.choice('bond', MASONRY_BONDS), corner: 0
  });
  const [relief, figure] = await stage.pass(woodKernel, { cells: cells!, units: units! }, {
    cut: stage.choice('cut', WOOD_CUTS)
  });
  const [material, traits] = await stage.pass(woodColourKernel, { relief: relief!, figure: figure! });
  return { height: relief!, material: material!, traits: traits! };
};
