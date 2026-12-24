import { bladeBedKernel, bladeColourKernel, bladesKernel } from '../kernels/blades';
import { leafKernel, mossBedKernel, mossColourKernel, mossShootsKernel } from '../kernels/plants';
import type { SurfaceFamily } from '../SurfaceStage';

/** How many times more numerous young shoots are than grown ones, along each side of the tile. */
const YOUNG_SHOOTS = 1.4;
/** Blades are laid from the shortest and most numerous to the longest. */
const BLADE_LAYERS = [1.6, 1.35, 1.15, 1, 1] as const;

export const moss: SurfaceFamily = async (stage) => {
  const bed = await stage.one(mossBedKernel, {});
  const count = stage.number('tuftCount');
  // Small shoots first, so the full-grown ones stand over them.
  const young = await stage.one(mossShootsKernel, { below: bed, bed }, { layer: 0, count: Math.round(count * YOUNG_SHOOTS) });
  const shoots = await stage.one(mossShootsKernel, { below: young, bed }, { layer: 31, count });
  const [material, traits] = await stage.pass(mossColourKernel, { shoots, bed });
  return { height: shoots, material: material!, traits: traits! };
};

export const leaf: SurfaceFamily = async (stage) => {
  const [height, material, traits] = await stage.pass(leafKernel, {});
  return { height: height!, material: material!, traits: traits! };
};

export const blades: SurfaceFamily = async (stage) => {
  const [bed, bare] = await stage.pass(bladeBedKernel, {});
  const count = stage.number('bladeCount');
  let grown = bare!;
  for (const [index, share] of BLADE_LAYERS.entries()) {
    grown = await stage.one(bladesKernel, { below: grown, bed: bed! }, {
      layer: index * 31, count: Math.round(count * share)
    });
  }
  const [material, traits] = await stage.pass(bladeColourKernel, { blades: grown, bed: bed! });
  return { height: grown, material: material!, traits: traits! };
};
