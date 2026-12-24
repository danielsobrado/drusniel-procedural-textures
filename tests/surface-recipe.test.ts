import { describe, expect, it } from 'vitest';
import { SURFACE_PRESET_GROUPS, SURFACE_PRESET_IDS, resolveSurfaceRecipe, surfacePreset, type SurfaceRecipe } from '../src/surface/SurfaceRecipe';
import { SURFACE_FAMILY_BUILDERS } from '../src/surface/families';

describe('surface recipes', () => {
  it('resolves every shipped preset to a complete recipe of a known family', () => {
    for (const id of SURFACE_PRESET_IDS) {
      const recipe = resolveSurfaceRecipe(surfacePreset(id));
      expect(SURFACE_FAMILY_BUILDERS[recipe.family], id).toBeTypeOf('function');
      expect(recipe.shape.reliefMetres, id).toBeTypeOf('number');
    }
  });

  it('shows every preset in exactly one group that is not empty', () => {
    const grouped = SURFACE_PRESET_GROUPS.flatMap((group) => group.presets);
    expect([...grouped].sort()).toEqual([...SURFACE_PRESET_IDS].sort());
    for (const group of SURFACE_PRESET_GROUPS) {
      expect(group.presets.length, group.id).toBeGreaterThan(0);
      for (const id of group.presets) expect(surfacePreset(id).group, id).toBe(group.id);
    }
  });

  it('leaves optional dressing off unless a recipe asks for it', () => {
    const optional = {
      masonry: ['inlay', 'fissures'], wood: ['lap'], rock: ['ore', 'barnacles', 'growth'],
      ground: ['roots', 'flooded', 'shells'], facet: ['growth']
    };
    for (const [family, names] of Object.entries(optional)) {
      const { shape, weather } = resolveSurfaceRecipe({ family, seed: 1, tileMetres: 1 } as SurfaceRecipe);
      for (const name of names) expect(shape[name], `${family} ${name}`).toBe(0);
      expect(weather.coat).toBe(0);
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
