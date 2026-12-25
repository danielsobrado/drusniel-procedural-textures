import { BufferAttribute, BufferGeometry, Matrix4, Vector3 } from 'three/webgpu';
import { Random, facets, fractal, noise, smoothstep } from './noise';

export type Point = readonly [number, number, number];

/** Numbers added one after another, kept as they will be sent, so that millions of them take little room. */
class Growing<Kind extends Float32Array | Uint32Array> {
  public length = 0;

  public constructor(public values: Kind) {}

  public push(...added: readonly number[]): void {
    if (this.length + added.length > this.values.length) {
      const wider = new (this.values.constructor as new (size: number) => Kind)(Math.max(this.values.length * 1.6, 3072) | 0);
      wider.set(this.values);
      this.values = wider;
    }
    for (const value of added) {
      this.values[this.length] = value;
      this.length += 1;
    }
  }

  public taken(): Kind {
    return this.values.slice(0, this.length) as Kind;
  }
}

/**
 * Collects many modelled pieces into one mesh, in world space.
 *
 * Attributes: `uv` in metres, `along` the world direction of u, `across` that of v, and
 * `piece` = [random, random, distance from the piece's nearest edge in metres, how proud the
 * surface stands there, about -1 to 1], and `local` = [x, y, half width, half height] of the face.
 */
export class Sculpture {
  private readonly positions = new Growing(new Float32Array(0));
  private readonly normals = new Growing(new Float32Array(0));
  private readonly uvs = new Growing(new Float32Array(0));
  private readonly along = new Growing(new Float32Array(0));
  private readonly across = new Growing(new Float32Array(0));
  private readonly pieces = new Growing(new Float32Array(0));
  private readonly locals = new Growing(new Float32Array(0));
  private readonly indices = new Growing(new Uint32Array(0));

  public get vertexCount(): number {
    return this.positions.length / 3;
  }

  public vertex(at: Vector3, uv: readonly [number, number], along: Vector3, across: Vector3, piece: readonly [number, number, number, number], local: readonly [number, number, number, number] = [0, 0, 1, 1]): number {
    this.positions.push(at.x, at.y, at.z);
    this.normals.push(0, 0, 0);
    this.uvs.push(...uv);
    this.along.push(along.x, along.y, along.z);
    this.across.push(across.x, across.y, across.z);
    this.pieces.push(...piece);
    this.locals.push(...local);
    return this.positions.length / 3 - 1;
  }

  public quad(a: number, b: number, c: number, d: number): void {
    this.indices.push(a, b, c, a, c, d);
  }

  public triangle(a: number, b: number, c: number): void {
    this.indices.push(a, b, c);
  }

  public position(index: number): Point {
    return [this.positions.values[index * 3]!, this.positions.values[index * 3 + 1]!, this.positions.values[index * 3 + 2]!];
  }

  /**
   * Area-weighted normals for everything added since `firstVertex` and `firstIndex`. Vertices
   * that share a `weld` key share a normal, so a box is smooth over the seams between its faces.
   */
  /** On a grid of `across` by `across` points, turns normals that stand out wildly from those about them back to the general lie. */
  public settle(first: number, across: number, least = 0.85): void {
    const n = this.normals.values;
    const old = n.slice(first * 3, (first + across * across) * 3);
    for (let row = 0; row < across; row += 1) {
      for (let column = 0; column < across; column += 1) {
        const at = (row * across + column) * 3;
        let [x, y, z] = [0, 0, 0];
        for (let v = Math.max(row - 4, 0); v <= Math.min(row + 4, across - 1); v += 1) {
          for (let u = Math.max(column - 4, 0); u <= Math.min(column + 4, across - 1); u += 1) {
            const from = (v * across + u) * 3;
            x += old[from]!;
            y += old[from + 1]!;
            z += old[from + 2]!;
          }
        }
        const length = Math.hypot(x, y, z) || 1;
        if ((old[at]! * x + old[at + 1]! * y + old[at + 2]! * z) / length > least) continue;
        n[first * 3 + at] = x / length;
        n[first * 3 + at + 1] = y / length;
        n[first * 3 + at + 2] = z / length;
      }
    }
  }

  public smooth(firstVertex: number, firstIndex: number, weld?: readonly number[]): void {
    const [p, n, indices, count] = [this.positions.values, this.normals.values, this.indices.values, this.indices.length];
    const keyed = new Map<number, number>();
    const owner = (vertex: number): number => {
      if (weld === undefined) return vertex;
      const key = weld[vertex - firstVertex]!;
      const known = keyed.get(key);
      if (known !== undefined) return known;
      keyed.set(key, vertex);
      return vertex;
    };
    const owners = Array.from({ length: this.vertexCount - firstVertex }, (_, index) => owner(index + firstVertex));
    for (let index = firstIndex; index < count; index += 3) {
      const [a, b, c] = [indices[index]! * 3, indices[index + 1]! * 3, indices[index + 2]! * 3];
      const [ux, uy, uz] = [p[b]! - p[a]!, p[b + 1]! - p[a + 1]!, p[b + 2]! - p[a + 2]!];
      const [vx, vy, vz] = [p[c]! - p[a]!, p[c + 1]! - p[a + 1]!, p[c + 2]! - p[a + 2]!];
      const [x, y, z] = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
      for (const corner of [a, b, c]) {
        const at = owners[corner / 3 - firstVertex]! * 3;
        n[at]! += x;
        n[at + 1]! += y;
        n[at + 2]! += z;
      }
    }
    for (let vertex = this.vertexCount - 1; vertex >= firstVertex; vertex -= 1) {
      const from = owners[vertex - firstVertex]! * 3;
      const [x, y, z] = [n[from]!, n[from + 1]!, n[from + 2]!];
      const length = Math.hypot(x, y, z) || 1;
      n[vertex * 3] = x / length;
      n[vertex * 3 + 1] = y / length;
      n[vertex * 3 + 2] = z / length;
    }
  }

  public get indexCount(): number {
    return this.indices.length;
  }

  public geometry(): BufferGeometry {
    const geometry = new BufferGeometry();
    const add = (name: string, values: Growing<Float32Array>, size: number): void => {
      geometry.setAttribute(name, new BufferAttribute(values.taken(), size));
    };
    add('position', this.positions, 3);
    add('normal', this.normals, 3);
    add('uv', this.uvs, 2);
    add('along', this.along, 3);
    add('across', this.across, 3);
    add('piece', this.pieces, 4);
    add('local', this.locals, 4);
    geometry.setIndex(new BufferAttribute(this.indices.taken(), 1));
    return geometry;
  }
}

export interface BlockStyle {
  /** Radius of the worn edge. */
  bevel: number;
  /** Target spacing of vertices across the faces. */
  spacing: number;
  /** Depth and size of the unevenness of the faces. */
  lumps: number;
  lumpMetres: number;
  /** How far broken edges are knocked back. */
  chips: number;
  chipMetres: number;
  /** Side that is never seen, left out. */
  hideBack?: boolean;
  bevelSteps?: number;
  /** Where on the baked tile this piece is cut from, in metres; random when left out. */
  uvOffset?: readonly [number, number];
  /** Depth and size of flat scars left by dressing. */
  scars?: number;
  scarMetres?: number;
}

type Corner = readonly [number, number];

/** What makes one block unlike its neighbours. */
export interface BlockCut {
  /** How far the lower left, lower right, upper right and upper left corners are moved, in metres. */
  corners?: readonly [Corner, Corner, Corner, Corner];
  /** A crack right across the face, between two points given as shares of its half size. */
  crack?: { from: Corner; to: Corner; width: number; depth: number };
}

function divisions(half: number, bevel: number, spacing: number, steps: number): number[] {
  const radius = Math.min(bevel, half * 0.9);
  const inner = Math.max(1, Math.round((half - radius) * 2 / spacing));
  const values: number[] = [];
  for (let step = 0; step < steps; step += 1) values.push(-half + radius * (1 - Math.tan((1 - step / steps) * Math.PI / 4)));
  for (let step = 0; step <= inner; step += 1) values.push(-(half - radius) + (half - radius) * 2 * step / inner);
  for (let step = 1; step <= steps; step += 1) values.push(half - radius + radius * Math.tan(step / steps * Math.PI / 4));
  return values;
}

/** The six sides as [axis of u, axis of v, axis outward, outward sign]. */
const SIDES = [
  [0, 1, 2, 1], [0, 1, 2, -1], [2, 1, 0, 1], [2, 1, 0, -1], [0, 2, 1, 1], [0, 2, 1, -1]
] as const;

/** How deep in a wandering crack a point lies, 0 to 1. */
function split(at: Point, half: Point, { from, to, width }: NonNullable<BlockCut['crack']>, seed: number): number {
  const [ax, ay] = [from[0] * half[0], from[1] * half[1]];
  const [dx, dy] = [to[0] * half[0] - ax, to[1] * half[1] - ay];
  const length = Math.hypot(dx, dy);
  const [x, y] = [at[0] - ax, at[1] - ay];
  const along = (x * dx + y * dy) / length;
  const aside = (y * dx - x * dy) / length + fractal(along * 5, seed, 0, seed + 9, 4, 0.6) * 0.09;
  return smoothstep(1, 0.25, Math.abs(aside) / (width * (0.6 + 0.8 * Math.abs(noise(along * 6, 3, seed, 4)))));
}

/** A block with rounded, broken edges and uneven faces. Its size runs along the matrix axes. */
export function addBlock(into: Sculpture, matrix: Matrix4, size: Point, style: BlockStyle, seed: number, cut: BlockCut = {}): void {
  const random = new Random(seed);
  const half = size.map((value) => value / 2) as [number, number, number];
  const bevel = Math.min(style.bevel, Math.min(...half) * 0.95);
  const steps = style.bevelSteps ?? 4;
  const lattice = half.map((value) => divisions(value, bevel, style.spacing, steps));
  const place = [random.between(-60, 60), random.between(-60, 60), random.between(-60, 60)] as const;
  const tones = [random.next(), random.next()] as const;
  const firstVertex = into.vertexCount;
  const firstIndex = into.indexCount;
  const weld: number[] = [];
  const point = new Vector3();
  const directions = [0, 1, 2].map((axis) => new Vector3().setComponent(axis, 1).transformDirection(matrix));
  const offset = style.uvOffset ?? [random.between(0, 9), random.between(0, 9)];

  for (const [side, [u, v, out, sign]] of SIDES.entries()) {
    if (style.hideBack === true && out === 2 && sign < 0) continue;
    const columns = lattice[u]!;
    const rows = lattice[v]!;
    const base = into.vertexCount;
    // Grain and bedding follow a piece's longer side.
    const isUpright = size[v] > size[u];
    for (const y of rows) {
      for (const x of columns) {
        const raw: [number, number, number] = [0, 0, 0];
        raw[u] = x;
        raw[v] = y;
        raw[out] = half[out]! * sign;
        const core = raw.map((value, axis) => Math.min(Math.max(value, bevel - half[axis]!), half[axis]! - bevel)) as [number, number, number];
        const push = raw.map((value, axis) => value - core[axis]!) as [number, number, number];
        const length = Math.hypot(...push) || 1;
        const outward = push.map((value) => value / length) as [number, number, number];
        const at = core.map((value, axis) => value + outward[axis]! * bevel) as [number, number, number];
        const gaps = at.map((value, axis) => half[axis]! - Math.abs(value)).sort((a, b) => a - b);
        // The nearest face is the one we stand on; the next nearest is how close the edge is.
        const edge = gaps[1]!;
        const lump = style.lumps === 0 ? 0 : fractal(
          (at[0] + place[0]) / style.lumpMetres, (at[1] + place[1]) / style.lumpMetres, (at[2] + place[2]) / style.lumpMetres, seed, 5, 0.52
        ) * style.lumps;
        const nearEdge = smoothstep(style.chipMetres * 0.8, 0, edge);
        const chip = style.chips === 0 ? 0 : nearEdge * style.chips * smoothstep(-0.05, 0.5, fractal(
          (at[0] + place[1]) / style.chipMetres, (at[1] + place[2]) / style.chipMetres, (at[2] + place[0]) / style.chipMetres, seed + 5, 3, 0.55
        ));
        const scar = style.scars === undefined ? 0 : style.scars * facets(
          (at[0] + place[2]) / style.scarMetres!, (at[1] + place[0]) / style.scarMetres!, (at[2] + place[1]) / style.scarMetres! * 0.5, seed, 0.07
        );
        const cleft = cut.crack === undefined || out !== 2 ? 0 : split(at, half, cut.crack, seed);
        const proud = (lump + scar) / Math.max(style.lumps + (style.scars ?? 0), 1e-6) - cleft * 2.5;
        for (const axis of [0, 1, 2] as const) at[axis] += outward[axis]! * (lump + scar - chip - cleft * (cut.crack?.depth ?? 0));
        if (cut.corners !== undefined) {
          const [s, t] = [at[0] / size[0] + 0.5, at[1] / size[1] + 0.5];
          const [a, b, c, d] = cut.corners;
          for (const axis of [0, 1] as const) {
            at[axis] += (a[axis] * (1 - s) + b[axis] * s) * (1 - t) + (d[axis] * (1 - s) + c[axis] * s) * t;
          }
        }
        point.set(...at).applyMatrix4(matrix);
        const shift = style.uvOffset === undefined ? side * 0.37 : 0;
        into.vertex(point, [(isUpright ? y : x) + offset[0], (isUpright ? x : y) + offset[1] + shift], directions[isUpright ? v : u]!, directions[isUpright ? u : v]!, [tones[0], tones[1], edge, proud], [x, y, half[u], half[v]]);
        weld.push(raw.reduce((key, value, axis) => key * 131072 + Math.round((value + half[axis]!) * 8000), 0));
      }
    }
    // Which way round a face winds depends on whether its u, v and outward axes are right-handed.
    const flips = ((u + 1) % 3 === v ? 1 : -1) * sign < 0;
    for (let row = 0; row < rows.length - 1; row += 1) {
      for (let column = 0; column < columns.length - 1; column += 1) {
        const a = base + row * columns.length + column;
        const b = a + 1;
        const c = b + columns.length;
        const d = a + columns.length;
        if (flips) into.quad(a, d, c, b);
        else into.quad(a, b, c, d);
      }
    }
  }
  into.smooth(firstVertex, firstIndex, weld);
}

export interface FlagstoneStyle {
  /** How sharp its corners are; 9 rounds them well, 20 hardly. */
  squareness?: number;
  bevel: number;
  thickness: number;
  lumps: number;
  lumpMetres: number;
  chips: number;
  around: number;
  rings: number;
  /** Which way it has settled out of level: its slope along x and z. */
  tilt?: readonly [number, number];
  /** How much higher its middle stands than its rim, in metres. */
  dome?: number;
}

/**
 * A flat stone whose outline is a rounded polygon, given as the sides around its centre:
 * [direction in radians, distance]. Its top is uneven and its rim falls away into the bed.
 */
export function addFlagstone(
  into: Sculpture, centre: Point, sides: ReadonlyArray<readonly [number, number]>, style: FlagstoneStyle, seed: number
): void {
  const random = new Random(seed);
  const turn = random.between(0, Math.PI * 2);
  const [cos, sin] = [Math.cos(turn), Math.sin(turn)];
  const along = new Vector3(cos, 0, -sin);
  const across = new Vector3(sin, 0, cos);
  const lean = [random.around(0.035), random.around(0.035)] as const;
  const tones = [random.next(), random.next()] as const;
  const place = random.between(0, 90);
  const firstVertex = into.vertexCount;
  const firstIndex = into.indexCount;
  const roundness = style.squareness ?? 9;
  const point = new Vector3();
  for (let ring = 0; ring <= style.rings; ring += 1) {
    // Rings crowd towards the rim, where the shape turns.
    const t = 1 - (1 - ring / style.rings) ** 1.9;
    for (let step = 0; step < style.around; step += 1) {
      const angle = step / style.around * Math.PI * 2;
      let sum = 0;
      for (const [direction, distance] of sides) sum += Math.max(0, Math.cos(angle - direction) / distance) ** roundness;
      const [dx, dz] = [Math.cos(angle), Math.sin(angle)];
      const plain = sum ** (-1 / roundness);
      const broken = fractal((centre[0] + dx * plain) * 7, place, (centre[2] + dz * plain) * 7, seed, 4, 0.55);
      const radius = plain * (1 + broken * 0.1) - style.chips * smoothstep(0.1, 0.5, broken);
      const x = centre[0] + dx * radius * t;
      const z = centre[2] + dz * radius * t;
      const edge = radius * (1 - t);
      const rim = Math.max(1 - edge / style.bevel, 0);
      const lump = fractal(x / style.lumpMetres, place, z / style.lumpMetres, seed + 3, 5, 0.55) * style.lumps;
      const y = centre[1] + lump + (x - centre[0]) * (lean[0] + (style.tilt?.[0] ?? 0)) + (z - centre[2]) * (lean[1] + (style.tilt?.[1] ?? 0)) + (style.dome ?? 0) * (1 - t * t)
        - (1 - Math.sqrt(Math.max(1 - rim * rim, 0))) * style.thickness;
      const uv = [(x * cos - z * sin) + place, (x * sin + z * cos) + place * 1.7] as const;
      into.vertex(point.set(x, y, z), uv, along, across, [tones[0], tones[1], edge, lump / style.lumps]);
    }
  }
  for (let ring = 0; ring < style.rings; ring += 1) {
    for (let step = 0; step < style.around; step += 1) {
      const next = (step + 1) % style.around;
      const a = firstVertex + ring * style.around + step;
      const b = firstVertex + ring * style.around + next;
      into.quad(a, b, b + style.around, a + style.around);
    }
  }
  into.smooth(firstVertex, firstIndex);
}

/** A rounded lump of rock. `shape` returns how far out the surface lies along a unit direction. */
export function addBoulder(
  into: Sculpture, matrix: Matrix4, detail: number, shape: (direction: Point) => number, seed: number
): void {
  const random = new Random(seed);
  const tones = [random.next(), random.next()] as const;
  const firstVertex = into.vertexCount;
  const firstIndex = into.indexCount;
  const weld: number[] = [];
  const point = new Vector3();
  const axis = new Vector3(1, 0, 0);
  const up = new Vector3(0, 1, 0);
  for (const [u, v, out, sign] of SIDES) {
    const base = into.vertexCount;
    for (let row = 0; row <= detail; row += 1) {
      for (let column = 0; column <= detail; column += 1) {
        const raw: [number, number, number] = [0, 0, 0];
        raw[u] = Math.tan((column / detail * 2 - 1) * Math.PI / 4);
        raw[v] = Math.tan((row / detail * 2 - 1) * Math.PI / 4);
        raw[out] = sign;
        const length = Math.hypot(...raw);
        const direction: Point = [raw[0] / length, raw[1] / length, raw[2] / length];
        point.set(...direction).multiplyScalar(shape(direction)).applyMatrix4(matrix);
        into.vertex(point, [point.x, point.z], axis, up, [tones[0], tones[1], 1, 0]);
        weld.push(raw.reduce((key, value) => key * 131072 + Math.round((value + 1) * 50000), 0));
      }
    }
    const flips = ((u + 1) % 3 === v ? 1 : -1) * sign < 0;
    for (let row = 0; row < detail; row += 1) {
      for (let column = 0; column < detail; column += 1) {
        const a = base + row * (detail + 1) + column;
        const d = a + detail + 1;
        if (flips) into.quad(a, d, d + 1, a + 1);
        else into.quad(a, a + 1, d + 1, d);
      }
    }
  }
  into.smooth(firstVertex, firstIndex, weld);
}

/** Planes, turn and squash of an ordinary stone, always the same for one seed. */
function stoneForm(at: Point, radius: number, seed: number, flatness: number): { matrix: Matrix4; reach: (direction: Point) => number } {
  const random = new Random(seed);
  const planes = Array.from({ length: 9 }, () => {
    const direction = new Vector3(random.around(1), random.around(1), random.around(1)).normalize();
    return [direction, random.between(0.68, 0.98)] as const;
  });
  const matrix = new Matrix4().makeRotationY(random.between(0, Math.PI * 2))
    .premultiply(new Matrix4().makeScale(1, flatness, random.between(0.7, 1)))
    .premultiply(new Matrix4().makeTranslation(...at));
  return {
    matrix,
    reach: ([x, y, z]) => {
      let reach = 1;
      for (const [plane, distance] of planes) {
        const facing = plane.x * x + plane.y * y + plane.z * z;
        if (facing > 0) reach = Math.min(reach, distance / facing);
      }
      return radius * (reach + fractal(x * 2.6, y * 2.6, z * 2.6, seed, 4, 0.5) * 0.12);
    }
  };
}

/** An ordinary stone: a faceted, slightly flattened lump `radius` across, sitting at `at`. */
export function addStone(into: Sculpture, at: Point, radius: number, detail: number, seed: number, flatness = 0.65): void {
  const { matrix, reach } = stoneForm(at, radius, seed, flatness);
  addBoulder(into, matrix, detail, reach, seed);
}

/** Snow settled on the stone of the same name: `depth` metres thick on top, with a rounded lip where it stops. */
export function addSnowCap(into: Sculpture, at: Point, radius: number, detail: number, seed: number, flatness: number, depth: number, level = 0.35): void {
  const { matrix, reach } = stoneForm(at, radius, seed, flatness);
  addBoulder(into, matrix, detail, (direction) => {
    const [x, y, z] = direction;
    // Averaging the stone's shape over a little way round smooths its arrises, as settled snow does.
    let level0 = reach(direction);
    for (const [dx, dz] of [[0.16, 0], [-0.16, 0], [0, 0.16], [0, -0.16]] as const) {
      const length = Math.hypot(x + dx, y, z + dz);
      level0 += reach([(x + dx) / length, y / length, (z + dz) / length]);
    }
    const lies = smoothstep(level - 0.14, level + 0.22, y + fractal(x * 1.8, 5, z * 1.8, seed + 71, 3) * 0.3);
    const edge = Math.sqrt(Math.min(lies * 2.2, 1));
    return level0 / 5 - radius * 0.07 * (1 - edge) + depth / flatness * edge * (0.55 + 0.45 * lies) - (lies <= 0 ? radius * 0.08 : 0);
  }, seed + 5);
}

/** Ground as a grid of `columns` by `rows` over the given spans. Rows crowd towards the second z, which may be the lesser; columns crowd towards the middle by `gather`. */
export function terrain(
  spans: { x: readonly [number, number]; z: readonly [number, number] },
  columns: number, rows: number,
  height: (x: number, z: number) => number,
  crowd = 1,
  masks?: (x: number, z: number) => readonly [number, number, number, number],
  gather = 1
): BufferGeometry {
  const count = (columns + 1) * (rows + 1);
  const positions = new Float32Array(count * 3);
  const paints = masks === undefined ? null : new Float32Array(count * 4);
  for (let row = 0; row <= rows; row += 1) {
    const z = spans.z[0] + (spans.z[1] - spans.z[0]) * (1 - (1 - row / rows) ** crowd);
    for (let column = 0; column <= columns; column += 1) {
      const s = column / columns * 2 - 1;
      const x = (spans.x[0] + spans.x[1]) / 2 + (spans.x[1] - spans.x[0]) / 2 * Math.sign(s) * Math.abs(s) ** gather;
      const index = row * (columns + 1) + column;
      positions.set([x, height(x, z), z], index * 3);
      if (masks !== undefined) paints!.set(masks(x, z), index * 4);
    }
  }
  const indices = new Uint32Array(columns * rows * 6);
  let at = 0;
  for (let row = 0; row < rows; row += 1) {
    for (let column = 0; column < columns; column += 1) {
      const a = row * (columns + 1) + column;
      const d = a + columns + 1;
      indices.set(spans.z[1] > spans.z[0] ? [a, d, d + 1, a, d + 1, a + 1] : [a, d + 1, d, a, a + 1, d + 1], at);
      at += 6;
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(positions, 3));
  if (paints !== null) geometry.setAttribute('paint', new BufferAttribute(paints, 4));
  geometry.setIndex(new BufferAttribute(indices, 1));
  geometry.computeVertexNormals();
  return geometry;
}

export interface Course { x: number; y: number; width: number; height: number }

/** Irregular coursed ashlar: courses of unequal height, stones of unequal length, some split again. */
export function layAshlar(
  width: number, height: number, courseHeight: number, stoneLength: number, seed: number, splits = 0.35
): Course[] {
  const random = new Random(seed);
  const stones: Course[] = [];
  let y = 0;
  while (y < height) {
    const rise = courseHeight * random.between(0.8, 1.25);
    let x = -random.between(0, stoneLength * 0.8);
    while (x < width) {
      const run = stoneLength * random.between(0.62, 1.45);
      if (random.next() > splits) stones.push({ x, y, width: run, height: rise });
      else if (random.next() < 0.6) {
        const share = random.between(0.25, 0.42);
        stones.push({ x, y, width: run, height: rise * share });
        const cut = random.between(0.35, 0.65);
        stones.push({ x, y: y + rise * share, width: run * cut, height: rise * (1 - share) });
        stones.push({ x: x + run * cut, y: y + rise * share, width: run * (1 - cut), height: rise * (1 - share) });
      } else {
        const sliver = random.between(0.12, 0.2) * stoneLength;
        stones.push({ x, y, width: sliver, height: rise });
        stones.push({ x: x + sliver, y, width: run - sliver, height: rise });
      }
      x += run;
    }
    y += rise;
  }
  return stones;
}

export { noise };

/** The same ground twice: coarse over `spans`, and fine over `close`, beneath which the coarse one sinks out of sight. */
export function groundAndPatch(
  spans: { x: readonly [number, number]; z: readonly [number, number] }, grid: readonly [number, number], crowd: number,
  close: { x: readonly [number, number]; z: readonly [number, number] }, fine: readonly [number, number],
  height: (x: number, z: number) => number, masks?: (x: number, z: number) => readonly [number, number, number, number]
): readonly [BufferGeometry, BufferGeometry] {
  const margin = 0.35;
  const within = (x: number, z: number): number => Math.min(x - close.x[0], close.x[1] - x, z - close.z[0], close.z[1] - z);
  return [
    terrain(spans, ...grid, (x, z) => height(x, z) - (within(x, z) > margin ? 0.5 : 0), crowd, masks),
    terrain(close, ...fine, height, 1, masks)
  ];
}
