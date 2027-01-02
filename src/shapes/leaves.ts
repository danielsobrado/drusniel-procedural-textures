import { BufferAttribute, BufferGeometry, Vector3 } from 'three';

/** A simpler way to draw every bit of a leafy shape: how much it has to grow to cover as much, and how far in metres it strays. */
export interface Plain { index: Uint32Array; grown: number; stray: number }

/** Collects bare triangles with a tint: [tone, how far out from the stem]. */
export class Leaves {
  private readonly points: number[] = [];
  private readonly tints: number[] = [];
  private readonly indices: number[] = [];

  public point(at: Vector3, tone: number, out: number): number {
    this.points.push(at.x, at.y, at.z);
    this.tints.push(tone, out);
    return this.points.length / 3 - 1;
  }

  public face(...corners: readonly number[]): void {
    for (let index = 1; index < corners.length - 1; index += 1) this.indices.push(corners[0]!, corners[index]!, corners[index + 1]!);
  }

  public geometry(): BufferGeometry {
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new BufferAttribute(new Float32Array(this.points), 3));
    geometry.setAttribute('tint', new BufferAttribute(new Float32Array(this.tints), 2));
    geometry.setIndex(this.indices);
    geometry.computeVertexNormals();
    return geometry;
  }
}
