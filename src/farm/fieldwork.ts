import { Euler, IcosahedronGeometry, Matrix4, OctahedronGeometry, Vector3 } from 'three';
import { basket } from '../shapes/basket';
import { Random, smoothstep } from '../shapes/noise';
import { cabbage } from '../shapes/plants';
import { Sculpture, addBlock, type Point } from '../shapes/sculpture';
import { addCloth, addTube } from '../shapes/tubes';
import { POLE, type Fineness } from './crops';
import { Growth, blend, dim, type FarmMesh } from './Growth';

const UP = new Vector3(0, 1, 0);
const IRON: Point = [0.07, 0.065, 0.06];
const STRAW: Point = [0.42, 0.31, 0.12];

/** Crumbs of turned earth and a stone or two, half a metre across. Their colour is a light one, to be tinted to the soil they lie on. */
export function clods(seed: number, fine: Fineness): FarmMesh {
  const random = new Random(9900 + seed);
  const growth = new Growth();
  for (let index = 0; index < [18, 8, 3][fine]!; index += 1) {
    const radius = (0.008 + 0.036 * random.next() ** 2.5) * [1, 1.3, 1.7][fine]!;
    const [turn, out] = [random.between(0, 6.28), 0.25 * Math.sqrt(random.next())];
    const lump = fine === 0 && radius > 0.016 ? new IcosahedronGeometry(1, 0) : new OctahedronGeometry(1, 0);
    const matrix = new Matrix4().makeRotationFromEuler(new Euler(random.between(0, 6), random.between(0, 6), 0))
      .premultiply(new Matrix4().makeScale(radius * random.between(0.8, 1.3), radius * random.between(0.6, 0.9), radius * random.between(0.8, 1.3)))
      .setPosition(Math.cos(turn) * out, radius * 0.25, Math.sin(turn) * out);
    const tone = random.between(0.65, 1.15);
    const isFlint = random.next() < 0.12;
    // Flat faces, each a little other than the next: broken earth, not pebbles.
    const faces = lump.getAttribute('position').count;
    growth.add(lump, ({ y }) => ({ color: dim(isFlint ? [0.62, 0.66, 0.68] : [0.62, 0.55, 0.47], tone * random.between(0.88, 1.1) * (0.45 + 0.55 * smoothstep(-0.01, radius, y))) }), { matrix, isLeafy: false, index: Array.from({ length: faces }, (_, corner) => corner) });
  }
  return growth.mesh();
}

/** Young corn, thick and green like the garden scene's barley: a tuft 0.4 metres across whose blades bow over together. */
export function shoots(seed: number, fine: Fineness): FarmMesh {
  const random = new Random(10000 + seed);
  const growth = new Growth();
  const [count, steps, broad] = ([[44, 4, 1], [18, 2, 2], [7, 2, 4]] as const)[fine];
  const laid = random.between(0, 6.28);
  for (let blade = 0; blade < count; blade += 1) {
    const [turn, out] = [blade * 2.4 + random.around(0.6), 0.22 * Math.sqrt((blade + 0.5) / count)];
    const foot = new Vector3(Math.cos(turn) * out, -0.02, Math.sin(turn) * out);
    const heading = laid + random.around(1.3);
    const way = new Vector3(Math.cos(heading), 0, Math.sin(heading));
    const side = new Vector3(-way.z, 0, way.x);
    const [high, lean] = [random.between(0.52, 0.86), random.between(0.14, 0.5)];
    const [tone, dry] = [random.between(0.8, 1.2), random.next() < 0.12 ? 0.6 : 0];
    const normal = way.clone().multiplyScalar(0.3).add(UP).normalize();
    let before: number[] = [];
    for (let step = 0; step <= steps; step += 1) {
      const t = step / steps;
      const at = foot.clone().addScaledVector(UP, high * (t - 0.22 * lean * t ** 3)).addScaledVector(way, high * lean * t ** 2.2);
      const green = blend(blend([0.035, 0.07, 0.018], [0.13, 0.235, 0.05], t * 1.6), [0.34, 0.39, 0.12], (t - 0.55) * 1.5);
      const look = { color: dim(blend(green, [0.5, 0.39, 0.15], dry * t), tone * (0.4 + 0.6 * smoothstep(0, 0.55, t))), sway: t ** 1.7, leaf: 1 };
      if (step === steps) growth.face(before[0]!, before[1]!, growth.point(at, normal, look));
      else {
        const row = [-1, 1].map((hand) => growth.point(at.clone().addScaledVector(side, hand * 0.0042 * broad * (1 - t * 0.45)), normal, look));
        if (step > 0) growth.face(before[0]!, before[1]!, row[1]!, row[0]!);
        before = row;
      }
    }
  }
  return growth.mesh();
}

/** The garden scene's spade, left standing where the digging stopped. */
export function spade(seed: number, fine: Fineness): FarmMesh {
  const growth = new Growth();
  const [wood, iron] = [new Sculpture(), new Sculpture()];
  const stand = new Matrix4().makeRotationZ(-0.15 - 0.05 * (seed % 3)).multiply(new Matrix4().makeRotationX(-0.12 + 0.07 * (seed % 4)));
  const at = (y: number): Matrix4 => stand.clone().multiply(new Matrix4().makeTranslation(0, y, 0));
  const plain = { lumps: 0.003, lumpMetres: 0.05, chips: 0.002, chipMetres: 0.03, bevel: [0.011, 0.01, 0.01][fine]!, spacing: [0.06, 0.3, 1][fine]! };
  addBlock(wood, at(0.07), [0.19, 0.3, 0.028], plain, 150 + seed);
  addBlock(iron, at(-0.05), [0.2, 0.14, 0.032], plain, 151 + seed);
  const around = [9, 5, 3][fine]!;
  addTube(wood, (fine === 2 ? [0.16, 1.02] : [0.16, 0.5, 0.8, 1.02]).map((t) => new Vector3(0.004 * Math.sin(t * 9), t, 0).applyMatrix4(stand)), () => 0.0175, { around }, 152 + seed);
  addTube(wood, [-0.075, 0.075].map((t) => new Vector3(t, 1.03, 0).applyMatrix4(stand)), () => 0.017, { around }, 153 + seed);
  growth.add(wood.geometry(), ({ y }, [tone]) => ({ color: dim(POLE, (0.6 + tone * 0.6) * (0.55 + 0.45 * smoothstep(0, 0.4, y))) }), { isLeafy: false });
  growth.add(iron.geometry(), () => ({ color: IRON }), { isLeafy: false });
  return growth.mesh();
}

/** The garden scene's willow basket with two cabbages in it. */
export function harvestBasket(seed: number, fine: Fineness): FarmMesh {
  const growth = new Growth();
  const [straw, dark] = [new Sculpture(), new Sculpture()];
  basket({ straw, dark }, new Matrix4(), 0.21, 0.23, 154 + seed, ([{ around: 4, steps: 40 }, { around: 3, steps: 18, rod: 0.034 }, { around: 3, steps: 9, rod: 0.075 }] as const)[fine]);
  growth.add(straw.geometry(), ({ y }, [tone]) => ({ color: dim([0.27, 0.19, 0.1], (0.5 + tone) * (0.5 + 0.5 * smoothstep(0, 0.2, y))) }), { isLeafy: false });
  growth.add(dark.geometry(), () => ({ color: [0.03, 0.022, 0.015] }), { isLeafy: false });
  for (const [x, y, z, size] of [[-0.05, 0.12, 0.03, 0.27], [0.08, 0.14, -0.05, 0.25]] as const) {
    growth.add(cabbage(81 + seed * 5 + Math.round(x * 100), ([{ leaves: 0.5, rows: 4, columns: 4 }, { leaves: 0.35, rows: 2, columns: 2 }, { leaves: 0.2, rows: 2, columns: 2 }] as const)[fine]), (_, [tone, out]) => ({ color: blend([0.05, 0.085, 0.022], [0.3, 0.37, 0.12], out * 0.6 + tone * 0.4), leaf: 0.6 }),
      { matrix: new Matrix4().makeRotationY(x * 40).scale(new Vector3(size, size, size)).setPosition(x, y, z) });
  }
  return growth.mesh();
}

/** Six sheaves of cut corn leaned together to dry, 1.2 metres high. */
export function stook(seed: number, fine: Fineness): FarmMesh {
  const random = new Random(10100 + seed);
  const growth = new Growth();
  const sheaves = [6, 6, 4][fine]!;
  for (let sheaf = 0; sheaf < sheaves; sheaf += 1) {
    const hand = sheaf % 2 ? 1 : -1;
    const foot = new Vector3(hand * 0.27, -0.02, (Math.floor(sheaf / 2) - (sheaves / 2 - 1) / 2) * 0.34 + random.around(0.05));
    const head = new Vector3(hand * 0.05 + random.around(0.03), random.between(1, 1.12), foot.z * 0.75);
    const spine = (t: number): Vector3 => foot.clone().lerp(head, t);
    // Wide at the foot, bound at the waist, and open again in its ears.
    const wide = (t: number): number => 0.19 * (1 - smoothstep(0, 0.55, t) * 0.38) + 0.07 * smoothstep(0.6, 0.85, t) - 0.13 * smoothstep(0.85, 1, t);
    const around = [9, 6, 4][fine]!;
    let before: number[] = [];
    for (const t of [0, 0.3, 0.56, 0.62, 0.85, 1]) {
      const row = Array.from({ length: around + 1 }, (_, step) => {
        const angle = step / around * Math.PI * 2;
        const out = new Vector3(Math.cos(angle), 0.15, Math.sin(angle));
        const rough = 1 + 0.16 * Math.sin(step % around * 2.7 + sheaf * 3 + seed);
        const isBand = t === 0.56 || t === 0.62;
        return growth.point(spine(t).addScaledVector(out, wide(t) * rough), out.normalize(), { color: dim(STRAW, (isBand ? 0.5 : 0.6 + 0.35 * t) * (0.85 + 0.3 * ((step % around * 0.618) % 1))), leaf: 0.3 });
      });
      if (before.length > 0) for (let step = 0; step < around; step += 1) growth.face(before[step]!, row[step]!, row[step + 1]!, before[step + 1]!);
      before = row;
    }
    // Loose straws and the ears, fanning out of the top and the foot.
    for (let straw = 0; straw < [120, 34, 9][fine]!; straw += 1) {
      const isEar = straw % 4 !== 0;
      const angle = random.between(0, 6.28);
      const out = new Vector3(Math.cos(angle), 0, Math.sin(angle));
      const side = new Vector3(-out.z, 0, out.x).multiplyScalar([0.006, 0.014, 0.03][fine]!);
      const from = spine(isEar ? random.between(0.74, 1) : random.between(0, 0.4)).addScaledVector(out, wide(isEar ? 0.9 : 0.15) * random.between(0.5, 1));
      const tip = from.clone().addScaledVector(out, random.between(0.04, 0.16)).add(new Vector3(0, isEar ? random.between(0.1, 0.24) : random.between(-0.12, 0.05), 0));
      const normal = out.clone().add(UP).normalize();
      const look = (share: number) => ({ color: dim(isEar ? [0.52, 0.37, 0.14] : STRAW, 0.6 + 0.5 * share), leaf: 0.6, sway: share * 0.06 });
      const middle = from.clone().lerp(tip, 0.6);
      const [a, b, c, d] = [growth.point(from, normal, look(0)), growth.point(middle.clone().add(side), normal, look(0.6)), growth.point(tip, normal, look(1)), growth.point(middle.sub(side), normal, look(0.6))];
      growth.face(a, b, c, d);
    }
  }
  return growth.mesh();
}

/** Two crossed poles in an old smock and a straw hat. */
export function scarecrow(seed: number, fine: Fineness): FarmMesh {
  const random = new Random(10200 + seed);
  const growth = new Growth();
  const [wood, cloth, straw] = [new Sculpture(), new Sculpture(), new Sculpture()];
  const around = [9, 6, 4][fine]!;
  const tilt = new Matrix4().makeRotationZ(random.around(0.09)).multiply(new Matrix4().makeRotationX(random.around(0.08)));
  const at = (x: number, y: number, z: number): Vector3 => new Vector3(x, y, z).applyMatrix4(tilt);
  const droop = random.around(0.1);
  addTube(wood, [at(0, -0.1, 0), at(0.01, 0.9, 0), at(0, 1.9, 0)], () => 0.028, { around }, seed * 7 + 1);
  addTube(wood, [at(-0.72, 1.38 + droop, 0.01), at(0, 1.42, 0.03), at(0.72, 1.38 - droop, 0.01)], () => 0.021, { around }, seed * 7 + 2);
  const dye = ([[0.16, 0.12, 0.09], [0.1, 0.125, 0.15], [0.19, 0.075, 0.05], [0.13, 0.14, 0.08]] as const)[seed % 4]!;
  // A smock: a body that widens to a torn hem, and two sleeves.
  const detail = { around: [20, 11, 6][fine]!, lumps: fine === 2 ? 0 : 0.05, lumpMetres: 0.22 };
  addTube(cloth, [at(0, 1.5, 0), at(0, 1.32, 0), at(0.01, 1, 0.01), at(0.02, 0.66, 0)], (t) => 0.09 + 0.17 * Math.sqrt(t), detail, seed * 7 + 3);
  for (const hand of [-1, 1]) addTube(cloth, [at(hand * 0.08, 1.42, 0.02), at(hand * 0.36, 1.37 - hand * droop * 0.5, 0.02), at(hand * 0.62, 1.3 - hand * droop, 0.02)], (t) => 0.08 + 0.035 * t, detail, seed * 7 + 4 + hand);
  if (fine < 2) addCloth(cloth, tilt.clone().multiply(new Matrix4().makeTranslation(0, 0.72, 0.17)), 0.3, 0.3, 3, 0.03, seed * 7 + 9);
  addTube(straw, [at(0, 1.5, 0), at(0, 1.64, 0), at(0, 1.8, 0)], (t) => 0.075 + 0.05 * Math.sin(t * Math.PI), { around: around + 3 }, seed * 7 + 6);
  addTube(straw, [at(0, 1.775, 0), at(0, 1.79, 0), at(0, 1.805, 0), at(0, 1.93, 0)], (t) => t < 0.5 ? 0.25 : 0.12 - 0.05 * t, { around: around + 5 }, seed * 7 + 7);
  growth.add(wood.geometry(), (_, [tone]) => ({ color: dim(POLE, 0.6 + tone * 0.6) }), { isLeafy: false });
  growth.add(cloth.geometry(), ({ y }, [tone]) => ({ color: dim(dye, (0.7 + tone * 0.5) * (0.65 + 0.35 * smoothstep(0.5, 1.3, y))), sway: 0.12 * smoothstep(1.3, 0.5, y) }), { isLeafy: false });
  growth.add(straw.geometry(), ({ y }, [tone]) => ({ color: dim(STRAW, (0.55 + tone * 0.6) * (y > 1.72 ? 0.8 : 1)) }), { isLeafy: false });
  return growth.mesh();
}
