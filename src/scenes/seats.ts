import { smoothstep } from '../shapes/noise';

interface Seat { x: number; z: number; radius: number }

/** Remembers what stands on the ground, so the ground can darken, bank up and thin out around it. */
export class Seats {
  private readonly buckets = new Map<number, Seat[]>();

  /** `reach` is how many radii away a thing is still felt; `cell` must exceed the largest reach in metres. */
  public constructor(private readonly reach: number, private readonly cell: number) {}

  public add(x: number, z: number, radius: number): void {
    const seat = { x, z, radius };
    const [i, k] = [Math.floor(x / this.cell), Math.floor(z / this.cell)];
    for (let di = -1; di <= 1; di += 1) {
      for (let dk = -1; dk <= 1; dk += 1) {
        const key = (i + di) * 65536 + k + dk;
        const bucket = this.buckets.get(key);
        if (bucket === undefined) this.buckets.set(key, [seat]);
        else bucket.push(seat);
      }
    }
  }

  /** 1 beneath or against the nearest thing, falling to 0 at its reach. */
  public near(x: number, z: number): number {
    let nearest = this.reach;
    for (const seat of this.buckets.get(Math.floor(x / this.cell) * 65536 + Math.floor(z / this.cell)) ?? []) {
      nearest = Math.min(nearest, Math.hypot(x - seat.x, z - seat.z) / seat.radius);
    }
    return smoothstep(this.reach, 0.85, nearest);
  }
}
