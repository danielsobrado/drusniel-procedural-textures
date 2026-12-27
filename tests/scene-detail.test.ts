import { BufferAttribute, BufferGeometry, SphereGeometry } from 'three';
import { describe, expect, it } from 'vitest';
import { coarsen, type Order } from '../src/scenes/coarsen';

function order(geometry: BufferGeometry, changes: Partial<Order> = {}): Order {
  const positions = geometry.getAttribute('position').array as Float32Array<ArrayBuffer>;
  const normals = geometry.getAttribute('normal').array as Float32Array<ArrayBuffer>;
  return { index: Uint32Array.from(geometry.getIndex()!.array), positions, looks: normals, weights: [-5, -5, -5], errors: [0.002, 0.008, 0.03], isFar: false, isCut: false, ...changes };
}

/** Rim corners: those on an edge that only one triangle has. */
function rim(index: Uint32Array): Set<number> {
  const edges = new Map<string, [number, number, number]>();
  for (let corner = 0; corner < index.length; corner += 3) {
    for (const [from, to] of [[0, 1], [1, 2], [2, 0]] as const) {
      const [a, b] = [index[corner + from]!, index[corner + to]!];
      const key = a < b ? `${a},${b}` : `${b},${a}`;
      const [, , uses] = edges.get(key) ?? [a, b, 0];
      edges.set(key, [a, b, uses + 1]);
    }
  }
  return new Set([...edges.values()].filter(([, , uses]) => uses === 1).flatMap(([a, b]) => [a, b]));
}

function field(columns: number): BufferGeometry {
  const points: number[] = [];
  const index: number[] = [];
  for (let row = 0; row <= columns; row += 1) {
    for (let column = 0; column <= columns; column += 1) {
      points.push(column / columns * 10, 0.02 * Math.sin(column * 0.05) * Math.cos(row * 0.04), row / columns * 10);
      if (row === columns || column === columns) continue;
      const a = row * (columns + 1) + column;
      index.push(a, a + columns + 1, a + columns + 2, a, a + columns + 2, a + 1);
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(points), 3));
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  return geometry;
}

describe('coarsen', () => {
  it('makes each version coarser than the one before, the first being the shape itself', async () => {
    const shapes = await coarsen(order(new SphereGeometry(1, 160, 120)));
    expect(shapes.length).toBeGreaterThan(2);
    expect(shapes[0]!.error).toBe(0);
    for (const [place, shape] of shapes.entries()) if (place > 0) expect(shape.index.length).toBeLessThan(shapes[place - 1]!.index.length);
  });

  // The error is an average over each triangle's surroundings, so the worst place may be somewhat further out.
  it('keeps the worst place of a ball within twice its error', async () => {
    const ball = order(new SphereGeometry(1, 160, 120));
    for (const { index, error } of await coarsen(ball)) {
      if (error === 0) continue;
      for (let corner = 0; corner < index.length; corner += 3) {
        const middle = [0, 1, 2].map((axis) => [0, 1, 2].reduce((sum, at) => sum + ball.positions[index[corner + at]! * 3 + axis]!, 0) / 3);
        expect(1 - Math.hypot(...middle)).toBeLessThan(error * 2);
      }
    }
  });

  it('leaves the rim of a cut part alone', async () => {
    const sheet = order(field(90), { isCut: true });
    const before = rim(sheet.index);
    const coarsest = (await coarsen(sheet)).at(-1)!;
    expect(coarsest.index.length).toBeLessThan(sheet.index.length / 3);
    expect(rim(coarsest.index)).toEqual(before);
  });

  it('drops the finest version of what is always far away', async () => {
    const shapes = await coarsen(order(new SphereGeometry(1, 160, 120), { isFar: true }));
    expect(shapes[0]!.error).toBe(0.002);
  });

  it('keeps triangles where a surface bends and spares them where it is flat', async () => {
    const sheet = field(90);
    const points = sheet.getAttribute('position');
    for (let vertex = 0; vertex < points.count; vertex += 1) points.setY(vertex, points.getX(vertex) < 5 ? 0 : 0.15 * Math.sin(points.getX(vertex) * 5) * Math.sin(points.getZ(vertex) * 5));
    sheet.computeVertexNormals();
    const { index } = (await coarsen(order(sheet))).at(-1)!;
    const sides = [0, 0];
    for (let corner = 0; corner < index.length; corner += 3) sides[points.getX(index[corner]!) < 5 ? 0 : 1]! += 1;
    expect(sides[1]).toBeGreaterThan(sides[0]! * 5);
  });
});
