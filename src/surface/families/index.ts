import type { SurfaceFamilyId } from '../SurfaceRecipe';
import type { SurfaceFamily } from '../SurfaceStage';
import { bone, chitin } from './beast';
import { bark } from './bark';
import { facet } from './facet';
import { masonry } from './masonry';
import { blades, leaf, moss } from './plants';
import { roof, thatch } from './roof';
import { ground, ice, lava, rock, snow } from './terrain';
import { cloth, rope } from './textile';
import { wood } from './wood';

export const SURFACE_FAMILY_BUILDERS: Readonly<Record<SurfaceFamilyId, SurfaceFamily>> = {
  masonry, roof, thatch, wood, rock, ground, snow, ice, moss, leaf,
  bark, blades, cloth, rope, lava, facet, bone, chitin
};
