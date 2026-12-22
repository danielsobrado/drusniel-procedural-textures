import { unitColourKernel } from '../kernels/masonry';
import { ROOF_PROFILES, roofCellsKernel, roofReliefKernel, thatchKernel } from '../kernels/roof';
import { strandColourKernel } from '../kernels/strand';
import type { SurfaceFamily } from '../SurfaceStage';

export const roof: SurfaceFamily = async (stage) => {
  const [cells, units] = await stage.pass(roofCellsKernel, {}, { profile: stage.choice('profile', ROOF_PROFILES) });
  const relief = await stage.one(roofReliefKernel, { cells: cells!, units: units! });
  const [material, traits] = await stage.pass(unitColourKernel, { relief, units: units! });
  return { height: relief, material: material!, traits: traits! };
};

export const thatch: SurfaceFamily = async (stage) => {
  const [height, traits] = await stage.pass(thatchKernel, {});
  return { height: height!, material: await stage.one(strandColourKernel, { strands: height! }), traits: traits! };
};
