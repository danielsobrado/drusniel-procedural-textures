import { SURFACE_FAMILIES, SURFACE_GROUPS, SURFACE_PRESETS, SURFACE_WEATHER_DEFAULTS } from './generated/surfaceConfig';

export type SurfaceFamilyId = keyof typeof SURFACE_FAMILIES;
export type SurfacePresetId = keyof typeof SURFACE_PRESETS;
export type SurfaceGroupId = keyof typeof SURFACE_GROUPS;
export type SurfaceValue = number | string;
export type SurfaceValues = Readonly<Record<string, SurfaceValue>>;

/** What a surface is made of and how it has aged. A few hundred bytes of JSON or YAML. */
export interface SurfaceRecipe {
  family: SurfaceFamilyId;
  seed: number;
  /** Ground or wall that one repeat of the tile covers, in metres. */
  tileMetres: number;
  shape?: SurfaceValues;
  weather?: SurfaceValues;
}

/** A shipped recipe with the name and the group a picker shows it under. */
export interface SurfacePreset extends SurfaceRecipe {
  label: string;
  group: SurfaceGroupId;
}

/** Presets that belong together, in the order a picker shows them. */
export interface SurfacePresetGroup {
  id: SurfaceGroupId;
  label: string;
  presets: readonly SurfacePresetId[];
}

/** A recipe with every parameter present and every colour in linear Rec. 709. */
export interface ResolvedSurfaceRecipe {
  family: SurfaceFamilyId;
  seed: number;
  tileMetres: number;
  shape: Readonly<Record<string, ResolvedValue>>;
  weather: Readonly<Record<string, ResolvedValue>>;
}

export type ResolvedValue = number | string | readonly [number, number, number];

const HEX_COLOUR = /^#[0-9a-f]{6}$/iu;
const MAX_SEED = 1_000_000;

function linearChannel(hex: string, start: number): number {
  const value = Number.parseInt(hex.slice(start, start + 2), 16) / 255;
  return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
}

function resolveValues(
  label: string,
  defaults: SurfaceValues,
  overrides: SurfaceValues = {}
): Record<string, ResolvedValue> {
  for (const key of Object.keys(overrides)) {
    if (!(key in defaults)) throw new Error(`${label} has no parameter ${key}.`);
  }
  return Object.fromEntries(Object.entries(defaults).map(([key, fallback]) => {
    const value = overrides[key] ?? fallback;
    if (typeof value !== typeof fallback) throw new Error(`${label} ${key} must be a ${typeof fallback}.`);
    if (typeof value === 'number') {
      if (!Number.isFinite(value)) throw new Error(`${label} ${key} must be finite.`);
      return [key, value];
    }
    if (HEX_COLOUR.test(String(fallback)) !== HEX_COLOUR.test(value)) {
      throw new Error(`${label} ${key} does not accept ${value}.`);
    }
    return [key, HEX_COLOUR.test(value)
      ? [linearChannel(value, 1), linearChannel(value, 3), linearChannel(value, 5)] as const
      : value];
  }));
}

export function resolveSurfaceRecipe(recipe: Readonly<SurfaceRecipe>): ResolvedSurfaceRecipe {
  const family = SURFACE_FAMILIES[recipe.family] as SurfaceValues | undefined;
  if (family === undefined) throw new Error(`Unknown surface family: ${String(recipe.family)}.`);
  if (!Number.isInteger(recipe.seed) || recipe.seed < 0 || recipe.seed > MAX_SEED) {
    throw new Error(`Surface seed must be an integer between 0 and ${MAX_SEED}.`);
  }
  if (!Number.isFinite(recipe.tileMetres) || recipe.tileMetres <= 0) {
    throw new Error('Surface tileMetres must be positive.');
  }
  return {
    family: recipe.family,
    seed: recipe.seed,
    tileMetres: recipe.tileMetres,
    shape: resolveValues(`Surface family ${recipe.family}`, family, recipe.shape),
    weather: resolveValues('Surface weather', SURFACE_WEATHER_DEFAULTS, recipe.weather)
  };
}

export const SURFACE_PRESET_IDS = Object.freeze(Object.keys(SURFACE_PRESETS)) as readonly SurfacePresetId[];

export const SURFACE_PRESET_GROUPS: readonly SurfacePresetGroup[] = Object.freeze(
  (Object.entries(SURFACE_GROUPS) as [SurfaceGroupId, string][]).map(([id, label]) => Object.freeze({
    id,
    label,
    presets: Object.freeze(SURFACE_PRESET_IDS.filter((preset) => SURFACE_PRESETS[preset].group === id))
  }))
);

export function surfacePreset(id: string): SurfacePreset {
  const preset = SURFACE_PRESETS[id as SurfacePresetId] as SurfacePreset | undefined;
  if (preset === undefined) throw new Error(`Unknown surface preset: ${id}.`);
  return structuredClone(preset);
}
