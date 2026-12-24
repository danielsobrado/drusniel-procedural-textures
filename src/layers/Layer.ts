import type { Float, Vec2, Vec3 } from '../surface/nodes/types';
import type { LAYER_DEFAULTS } from './generated/layerConfig';
import type { Site } from './Site';

export type LayerId = keyof typeof LAYER_DEFAULTS;

/** A surface as it stands after some layers. */
export interface Dressing {
  color: Vec3;
  roughness: Float;
  metalness: Float;
  ambientOcclusion: Float;
  /** Relief as rise per screen pixel. */
  slope: Vec2;
}

/** What a layer looks like where it lies, and where that is. A channel left out keeps what is below. */
export interface Covering extends Partial<Dressing> {
  /** Share of the pixel it covers. */
  cover: Float;
  /** Metres it stands above what it covers; its rim is rounded and shaded by this. */
  thickness?: Float;
  /** How much shade its rim throws on what lies beside it, given a wider, softer cover. */
  skirt?: Float;
}

/** A layer's numbers and colours by name, as nodes. */
export type Settings<Id extends LayerId> = {
  readonly [Key in keyof (typeof LAYER_DEFAULTS)[Id]]: (typeof LAYER_DEFAULTS)[Id][Key] extends number ? Float : Vec3;
};

export type LayerBuilder<Id extends LayerId> = (site: Site, settings: Settings<Id>, below: Dressing) => Covering;
