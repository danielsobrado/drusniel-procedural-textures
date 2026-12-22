import { leafKernel, mossColourKernel, mossReliefKernel } from '../kernels/plants';
import type { SurfaceFamily } from '../SurfaceStage';

export const moss: SurfaceFamily = async (stage) => {
  const relief = await stage.one(mossReliefKernel, {});
  const [material, traits] = await stage.pass(mossColourKernel, { relief });
  return { height: relief, material: material!, traits: traits! };
};

export const leaf: SurfaceFamily = async (stage) => {
  const [height, material, traits] = await stage.pass(leafKernel, {});
  return { height: height!, material: material!, traits: traits! };
};
