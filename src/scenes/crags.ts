import { Matrix4, Vector3 } from 'three/webgpu';
import { Random, facets, fractal, smoothstep as step } from './noise';
import type { Point, Sculpture } from './shapes';

export interface Crag {
  /** Width and depth across its foot, and its height, in metres. */
  size: Point;
  /** Sides of its section. */
  sides: number;
  /** Share of its girth it has lost by the top. */
  taper: number;
  /** How far its top slopes, in metres up for each metre along x and z. */
  cut: readonly [number, number];
  /** Depth of the breaks in its faces, and their size. */
  rough: number;
  roughMetres: number;
  /** Spacing of vertices. */
  spacing: number;
  /** Rounds its upright corners by this share of a side. */
  round?: number;
}

/** A splinter of rock or ice: an irregular prism with flat broken sides and a slanting top, standing on the matrix's xz plane. */
export function addCrag(into: Sculpture, matrix: Matrix4, crag: Crag, seed: number): void {
  const { size: [wide, tall, deep], sides, taper, cut, rough, roughMetres, spacing } = crag;
  const random = new Random(seed);
  const tones = [random.next(), random.next()] as const;
  const slide = random.between(0, 9);
  const corners = Array.from({ length: sides }, (_, side): readonly [number, number] => {
    const angle = (side + random.around(0.36)) / sides * Math.PI * 2;
    const out = random.between(0.78, 1.08) / 2;
    return [Math.cos(angle) * out * wide, Math.sin(angle) * out * deep];
  });
  const point = new Vector3();
  const [along, across] = [new Vector3(), new Vector3(0, 1, 0).transformDirection(matrix)];
  const place = seed * 3.17;
  /** Where a point of the plain prism lies once broken; the same place always moves the same way, so faces stay joined. */
  const broken = (x: number, y: number, z: number): Vector3 => {
    const out = Math.hypot(x, z) || 1;
    const chip = facets(x / roughMetres + place, y / roughMetres * 0.6, z / roughMetres, seed, 0.06) * rough + fractal(x / roughMetres * 3, y / roughMetres * 3 + place, z / roughMetres * 3, seed + 5, 3) * rough * 0.3;
    return point.set(x + x / out * chip, y + chip * 0.4, z + z / out * chip);
  };
  const summit = (x: number, z: number): number => Math.max(tall + cut[0] * x + cut[1] * z, tall * 0.08);
  const rows = Math.max(2, Math.round(tall / spacing));
  const rim: Array<readonly [number, number, number]> = [];
  for (let side = 0; side < sides; side += 1) {
    const [a, b] = [corners[side]!, corners[(side + 1) % sides]!];
    const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const columns = Math.max(2, Math.round(length / spacing));
    along.set(a[0] - b[0], 0, a[1] - b[1]).normalize().transformDirection(matrix);
    const [first, start] = [into.vertexCount, into.indexCount];
    for (let row = 0; row <= rows; row += 1) {
      const t = row / rows;
      const girth = 1 - taper * t;
      for (let column = 0; column <= columns; column += 1) {
        const s = column / columns;
        const [x, z] = [(a[0] + (b[0] - a[0]) * s) * girth, (a[1] + (b[1] - a[1]) * s) * girth];
        const y = summit(x, z) * t;
        broken(x, y, z).applyMatrix4(matrix);
        if (row === rows && column < columns) rim.push([x, y, z]);
        into.vertex(point, [side * 1.37 + slide - s * length, y + slide], along, across, [tones[0], tones[1], Math.min(Math.min(s, 1 - s) * length, (1 - t) * tall), 0], [s * length, y, length, tall]);
        if (row === rows || column === columns) continue;
        const at = first + row * (columns + 1) + column;
        into.quad(at, at + columns + 1, at + columns + 2, at + 1);
      }
    }
    into.smooth(first, start);
  }
  const rings = Math.max(2, Math.round(Math.min(wide, deep) * (1 - taper) / 2 / spacing));
  const [first, start] = [into.vertexCount, into.indexCount];
  along.set(1, 0, 0).transformDirection(matrix);
  const back = new Vector3(0, 0, -1).transformDirection(matrix);
  for (let ring = 0; ring <= rings; ring += 1) {
    const share = 1 - ring / rings;
    for (const [step, [px, , pz]] of rim.entries()) {
      const [x, z] = [px * share, pz * share];
      broken(x, summit(x, z), z).applyMatrix4(matrix);
      into.vertex(point, [x + slide, slide - z], along, back, [tones[0], tones[1], Math.hypot(px, pz) * (1 - share), 1], [x, z, wide, deep]);
      if (ring === rings) continue;
      const next = (step + 1) % rim.length;
      const at = first + ring * rim.length;
      into.quad(at + step, at + rim.length + step, at + rim.length + next, at + next);
    }
  }
  into.smooth(first, start);
}

/** A sheaf of splinters that lean on each other: the tallest in the middle, broken ones about its foot. */
export function addSheaf(into: Sculpture, at: Point, reach: number, tall: number, count: number, lean: readonly [number, number], spacing: number, seed: number, rough = 0.09): void {
  const random = new Random(seed);
  for (let index = 0; index < count; index += 1) {
    const share = index / Math.max(count - 1, 1);
    const angle = index * 2.4 + random.around(0.5);
    const out = reach * share ** 0.75 * random.between(0.7, 1.1);
    const height = tall * (1 - share * 0.82) * random.between(0.75, 1.12);
    const girth = Math.max(reach * random.between(0.5, 0.95) * (1 - share * 0.45), 0.2);
    const matrix = new Matrix4().makeRotationZ(-lean[0] * random.between(0.6, 1.4) + random.around(0.07))
      .multiply(new Matrix4().makeRotationX(lean[1] * random.between(0.6, 1.4) + random.around(0.07)))
      .multiply(new Matrix4().makeRotationY(random.between(0, 0.9) + (index % 2) * 0.4))
      .setPosition(at[0] + Math.cos(angle) * out, at[1] - height * 0.06, at[2] + Math.sin(angle) * out);
    addCrag(into, matrix, {
      size: [girth, height, girth * random.between(0.35, 0.75)], sides: 5 + Math.floor(random.next() * 3), taper: random.between(0.12, 0.5), cut: [random.around(1.5), random.around(1.2)],
      rough: rough * Math.min(girth, 2.5), roughMetres: Math.max(girth * 0.5, 0.25), spacing: Math.max(spacing, height / 90)
    }, seed * 13 + index);
  }
}

/** How far out a weathered rock lies along a unit direction: broken planes, scarred again and rubbed at the summit. */
export function rockForm(seed: number, planes = 11, scars = 0.06, least = 0.66): (direction: Point) => number {
  const random = new Random(seed);
  const faces = Array.from({ length: planes }, () => {
    const direction = new Vector3(random.around(1), random.around(0.7), random.around(1)).normalize();
    return [direction, random.between(least, 0.95)] as const;
  });
  const place = seed * 1.31;
  return ([x, y, z]) => {
    let reach = 0.96;
    for (const [face, distance] of faces) {
      const facing = face.x * x + face.y * y + face.z * z + fractal(x * 1.4 + place, y * 1.4, z * 1.4, seed, 2) * 0.05;
      if (facing > 0) reach = Math.min(reach, distance / facing);
    }
    const calm = 1 - 0.8 * Math.max(Math.abs(y) - 0.6, 0) / 0.4;
    return reach + (facets(x * 2.6 + place, y * 1.9, z * 2.6, seed + 1, 0.05) * scars + facets(x * 6.5, y * 5 + place, z * 6.5, seed + 2, 0.06) * scars * 0.35) * calm + fractal(x * 7, y * 7 + place, z * 7, seed + 3, 4) * 0.014;
  };
}

/** How far out a raised slab of `size` lies along a unit direction: split flat sides, a top broken off aslant, chipped arrises and a few deep fractures. Breaks are measured in metres, so a tall stone is not scarred in stretched streaks. `isEven` keeps them as shallow at the top of a very tall one as at its sides. */
export function slabForm(seed: number, size: Point, sides = 6, isEven = false): (direction: Point) => number {
  const random = new Random(seed);
  const [sx, sy, sz] = size;
  const least = Math.min(sx, sy, sz);
  const faces = Array.from({ length: sides + 3 }, (_, face) => {
    const angle = (face + random.around(0.3)) / sides * Math.PI * 2;
    if (face < sides) return [new Vector3(Math.cos(angle), random.between(-0.02, 0.16), Math.sin(angle)).normalize(), random.between(0.66, 0.86)] as const;
    // Two or three breaks make the top, none of them level.
    const turn = random.between(0, Math.PI * 2);
    return [new Vector3(Math.cos(turn) * random.between(0.25, 0.75), 0.8, Math.sin(turn) * random.between(0.25, 0.75)).normalize(), random.between(0.66, 0.84)] as const;
  });
  const cracks = Array.from({ length: 4 }, (_, crack) => [new Vector3(random.around(0.7), crack % 2 === 0 ? random.between(0.5, 0.9) : random.around(0.3), random.around(0.8)).normalize(), random.between(-0.5, 0.6) * sy * 0.7, random.between(0.03, 0.065)] as const);
  const place = seed * 1.93;
  const metres = new Vector3();
  return ([x, y, z]) => {
    let [reach, second] = [0.98 / (Math.abs(x) ** 5 + Math.abs(y) ** 5 + Math.abs(z) ** 5) ** 0.2, 9];
    for (const [normal, distance] of faces) {
      const facing = normal.x * x + normal.y * y + normal.z * z;
      if (facing <= 0.02) continue;
      const cut = distance / facing;
      if (cut < reach) [reach, second] = [cut, reach];
      else second = Math.min(second, cut);
    }
    // On a peak everything that breaks it is larger too.
    const grow = isEven ? Math.max(least / 1.1, 1) : 1;
    metres.set(x * sx, y * sy, z * sz).multiplyScalar(reach / grow);
    const { x: mx, y: my, z: mz } = metres;
    // Arrises have been knocked off here and there, never along their whole length.
    const arris = Math.max(1 - (second - reach) * least / grow / 0.24, 0);
    const chips = arris * Math.max(0.35 + fractal(mx * 1.5 + place, my * 1.5, mz * 1.5, seed + 1, 3) * 1.6, 0) * 0.16;
    const planes = facets(mx * 0.62 + place, my * 0.5, mz * 0.62, seed + 2, 0.02) * 0.17 + facets(mx * 2.1, my * 1.8 + place, mz * 2.1, seed + 3, 0.03) * 0.055;
    let split = 0;
    for (const [normal, at, wide] of cracks) {
      const off = normal.dot(metres) - at + 0.16 * fractal(mx * 0.9, my * 0.9, mz * 0.9 + place, seed + 4, 3);
      split = Math.max(split, Math.exp(-((off / wide) ** 2)) * step(-0.25, 0.2, fractal(mx * 0.5 + at, my * 0.5, mz * 0.5, seed + 5, 2)));
    }
    const span = isEven ? Math.hypot(x * sx, y * sy, z * sz) : least;
    return reach + (planes + fractal(mx * 5, my * 5, mz * 5 + place, seed + 6, 3) * 0.018 - chips - split * 0.15) * grow * (isEven ? 1.9 : 1) / span;
  };
}

/** What sets a pinnacle apart from a plain thorn. */
export interface Habit {
  /** Its thickness the way it leans, as a share of its breadth: well under 1 is a blade. */
  flat?: number;
  /** Width where it has snapped, as a share of its girth, and how steeply the break slopes. */
  snapped?: number;
  slope?: number;
  /** How many beds of rock it has weathered back to, each a step narrower than the one below. */
  beds?: number;
  /** How far it still bends, as a share of `hook`. */
  bend?: number;
}

/** A thorn of rock that leans, twists and bends over at its tip. `heading` is the way it bends, `hook` how far in radians from its foot to its point. */
export function addThorn(into: Sculpture, at: Point, tall: number, girth: number, heading: number, hook: number, seed: number, spacing = 0.12, habit: Habit = {}): void {
  const random = new Random(seed);
  const sides = 5 + Math.floor(random.next() * 3);
  const corners = Array.from({ length: sides }, (_, side) => [(side + random.around(0.3)) / sides * Math.PI * 2, random.between(0.72, 1.12)] as const);
  const [twist, start, tone] = [random.around(1.6), random.between(-0.08, 0.16) * Math.sign(hook), random.next()];
  // Some come to a point, some have snapped short, and no two thin out alike.
  const [thinning, end] = [random.between(0.55, 1.15), random.next() < 0.4 ? random.between(0.12, 0.3) : 0.012];
  const { flat = 1, snapped: stump = end, slope = 0, beds = 0, bend: bow = 1 } = habit;
  const [swell, swellAt] = [random.between(0.1, 0.4), random.between(0.25, 0.6)];
  const rows = Math.max(10, Math.round(tall / spacing));
  const around = Math.max(sides * 4, Math.min(Math.round(girth * 6 / spacing), 90));
  const [way, out, side, middle, point] = [new Vector3(), new Vector3(Math.cos(heading), 0, Math.sin(heading)), new Vector3(-Math.sin(heading), 0, Math.cos(heading)), new Vector3(...at), new Vector3()];
  const [first, begin] = [into.vertexCount, into.indexCount];
  const [lean, normal] = [new Vector3(), new Vector3()];
  const metres = Math.max(girth * 0.55, 0.12);
  const weld: number[] = [];
  /** The flat-sided section: how far out it lies at an angle. */
  const section = (angle: number): number => {
    let reach = 9;
    for (const [face, distance] of corners) {
      const facing = Math.cos(angle - face);
      if (facing > 0.05) reach = Math.min(reach, distance / facing);
    }
    return Math.min(reach, 1.35);
  };
  for (let row = 0; row <= rows; row += 1) {
    const t = row / rows;
    const bend = start + bow * hook * t ** 2.1 + 0.3 * t * fractal(t * 4, seed, 0, seed + 1, 2);
    way.set(0, Math.cos(bend), 0).addScaledVector(out, Math.sin(bend)).normalize();
    lean.crossVectors(side, way).normalize();
    if (row > 0) middle.addScaledVector(way, tall / rows);
    const plain = girth * ((1 - t) ** thinning * (1 + 0.45 * Math.exp(-t * 7) + swell * Math.exp(-(((t - swellAt) / 0.13) ** 2))) * (1 - stump) + stump);
    for (let column = 0; column <= around; column += 1) {
      const angle = column / around * Math.PI * 2;
      // Beds lie tilted, are of unlike thickness, and have crumbled back further in some places than in others.
      const bed = beds === 0 ? 0 : t * beds + 0.22 * Math.cos(angle + tone * 6) + 0.8 * fractal(t * beds * 0.45, seed, 0, seed + 7, 2) + 0.2 * fractal(Math.cos(angle) * 1.4, Math.sin(angle) * 1.4, t * 5, seed + 8, 2);
      const wide = beds === 0 ? plain : plain * (1 + (0.1 + 0.16 * Math.max(fractal(Math.cos(angle), Math.sin(angle), Math.floor(bed) * 3.7, seed + 9, 2) + 0.4, 0)) * (bed - Math.floor(bed) - 0.35) * Math.min(1, (1 - t) * 4));
      const reach = wide * section(angle + twist * t);
      point.copy(middle).addScaledVector(side, Math.cos(angle) * reach).addScaledVector(lean, Math.sin(angle) * reach * flat);
      // The break slopes to one side, and is itself uneven.
      if (slope !== 0) point.addScaledVector(way, girth * stump * slope * t ** 9 * (Math.cos(angle + tone * 6) + 0.5 * facets(angle * 1.3, seed, 0, seed + 6, 0.05)));
      const chip = facets(point.x / metres + seed, point.y / metres * 0.55, point.z / metres, seed + 2, 0.04) * 0.44 + facets(point.x / metres * 2.7, point.y / metres * 1.3 + seed, point.z / metres * 2.7, seed + 4, 0.05) * 0.2 + fractal(point.x / metres * 4, point.y / metres * 4, point.z / metres * 4, seed + 3, 3) * 0.12;
      normal.copy(side).multiplyScalar(Math.cos(angle)).addScaledVector(lean, Math.sin(angle));
      point.addScaledVector(normal, chip * Math.min(wide, girth * 0.7) * (0.35 + 0.65 * (1 - t)));
      const across = normal.clone().cross(way);
      into.vertex(point, [angle * girth, t * tall], way, across, [tone, t, 0, 0], [angle, t, tall, girth]);
      weld.push(row * 4096 + column % around);
      if (row === rows || column === around) continue;
      const a = first + row * (around + 1) + column;
      into.quad(a, a + 1, a + around + 2, a + around + 1);
    }
  }
  // The break at the top is closed by a crown set a little off its middle.
  const crown = into.vertex(middle.clone().addScaledVector(way, girth * stump * 0.5).addScaledVector(side, girth * stump * 0.4), [0, tall], way, side, [tone, 1, 0, 0], [0, 1, tall, girth]);
  weld.push(crown + 1e7);
  for (let column = 0; column < around; column += 1) into.triangle(first + rows * (around + 1) + column, first + rows * (around + 1) + column + 1, crown);
  into.smooth(first, begin, weld);
}

/** How one growth of crystals differs from the next. */
export interface Druse {
  /** How far they spread from one another, and how stout they are, against the usual. */
  splay?: number;
  stout?: number;
  /** Share of them that have lost their points. */
  broken?: number;
  /** 0 keeps the tallest in the middle; 1 strews tall and short alike. */
  mingled?: number;
}

/** Crystals that burst from one place, none like its neighbour. `piece` carries [tone, share along, crystal, 0]. */
export function addCrystals(into: Sculpture, at: Point, reach: number, tall: number, count: number, lean: readonly [number, number], seed: number, { splay: spread = 1, stout = 1, broken = 0, mingled = 0 }: Druse = {}): void {
  const random = new Random(seed);
  const [side, back, point] = [new Vector3(), new Vector3(), new Vector3()];
  for (let index = 0; index < count; index += 1) {
    const share = index / Math.max(count - 1, 1);
    const angle = index * 2.4 + random.around(0.7);
    const splay = (0.12 + share * random.between(0.35, 1)) * spread;
    const way = new Vector3(Math.cos(angle) * splay + lean[0], 1, Math.sin(angle) * splay + lean[1]).normalize();
    const long = tall * (1 - share * 0.78 * (1 - mingled)) * random.between(0.65, 1.15) * (mingled === 0 ? 1 : 1 - mingled * 0.75 * ((index * 0.618) % 1));
    const wide = Math.max(long * random.between(0.09, 0.17) * stout, 0.02);
    side.crossVectors(way, new Vector3(0.3, 0.1, 1)).normalize();
    back.crossVectors(side, way);
    const foot = new Vector3(at[0] + Math.cos(angle) * reach * share, at[1] - long * 0.12, at[2] + Math.sin(angle) * reach * share);
    const sides = 5 + Math.floor(random.next() * 2);
    const slant = Array.from({ length: sides }, () => random.between(0.62, 0.92));
    const tone = random.next();
    const ring = Array.from({ length: sides }, (_, corner) => [(corner + random.around(0.28)) / sides * 6.2832, random.between(0.8, 1.15)] as const);
    // A broken one ends in a slanting face instead of a point.
    const isBroken = (index * 0.382 + 0.2) % 1 < broken;
    if (isBroken) for (let corner = 0; corner < sides; corner += 1) slant[corner] = 0.62 + 0.13 * Math.cos(ring[corner]![0] + tone * 6);
    const tip = foot.clone().addScaledVector(way, long * (isBroken ? 0.62 : 1)).addScaledVector(side, random.around(0.4) * wide);
    const place = (corner: number, along: number): Vector3 => {
      const [turn, out] = ring[corner % sides]!;
      return point.copy(foot).addScaledVector(way, long * along).addScaledVector(side, Math.cos(turn) * out * wide * (1 - along * 0.22)).addScaledVector(back, Math.sin(turn) * out * wide * (1 - along * 0.22));
    };
    for (let corner = 0; corner < sides; corner += 1) {
      const next = (corner + 1) % sides;
      const [first, begin] = [into.vertexCount, into.indexCount];
      const heads = [slant[corner]!, slant[next]!] as const;
      const across = back;
      for (const [who, along, column] of [[corner, 0, 0], [next, 0, 1], [corner, heads[0], 0], [next, heads[1], 1]] as const) into.vertex(place(who, along), [column * wide, along * long], way, across, [tone, along, share, 0], [column, along, long, wide]);
      into.vertex(tip, [wide * 0.5, long], way, across, [tone, 1, share, 0], [0.5, 1, long, wide]);
      into.quad(first, first + 1, first + 3, first + 2);
      into.triangle(first + 2, first + 3, first + 4);
      into.smooth(first, begin);
    }
  }
}
