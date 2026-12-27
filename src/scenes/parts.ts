import { BufferAttribute, BufferGeometry, InstancedBufferAttribute, InstancedMesh, Matrix4, type Material } from 'three/webgpu';

/** Sorts `count` things that weigh `weight` each into bunches of at most `most`, each bunch lying close together. `at` holds three numbers a thing. */
export function bunches(at: Float32Array, count: number, weight: number, most: number): Uint32Array[] {
  const done: Uint32Array[] = [];
  const open: Uint32Array[] = [Uint32Array.from({ length: count }, (_, index) => index)];
  while (open.length > 0) {
    const bunch = open.pop()!;
    if (bunch.length * weight <= most || bunch.length === 1) {
      done.push(bunch);
      continue;
    }
    const [low, high, sum] = [[Infinity, Infinity, Infinity], [-Infinity, -Infinity, -Infinity], [0, 0, 0]];
    for (const thing of bunch) {
      for (let axis = 0; axis < 3; axis += 1) {
        const value = at[thing * 3 + axis]!;
        low[axis] = Math.min(low[axis]!, value);
        high[axis] = Math.max(high[axis]!, value);
        sum[axis]! += value;
      }
    }
    const spans = low.map((value, axis) => high[axis]! - value);
    const axis = spans.indexOf(Math.max(...spans));
    const middle = sum[axis]! / bunch.length;
    // Both halves keep the order things came in, so that what is drawn over what does not change.
    const [first, second] = [bunch.filter((thing) => at[thing * 3 + axis]! < middle), bunch.filter((thing) => at[thing * 3 + axis]! >= middle)];
    if (first.length === 0 || second.length === 0) done.push(bunch);
    else open.push(second, first);
  }
  return done;
}

/** Cuts a finished surface into compact parts of at most `most` triangles, so that those out of sight need not be drawn. No triangle or normal changes. */
export function cutApart(geometry: BufferGeometry, most: number): BufferGeometry[] {
  const index = geometry.getIndex();
  if (index === null || index.count / 3 <= most) return [geometry];
  const corners = index.array;
  const points = geometry.getAttribute('position').array;
  const middles = new Float32Array(corners.length);
  for (let corner = 0; corner < corners.length; corner += 3) {
    for (let axis = 0; axis < 3; axis += 1) {
      middles[corner + axis] = (points[corners[corner]! * 3 + axis]! + points[corners[corner + 1]! * 3 + axis]! + points[corners[corner + 2]! * 3 + axis]!) / 3;
    }
  }
  const renamed = new Int32Array(points.length / 3);
  const parts = bunches(middles, corners.length / 3, 1, most).map((bunch) => {
    renamed.fill(-1);
    const own = new Uint32Array(bunch.length * 3);
    const kept: number[] = [];
    for (const [place, triangle] of bunch.entries()) {
      for (let corner = 0; corner < 3; corner += 1) {
        const vertex = corners[triangle * 3 + corner]!;
        if (renamed[vertex] === -1) renamed[vertex] = kept.push(vertex) - 1;
        own[place * 3 + corner] = renamed[vertex]!;
      }
    }
    const part = new BufferGeometry();
    for (const [name, attribute] of Object.entries(geometry.attributes)) {
      const { itemSize, array } = attribute;
      const values = new Float32Array(kept.length * itemSize);
      for (const [place, vertex] of kept.entries()) for (let item = 0; item < itemSize; item += 1) values[place * itemSize + item] = array[vertex * itemSize + item]!;
      part.setAttribute(name, new BufferAttribute(values, itemSize));
    }
    part.setIndex(new BufferAttribute(own, 1));
    return part;
  });
  geometry.dispose();
  return parts;
}

/** Shares a crowd out among several, each standing close together. Every one keeps its old number in the attribute `lot`. */
export function shareOut<Dress extends Material>(crowd: InstancedMesh<BufferGeometry, Dress>, most: number): Array<InstancedMesh<BufferGeometry, Dress>> {
  const matrix = new Matrix4();
  const spots = new Float32Array(crowd.count * 3);
  for (let index = 0; index < crowd.count; index += 1) {
    crowd.getMatrixAt(index, matrix);
    spots.set([matrix.elements[12], matrix.elements[13], matrix.elements[14]], index * 3);
  }
  const weight = (crowd.geometry.getIndex() ?? crowd.geometry.getAttribute('position')).count / 3;
  return bunches(spots, crowd.count, weight, most).map((bunch) => {
    const geometry = new BufferGeometry();
    for (const [name, attribute] of Object.entries(crowd.geometry.attributes)) geometry.setAttribute(name, attribute);
    geometry.setIndex(crowd.geometry.getIndex());
    geometry.userData = crowd.geometry.userData;
    geometry.setAttribute('lot', new InstancedBufferAttribute(Float32Array.from(bunch), 1));
    const part = new InstancedMesh(geometry, crowd.material, bunch.length);
    for (const [place, index] of bunch.entries()) {
      crowd.getMatrixAt(index, matrix);
      part.setMatrixAt(place, matrix);
    }
    return part;
  });
}
