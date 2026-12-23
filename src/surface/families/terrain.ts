import { slopeErodeKernel } from '../kernels/filters';
import { PIECE_SHAPES, groundColourKernel, scatterKernel, soilKernel } from '../kernels/ground';
import { rockCarveKernel, rockColourKernel, rockReliefKernel } from '../kernels/rock';
import { iceKernel, snowColourKernel, snowReliefKernel } from '../kernels/snow';
import type { SurfaceFamily } from '../SurfaceStage';

/** How far around a point its standing height is judged against, as a share of the tile. */
const STANDING_REACH = 0.05;

export const rock: SurfaceFamily = async (stage) => {
  const raw = await stage.one(rockReliefKernel, {});
  const eroded = await stage.one(slopeErodeKernel, { source: raw, guide: raw }, {
    reach: stage.number('erosionReach') / stage.recipe.tileMetres * stage.size,
    amount: stage.number('erosion')
  });
  const relief = await stage.one(rockCarveKernel, { relief: eroded });
  const broad = await stage.blur(relief, stage.recipe.tileMetres * STANDING_REACH);
  const [material, traits] = await stage.pass(rockColourKernel, { relief, broad });
  return { height: relief, material: material!, traits: traits! };
};

export const ground: SurfaceFamily = async (stage) => {
  const bed = await stage.one(soilKernel, {});
  const shape = stage.choice('shape', PIECE_SHAPES);
  let surface = bed;
  // Fine pieces first, so the coarse ones come to rest on top of them.
  for (const [index, size] of ['fine', 'medium', 'coarse'].entries()) {
    const cover = stage.number(`${size}Cover`);
    if (cover === 0) continue;
    surface = await stage.one(scatterKernel, { below: surface, bed }, {
      layer: index * 31, count: stage.number(`${size}Count`), cover, shape
    });
  }
  const [material, traits] = await stage.pass(groundColourKernel, { surface, bed });
  return { height: surface, material: material!, traits: traits! };
};

export const snow: SurfaceFamily = async (stage) => {
  const relief = await stage.one(snowReliefKernel, {});
  const broad = await stage.blur(relief, stage.recipe.tileMetres * STANDING_REACH);
  const [material, traits] = await stage.pass(snowColourKernel, { relief, broad });
  return { height: relief, material: material!, traits: traits! };
};

export const ice: SurfaceFamily = async (stage) => {
  const [height, material, traits] = await stage.pass(iceKernel, {});
  return { height: height!, material: material!, traits: traits! };
};
