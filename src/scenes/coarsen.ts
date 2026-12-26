import { MeshoptSimplifier } from 'three/addons/libs/meshopt_simplifier.module.js';

/** A coarser version has to leave out at least this share of the triangles to be worth keeping. */
const WORTH = 0.15;

export interface Order {
  index: Uint32Array<ArrayBuffer>;
  positions: Float32Array<ArrayBuffer>;
  /** What else bears on the look of the surface, side by side for each corner. */
  looks: Float32Array<ArrayBuffer>;
  /** What a change of 1 in each of those counts for: metres, or, below 0, multiples of the error allowed. */
  weights: readonly number[];
  /** How far in metres each version may stray from the true surface, least first. */
  errors: readonly number[];
  /** The first of them will always do, so nothing finer is wanted. */
  isFar: boolean;
  /** Cut from a larger surface: its rim stays put, so that it still meets its neighbours. */
  isCut: boolean;
}

export interface Shape { index: Uint32Array<ArrayBuffer>; error: number }

/** Coarser and coarser versions of a surface, the finest first. Every corner kept is one of the old ones. */
export async function coarsen({ index, positions, looks, weights, errors, isFar, isCut }: Order): Promise<Shape[]> {
  await MeshoptSimplifier.ready;
  const shapes: Shape[] = [{ index, error: 0 }];
  for (const [step, error] of errors.entries()) {
    const last = shapes.at(-1)!;
    const allowed = (error - last.error) * 0.9;
    const [fewer] = MeshoptSimplifier.simplifyWithAttributes(
      last.index, positions, 3, looks, weights.length, weights.map((weight) => weight < 0 ? -weight * allowed : weight), null, 0, allowed,
      isCut ? ['LockBorder', 'ErrorAbsolute'] : ['ErrorAbsolute']
    );
    if (fewer.length === 0 || fewer.length > last.index.length * (1 - WORTH)) continue;
    if (isFar && step === 0) shapes.pop();
    shapes.push({ index: fewer as Uint32Array<ArrayBuffer>, error });
  }
  return shapes;
}
