import type { SurfaceFamilyId } from '../SurfaceRecipe';
import type { SurfaceFamily } from '../SurfaceStage';
import { masonry } from './masonry';

export const SURFACE_FAMILY_BUILDERS: Readonly<Record<SurfaceFamilyId, SurfaceFamily>> = { masonry };
