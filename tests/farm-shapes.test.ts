import { describe, expect, it } from 'vitest';
import { FARM_LEVELS, FARM_SHAPES, growFarmShape } from '../src/farm';

/** Triangles that a shape may have, close by, from a little way off and from far off. */
const MOST = { near: 24000, middle: 5200, far: 2100 } as const;

describe('farm shapes', () => {
  for (const shape of FARM_SHAPES) {
    it(`${shape}: whole at every level, and lighter from further off`, () => {
      const counts = FARM_LEVELS.map((level) => {
        const mesh = growFarmShape(shape, 1, level);
        const vertices = mesh.position.length / 3;
        expect(vertices).toBeGreaterThan(0);
        expect([mesh.normal.length, mesh.color.length, mesh.growth.length]).toEqual([vertices * 3, vertices * 3, vertices * 2]);
        for (const values of [mesh.position, mesh.normal, mesh.color, mesh.growth]) expect(values.every(Number.isFinite)).toBe(true);
        expect(mesh.index.every((corner) => corner < vertices)).toBe(true);
        expect(mesh.color.every((value) => value >= 0 && value <= 1)).toBe(true);
        expect(mesh.index.length / 3).toBeLessThanOrEqual(MOST[level]);
        return mesh.index.length / 3;
      });
      expect(counts[0]!).toBeGreaterThan(counts[1]!);
      expect(counts[1]!).toBeGreaterThan(counts[2]!);
    });

    it(`${shape}: the same seed gives the same shape, and another seed another`, () => {
      expect(growFarmShape(shape, 3, 'middle')).toEqual(growFarmShape(shape, 3, 'middle'));
      expect(growFarmShape(shape, 3, 'middle').position).not.toEqual(growFarmShape(shape, 4, 'middle').position);
    });
  }

  it('refuses what it cannot make', () => {
    expect(() => growFarmShape('cheese' as never, 1, 'near')).toThrow(/Unknown farm shape/);
    expect(() => growFarmShape('leek', 1.5, 'near')).toThrow(/whole number/);
    expect(() => growFarmShape('leek', 1, 'nearer' as never)).toThrow(/Unknown level/);
  });
});
