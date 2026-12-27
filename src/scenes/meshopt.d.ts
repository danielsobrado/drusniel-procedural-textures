declare module 'three/addons/libs/meshopt_simplifier.module.js' {
  export const MeshoptSimplifier: {
    ready: Promise<void>;
    /** Returns the kept triangles and the error made. Every corner kept is one of the old ones. */
    simplifyWithAttributes(
      indices: Uint32Array, positions: Float32Array, positionStride: number, attributes: Float32Array, attributeStride: number, weights: number[],
      lock: Uint8Array | null, targetIndexCount: number, targetError: number, flags?: Array<'LockBorder' | 'ErrorAbsolute' | 'Prune' | 'Permissive'>
    ): [Uint32Array, number];
  };
}
