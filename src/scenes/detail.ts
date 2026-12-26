import { Box3, BufferAttribute, BufferGeometry, InstancedBufferGeometry, InstancedMesh, Matrix4, Mesh, Vector3, type InterleavedBufferAttribute, type Material } from 'three/webgpu';
import type { Order, Shape } from './coarsen';

/** How far a coarser shape may stray from the true one on screen, in pixels. */
const STRAY = 0.7;
/** Where leaves and twigs are thinned out, those left may grow to this many square pixels. */
const FLECK = 3;
/** Distances in metres, on a picture 1080 pixels high, from which each coarser shape will do. */
const STEPS = [4, 8, 16, 32, 64, 128];
const HIGH = 1080;
/** Pictures up to this many pixels high are allowed for when shapes too fine ever to be seen are thrown away. */
const HIGHEST = 1620;
/** Shapes of fewer triangles than this are drawn as they are. */
const LEAST = 24;
/** A crowd's shape made of separate bits, none of more triangles than this on average, is leaf or twig: it is thinned out, not smoothed. */
const BIT = 40;
/** Helpers that make coarser shapes while the scene is already on show. */
const HELPERS = 3;
/** What a change of 1 in an attribute counts for, in multiples of the error allowed. Places in a texture are in metres and count in full. */
const COUNTS: Readonly<Record<string, number>> = { uv: 1, normal: -5, local: -3, paint: -4, tint: -1.5, tone: -1.5, fresh: -1.5 };

/** One version of a shape: where it lies in the index, and how far in metres it strays from the finest. */
export interface Level { first: number; count: number; error: number }

/** A simpler way to draw every bit of a leafy shape: how much it has to grow to cover as much, and how far in metres it strays. */
export interface Plain { index: Uint32Array; grown: number; stray: number }

/** Where the eye may go: anywhere up to `reach` metres from `aim`. */
export interface Roaming { aim: Vector3; reach: number }

/** One shape in one place. Its versions lie one behind another in its index, and one of them is drawn. */
interface Piece { geometry: BufferGeometry; bounds: Box3; levels: readonly Level[]; scale: number }

/** Shapes shown by one mesh or by several, for a helper to work on. */
interface Job { meshes: Mesh[]; geometry: BufferGeometry }

const isBent = ({ positionNode, transparent }: Material & { positionNode?: unknown }): boolean => transparent || (positionNode ?? null) !== null;

/** Every attribute that bears on the look of a surface, side by side, and what each counts for. */
function looks(geometry: BufferGeometry): { values: Float32Array<ArrayBuffer>; weights: number[] } {
  const chosen = Object.entries(geometry.attributes).filter(([name]) => COUNTS[name] !== undefined);
  const weights = chosen.flatMap(([name, { itemSize }]) => Array.from({ length: itemSize }, () => COUNTS[name]!));
  const count = geometry.getAttribute('position').count;
  const values = new Float32Array(count * weights.length);
  let at = 0;
  for (const [, { array, itemSize }] of chosen) {
    for (let vertex = 0; vertex < count; vertex += 1) for (let item = 0; item < itemSize; item += 1) values[vertex * weights.length + at + item] = array[vertex * itemSize + item]!;
    at += itemSize;
  }
  return { values, weights };
}

/** One index for all versions, one behind another. */
function shelve(shapes: readonly Shape[]): { index: Uint32Array; levels: Level[] } {
  const index = new Uint32Array(shapes.reduce((sum, shape) => sum + shape.index.length, 0));
  let first = 0;
  const levels = shapes.map((shape) => {
    index.set(shape.index, first);
    first += shape.index.length;
    return { first: first - shape.index.length, count: shape.index.length, error: shape.error };
  });
  return { index, levels };
}

/** The same surface with another index, and only the corners that index asks for. */
function trimmed(geometry: BufferGeometry, index: Uint32Array): BufferGeometry {
  const renamed = new Int32Array(geometry.getAttribute('position').count).fill(-1);
  const kept: number[] = [];
  const own = index.map((vertex) => {
    if (renamed[vertex] === -1) renamed[vertex] = kept.push(vertex) - 1;
    return renamed[vertex]!;
  });
  const other = new BufferGeometry();
  for (const [name, { array, itemSize }] of Object.entries(geometry.attributes)) {
    const values = new Float32Array(kept.length * itemSize);
    for (const [place, vertex] of kept.entries()) for (let item = 0; item < itemSize; item += 1) values[place * itemSize + item] = array[vertex * itemSize + item]!;
    other.setAttribute(name, new BufferAttribute(values, itemSize));
  }
  other.setIndex(new BufferAttribute(own, 1));
  return other;
}

/** The same shape again, for a mesh that has to choose its version for itself. */
function twin(geometry: BufferGeometry, index = geometry.getIndex()): BufferGeometry {
  const other = new BufferGeometry();
  for (const [name, attribute] of Object.entries(geometry.attributes)) other.setAttribute(name, attribute);
  other.setIndex(index);
  other.boundingBox = geometry.boundingBox;
  other.boundingSphere = geometry.boundingSphere;
  return other;
}

/** The greatest scale a thing, or any of a crowd, stands at. */
function largest(mesh: Mesh): number {
  const own = mesh.matrixWorld.getMaxScaleOnAxis();
  if (!(mesh instanceof InstancedMesh)) return own;
  const matrix = new Matrix4();
  let scale = 0;
  for (let index = 0; index < mesh.count; index += 1) {
    mesh.getMatrixAt(index, matrix);
    scale = Math.max(scale, matrix.getMaxScaleOnAxis());
  }
  return scale * own;
}

function boundsOf(mesh: Mesh): Box3 {
  if (mesh instanceof InstancedMesh) mesh.computeBoundingBox();
  else if (mesh.geometry.boundingBox === null) mesh.geometry.computeBoundingBox();
  return (mesh instanceof InstancedMesh ? mesh.boundingBox! : mesh.geometry.boundingBox!).clone().applyMatrix4(mesh.matrixWorld);
}

/** Which separate bit each triangle belongs to, and how many there are. */
function bitsOf(index: ArrayLike<number>, vertices: number): { of: Uint32Array; count: number } {
  const parent = Uint32Array.from({ length: vertices }, (_, vertex) => vertex);
  const root = (vertex: number): number => {
    let at = vertex;
    while (parent[at] !== at) at = parent[at] = parent[parent[at]!]!;
    return at;
  };
  for (let corner = 0; corner < index.length; corner += 3) {
    const first = root(index[corner]!);
    parent[root(index[corner + 1]!)] = first;
    parent[root(index[corner + 2]!)] = first;
  }
  const numbers = new Int32Array(vertices).fill(-1);
  const of = new Uint32Array(index.length / 3);
  let count = 0;
  for (let triangle = 0; triangle < of.length; triangle += 1) {
    const own = root(index[triangle * 3]!);
    if (numbers[own] === -1) numbers[own] = count++;
    of[triangle] = numbers[own]!;
  }
  return { of, count };
}

/**
 * Versions of a leafy shape with half, a quarter, an eighth of its leaves and so on, those left grown so that they cover as much
 * as before. `error` is the area in square metres that a grown leaf comes to.
 */
function thinOut(geometry: BufferGeometry, bits: { of: Uint32Array; count: number }): { geometry: BufferGeometry; levels: Level[] } {
  const index = geometry.getIndex()!.array;
  const plain = geometry.userData.plain as Plain | undefined;
  const [simple, share] = [plain?.index ?? index, plain === undefined ? 1 : plain.index.length / index.length];
  const points = geometry.getAttribute('position').array;
  const vertices = points.length / 3;
  // Where each bit has its middle, and how large they are.
  const middles = new Float64Array(bits.count * 4);
  let area = 0;
  const [a, b, c] = [new Vector3(), new Vector3(), new Vector3()];
  for (const [triangle, bit] of bits.of.entries()) {
    for (const [corner, point] of [a, b, c].entries()) {
      const vertex = index[triangle * 3 + corner]!;
      point.set(points[vertex * 3]!, points[vertex * 3 + 1]!, points[vertex * 3 + 2]!);
      middles[bit * 4]! += point.x;
      middles[bit * 4 + 1]! += point.y;
      middles[bit * 4 + 2]! += point.z;
      middles[bit * 4 + 3]! += 1;
    }
    area += b.sub(a).cross(c.sub(a)).length() / 2;
  }
  const mean = area / bits.count;
  const [versions, moved, taken] = [[index as Uint32Array], [] as number[], [] as number[]];
  let first = index.length;
  const levels: Level[] = [{ first: 0, count: index.length, error: 0 }];
  for (let halving = plain === undefined ? 1 : 0; halving <= 4 && bits.count >> halving >= 12; halving += 1) {
    const every = 2 ** halving;
    const grown = Math.sqrt(every) * (plain?.grown ?? 1);
    const renamed = new Int32Array(vertices).fill(-1);
    const own: number[] = [];
    for (let triangle = 0; triangle < simple.length / 3; triangle += 1) {
      const bit = bits.of[Math.floor(triangle / share)]!;
      // Golden steps spread those that stay evenly through the order they grew in.
      if ((bit * 0.6180339887) % 1 >= 1 / every) continue;
      for (let corner = 0; corner < 3; corner += 1) {
        const vertex = simple[triangle * 3 + corner]!;
        if (renamed[vertex] === -1) {
          renamed[vertex] = vertices + taken.push(vertex) - 1;
          for (let axis = 0; axis < 3; axis += 1) {
            const middle = middles[bit * 4 + axis]! / middles[bit * 4 + 3]!;
            moved.push(middle + (points[vertex * 3 + axis]! - middle) * grown);
          }
        }
        own.push(renamed[vertex]!);
      }
    }
    versions.push(Uint32Array.from(own));
    levels.push({ first, count: own.length, error: Math.max(halving === 0 ? 0 : mean * every, FLECK * ((plain?.stray ?? 0) / STRAY) ** 2) });
    first += own.length;
  }
  const other = new BufferGeometry();
  for (const [name, attribute] of Object.entries(geometry.attributes)) {
    if (attribute.count !== vertices || name === 'lot') continue;
    const { array, itemSize } = attribute;
    const values = new Float32Array((vertices + taken.length) * itemSize);
    values.set(array as Float32Array);
    if (name === 'position') values.set(moved, array.length);
    else for (const [place, vertex] of taken.entries()) for (let item = 0; item < itemSize; item += 1) values[(vertices + place) * itemSize + item] = array[vertex * itemSize + item]!;
    other.setAttribute(name, new BufferAttribute(values, itemSize));
  }
  const all = new Uint32Array(first);
  for (const [place, version] of versions.entries()) all.set(version, levels[place]!.first);
  other.setIndex(new BufferAttribute(all, 1));
  return { geometry: other, levels };
}

/** Draws each piece of a scene no finer than the eye can tell from where it stands. */
export class Detail {
  private readonly pieces = new Map<Mesh, Piece>();
  /** Crowds of leafy shapes, whose `error` is an area. */
  private readonly leafy = new Map<Mesh, Piece>();
  private readonly ready: Array<{ job: Job; shapes: Shape[] }> = [];
  private readonly spread: number;
  private work: Promise<unknown> = Promise.resolve();

  /** `fov` in degrees, up and down the picture. */
  public constructor(fov: number, private readonly roaming: Roaming) {
    this.spread = 2 * Math.tan(fov * Math.PI / 360);
  }

  /** The size of a pixel in metres, `away` metres off on a picture `high` pixels high. */
  private pixel(away: number, high: number): number {
    return this.spread * away / high;
  }

  /** Thins out crowds of leaves at once, and sets helpers to work on all that is solid. */
  public take(meshes: readonly Mesh[]): void {
    const shown = new Map<unknown, Mesh[]>();
    const seen = new Set<BufferGeometry>();
    const numbered = new Map<unknown, BufferAttribute>();
    for (const mesh of meshes) {
      if (mesh instanceof InstancedMesh && mesh.geometry.getIndex() === null) {
        const points = mesh.geometry.getAttribute('position');
        if (!numbered.has(points)) numbered.set(points, new BufferAttribute(Uint32Array.from({ length: points.count }, (_, vertex) => vertex), 1));
        mesh.geometry.setIndex(numbered.get(points)!);
      }
      const index = mesh.geometry.getIndex();
      const given = mesh.geometry.userData.levels as readonly Level[] | undefined;
      if (given !== undefined) this.pieces.set(mesh, { geometry: mesh.geometry, bounds: boundsOf(mesh), levels: given, scale: largest(mesh) });
      if (index === null || index.count < LEAST * 3 || mesh.geometry instanceof InstancedBufferGeometry || isBent(mesh.material as Material)) continue;
      // Several meshes may show one shape, each from its own distance.
      if (seen.has(mesh.geometry)) mesh.geometry = twin(mesh.geometry);
      seen.add(mesh.geometry);
      const together = shown.get(index);
      if (together === undefined) shown.set(index, [mesh]);
      else together.push(mesh);
    }
    const jobs: Job[] = [];
    for (const together of shown.values()) {
      const [mesh] = together as [Mesh];
      const { geometry } = mesh;
      const index = geometry.getIndex()!;
      if (mesh instanceof InstancedMesh) {
        const bits = bitsOf(index.array, geometry.getAttribute('position').count);
        if (index.count / 3 / bits.count < BIT && bits.count >= 24) {
          this.thin(together, thinOut(geometry, bits));
          continue;
        }
      }
      jobs.push({ meshes: together, geometry });
    }
    this.work = this.employ(jobs.sort((a, b) => b.geometry.getIndex()!.count - a.geometry.getIndex()!.count));
  }

  private thin(crowds: readonly Mesh[], { geometry, levels }: { geometry: BufferGeometry; levels: Level[] }): void {
    for (const crowd of crowds) {
      const lot = crowd.geometry.getAttribute('lot') as BufferAttribute | InterleavedBufferAttribute | undefined;
      const bounds = boundsOf(crowd);
      const own = twin(geometry);
      own.boundingBox = crowd.geometry.boundingBox;
      if (lot !== undefined) own.setAttribute('lot', lot);
      crowd.geometry = own;
      this.leafy.set(crowd, { geometry: own, bounds, levels, scale: largest(crowd) });
    }
  }

  private order(meshes: readonly Mesh[]): Order | null {
    const [{ geometry }] = meshes as [Mesh];
    const isAlone = meshes.length === 1 && !(meshes[0] instanceof InstancedMesh);
    const scale = Math.max(...meshes.map(largest));
    const { aim, reach } = this.roaming;
    const away = Math.min(...meshes.map((mesh) => boundsOf(mesh).distanceToPoint(aim)));
    const nearest = isAlone ? Math.max(away - reach, 0) * HIGH / HIGHEST : 0;
    const steps = STEPS.filter((step, place) => (STEPS[place + 1] ?? Infinity) > nearest && (!isAlone || step <= away + reach));
    if (steps.length === 0) return null;
    const { values, weights } = looks(geometry);
    return {
      index: new Uint32Array(geometry.getIndex()!.array), positions: new Float32Array(geometry.getAttribute('position').array), looks: values, weights,
      errors: steps.map((step) => STRAY * this.pixel(step, HIGH) / scale), isFar: isAlone && steps[0]! <= nearest, isCut: !(meshes[0] instanceof InstancedMesh)
    };
  }

  private async employ(jobs: Job[]): Promise<void> {
    await Promise.all(Array.from({ length: Math.min(HELPERS, Math.max(navigator.hardwareConcurrency - 2, 1)) }, async () => {
      const helper = new Worker(new URL('./coarsen.worker.ts', import.meta.url), { type: 'module' });
      try {
        for (let job = jobs.shift(); job !== undefined; job = jobs.shift()) {
          // Asked for one at a time: gathering them all first would hold up the scene and fill the memory.
          const order = this.order(job.meshes);
          if (order === null) continue;
          const shapes = await new Promise<Shape[]>((done, fail) => {
            helper.onmessage = ({ data }: MessageEvent<Shape[]>) => done(data);
            helper.onerror = (event) => fail(new Error(event.message));
            helper.postMessage(order, [order.index.buffer, order.positions.buffer, order.looks.buffer]);
          });
          if (shapes.length > 1 || shapes[0]!.error > 0) this.ready.push({ job, shapes });
        }
      } finally {
        helper.terminate();
      }
    }));
  }

  /** Waits for all helpers, and puts everything they made in place. */
  public async settled(): Promise<void> {
    await this.work;
    while (this.ready.length > 0) this.swap();
  }

  private swap(): void {
    const { job: { meshes, geometry }, shapes } = this.ready.shift()!;
    const { index, levels } = shelve(shapes);
    const isAlone = meshes.length === 1 && !(meshes[0] instanceof InstancedMesh);
    const shared = new BufferAttribute(index, 1);
    for (const mesh of meshes) {
      const bounds = boundsOf(mesh);
      const old = mesh.geometry;
      if (old.boundingSphere === null) old.computeBoundingSphere();
      const own = isAlone ? trimmed(geometry, index) : twin(old, shared);
      own.boundingBox = old.boundingBox;
      own.boundingSphere = old.boundingSphere;
      mesh.geometry = own;
      if (isAlone) old.dispose();
      this.pieces.set(mesh, { geometry: own, bounds, levels, scale: largest(mesh) });
    }
  }

  /** Chooses among the versions of each piece for an eye at `eye` and a picture `high` pixels high; `coarseness` lets them stray that much further. */
  public choose(eye: Vector3, high: number, coarseness = 1): void {
    // One a frame, so that putting them in place holds nothing up.
    if (this.ready.length > 0) this.swap();
    for (const kind of [this.pieces, this.leafy]) {
      for (const { geometry, bounds, levels, scale } of kind.values()) {
        const pixel = this.pixel(bounds.distanceToPoint(eye), high) / scale * coarseness;
        const allowed = kind === this.leafy ? FLECK * pixel ** 2 : STRAY * pixel;
        let level = levels[0]!;
        for (const next of levels) if (next.error <= allowed) level = next;
        geometry.setDrawRange(level.first, level.count);
      }
    }
  }
}
