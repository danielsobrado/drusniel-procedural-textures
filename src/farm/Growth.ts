import { Matrix4, Vector3, type BufferGeometry } from 'three';
import type { Point } from '../shapes/sculpture';

/** A farm shape in metres, Y up, standing at the origin. Rows and edges run along z. */
export interface FarmMesh {
  readonly position: Float32Array;
  readonly normal: Float32Array;
  /** Linear, with the shade inside the plant already in it. */
  readonly color: Float32Array;
  /** Two numbers a vertex: how far the wind moves it, and how much light comes through it. Wood and stone have neither. */
  readonly growth: Float32Array;
  readonly index: Uint16Array | Uint32Array;
}

export interface Paint {
  color: Point;
  sway?: number;
  /** 1 for a leaf, 0 for wood. */
  leaf?: number;
}

export const blend = (a: Point, b: Point, share: number): Point => {
  const t = Math.min(Math.max(share, 0), 1);
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
};
export const dim = ([r, g, b]: Point, by: number): Point => [r * by, g * by, b * by];

/** Gathers shapes into one mesh and paints every vertex, so that a whole field needs one material. */
export class Growth {
  private readonly positions: number[] = [];
  private readonly normals: number[] = [];
  private readonly colors: number[] = [];
  private readonly growths: number[] = [];
  private readonly indices: number[] = [];

  public point(at: Vector3, normal: Vector3, { color, sway = 0, leaf = 0 }: Paint): number {
    this.positions.push(at.x, at.y, at.z);
    this.normals.push(normal.x, normal.y, normal.z);
    this.colors.push(...color);
    this.growths.push(sway, leaf);
    return this.positions.length / 3 - 1;
  }

  public face(...corners: readonly number[]): void {
    for (let index = 1; index < corners.length - 1; index += 1) this.indices.push(corners[0]!, corners[index]!, corners[index + 1]!);
  }

  /** Adds a shape made elsewhere. `paint` gets its vertex, where that stands now, and the two or three numbers the shape says of it. */
  public add(geometry: BufferGeometry, paint: (at: Vector3, tint: Point) => Paint, { matrix = new Matrix4(), isLeafy = true, index }: { matrix?: Matrix4; isLeafy?: boolean; index?: ArrayLike<number> } = {}): void {
    const { position, normal } = geometry.attributes as Record<string, { count: number; getX(i: number): number; getY(i: number): number; getZ(i: number): number }>;
    const tint = geometry.getAttribute('tint') ?? geometry.getAttribute('piece');
    const first = this.positions.length / 3;
    const [at, out] = [new Vector3(), new Vector3()];
    for (let vertex = 0; vertex < position!.count; vertex += 1) {
      at.set(position!.getX(vertex), position!.getY(vertex), position!.getZ(vertex)).applyMatrix4(matrix);
      out.set(normal!.getX(vertex), normal!.getY(vertex), normal!.getZ(vertex)).transformDirection(matrix);
      // A low leaf is lit as the plant is: from above, whichever side it shows.
      if (isLeafy) out.multiplyScalar(Math.sign(out.y) || 1).setY(out.y + 0.7).normalize();
      this.point(at, out, paint(at, tint === undefined ? [0, 0, 0] : [tint.getX(vertex), tint.getY(vertex), tint.itemSize > 2 ? tint.getZ(vertex) : 0]));
    }
    for (const corner of Array.from(index ?? geometry.getIndex()!.array)) this.indices.push(first + corner);
  }

  public mesh(): FarmMesh {
    const wide = this.positions.length / 3 > 65535;
    return {
      position: new Float32Array(this.positions), normal: new Float32Array(this.normals), color: new Float32Array(this.colors),
      growth: new Float32Array(this.growths), index: wide ? new Uint32Array(this.indices) : new Uint16Array(this.indices)
    };
  }
}
