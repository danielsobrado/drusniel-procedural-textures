import type { Node } from 'three/webgpu';
import { Fn, Loop, bitXor, int, shiftRight, uvec3 } from 'three/tsl';

export type Float = Node<'float'>;
export type Vec2 = Node<'vec2'>;
export type Vec3 = Node<'vec3'>;
export type Vec4 = Node<'vec4'>;

type ParameterType = 'float' | 'vec2' | 'vec3' | 'vec4' | 'uvec3';

/** A plain number is accepted wherever a shader function takes a float. */
type Accepted<Arguments extends readonly Node[]> = {
  [Index in keyof Arguments]: Arguments[Index] extends Float ? Arguments[Index] | number : Arguments[Index];
};

/**
 * Declares a named shader function. Named functions are emitted once per shader and called,
 * whereas a plain TSL helper is expanded at every call site.
 */
export function shaderFunction<Arguments extends readonly Node[], Result extends Node>(
  name: string,
  type: ParameterType,
  inputs: ReadonlyArray<readonly [name: string, type: ParameterType]>,
  body: (...parameters: Arguments) => Node
): (...parameters: Accepted<Arguments>) => Result {
  const callable = Fn((parameters: unknown) => body(...(parameters as Arguments)) as never) as unknown as {
    setLayout(layout: object): (...parameters: Accepted<Arguments>) => Result;
  };
  return callable.setLayout({
    name: `ptl_${name}`,
    type,
    inputs: inputs.map(([inputName, inputType]) => ({ name: inputName, type: inputType }))
  });
}

/** Counts from `start` to `end` inclusive. Nested loops need distinct names. */
export function forRange(start: number, end: number, name: string, body: (index: Node<'int'>) => void): void {
  (Loop as unknown as (range: object, callback: (state: Record<string, Node<'int'>>) => void) => void)(
    { start: int(start), end: int(end), type: 'int', condition: '<=', name },
    (state) => { body(state[name]!); }
  );
}

/** `v ^ (v >> bits)` on each lane. */
export function foldHighBits(v: Node<'uvec3'>, bits: number): Node<'uvec3'> {
  const xor = bitXor as unknown as (a: Node<'uvec3'>, b: Node<'uvec3'>) => Node<'uvec3'>;
  const shift = shiftRight as unknown as (a: Node<'uvec3'>, b: Node<'uvec3'>) => Node<'uvec3'>;
  return xor(v, shift(v, uvec3(bits, bits, bits)));
}
