import { describe, expect, it } from 'vitest';
import { SURFACE_PRESET_IDS, resolveSurfaceRecipe, surfacePreset } from '../src/surface/SurfaceRecipe';
import { SURFACE_FAMILY_BUILDERS } from '../src/surface/families';

describe('surface recipes', () => {
  it('resolves every shipped preset to a complete recipe of a known family', () => {
    for (const id of SURFACE_PRESET_IDS) {
      const recipe = resolveSurfaceRecipe(surfacePreset(id));
      expect(SURFACE_FAMILY_BUILDERS[recipe.family], id).toBeTypeOf('function');
      expect(recipe.shape.reliefMetres, id).toBeTypeOf('number');
    }
  });

  it('decodes colours to linear light', () => {
    const recipe = surfacePreset('brick-stretcher');
    recipe.weather = { dirtColour: '#808080' };
    const [red] = resolveSurfaceRecipe(recipe).weather.dirtColour as readonly number[];
    expect(red).toBeCloseTo(0.2159, 3);
  });

  it('returns presets the caller can change without affecting the next caller', () => {
    surfacePreset('brick-stretcher').seed = 999;
    expect(surfacePreset('brick-stretcher').seed).not.toBe(999);
  });

  it.each([
    ['an unknown parameter', { shape: { mortarColour: '#ffffff' } }, /no parameter mortarColour/u],
    ['a parameter of the wrong type', { shape: { joint: 'wide' } }, /joint must be a number/u],
    ['a malformed colour', { shape: { dark: 'red' } }, /does not accept red/u],
    ['a number that is not finite', { shape: { joint: Number.NaN } }, /must be finite/u],
    ['a fractional seed', { seed: 1.5 }, /seed must be an integer/u],
    ['an empty tile', { tileMetres: 0 }, /tileMetres must be positive/u]
  ])('rejects %s', (_label, change, message) => {
    expect(() => resolveSurfaceRecipe({ ...surfacePreset('brick-stretcher'), ...change } as never)).toThrow(message);
  });
});
