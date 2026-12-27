import {
  Color, DirectionalLight, HemisphereLight, Mesh, MeshBasicNodeMaterial, MeshStandardNodeMaterial, NoColorSpace, PCFShadowMap, PMREMGenerator,
  InstancedMesh, PerspectiveCamera, PointLight, RenderPipeline, RenderTarget, Scene, SphereGeometry, BackSide, Vector3, type Material, type Sphere,
  type BufferGeometry, type ColorRepresentation, type ToneMapping, ACESFilmicToneMapping, WebGPURenderer
} from 'three/webgpu';
import {
  attribute, dot, exp, float, fog, fract, max, mix, normalize, pass, uniform, positionWorldDirection, renderOutput, screenCoordinate, screenSize, screenUV, smoothstep, vec2, vec3, vec4
} from 'three/tsl';
import { ao } from 'three/addons/tsl/display/GTAONode.js';
import { bloom } from 'three/addons/tsl/display/BloomNode.js';
import { SurfaceBaker, surfacePreset, type BakedSurface, type SurfacePresetId } from '../surface';
import type { Float, Vec2, Vec3, Vec4 } from '../surface/nodes/types';
import { bakeLayerTextures, dressSurface, type LayerTextures, type LayerUse } from '../layers';
import { hang, type Air } from './atmosphere';
import { Detail } from './detail';
import { cloud, drift, wear, wearing, worldPosition, type Layer } from './layers';
import { Pace } from './pace';
import { cutApart, shareOut } from './parts';

export type Triple = readonly [number, number, number];

export interface View {
  position: Triple;
  /** Degrees turned left of -z, and degrees tilted up. */
  yaw: number;
  pitch: number;
  fov: number;
  orbit?: Partial<Orbit>;
}

/** How far a visitor may turn about, climb, and draw near or away from, the point the view looks at. */
export interface Orbit {
  /** Metres from the eye to that point. */
  ahead: number;
  /** Degrees either way from the opening view; 180 is all the way round. */
  turn: number;
  /** Degrees above and below the opening view. */
  climb: number;
  sink: number;
  /** Least and greatest distance, as shares of `ahead`. */
  near: number;
  far: number;
}

export interface Grade {
  /** Rays the ambient occlusion spends on a pixel. */
  occlusionSamples: number;
  /** Size of the occlusion pass, as a share of the picture. */
  occlusionScale: number;
  exposure: number;
  /** Multiplies the finished picture's shadows and highlights. */
  shadows: Triple;
  highlights: Triple;
  /** Added to the darkest tones, so black never goes quite black. */
  lift: Triple;
  contrast: number;
  saturation: number;
  bloom: number;
  bloomThreshold: number;
  occlusion: number;
  occlusionMetres: number;
  vignette: number;
}

const DEFAULT_GRADE: Grade = {
  exposure: 1, occlusionSamples: 16, occlusionScale: 1, shadows: [1, 1, 1], highlights: [1, 1, 1], lift: [0, 0, 0], contrast: 1.08, saturation: 1.05,
  bloom: 0.12, bloomThreshold: 0.9, occlusion: 0.85, occlusionMetres: 0.3, vignette: 0.25
};

const SHADOW_MAP = 4096;
const SETTLING_FRAMES = 3;

function linear(colour: ColorRepresentation): Vec3 {
  const { r, g, b } = new Color(colour);
  return vec3(r, g, b) as unknown as Vec3;
}

/** One lit scene and the shared picture-making behind it: shadows, sky light, fog and grading. */
export class SceneStage {
  public readonly scene = new Scene();
  public readonly camera = new PerspectiveCamera(60, 16 / 9, 0.05, 400);
  private readonly baker: SurfaceBaker;
  /** Set by `view`, for the page's controls. */
  public orbit: Orbit = { ahead: 4, turn: 180, climb: 35, sink: 1.5, near: 0.45, far: 1.5 };
  private pipeline: RenderPipeline | null = null;
  private air: ((direction: Vec3) => Vec3) | null = null;
  private coverings: LayerTextures | null = null;
  private frames = 0;
  /** Seconds since the scene began, for what moves by itself. A picture is always taken at 0. */
  public readonly clock = uniform(0) as unknown as Float & { value: number };
  private readonly movers: Array<(seconds: number) => void> = [];
  private isRestless = false;
  /**
   * Triangles in the largest piece that is drawn whole. What has more is cut into parts that lie close together, so that those
   * out of sight cost nothing, and each is drawn as finely as its own distance asks.
   */
  public readonly most = 60_000;
  private detail: Detail | null = null;
  private readonly pace = new Pace();
  /** Height in pixels of the finished picture. */
  private high = 1080;
  private readonly turning: Mesh[] = [];
  private readonly solids: Array<{ mesh: Mesh; bounds: Sphere }> = [];

  public constructor(public readonly renderer: WebGPURenderer) {
    this.baker = new SurfaceBaker(renderer);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = PCFShadowMap;
  }

  public bake(id: SurfacePresetId, size = 1024): Promise<BakedSurface> {
    return this.baker.bake(surfacePreset(id), { size, anisotropy: 16 });
  }

  /** Lays the runtime's coverings over a layer. The scene's meshes are already in world metres. */
  public async coat(layer: Layer, layers: readonly LayerUse[]): Promise<(material: MeshStandardNodeMaterial) => void> {
    this.coverings ??= await bakeLayerTextures(this.renderer);
    const dressed = dressSurface(wearing(layer), { layers, textures: this.coverings });
    return (material) => {
      dressed.applyTo(material);
      if (layer.glow === undefined) return;
      const buried = dressed.coverage.sand ?? dressed.coverage.snow ?? float(0);
      material.emissiveNode = layer.glow.mul(buried.oneMinus());
    };
  }

  public view({ position, yaw, pitch, fov, orbit }: View): void {
    this.orbit = { ...this.orbit, ...orbit };
    this.camera.fov = fov;
    this.camera.position.set(...position);
    this.camera.rotation.set(pitch * Math.PI / 180, yaw * Math.PI / 180, 0, 'YXZ');
    this.camera.updateProjectionMatrix();
    this.camera.updateMatrixWorld();
  }

  /** Has something moved by the clock. `castsShadow` keeps shadows drawn afresh, which costs every frame. */
  public follow(move: (seconds: number) => void, castsShadow = false): void {
    this.movers.push(move);
    this.isRestless ||= castsShadow;
    move(this.clock.value);
  }

  /** Tells how many milliseconds the last frame took, so that a machine that cannot keep up is given less to draw. */
  public pass(milliseconds: number): void {
    this.pace.tell(milliseconds);
  }

  /** Sets the clock. */
  public advance(seconds: number): void {
    this.clock.value = seconds;
    for (const move of this.movers) move(seconds);
  }

  /** The plain sky's colour in a direction, without its clouds. */
  public skyward(direction: Vec3): Vec3 {
    if (this.air === null) throw new Error('The sky has not been made yet.');
    return this.air(direction);
  }

  /** Where the line of sight through a pixel of the 1920 by 1080 picture meets the ground. */
  public strike(pixelX: number, pixelY: number, height: (x: number, z: number) => number): Vector3 {
    const direction = new Vector3(pixelX / 960 - 1, 1 - pixelY / 540, 0.5).unproject(this.camera).sub(this.camera.position).normalize();
    const point = this.camera.position.clone();
    for (let step = 0; step < 4000; step += 1) {
      point.addScaledVector(direction, 0.02);
      if (point.y <= height(point.x, point.z)) return point.setY(height(point.x, point.z));
    }
    throw new Error(`No ground lies at pixel ${pixelX}, ${pixelY}.`);
  }

  /** The number of the one drawn among its crowd, whichever part of the crowd it has been put in. */
  public get lot(): Float {
    return attribute('lot', 'float').add(0.5).floor() as unknown as Float;
  }

  /** Adds a finished surface, and gives back the parts it was cut into. `layer` is the camera's, for what mirrors leave out. */
  public add(geometry: BufferGeometry, dress: Layer | ((material: MeshStandardNodeMaterial) => void), casts = true, layer = 0): Mesh[] {
    const material = new MeshStandardNodeMaterial();
    if (typeof dress === 'function') dress(material);
    else wear(material, dress);
    return cutApart(geometry, this.most).map((part) => {
      const mesh = new Mesh(part, material);
      mesh.castShadow = casts;
      mesh.receiveShadow = true;
      mesh.frustumCulled = false;
      mesh.layers.set(layer);
      this.scene.add(mesh);
      return mesh;
    });
  }

  /**
   * Has everything added so far drawn no finer than the eye can tell. The last thing done to a scene. Coarser versions of what is
   * solid are made while the scene is already on show, and take their places as they are done.
   */
  public simplify(): void {
    const { ahead, far } = this.orbit;
    const aim = this.camera.position.clone().add(this.camera.getWorldDirection(new Vector3()).multiplyScalar(ahead));
    const meshes: Mesh[] = [];
    this.scene.updateMatrixWorld();
    this.scene.traverse((thing) => { if (thing instanceof Mesh) meshes.push(thing as Mesh); });
    this.detail = new Detail(this.camera.fov, { aim, reach: ahead * Math.max(far, 1) });
    this.detail.take(meshes);
  }

  /** Adds a flat sheet, such as a flame or smoke, that turns about its own upright to face the eye. */
  public face(mesh: Mesh): void {
    mesh.frustumCulled = false;
    this.turning.push(mesh);
    this.scene.add(mesh);
  }

  /** Adds a mesh that brings its own material. */
  public put<Kind extends Mesh<BufferGeometry, Material>>(mesh: Kind, casts = true, receives = true): Kind {
    if (mesh instanceof InstancedMesh) {
      const parts = shareOut(mesh as InstancedMesh<BufferGeometry, Material>, this.most);
      for (const part of parts) {
        part.castShadow = casts;
        part.receiveShadow = receives;
        part.frustumCulled = false;
        this.scene.add(part);
      }
      return mesh;
    }
    mesh.castShadow = casts;
    mesh.receiveShadow = receives;
    mesh.frustumCulled = false;
    this.scene.add(mesh);
    return mesh;
  }

  /** Sunlight arriving from `direction`, with shadows over `reach` metres around `centre`. */
  public sun(colour: ColorRepresentation, intensity: number, direction: Triple, centre: Triple, reach: number, softness = 2, normalBias = 0.012): void {
    const light = new DirectionalLight(colour, intensity);
    light.target.position.set(...centre);
    light.position.set(...centre).add(new Vector3(...direction).normalize().multiplyScalar(40));
    light.castShadow = true;
    light.shadow.mapSize.set(SHADOW_MAP, SHADOW_MAP);
    light.shadow.radius = softness;
    light.shadow.bias = -0.0003;
    light.shadow.normalBias = normalBias;
    Object.assign(light.shadow.camera, { left: -reach, right: reach, top: reach, bottom: -reach, near: 1, far: 90 });
    this.scene.add(light, light.target);
  }

  public lamp(colour: ColorRepresentation, intensity: number, at: Triple, casts = true, decay = 2): void {
    const light = new PointLight(colour, intensity, 0, decay);
    light.position.set(...at);
    light.castShadow = casts;
    light.shadow.mapSize.set(2048, 2048);
    light.shadow.radius = 3;
    light.shadow.bias = -0.002;
    light.shadow.normalBias = 0.01;
    light.shadow.camera.near = 0.05;
    this.scene.add(light);
  }

  /** Light from all round, fading from `below` through `horizon` to `above`, with an optional glow. */
  public sky(
    above: ColorRepresentation, horizon: ColorRepresentation, below: ColorRepresentation, intensity: number,
    glow?: { colour: ColorRepresentation; direction: Triple; strength: number; tightness: number; veils?: boolean },
    clouds?: { colour: ColorRepresentation; shade: ColorRepresentation; amount: number; seed?: number },
    over?: (colour: Vec3, direction: Vec3) => Vec3
  ): void {
    const towards = new Vector3(...(glow?.direction ?? [0, 1, 0])).normalize();
    const air = (direction: Vec3): Vec3 => {
      const up = smoothstep(float(0), float(0.62), direction.y.max(0).pow(0.8));
      const down = smoothstep(float(0), float(-0.35), direction.y);
      const plain = mix(mix(linear(horizon), linear(above), up), linear(below), down) as unknown as Vec3;
      if (glow === undefined) return plain;
      const facing = max(dot(direction, vec3(towards.x, towards.y, towards.z)), 0);
      // A strong sun bleaches the sky about it; adding its colour to the blue would turn it mauve.
      if (glow.veils === true) return mix(plain, linear(glow.colour), facing.pow(glow.tightness).mul(glow.strength).clamp(0, 1)) as unknown as Vec3;
      return plain.add(linear(glow.colour).mul(facing.pow(glow.tightness)).mul(glow.strength)) as unknown as Vec3;
    };
    this.air = air;
    const looking = positionWorldDirection as unknown as Vec3;
    const height = looking.y;
    let colour = air(looking);
    if (clouds !== undefined) {
      // Clouds lie on a flat sheet overhead, so they crowd together towards the horizon.
      const sheet = looking.div(max(height, 0.03).add(0.3));
      const flat = vec3(sheet.x.add(clouds.seed ?? 0), 0, sheet.z.mul(1.3)) as unknown as Vec3;
      const curl = vec3(drift(1.6, 81, flat), 0, drift(1.6, 87, flat)).mul(0.22) as unknown as Vec3;
      const thick = (at: Vec3): Float => cloud(1.25, 40, at).add(cloud(5.3, 60, at).mul(0.34)).add(drift(19, 66, at).mul(0.05));
      const at = flat.add(curl).toVar() as unknown as Vec3;
      const density = thick(at).toVar();
      // Less cloud between here and the sun means a brighter face.
      const lit = smoothstep(float(-0.12), float(0.3), density.sub(thick(at.add(vec3(towards.x, 0, towards.z).mul(0.12)) as unknown as Vec3)).add(0.06));
      const share = smoothstep(float(-0.02), float(0.42), density).mul(smoothstep(float(0.0), float(0.13), height)).mul(clouds.amount);
      const face = mix(linear(clouds.shade), linear(clouds.colour), lit.mul(0.75).add(smoothstep(float(0.55), float(0.05), density).mul(0.25)));
      colour = mix(colour, face, share) as unknown as Vec3;
    }
    if (over !== undefined) colour = over(colour, looking);
    const material = new MeshBasicNodeMaterial({ side: BackSide, depthWrite: false, fog: false });
    material.colorNode = colour;
    const room = new Scene();
    room.add(new Mesh(new SphereGeometry(50, 48, 32), material));
    const generator = new PMREMGenerator(this.renderer);
    this.scene.environment = generator.fromScene(room).texture;
    this.scene.environmentIntensity = intensity;
    // The dome is drawn after everything solid and as far off as can be, so that only the sky that shows is ever worked out.
    const backdrop = new MeshBasicNodeMaterial({ side: BackSide, depthWrite: false, fog: false });
    backdrop.colorNode = colour;
    Object.assign(backdrop, { polygonOffset: true, polygonOffsetUnits: 4000 });
    const dome = new Mesh(new SphereGeometry(300, 48, 32), backdrop);
    dome.renderOrder = 1e9;
    dome.frustumCulled = false;
    this.scene.add(dome);
  }

  public fill(above: ColorRepresentation, below: ColorRepresentation, intensity: number): void {
    this.scene.add(new HemisphereLight(above, below, intensity));
  }

  /** Haze that thickens with distance and thins with height. `airy` is how far it takes the sky's own colour. */
  public haze(colour: ColorRepresentation, perMetre: number, thinning = 0, start = 0, airy = 0): void {
    const { position } = this.camera;
    const away = max(worldPosition.sub(vec3(position.x, position.y, position.z)).length().sub(start), 0);
    const thickness = exp(max(worldPosition.y, 0).mul(-thinning)).mul(perMetre);
    let veil = linear(colour);
    if (this.air !== null && airy > 0) {
      const direction = normalize(worldPosition.sub(vec3(position.x, position.y, position.z)));
      veil = mix(veil, this.air(vec3(direction.x, direction.y.max(0.01), direction.z) as unknown as Vec3), airy) as unknown as Vec3;
    }
    this.scene.fogNode = fog(veil as never, exp(away.mul(thickness).negate()).oneMinus() as never);
  }

  /** `shimmer` bends the picture as hot air does: how far to look aside at each place on screen. */
  public compose(overrides: Partial<Grade> = {}, air?: Air, shimmer?: (spot: Vec2, away: Float) => Vec2): void {
    const grade = { ...DEFAULT_GRADE, ...overrides };
    const picture = pass(this.scene, this.camera, { samples: 0 });
    const lit = shimmer === undefined ? picture.getTextureNode('output')
      : picture.getTextureNode('output').sample(screenUV.add(shimmer(screenUV as unknown as Vec2, picture.getViewZNode().negate() as unknown as Float)) as never);
    const shade = ao(picture.getTextureNode('depth') as never, null as never, this.camera);
    shade.radius.value = grade.occlusionMetres;
    shade.thickness.value = grade.occlusionMetres * 1.5;
    shade.samples.value = grade.occlusionSamples;
    shade.resolutionScale = grade.occlusionScale;
    const shaded = shade.getTextureNode();
    let open = float(0) as unknown as Float;
    // The occlusion pass is dithered over a small square; averaging one square removes the pattern.
    for (let y = -2; y <= 2; y += 1) {
      for (let x = -2; x <= 2; x += 1) {
        open = open.add(shaded.sample(screenUV.add(vec2(x, y).div(screenSize.mul(grade.occlusionScale)))).r as unknown as Float);
      }
    }
    const occluded = mix(float(1), open.div(25), grade.occlusion);
    let light = (lit.rgb as unknown as Vec3).mul(occluded) as unknown as Vec3;
    if (air !== undefined) {
      const spot = vec4(screenUV.x.mul(2).sub(1), screenUV.y.mul(-2).add(1), 0.5, 1);
      const ahead = uniform(this.camera.projectionMatrixInverse).mul(spot).toVar();
      const ray = ahead.xyz.div(ahead.w).toVar();
      const world = uniform(this.camera.matrixWorld);
      const eye = world.mul(vec4(0, 0, 0, 1)).xyz.toVar() as unknown as Vec3;
      const sight = normalize(world.mul(vec4(ray, 0)).xyz).toVar() as unknown as Vec3;
      const away = (picture.getViewZNode() as unknown as Float).mul(normalize(ray).z.reciprocal()).toVar() as unknown as Float;
      light = hang(air, light.toVar() as unknown as Vec3, eye, sight, away);
    }
    const halo = bloom(vec4(light, 1) as never, grade.bloom, 0.6, grade.bloomThreshold);
    halo.smoothWidth.value = 1.2;
    const glare = halo.rgb as unknown as Vec3;
    const shown = renderOutput(vec4(light.add(glare).mul(grade.exposure), 1), ACESFilmicToneMapping as ToneMapping, 'srgb').rgb as unknown as Vec3;
    const brightness = (colour: Vec3): Float => dot(colour, vec3(0.2126, 0.7152, 0.0722));
    const rich = mix(vec3(brightness(shown)), shown, grade.saturation);
    // Contrast about a pivot, but bending towards black rather than running into it.
    const pivot = 0.42;
    const deep = rich.max(0).div(pivot).min(1).pow(grade.contrast).mul(pivot);
    const crisp = deep.add(rich.sub(pivot).max(0).mul(grade.contrast)).clamp(0, 1) as unknown as Vec3;
    const tone = smoothstep(float(0.05), float(0.7), brightness(crisp));
    const corner = screenUV.sub(0.5).length();
    const lifted = crisp.add(vec3(...grade.lift).mul(crisp.oneMinus())) as unknown as Vec3;
    const graded = lifted.mul(mix(vec3(...grade.shadows), vec3(...grade.highlights), tone))
      .mul(smoothstep(float(0.35), float(0.85), corner).mul(grade.vignette).oneMinus());
    // Half a step of ordered noise, so that smooth skies and dark corners do not band.
    const grain = fract(fract(dot(screenCoordinate.xy.floor(), vec2(0.06711056, 0.00583715))).mul(52.9829189)).sub(0.5).div(255);
    this.pipeline = new RenderPipeline(this.renderer, vec4(graded.add(grain).clamp(0, 1), 1) as unknown as Vec4);
    this.pipeline.outputColorTransform = false;
  }

  public render(): void {
    if (this.pipeline === null) throw new Error('The scene was never composed.');
    const { x, z } = this.camera.position;
    for (const sheet of this.turning) sheet.rotation.y = Math.atan2(x - sheet.position.x, z - sheet.position.z);
    this.arrange();
    this.detail?.choose(this.camera.position, this.high, this.pace.coarseness);
    this.pipeline.render();
    // Nothing moves but the eye, so shadows drawn while the scene settles are good for ever.
    // By then every material has been built too, and what lies out of sight can be left out.
    this.frames += 1;
    if (this.frames === SETTLING_FRAMES) {
      this.scene.traverse((thing) => {
        const { shadow } = thing as Partial<DirectionalLight>;
        if (shadow != null && !this.isRestless) shadow.autoUpdate = false;
        thing.frustumCulled = true;
        const mesh = thing as InstancedMesh;
        if (mesh.userData.isBoundless === true) mesh.frustumCulled = false;
        if (mesh.isMesh !== true || (mesh.material as Material).transparent) return;
        const owner = mesh.isInstancedMesh ? mesh : mesh.geometry;
        if (owner.boundingSphere === null) owner.computeBoundingSphere();
        this.solids.push({ mesh, bounds: owner.boundingSphere!.clone().applyMatrix4(mesh.matrixWorld) });
      });
    }
  }

  /**
   * Draws what is near before what is far, so that hidden surfaces are never shaded. Most pieces are merged in world space
   * and share one origin, so the renderer cannot tell by itself. Ground and sky surround the eye: they come by their size.
   */
  private arrange(): void {
    for (const { mesh, bounds } of this.solids) {
      const away = bounds.center.distanceTo(this.camera.position);
      mesh.renderOrder = away > bounds.radius ? away - bounds.radius : bounds.radius;
    }
  }

  /** Waits until every coarser version is made and in place. */
  public async settled(): Promise<void> {
    await this.detail?.settled();
  }

  /** What the last frame drew. */
  public drawn(): { triangles: number; calls: number } {
    const { triangles, drawCalls } = this.renderer.info.render;
    return { triangles, calls: drawCalls };
  }

  /** Fits the picture to a window. */
  public resize(width: number, height: number, ratio: number): void {
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.setPixelRatio(ratio);
    this.renderer.setSize(width, height);
    this.high = height * ratio;
  }

  /** Draws one frame off screen, `oversample` times larger each way, and shrinks it to size. */
  public async photograph(width: number, height: number, oversample: number): Promise<string> {
    const [wide, high] = [width * oversample, height * oversample];
    await this.settled();
    this.high = height;
    this.renderer.setPixelRatio(1);
    this.renderer.setSize(wide, high, false);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    const target = new RenderTarget(wide, high, { depthBuffer: false, colorSpace: NoColorSpace });
    // Shadow maps and occlusion need a first frame before the one that counts.
    for (let frame = 0; frame < 2; frame += 1) {
      this.renderer.setRenderTarget(target);
      this.render();
      this.renderer.setRenderTarget(null);
    }
    const raw = await this.renderer.readRenderTargetPixelsAsync(target, 0, 0, wide, high);
    target.dispose();
    const pixels = new Uint8ClampedArray(raw.buffer, raw.byteOffset, wide * high * 4);
    const isBottomUp = 'isWebGLBackend' in this.renderer.backend;
    const shrunk = new Uint8ClampedArray(width * height * 4);
    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1) {
        const at = ((isBottomUp ? height - 1 - y : y) * width + x) * 4;
        for (let channel = 0; channel < 3; channel += 1) {
          let sum = 0;
          for (let v = 0; v < oversample; v += 1) {
            for (let u = 0; u < oversample; u += 1) sum += pixels[((y * oversample + v) * wide + x * oversample + u) * 4 + channel]!;
          }
          shrunk[at + channel] = sum / (oversample * oversample);
        }
        shrunk[at + 3] = 255;
      }
    }
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext('2d');
    if (context === null) throw new Error('The browser has no 2D canvas.');
    context.putImageData(new ImageData(shrunk, width, height), 0, 0);
    return canvas.toDataURL('image/png');
  }
}

export type SceneBuilder = (stage: SceneStage) => Promise<void>;
