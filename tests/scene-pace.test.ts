import { describe, expect, it } from 'vitest';
import { Pace } from '../src/scenes/pace';

/** Runs `frames` frames on a machine whose frames take `spent` milliseconds at a given coarseness. */
function run(pace: Pace, frames: number, spent: (coarseness: number) => number): number[] {
  return Array.from({ length: frames }, () => {
    pace.tell(spent(pace.coarseness));
    return pace.coarseness;
  });
}

describe('Pace', () => {
  it('leaves the picture alone on a machine that keeps up', () => {
    expect(new Set(run(new Pace(), 3000, () => 1000 / 60))).toEqual(new Set([1]));
  });

  it('draws coarser until a slow machine keeps up', () => {
    const pace = new Pace();
    const spent = (coarseness: number): number => Math.max(6 + 20 / coarseness, 16.7);
    run(pace, 600, spent);
    expect(pace.coarseness).toBeGreaterThan(1.5);
    expect(spent(pace.coarseness)).toBeLessThan(1000 / 60 * 1.12);
  });

  it('gives detail back when it buys no time', () => {
    const pace = new Pace();
    run(pace, 2000, () => 30);
    expect(pace.coarseness).toBe(1);
  });

  it('never goes past its limit', () => {
    expect(Math.max(...run(new Pace(), 4000, (coarseness) => 200 / coarseness))).toBe(4);
  });

  it('goes back to the finest once there is time again', () => {
    const pace = new Pace();
    run(pace, 600, (coarseness) => 30 / coarseness);
    expect(pace.coarseness).toBeGreaterThan(1);
    run(pace, 6000, () => 16.7);
    expect(pace.coarseness).toBe(1);
  });

  it('tries a finer picture less and less often when that is too slow', () => {
    const pace = new Pace();
    const steps = run(pace, 40_000, (coarseness) => coarseness < 1.6 ? 25 : 16.7);
    const changes = steps.map((step, index) => index > 0 && step !== steps[index - 1] ? index : 0).filter((index) => index > 0);
    expect(changes.filter((index) => index > 20_000).length).toBeLessThan(changes.filter((index) => index <= 20_000).length / 2);
  });

  it('takes no notice of long stalls', () => {
    expect(new Set(run(new Pace(), 1000, () => 900))).toEqual(new Set([1]));
  });
});
