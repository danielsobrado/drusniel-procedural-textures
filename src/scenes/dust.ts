import { AdditiveBlending, BufferAttribute, InstancedBufferAttribute, InstancedBufferGeometry, Mesh, MeshBasicNodeMaterial, NormalBlending } from 'three/webgpu';
import { attribute, cameraPosition, cameraWorldMatrix, cross, float, max, mix, normalize, positionGeometry, sin, smoothstep, vec2, vec3, vec4, varying } from 'three/tsl';
import type { Float, Vec2, Vec3, Vec4 } from '../surface/nodes/types';
import { Random } from '../shapes/noise';
import type { SceneStage, Triple } from './stage';

export interface Dust {
  count: number;
  /** The box it drifts in, and its middle. What leaves one side comes in at the other. */
  centre: Triple;
  box: Triple;
  /** Metres a second. */
  wind: Triple;
  /** Across a speck, and how many times longer it is along the wind: 1 is round. */
  size: number;
  long?: number;
  colour: Triple;
  /** What some of them are instead, and how many: sparks among ash. */
  other?: Triple;
  otherShare?: number;
  opacity: number;
  /** How far specks swing about, in metres. */
  sway?: number;
  adds?: boolean;
  seed: number;
}

/** Things that fall or blow through the air for ever: rain, ash, sparks, spray, driven snow. At clock 0 they always hang in the same places. */
export function blow(stage: SceneStage, dust: Dust): Mesh {
  const { count, centre, box, wind, size, long = 1, colour, other = colour, otherShare = 0, opacity, sway = 0, adds = false } = dust;
  const random = new Random(dust.seed);
  const geometry = new InstancedBufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(new Float32Array([-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0]), 3));
  geometry.setIndex([0, 1, 2, 0, 2, 3]);
  geometry.setAttribute('seat', new InstancedBufferAttribute(Float32Array.from({ length: count * 4 }, () => random.next()), 4));
  geometry.instanceCount = count;
  const seat = attribute('seat', 'vec4') as unknown as Vec4;
  const spans = vec3(...box);
  const swing = vec3(sin(stage.clock.mul(1.1).add(seat.w.mul(40))), sin(stage.clock.mul(0.7).add(seat.w.mul(90))), sin(stage.clock.mul(0.9).add(seat.w.mul(60)))).mul(sway);
  const pace = seat.w.mul(0.5).add(0.75);
  const spot = seat.xyz.add(vec3(...wind).mul(pace).mul(stage.clock).div(spans)).fract().sub(0.5).mul(spans).add(vec3(...centre)).add(swing).toVar() as unknown as Vec3;
  const corner = positionGeometry;
  const girth = seat.w.mul(1.3).add(0.45).mul(size);
  const material = new MeshBasicNodeMaterial({ transparent: true, depthWrite: false, fog: false, blending: adds ? AdditiveBlending : NormalBlending });
  if (long > 1) {
    const down = normalize(vec3(...wind));
    const side = normalize(cross(down, cameraPosition.sub(spot)));
    material.positionNode = spot.add(side.mul(corner.x.mul(girth))).add(down.mul(corner.y.mul(girth).mul(long)));
  } else {
    const [side, up] = [cameraWorldMatrix.mul(vec4(1, 0, 0, 0)).xyz, cameraWorldMatrix.mul(vec4(0, 1, 0, 0)).xyz];
    material.positionNode = spot.add(side.mul(corner.x.mul(girth))).add(up.mul(corner.y.mul(girth)));
  }
  const place = varying(corner.xy) as unknown as Vec2;
  const own = varying(seat.w) as unknown as Float;
  const isOther = smoothstep(float(1 - otherShare - 0.001), float(1 - otherShare), varying(seat.y.mul(7.31).fract()) as unknown as Float);
  const near = varying(smoothstep(float(1.3), float(3.2), cameraPosition.sub(spot).length())) as unknown as Float;
  const round = long > 1 ? smoothstep(float(0.5), float(0.1), max(place.x.abs(), place.y.abs())) : smoothstep(float(0.5), float(0.18), place.length());
  material.colorNode = mix(vec3(...colour), vec3(...other), isOther) as unknown as Vec3;
  material.opacityNode = round.mul(own.mul(0.6).add(0.4)).mul(opacity).mul(near);
  const mesh = new Mesh(geometry, material);
  mesh.frustumCulled = false;
  mesh.userData.isBoundless = true;
  mesh.renderOrder = 900;
  stage.scene.add(mesh);
  return mesh;
}

/** Bends the picture as air does above something hot; `amount` in shares of its height. */
export function heat(stage: SceneStage, waves: (at: Vec3) => Float, amount: number, from: number, to: number): (spot: Vec2, away: Float) => Vec2 {
  return (spot, away) => {
    const rise = stage.clock.mul(0.55);
    const at = vec3(spot.x.mul(26), spot.y.mul(19).sub(rise), rise.mul(0.4)) as unknown as Vec3;
    const share = smoothstep(float(from), float(to), away).mul(smoothstep(float(0.2), float(0.42), spot.y)).mul(smoothstep(float(0.85), float(0.6), spot.y));
    return vec2(waves(at), waves(at.add(9.3) as unknown as Vec3).mul(0.6)).mul(share).mul(amount) as unknown as Vec2;
  };
}
