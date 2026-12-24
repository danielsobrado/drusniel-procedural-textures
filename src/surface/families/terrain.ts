import type { Texture } from 'three/webgpu';
import {
  barnacleKernel, floodKernel, oreKernel, rootColourKernel, rootedKernel, rootsKernel, rustKernel, scrapKernel, shellKernel, waterColourKernel
} from '../kernels/dress';
import { slopeErodeKernel } from '../kernels/filters';
import { PIECE_SHAPES, groundColourKernel, scatterKernel, soilKernel } from '../kernels/ground';
import { LAVA_FORMS, lavaColourKernel, lavaCrustKernel, lavaFlowKernel } from '../kernels/lava';
import { rockCarveKernel, rockColourKernel, rockReliefKernel } from '../kernels/rock';
import { iceKernel, snowColourKernel, snowReliefKernel } from '../kernels/snow';
import { overgrown } from './growth';
import { surfaceFields, type SurfaceFamily, type SurfaceFields } from '../SurfaceStage';

/** How far around a point its standing height is judged against, as a share of the tile. */
const STANDING_REACH = 0.05;
/** How far rust bleeds from a piece of iron, in metres. */
const RUST_REACH = 0.05;

export const rock: SurfaceFamily = async (stage) => {
  const raw = await stage.one(rockReliefKernel, {});
  const eroded = await stage.one(slopeErodeKernel, { source: raw, guide: raw }, {
    reach: stage.number('erosionReach') / stage.recipe.tileMetres * stage.size,
    amount: stage.number('erosion')
  });
  const relief = await stage.one(rockCarveKernel, { relief: eroded });
  const broad = await stage.blur(relief, stage.recipe.tileMetres * STANDING_REACH);
  const [material, traits] = await stage.pass(rockColourKernel, { relief, broad });
  let fields: SurfaceFields = { height: relief, material: material!, traits: traits! };
  if (stage.number('ore') > 0) fields = surfaceFields(await stage.pass(oreKernel, { ...fields }));
  if (stage.number('barnacles') > 0) {
    // Spat first, then the grown ones that crowd it out.
    const count = stage.number('barnacleCount');
    fields = surfaceFields(await stage.pass(barnacleKernel, { ...fields }, { layer: 0, count: Math.round(count * 1.8) }));
    fields = surfaceFields(await stage.pass(barnacleKernel, { ...fields }, { layer: 31, count }));
  }
  return overgrown(stage, fields);
};

const SCRAP = PIECE_SHAPES.indexOf('scrap');

export const ground: SurfaceFamily = async (stage) => {
  const soil = await stage.one(soilKernel, {});
  // Pieces float on water but lie around roots, which stand clear of them.
  const roots = stage.number('roots') > 0 ? await stage.one(rootsKernel, { bed: soil }) : null;
  const rooted = roots === null ? soil : await stage.one(rootedKernel, { bed: soil, roots });
  const isFlooded = stage.number('flooded') > 0;
  const [bed, afloat] = isFlooded ? await stage.pass(floodKernel, { bed: rooted }) as [Texture, Texture] : [rooted, soil];
  const shape = stage.choice('shape', PIECE_SHAPES);
  let surface = bed;
  // Fine pieces first, so the coarse ones come to rest on top of them.
  for (const [index, size] of ['fine', 'medium', 'coarse'].entries()) {
    const cover = stage.number(`${size}Cover`);
    if (cover === 0) continue;
    const layer = { layer: index * 31, count: stage.number(`${size}Count`), cover };
    surface = shape === SCRAP
      ? await stage.one(scrapKernel, { below: surface, bed: afloat }, layer)
      : await stage.one(scatterKernel, { below: surface, bed: afloat }, { ...layer, shape });
  }
  const [material, traits] = await stage.pass(groundColourKernel, { surface, bed });
  let fields: SurfaceFields = { height: surface, material: material!, traits: traits! };
  if (roots !== null) fields = surfaceFields(await stage.pass(rootColourKernel, { ...fields, roots }));
  if (shape === SCRAP) {
    const spread = await stage.blur(surface, RUST_REACH);
    fields = surfaceFields(await stage.pass(rustKernel, { ...fields, pieces: surface, spread }));
  }
  if (stage.number('shells') > 0) {
    const count = stage.number('shellCount');
    fields = surfaceFields(await stage.pass(shellKernel, { ...fields, bed }, { layer: 0, count: Math.round(count * 1.7) }));
    fields = surfaceFields(await stage.pass(shellKernel, { ...fields, bed }, { layer: 31, count }));
  }
  if (isFlooded) fields = surfaceFields(await stage.pass(waterColourKernel, { ...fields, bed: rooted }));
  return fields;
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

export const lava: SurfaceFamily = async (stage) => {
  const relief = stage.choice('form', LAVA_FORMS) === 0
    ? await stage.one(lavaCrustKernel, {})
    : await stage.one(lavaFlowKernel, {});
  const broad = await stage.blur(relief, stage.recipe.tileMetres * STANDING_REACH);
  const [material, traits] = await stage.pass(lavaColourKernel, { relief, broad });
  return { height: relief, material: material!, traits: traits! };
};
