import { Matrix4, Vector3 } from 'three';
import { Random, smoothstep } from '../shapes/noise';
import { bean, cabbage, herb, leek } from '../shapes/plants';
import { Sculpture, type Point } from '../shapes/sculpture';
import { addTube } from '../shapes/tubes';
import { Growth, blend, dim, type FarmMesh, type Paint } from './Growth';

/** 0 is the finest. */
export type Fineness = 0 | 1 | 2;
type Leafage = { dark: Point; light: Point };

/** Colours of the garden scene. */
const LEAFY: Leafage = { dark: [0.035, 0.09, 0.035], light: [0.11, 0.22, 0.055] };
const LEEK: Leafage = { dark: [0.04, 0.1, 0.04], light: [0.17, 0.27, 0.11] };
const CABBAGES: readonly Leafage[] = [{ dark: [0.03, 0.075, 0.035], light: [0.17, 0.27, 0.13] }, { dark: [0.05, 0.085, 0.022], light: [0.27, 0.34, 0.1] }, { dark: [0.03, 0.06, 0.045], light: [0.14, 0.215, 0.145] }];
export const POLE: Point = [0.15, 0.115, 0.08];

/** The garden scene's leaf colour, with the shade near the ground in it. `tall` is where the shade ends. */
function foliage({ dark, light }: Leafage, tall: number, sway: number): (at: Vector3, tint: Point) => Paint {
  return ({ y }, [tone, out]) => ({
    color: dim(blend(dark, light, out * 0.55 + 0.2 + Math.min(tone, 0.6) * 0.3), 0.35 + 0.65 * smoothstep(-0.1 * tall, 0.7 * tall, y)),
    sway: sway * Math.min(Math.max(y / tall, 0), 1) ** 1.5, leaf: 1
  });
}

/** A cabbage a unit across. */
export function cabbages(seed: number, fine: Fineness): FarmMesh {
  const growth = new Growth();
  const look = foliage(CABBAGES[seed % CABBAGES.length]!, 0.45, 0.1);
  const detail = ([{ leaves: 0.8, rows: 6, columns: 6 }, { leaves: 0.55, rows: 3, columns: 2 }, { leaves: 0.3, rows: 2, columns: 2 }] as const)[fine];
  growth.add(cabbage(81 + seed * 5, detail), (at, tint) => {
    const paint = look(at, tint);
    return { ...paint, color: blend(paint.color, [0.36, 0.43, 0.24], smoothstep(0.35, 0.85, tint[0]) * (fine === 0 ? 0.5 : 0.12)) };
  });
  return growth.mesh();
}

export function leeks(seed: number, fine: Fineness): FarmMesh {
  const growth = new Growth();
  growth.add(leek(82 + seed, ([{ leaves: 9, rows: 6 }, { leaves: 6, rows: 3 }, { leaves: 4, rows: 2 }] as const)[fine], [1, 1.7, 2.8][fine]), foliage(LEEK, 0.45, 0.5));
  return growth.mesh();
}

/** Turnips, beet and other low leaves. Odd seeds have red stalks. */
export function greens(seed: number, fine: Fineness): FarmMesh {
  const growth = new Growth();
  const look = foliage(LEAFY, 0.16, 0.25);
  growth.add(herb(83 + seed, [13, 7, 4][fine], [1.1, 1.6, 2.2][fine]), (at, tint) => {
    const paint = look(at, tint);
    return seed % 2 === 1 ? { ...paint, color: blend([0.17, 0.02, 0.035], paint.color, 0.25 + tint[1] * 1.1) } : paint;
  });
  return growth.mesh();
}

/** Broad leaves that creep over the ground round ribbed gourds, 1.2 metres across. */
export function gourds(seed: number, fine: Fineness): FarmMesh {
  const random = new Random(9100 + seed);
  const growth = new Growth();
  const clumps = [7, 4, 2][fine]!;
  for (let clump = 0; clump < clumps; clump += 1) {
    const [angle, out] = [clump * 2.4 + random.around(0.4), 0.52 * Math.sqrt((clump + 0.3) / clumps)];
    const size = random.between(1.1, 1.5) * [1, 1.25, 1.8][fine]!;
    growth.add(herb(seed * 11 + clump, [8, 5, 4][fine], 1.9), foliage({ dark: [0.03, 0.08, 0.02], light: [0.13, 0.24, 0.05] }, 0.22, 0.2), { matrix: new Matrix4().makeRotationY(clump).scale(new Vector3(size, size, size)).setPosition(Math.cos(angle) * out, 0, Math.sin(angle) * out) });
  }
  for (let fruit = 0; fruit < 3; fruit += 1) {
    const [angle, out, radius] = [fruit * 2.1 + random.around(0.5), random.between(0.15, 0.5), random.between(0.11, 0.19)];
    const [cx, cz, ripe] = [Math.cos(angle) * out, Math.sin(angle) * out, random.next()];
    const [rings, sides] = [[7, 20], [4, 8], [2, 5]][fine] as [number, number];
    let before: number[] = [];
    for (let ring = 0; ring <= rings; ring += 1) {
      const up = ring / rings * Math.PI;
      const line = Array.from({ length: sides + 1 }, (_, side) => {
        const turn = side / sides * Math.PI * 2;
        const rib = fine === 0 ? Math.abs(Math.cos(turn * 5)) : 0.5;
        const wide = Math.sin(up) * (0.9 + 0.1 * rib);
        const way = new Vector3(Math.cos(turn) * wide, -Math.cos(up) * 0.72 * (1 - 0.18 * Math.max(-Math.cos(up) - 0.75, 0) * 4), Math.sin(turn) * wide);
        const at = way.clone().multiplyScalar(radius).add(new Vector3(cx, radius * 0.6, cz));
        return growth.point(at, way.setY(way.y / 0.72).normalize(), { color: dim(blend([0.5, 0.17, 0.018], [0.42, 0.3, 0.05], ripe), (0.55 + 0.45 * ring / rings) * (0.72 + 0.28 * rib)) });
      });
      if (ring > 0) for (let side = 0; side < sides; side += 1) growth.face(before[side]!, line[side]!, line[side + 1]!, before[side + 1]!);
      before = line;
    }
  }
  return growth.mesh();
}

/** Beans up a pair of crossed poles, 0.84 metres of a long frame that stands 2 metres tall. */
export function beanFrame(seed: number, fine: Fineness): FarmMesh {
  const random = new Random(9200 + seed);
  const growth = new Growth();
  const [cross, half, long] = [1.9, 0.5, 0.84];
  const wood = new Sculpture();
  const around = [7, 4, 3][fine]!;
  for (const side of [-1, 1]) {
    const [foot, crotch] = [new Vector3(side * half, 0, side * 0.03), new Vector3(0, cross, side * 0.03)];
    const way = crotch.clone().sub(foot);
    const point = (t: number): Vector3 => foot.clone().addScaledVector(way, t);
    addTube(wood, [point(-0.08), point(0.5).add(new Vector3(random.around(0.015), 0, random.around(0.015))), point(1.12 + random.next() * 0.06)], (t) => 0.021 - t * 0.007, { around }, seed * 2 + side + 1);
    for (const [size, stalks] of [[random.between(1.35, 1.95), [40, 15, 7]], [random.between(0.8, 1.3), [22, 8, 0]]] as const) {
      if (stalks[fine]! === 0) continue;
      const lean = new Matrix4().set(size, way.x / way.y * size, 0, foot.x, 0, size, 0, 0, 0, way.z / way.y * size, size, foot.z, 0, 0, 0, 1);
      growth.add(bean(84 + seed * 3 + side, stalks[fine]!, [1.15, 1.9, 3][fine]), foliage(LEAFY, 0.8, 0.12), { matrix: lean });
    }
  }
  addTube(wood, [-0.56, 0, 0.56].map((share) => new Vector3(0.01, cross + 0.05 + random.around(0.01), share * long)), () => 0.02, { around }, seed + 40);
  growth.add(wood.geometry(), (_, [tone]) => ({ color: dim(POLE, 0.7 + tone * 0.6) }), { isLeafy: false });
  return growth.mesh();
}

interface Stalks { count: readonly [number, number, number]; tall: number; spread: number; green: Point; ripe: Point; ear: Point; earMetres: number; awns: number; nod: number }
const STRAWS: readonly Stalks[] = [
  // Wheat: short fat ears that nod. Barley: long awns bent over. Rye: taller and greyer.
  { count: [15, 9, 4], tall: 1.02, spread: 0.24, green: [0.13, 0.16, 0.035], ripe: [0.43, 0.3, 0.1], ear: [0.5, 0.33, 0.11], earMetres: 0.095, awns: 0.03, nod: 0.5 },
  { count: [15, 9, 4], tall: 0.86, spread: 0.24, green: [0.12, 0.18, 0.045], ripe: [0.42, 0.34, 0.13], ear: [0.54, 0.42, 0.18], earMetres: 0.085, awns: 0.13, nod: 1.1 },
  { count: [14, 8, 4], tall: 1.3, spread: 0.25, green: [0.12, 0.17, 0.06], ripe: [0.34, 0.29, 0.14], ear: [0.42, 0.35, 0.17], earMetres: 0.12, awns: 0.045, nod: 0.7 }
];

/** A handful of standing corn, half a metre across. */
export function grain(seed: number, fine: Fineness): FarmMesh {
  const { count, tall, spread, green, ripe, ear, earMetres, awns, nod } = STRAWS[seed % STRAWS.length]!;
  const random = new Random(9300 + seed);
  const growth = new Growth();
  const broad = [1, 2, 3.6][fine]!;
  const UP = new Vector3(0, 1, 0);
  for (let stalk = 0; stalk < count[fine]!; stalk += 1) {
    const [turn, out] = [stalk * 2.4 + random.around(0.5), spread * Math.sqrt((stalk + 0.5) / count[fine]!)];
    const foot = new Vector3(Math.cos(turn) * out, -0.03, Math.sin(turn) * out);
    const high = tall * random.between(0.84, 1.1);
    const lean = new Vector3(random.around(0.13), 0, random.around(0.13));
    const way = new Vector3(Math.cos(turn * 3.7), 0, Math.sin(turn * 3.7));
    const side = new Vector3(-way.z, 0, way.x);
    const tone = random.between(0.82, 1.18);
    // It leans, and bows over at the top under the weight of its ear.
    const stem = (t: number): Vector3 => foot.clone().addScaledVector(UP, high * (t - nod * 0.04 * t ** 6)).addScaledVector(lean, t * high).addScaledVector(way, nod * 0.11 * t ** 5);
    const normal = way.clone().multiplyScalar(0.35).add(UP).normalize();
    const look = (t: number, colour: Point): Paint => ({ color: dim(colour, tone * (0.3 + 0.7 * smoothstep(0.05, 0.85, t))), sway: t ** 1.6, leaf: 1 });
    const straw = (t: number): Point => blend(green, ripe, 0.35 + t * 0.9);
    const ribbon = (from: number, to: number, steps: number, wide: number): void => {
      let before: number[] = [];
      for (let step = 0; step <= steps; step += 1) {
        const t = from + (to - from) * step / steps;
        const at = stem(t);
        const row = [-1, 1].map((hand) => growth.point(at.clone().addScaledVector(side, hand * wide), normal, look(t, straw(t))));
        if (step > 0) growth.face(before[0]!, before[1]!, row[1]!, row[0]!);
        before = row;
      }
    };
    ribbon(0, 1, [4, 2, 1][fine]!, 0.0022 * (fine === 0 ? 1 : broad * 1.9));
    if (fine < 2) {
      for (const at of fine === 0 ? [0.3, 0.52, 0.72] : [0.45]) {
        // A dry leaf hangs off the stem.
        const [root, heading] = [stem(at), random.between(0, 6.28)];
        const away = new Vector3(Math.cos(heading), 0, Math.sin(heading));
        const across = new Vector3(-away.z, 0, away.x);
        const reach = random.between(0.12, 0.24);
        const colour = blend(green, ripe, random.between(0.1, 0.9));
        const row = (share: number, lift: number, wide: number): number[] => [-1, 1].map((hand) => growth.point(root.clone().addScaledVector(away, reach * share).addScaledVector(UP, lift).addScaledVector(across, hand * wide * broad), normal, look(at, colour)));
        const [a, b] = [row(0, 0, 0.002), row(0.5, 0.07, 0.006)];
        const tip = growth.point(root.clone().addScaledVector(away, reach).addScaledVector(UP, -0.03), normal, look(at * 0.7, colour));
        growth.face(a[0]!, a[1]!, b[1]!, b[0]!);
        growth.face(b[0]!, b[1]!, tip);
      }
    }
    const [root, before] = [stem(1), stem(0.94)];
    const heading = root.clone().sub(before).normalize().addScaledVector(way, nod * 0.45).normalize();
    const long = earMetres * random.between(0.85, 1.2) * (fine === 2 ? 1.5 : 1);
    const lift = new Vector3().crossVectors(side, heading).normalize();
    const fat = 0.0085 * (fine === 0 ? 1 : broad * 0.95);
    // Two crossed diamonds from close by, one from further off.
    for (const flank of fine === 0 ? [side, lift] : [side]) {
      const [a, b, c, d] = ([[0, 0], [0.4, 1], [1, 0.15], [0.4, -1]] as const).map(([t, wide]) => growth.point(root.clone().addScaledVector(heading, long * t).addScaledVector(flank, fat * wide), normal, look(0.9 + t * 0.1, dim(ear, 0.78 + 0.34 * t)))) as [number, number, number, number];
      growth.face(a, b, c, d);
    }
    if (fine === 0) {
      for (let awn = 0; awn < (awns > 0.1 ? 7 : 4); awn += 1) {
        const from = root.clone().addScaledVector(heading, long * (0.25 + awn * 0.1));
        const fan = heading.clone().addScaledVector(side, random.around(0.3)).addScaledVector(lift, random.around(0.3)).normalize();
        const [a, b] = [-1, 1].map((hand) => growth.point(from.clone().addScaledVector(side, hand * 0.0012), normal, look(0.95, ear))) as [number, number];
        growth.face(a, b, growth.point(from.addScaledVector(fan, awns + long * 0.45), normal, look(1, blend(ear, [0.75, 0.66, 0.4], 0.5))));
      }
    } else if (awns > 0.1) {
      const [a, b] = [-1, 1].map((hand) => growth.point(root.clone().addScaledVector(heading, long * 0.7).addScaledVector(side, hand * fat * 1.2), normal, look(0.95, ear))) as [number, number];
      growth.face(a, b, growth.point(root.clone().addScaledVector(heading, long + awns), normal, look(1, blend(ear, [0.75, 0.66, 0.4], 0.35))));
    }
  }
  return growth.mesh();
}

/** Flax in flower: thin stems under a haze of blue, half a metre across. */
export function flax(seed: number, fine: Fineness): FarmMesh {
  const random = new Random(9400 + seed);
  const growth = new Growth();
  const count = [16, 9, 5][fine]!;
  const broad = [1, 1.8, 3][fine]!;
  const UP = new Vector3(0, 1, 0);
  for (let stalk = 0; stalk < count; stalk += 1) {
    const [turn, out, high] = [stalk * 2.4 + random.around(0.5), 0.25 * Math.sqrt((stalk + 0.5) / count), random.between(0.48, 0.68)];
    const [foot, head] = [new Vector3(Math.cos(turn) * out, -0.02, Math.sin(turn) * out), new Vector3()];
    head.copy(foot).add(new Vector3(random.around(0.09), high, random.around(0.09)));
    const side = new Vector3(Math.cos(turn * 2.3), 0, Math.sin(turn * 2.3));
    const look = (t: number): Paint => ({ color: dim(blend([0.05, 0.1, 0.035], [0.2, 0.29, 0.11], t), 0.45 + 0.55 * t), sway: t ** 1.5 * 0.8, leaf: 1 });
    const [a, b] = [-1, 1].map((hand) => growth.point(foot.clone().addScaledVector(side, hand * 0.003 * broad), UP, look(0))) as [number, number];
    growth.face(a, b, growth.point(head, UP, look(1)));
    for (let leaf = 0; leaf < [7, 3, 1][fine]!; leaf += 1) {
      const t = random.between(0.25, 0.9);
      const [at, heading] = [foot.clone().lerp(head, t), random.between(0, 6.28)];
      const away = new Vector3(Math.cos(heading), 0.9, Math.sin(heading)).normalize();
      const across = new Vector3(-away.z, 0, away.x);
      const [c, d] = [-1, 1].map((hand) => growth.point(at.clone().addScaledVector(away, 0.03).addScaledVector(across, hand * 0.005 * broad), UP, look(t))) as [number, number];
      growth.face(growth.point(at, UP, look(t)), c, growth.point(at.clone().addScaledVector(away, 0.085), UP, look(t + 0.1)), d);
    }
    if (random.next() < 0.18) continue;
    const size = 0.019 * (fine === 0 ? 1 : broad * 0.8);
    const petals = fine === 0 ? 5 : 3;
    const tone = random.between(0.8, 1.2);
    const heart = growth.point(head, UP, { color: [0.5, 0.5, 0.45], sway: 0.8, leaf: 1 });
    for (let petal = 0; petal < petals; petal += 1) {
      const [from, to] = [petal / petals * Math.PI * 2 + turn, (petal + 0.92) / petals * Math.PI * 2 + turn];
      const [c, d] = [from, to].map((angle) => growth.point(head.clone().add(new Vector3(Math.cos(angle) * size, size * 0.35, Math.sin(angle) * size)), UP, { color: dim([0.16, 0.24, 0.62], tone), sway: 0.8, leaf: 1 })) as [number, number];
      growth.face(heart, c, d);
    }
  }
  return growth.mesh();
}
