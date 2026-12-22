import type { SurfaceFamilyId } from '../SurfaceRecipe';
import type { SurfaceFamily } from '../SurfaceStage';
import { masonry } from './masonry';
import { leaf, moss } from './plants';
import { roof, thatch } from './roof';
import { ground, ice, rock, snow } from './terrain';
import { wood } from './wood';

export const SURFACE_FAMILY_BUILDERS: Readonly<Record<SurfaceFamilyId, SurfaceFamily>> = {
  masonry, roof, thatch, wood, rock, ground, snow, ice, moss, leaf
};
