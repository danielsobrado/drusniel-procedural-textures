import type { Texture } from 'three/webgpu';
import {
  abs, cameraViewMatrix, faceDirection, float, max, min, mix, normalGeometry, normalViewGeometry,
  normalWorldGeometry, normalize, positionGeometry, positionView, pow, select, sin, smoothstep, texture, vec2, vec4
} from 'three/tsl';
import type { Float, Vec2, Vec3, Vec4 } from '../surface/nodes/types';
import type { SurfaceInputs } from './inputs';
import type { LayerTextures } from './LayerTextures';
import { LAYER_BLEND, LAYER_TEXTURES } from './generated/layerConfig';

/** Where a pixel is, in the object's own frame: stable however the host moves or re-centres its world. */
export interface LayerPlacement {
  /** Position in metres. The mesh's own position by default. */
  position?: Vec3;
  /** Unit normal in the same frame as `position`. */
  normal?: Vec3;
  /** How far the surface faces the sky: 1 for a floor, 0 for a wall, -1 for a ceiling. */
  up?: Float;
  /** Metres above the ground the object stands on. `position.y` by default. */
  height?: Float;
}

export interface Tap {
  value: Vec4;
  /** A gradient stored in the value's middle channels, as rise per screen pixel. */
  slope: Vec2;
}

interface Plane { at: Vec2; dx: Vec2; dy: Vec2; }

/** Separates the planes of a projection, so opposite faces and corners do not mirror one another. */
const PLANE_SHIFTS = [0.13, 0.47, 0.79] as const;

/** How much a layer's field typically changes over a metre, which widens rims with distance. */
const FIELD_STEEPNESS = 2.5;

/** Unit view normal `normal`, tilted by a rise per screen pixel. Works without tangents, under any transform. */
export function tilt(normal: Vec3, slope: Vec2): Vec3 {
  const across = positionView.dFdx();
  const down = positionView.dFdy();
  const r1 = down.cross(normal);
  const r2 = normal.cross(across);
  const area = across.dot(r1).toVar();
  const lean = r1.mul(slope.x).add(r2.mul(slope.y)).mul(area.sign()).div(abs(area).max(1e-12)).toVar();
  const limit = float(LAYER_BLEND.maxSlope);
  return normalize(normal.sub(lean.mul(limit.div(max(lean.length(), limit))))) as unknown as Vec3;
}

/** The shared samples of one pixel. Each is taken once, and only if some layer asks for it. */
export class Site {
  public readonly position: Vec3;
  public readonly height: Float;
  /** View normal of the bare mesh, or the host's own. */
  public readonly normal: Vec3;
  /** How far the mesh faces the sky, and how far the surface's own relief does. */
  public readonly up: Float;
  public readonly reliefUp: Float;
  public readonly slope: Vec2;
  /** Relief in [0, 1]; how far it stands above (positive) or below its surroundings; joints and hollows. */
  public readonly relief: Float;
  public readonly standing: Float;
  public readonly hollow: Float;
  public readonly growth: Float;
  public readonly damp: Float;
  public readonly ledge: Float;
  /** 1 up close, 0 where fine relief would only shimmer. */
  public readonly detail: Float;
  /** Metres of surface under a pixel. */
  public readonly footprint: Float;
  /** How upright the mesh is: 1 for a wall, 0 for a floor or ceiling. */
  public readonly wall: Float;

  private readonly objectNormal: Vec3;
  private readonly taps = new Map<string, Tap>();
  private planes: { planes: readonly [Plane, Plane]; weights: Vec2 } | null = null;

  public constructor(base: SurfaceInputs, place: LayerPlacement, private readonly textures: LayerTextures) {
    this.position = (place.position ?? positionGeometry) as Vec3;
    this.objectNormal = normalize(place.normal ?? normalGeometry).toVar() as unknown as Vec3;
    this.footprint = max(this.position.dFdx().length(), this.position.dFdy().length()).toVar() as Float;
    this.height = (place.height ?? this.position.y) as Float;
    this.normal = (base.normal ?? normalViewGeometry.mul(faceDirection)).toVar() as Vec3;
    this.slope = (base.slope ?? vec2(0)).toVar() as Vec2;
    this.up = (place.up ?? normalWorldGeometry.y.mul(faceDirection)).toVar() as Float;
    const sky = cameraViewMatrix.mul(vec4(0, 1, 0, 0)).xyz;
    this.reliefUp = (base.slope === undefined
      ? this.up
      : this.up.add(tilt(this.normal, this.slope).sub(this.normal).dot(sky)).toVar()) as Float;
    this.wall = abs(this.up).oneMinus().clamp(0, 1).toVar() as Float;
    const occlusion = (base.ambientOcclusion ?? float(1)) as Float;
    this.relief = (base.relief ?? float(0.5)) as Float;
    this.standing = (base.lowRelief === undefined ? float(0) : this.relief.sub(base.lowRelief).toVar()) as Float;
    this.hollow = max(occlusion.oneMinus().mul(1.5), this.standing.mul(-4)).clamp(0, 1).toVar() as Float;
    this.growth = (base.growth ?? this.hollow.mul(0.8)) as Float;
    this.damp = (base.damp ?? this.hollow.mul(0.5).add(0.3)) as Float;
    this.ledge = (base.ledge ?? float(0)) as Float;
    this.detail = smoothstep(float(LAYER_BLEND.detailFar), float(LAYER_BLEND.detailNear), positionView.z.negate()).toVar() as Float;
  }

  /** Metre-sized patches with torn edges, evenly spread over [0, 1]. No two walls of a street agree. */
  public get patch(): Float {
    const broad = this.noise(LAYER_TEXTURES.broadMetres).value.x;
    const region = this.noise(LAYER_TEXTURES.regionMetres).value.x;
    return broad.mul(0.62).add(region.mul(0.38)).sub(0.5).mul(1.3).add(0.5).clamp(0, 1) as Float;
  }

  /** Slow change over many metres. */
  public get region(): Float {
    return this.noise(LAYER_TEXTURES.regionMetres).value.x as Float;
  }

  /** Centimetre-sized variation: cloud, grit, colony, colony tone. */
  public get fine(): Vec4 {
    return this.noise(LAYER_TEXTURES.detailMetres).value;
  }

  /** Crumbs and needles, a few millimetres across, in the same channels. */
  public get grain(): Vec4 {
    return this.noise(LAYER_TEXTURES.grainMetres).value;
  }

  /** Coarse grit: a few centimetres to a hand's breadth. */
  public get rough(): Float {
    return this.noise(LAYER_TEXTURES.broadMetres).value.y as Float;
  }

  /** Runs down a wall: wide curtains, then narrow trickles, each in [0, 1]. */
  public get runs(): Vec2 {
    const { runMetres, runStretch } = LAYER_TEXTURES;
    const facing = abs(this.objectNormal).xz.toVar();
    const share = facing.x.div(facing.x.add(facing.y).max(1e-3));
    const fall = this.position.y.div(runMetres * runStretch);
    const read = (across: Float, shift: number): Vec2 =>
      texture(this.textures.noise, vec2(across.div(runMetres), fall.add(shift))).xy as unknown as Vec2;
    return this.remember('runs', () => {
      const value = mix(read(this.position.x as Float, 0), read(this.position.z as Float, 0.41), share.smoothstep(0.35, 0.65));
      return { value: vec4(value, 0, 0) as Vec4, slope: vec2(0) as Vec2 };
    }).value.xy as Vec2;
  }

  public get moss(): Tap {
    return this.project(this.textures.moss, LAYER_TEXTURES.mossMetres, 'moss');
  }

  /** Litter lies flat, so it is laid from above only. */
  public get litter(): Vec4 {
    return this.lay('litter', 0);
  }

  /** The litter a finger's width away, whose shade falls here. */
  public get litterShade(): Vec4 {
    return this.lay('litter shade', LAYER_TEXTURES.litterShadeMetres);
  }

  /**
   * How much of a pixel a layer covers: whole where `field` clears the bar that `amount` sets,
   * bare where it does not, with a rim `edge` wide. Never thinner than a pixel, so it does not crawl.
   */
  public cover(field: Float, amount: Float, edge: number, sparse = 1, dense = 0): Float {
    const bar = mix(float(sparse + edge), float(dense - edge), amount.clamp(0, 1));
    const rim = this.footprint.mul(FIELD_STEEPNESS).add(edge);
    return smoothstep(bar.sub(rim), bar.add(rim), field).mul(this.present(amount)).toVar() as Float;
  }

  /** 0 for a layer that is turned off, so that none of it is left behind. */
  public present(amount: Float): Float {
    return smoothstep(0, 0.03, amount) as Float;
  }

  /** How far inside a layer's rim a pixel lies, in the units of `field`. */
  public depth(field: Float, amount: Float, sparse = 1, dense = 0): Float {
    return field.sub(mix(float(sparse), float(dense), amount.clamp(0, 1))) as Float;
  }

  /** The tilt of a covering's own thickness, held back because neighbouring pixels describe it only coarsely. */
  public rim(thickness: Float): Vec2 {
    const rise = vec2(thickness.dFdx(), thickness.dFdy()).toVar();
    const steepness = rise.length().div(this.footprint.max(1e-6));
    const resolved = smoothstep(float(LAYER_BLEND.rimPixel), float(LAYER_BLEND.rimPixel / 4), this.footprint);
    return rise.mul(float(LAYER_BLEND.rimSlope).div(steepness.max(LAYER_BLEND.rimSlope))).mul(resolved) as Vec2;
  }

  /** Broad, smooth swells on level ground, for what settles in drifts. Free of texels, so it can bend light. */
  public get swell(): Float {
    const { x, z } = this.position;
    const wave = (across: number, along: number): Float => sin(x.mul(across).add(z.mul(along)).mul(LAYER_TEXTURES.swellPerMetre)) as Float;
    return this.remember('swell', () => ({
      value: vec4(wave(1, 0.31).add(wave(-0.53, 1.37)).add(wave(1.71, -1.13).mul(0.7)).mul(0.185).add(0.5), 0, 0, 0) as Vec4,
      slope: vec2(0) as Vec2
    })).value.x as Float;
  }

  private lay(key: string, shift: number): Vec4 {
    const at = this.position.xz.add(shift).div(LAYER_TEXTURES.litterMetres);
    return this.remember(key, () => ({ value: texture(this.textures.litter, at) as unknown as Vec4, slope: vec2(0) as Vec2 })).value;
  }

  private noise(metres: number): Tap {
    return this.project(this.textures.noise, metres, 'noise');
  }

  private remember(key: string, make: () => Tap): Tap {
    let tap = this.taps.get(key);
    if (tap === undefined) {
      const made = make();
      tap = { value: made.value.toVar() as Vec4, slope: made.slope.toVar() as Vec2 };
      this.taps.set(key, tap);
    }
    return tap;
  }

  /** Projects a texture along the two axes the surface faces most: two fetches, where three planes would need three. */
  private project(map: Texture, metres: number, name: string): Tap {
    return this.remember(`${name}:${metres}`, () => {
      const { planes, weights } = this.facingPlanes();
      const read = ({ at, dx, dy }: Plane): Tap => {
        const value = texture(map, at.div(metres)).grad(dx.div(metres), dy.div(metres)).toVar() as unknown as Vec4;
        return { value, slope: vec2(value.yz.dot(dx), value.yz.dot(dy)) as Vec2 };
      };
      const [first, second] = [read(planes[0]), read(planes[1])];
      return {
        value: first.value.mul(weights.x).add(second.value.mul(weights.y)) as Vec4,
        slope: first.slope.mul(weights.x).add(second.slope.mul(weights.y)) as Vec2
      };
    });
  }

  private facingPlanes(): { planes: readonly [Plane, Plane]; weights: Vec2 } {
    if (this.planes !== null) return this.planes;
    const p = this.position;
    const facing = abs(this.objectNormal).toVar();
    const least = min(facing.x, min(facing.y, facing.z)).toVar();
    const notX = facing.x.lessThanEqual(least).toVar();
    const notZ = facing.z.lessThanEqual(least).and(notX.not()).toVar();
    const plane = (at: Vec2, shift: number): Plane => ({
      at: at.add(vec2(shift * LAYER_TEXTURES.broadMetres, shift * LAYER_TEXTURES.detailMetres)) as Vec2,
      dx: at.dFdx() as Vec2, dy: at.dFdy() as Vec2
    });
    const x = plane(p.zy as Vec2, PLANE_SHIFTS[0]);
    const y = plane(p.xz as Vec2, PLANE_SHIFTS[1]);
    const z = plane(p.xy as Vec2, PLANE_SHIFTS[2]);
    const choose = (isFirst: typeof notX, a: Plane, b: Plane): Plane => ({
      at: select(isFirst, a.at, b.at).toVar() as Vec2,
      dx: select(isFirst, a.dx, b.dx).toVar() as Vec2,
      dy: select(isFirst, a.dy, b.dy).toVar() as Vec2
    });
    const raw = pow(
      vec2(select(notX, facing.y, facing.x), select(notZ, facing.y, facing.z)).sub(least).max(1e-4) as Vec2,
      vec2(LAYER_BLEND.projectionSharpness)
    ).toVar();
    this.planes = {
      planes: [choose(notX, y, x), choose(notZ, y, z)],
      weights: raw.div(raw.x.add(raw.y)).toVar() as Vec2
    };
    return this.planes;
  }
}
