import { Vector3 } from 'three';
import type { Plain } from '../shapes/leaves';
import { Random, fractal, smoothstep } from '../shapes/noise';
import { Sculpture, type Point } from '../shapes/sculpture';
import { growTree, type TreeForm } from '../shapes/tree';
import { addTube } from '../shapes/tubes';
import { wattle } from '../shapes/wattle';
import { POLE, type Fineness } from './crops';
import { Growth, blend, dim, type FarmMesh, type Paint } from './Growth';

interface Orchard { form: TreeForm; dark: Point; light: Point; bark: Point; fruit: Point | null }

/** The garden scene's apple tree, and others an orchard may have. */
const APPLE: TreeForm = { trunk: 1.5, girth: 0.2, lean: [0.3, 0.12], limbs: 7, boughs: 6, twigs: 4, limbMetres: 2, boughMetres: 1.15, twigMetres: 0.6, gnarl: 1.15, leaves: 80, spray: 0.45, leafMetres: 0.1, around: 12, roots: 4 };
const TREES: Readonly<Record<'apple' | 'pear' | 'olive', Orchard>> = {
  apple: { form: APPLE, dark: [0.03, 0.065, 0.017], light: [0.15, 0.2, 0.045], bark: [0.11, 0.09, 0.07], fruit: [0.5, 0.05, 0.03] },
  pear: { form: { ...APPLE, trunk: 1.7, limbs: 9, crown: 0.45, limbMetres: 1.75, boughMetres: 0.85, lean: [0.1, 0.15], gnarl: 0.8, girth: 0.17 }, dark: [0.035, 0.075, 0.02], light: [0.17, 0.23, 0.06], bark: [0.09, 0.08, 0.07], fruit: [0.45, 0.4, 0.06] },
  olive: { form: { ...APPLE, trunk: 1.15, girth: 0.27, limbs: 6, limbMetres: 1.75, gnarl: 1.9, lean: [0.35, -0.2], spray: 0.42, leafMetres: 0.085 }, dark: [0.05, 0.07, 0.04], light: [0.23, 0.27, 0.18], bark: [0.16, 0.14, 0.115], fruit: null }
};
export type OrchardTree = keyof typeof TREES;

/** An orchard tree four metres tall. Its leaf thins out with distance, and what is left grows to cover as much. */
export function orchardTree(kind: OrchardTree, seed: number, fine: Fineness): FarmMesh {
  const { form, dark, light, bark, fruit } = TREES[kind];
  const [leaves, size, around] = ([[9, 2.4, 9], [3, 4, 6], [1, 6.4, 4]] as const)[fine];
  const { wood, leaves: crown } = growTree({ ...form, leaves, leafMetres: form.leafMetres * size, around, roots: fine === 0 ? form.roots : 0, twigs: fine === 2 ? 2 : form.twigs, isSpare: fine > 0 }, 171 + seed * 7);
  const growth = new Growth();
  growth.add(crown, (_, [tone, out, deep]) => {
    const open = Math.min(smoothstep(0.25, 0.95, deep) * 0.75 + out * 0.35, 1);
    return { color: dim(blend(dark, light, open * 0.5 + tone * 0.4 + 0.1), 0.45 + 0.55 * open), sway: 0.1 + 0.22 * deep, leaf: 1 };
  }, { isLeafy: false, ...(fine === 0 ? {} : { index: (crown.userData.plain as Plain).index }) });
  growth.add(wood, ({ y }, [tone]) => ({ color: dim(blend([0.06, 0.07, 0.035], bark, 0.35 + y * 0.6), 0.75 + tone * 0.4) }), { isLeafy: false });
  if (fruit !== null && fine < 2) {
    const random = new Random(9500 + seed);
    const at = crown.getAttribute('position');
    for (let count = 0; count < [46, 20][fine]!; count += 1) {
      const from = Math.floor(random.next() * at.count);
      const centre = new Vector3(at.getX(from), at.getY(from) - 0.08, at.getZ(from));
      const round = 0.042 * (fine === 0 ? 1 : 1.5);
      const [top, foot] = [1, -1].map((end) => growth.point(centre.clone().add(new Vector3(0, end * round, 0)), new Vector3(0, end, 0), { color: dim(fruit, end > 0 ? 1.15 : 0.55), sway: 0.2 })) as [number, number];
      const ring = [0, 1, 2, 3, 4].map((side) => { const way = new Vector3(Math.cos(side * 1.2566), 0, Math.sin(side * 1.2566)); return growth.point(centre.clone().addScaledVector(way, round), way, { color: fruit, sway: 0.2 }); });
      for (let side = 0; side < 5; side += 1) { growth.face(top, ring[(side + 1) % 5]!, ring[side]!); growth.face(foot, ring[side]!, ring[(side + 1) % 5]!); }
    }
  }
  return growth.mesh();
}

/** One flat leaf: a diamond, or with `isLobed` a broad hand of five points. */
function leafAt(growth: Growth, at: Vector3, out: Vector3, long: number, normal: Vector3, paint: Paint, isLobed: boolean): void {
  const across = new Vector3(-out.z, 0, out.x).normalize();
  const spot = (t: number, wide: number, lift: number): number => growth.point(at.clone().addScaledVector(out, long * t).addScaledVector(across, long * wide).add(new Vector3(0, long * lift, 0)), normal, paint);
  if (!isLobed) { growth.face(spot(-0.5, 0, 0), spot(0, -0.4, 0.1), spot(0.5, 0, -0.12), spot(0, 0.4, 0.1)); return; }
  const heart = spot(0, 0, 0.06);
  const rim = ([[-0.35, -0.12, 0], [-0.3, -0.48, -0.05], [0.02, -0.3, 0], [0.2, -0.5, -0.08], [0.24, -0.16, 0], [0.62, 0, -0.14], [0.24, 0.16, 0], [0.2, 0.5, -0.08], [0.02, 0.3, 0], [-0.3, 0.48, -0.05], [-0.35, 0.12, 0]] as const).map(([t, wide, lift]) => spot(t, wide, lift));
  for (let corner = 0; corner < rim.length - 1; corner += 1) growth.face(heart, rim[corner]!, rim[corner + 1]!);
}

/** A grapevine on its stake with its arms tied along a rail: 1.3 metres of a row, 1.6 metres tall. */
export function grapevine(seed: number, fine: Fineness): FarmMesh {
  const random = new Random(9600 + seed);
  const growth = new Growth();
  const wood = new Sculpture();
  const around = [7, 4, 3][fine]!;
  const long = 1.3;
  addTube(wood, [new Vector3(random.around(0.02), -0.2, 0.06), new Vector3(random.around(0.03), 1.5 + random.around(0.08), 0.06 + random.around(0.03))], () => 0.026, { around }, seed);
  addTube(wood, [-0.54, 0, 0.54].map((share) => new Vector3(0.03, 1.12 + random.around(0.015), share * long)), () => 0.014, { around }, seed + 1);
  const head = new Vector3(random.around(0.04), 0.78, 0);
  addTube(wood, [new Vector3(0, -0.1, 0), new Vector3(random.around(0.07), 0.25, random.around(0.07)), new Vector3(random.around(0.06), 0.52, random.around(0.05)), head], (t) => 0.045 - t * 0.014, { around, lumps: 0.012, lumpMetres: 0.07 }, seed + 2);
  for (const side of [-1, 1]) addTube(wood, [head, new Vector3(random.around(0.05), 0.95, side * 0.22), new Vector3(random.around(0.03), 1.08, side * 0.62)], (t) => 0.026 - t * 0.014, { around, lumps: 0.006, lumpMetres: 0.06 }, seed + 4 + side);
  growth.add(wood.geometry(), ({ y }, [tone]) => ({ color: dim(POLE, 0.55 + tone * 0.5 + y * 0.12) }), { isLeafy: false });
  for (let leaf = 0; leaf < [105, 42, 16][fine]!; leaf += 1) {
    // They hang over the rail like a curtain, thickest at its height.
    const [turn, high] = [random.between(0, Math.PI * 2), random.around(1)];
    const thick = 0.27 * Math.sqrt(1 - high * high * 0.75);
    const out = new Vector3(Math.cos(turn), -0.45, Math.sin(turn) * 0.5).normalize();
    const at = new Vector3(Math.cos(turn) * thick * random.between(0.55, 1), 1.17 + high * 0.42, random.around(0.5) * long + Math.sin(turn) * 0.06);
    const open = Math.min(Math.abs(at.x) / 0.27 * 0.6 + (high + 1) * 0.28, 1);
    const turned = random.next() < 0.07;
    const colour = turned ? blend([0.3, 0.2, 0.03], [0.35, 0.09, 0.02], random.next()) : blend([0.035, 0.08, 0.02], [0.17, 0.26, 0.055], open * 0.75 + random.next() * 0.3);
    leafAt(growth, at, out, [0.15, 0.25, 0.44][fine]! * random.between(0.75, 1.2), out.clone().setY(0.65).normalize(), { color: dim(colour, 0.5 + 0.5 * open), sway: 0.22, leaf: 1 }, fine === 0);
  }
  for (let bunch = 0; bunch < [6, 4, 0][fine]!; bunch += 1) {
    const centre = new Vector3((bunch % 2 === 0 ? 1 : -1) * random.between(0.1, 0.22), random.between(0.8, 0.98), random.around(0.5) * long);
    for (let grape = 0; grape < [16, 1][fine]!; grape += 1) {
      const t = fine === 0 ? grape / 16 : 0.4;
      const wide = fine === 0 ? 0.045 * (1 - t * 0.75) : 0;
      const spot = centre.clone().add(new Vector3(Math.cos(grape * 2.4) * wide, -t * 0.15, Math.sin(grape * 2.4) * wide));
      const round = fine === 0 ? 0.017 : 0.055;
      const color = dim([0.07, 0.022, 0.1], random.between(0.8, 1.5));
      const [top, foot] = [1, -1].map((end) => growth.point(spot.clone().add(new Vector3(0, end * round, 0)), new Vector3(0, end, 0), { color, sway: 0.15 })) as [number, number];
      const ring = [0, 1, 2, 3].map((side) => { const way = new Vector3(Math.cos(side * 1.5708), 0, Math.sin(side * 1.5708)); return growth.point(spot.clone().addScaledVector(way, round), way, { color, sway: 0.15 }); });
      for (let side = 0; side < 4; side += 1) { growth.face(top, ring[(side + 1) % 4]!, ring[side]!); growth.face(foot, ring[side]!, ring[(side + 1) % 4]!); }
    }
  }
  return growth.mesh();
}

/** Two metres of a laid hedge, thick at the foot and uneven on top, closed inside by a dark body of twigs. */
export function hedge(seed: number, fine: Fineness): FarmMesh {
  const random = new Random(9700 + seed);
  const growth = new Growth();
  const [long, tall] = [2, 1.45];
  /** The skin of the hedge: `turn` from one foot over the top to the other, 0 to 1. Both ends are alike, so that lengths join. */
  const skin = (turn: number, z: number, inner: number): { at: Vector3; out: Vector3 } => {
    const angle = turn * Math.PI;
    const join = smoothstep(0.5, 0.3, Math.abs(z / long));
    const lump = 1 + (fractal(Math.cos(angle) * 1.3, Math.sin(angle) * 1.3 + seed * 7, z * 1.1, 9700 + seed, 3) * 0.42) * join;
    const out = new Vector3(Math.cos(angle), Math.sin(angle), 0);
    const wide = 0.52 * (1.12 - 0.3 * Math.sin(angle)) * lump * inner;
    return { at: new Vector3(Math.sign(out.x) * Math.abs(out.x) ** 0.7 * wide, Math.abs(out.y) ** 0.75 * tall * (0.84 + 0.2 * lump) * (0.6 + 0.4 * inner), z), out };
  };
  const [rows, across] = [[6, 10], [4, 8], [2, 6]][fine] as [number, number];
  let before: number[] = [];
  for (let row = 0; row <= rows; row += 1) {
    const line = Array.from({ length: across + 1 }, (_, column) => {
      const { at, out } = skin(column / across, (row / rows - 0.5) * (long + 0.1), fine === 2 ? 0.98 : 0.84);
      const light = fine === 2 ? 0.85 + random.around(0.3) : 0.4;
      return growth.point(at, out, { color: dim(blend([0.02, 0.035, 0.012], [0.075, 0.115, 0.03], at.y / tall), light), sway: 0.03 * at.y, leaf: fine === 2 ? 0.6 : 0 });
    });
    if (row > 0) for (let column = 0; column < across; column += 1) growth.face(before[column]!, line[column]!, line[column + 1]!, before[column + 1]!);
    before = line;
  }
  for (let leaf = 0; leaf < [760, 210, 54][fine]!; leaf += 1) {
    const { at, out } = skin(random.next(), random.around(0.52) * long, random.between(0.8, 1.07));
    const way = out.clone().add(new Vector3(random.around(0.8), random.around(0.5) - 0.2, random.around(0.9))).normalize();
    const share = at.y / tall;
    const tone = random.next();
    const isBerry = fine < 2 && random.next() < 0.025;
    leafAt(growth, at, way, [0.085, 0.165, 0.34][fine]! * random.between(0.7, 1.25), out.clone().add(new Vector3(0, 0.45, 0)).addScaledVector(way, 0.35).normalize(), {
      color: isBerry ? [0.34, 0.03, 0.015] : dim(blend([0.035, 0.065, 0.018], [0.14, 0.2, 0.045], tone * 0.65 + share * 0.35), 0.4 + 0.6 * smoothstep(0, 0.75, share)), sway: 0.08 * share, leaf: 1
    }, false);
  }
  return growth.mesh();
}

/** Two metres of the garden scene's wattle. */
export function wattleLength(seed: number, fine: Fineness): FarmMesh {
  const wood = new Sculpture();
  const growth = new Growth();
  const [tall, half] = [0.98, 1.02];
  if (fine < 2) wattle({ wood }, [[0, -half], [0, half]], () => 0, tall, fine === 0 ? 1.7 : 4, 141 + seed * 2);
  growth.add(wood.geometry(), ({ y }, [tone]) => ({ color: dim(blend([0.06, 0.055, 0.035], POLE, 0.3 + y), 0.65 + tone * 0.7) }), { isLeafy: false });
  if (fine === 2) {
    // From far off it is a ragged board, striped by its rods.
    const random = new Random(9800 + seed);
    const [columns, rows] = [5, 3];
    for (const face of [-1, 1]) {
      const grid = Array.from({ length: (columns + 1) * (rows + 1) }, (_, index) => {
        const [column, row] = [index % (columns + 1), Math.floor(index / (columns + 1))];
        const up = row / rows * tall * (row === rows ? random.between(0.82, 1.12) : 1);
        return growth.point(new Vector3(face * 0.025, up - 0.03, (column / columns * 2 - 1) * half), new Vector3(face, 0.2, 0).normalize(), { color: dim(POLE, random.between(0.45, 0.95)) });
      });
      for (let row = 0; row < rows; row += 1) for (let column = 0; column < columns; column += 1) { const a = row * (columns + 1) + column; growth.face(grid[a]!, grid[a + 1]!, grid[a + columns + 2]!, grid[a + columns + 1]!); }
    }
  }
  return growth.mesh();
}

