#!/usr/bin/env node
/** Bakes every surface preset on software WebGPU and checks what a material needs to be usable. */
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { parse } from 'yaml';
import { withSurfaceLab } from './lib-surface-browser.mjs';

const root = resolve(import.meta.dirname, '..');
const limits = parse(await readFile(resolve(root, 'config/surface-checks.yaml'), 'utf8'));

function deviation(values, channels) {
  let worst = 0;
  for (const channel of channels) {
    let sum = 0;
    let square = 0;
    const count = values.length / 4;
    for (let index = channel; index < values.length; index += 4) {
      sum += values[index];
      square += values[index] ** 2;
    }
    worst = Math.max(worst, Math.sqrt(Math.max(square / count - (sum / count) ** 2, 0)));
  }
  return worst;
}

/**
 * The mean step across the tile border over the largest mean step across any interior line.
 * Joints make some lines strong, so only a border stronger than all of them is a seam. It must
 * also stand out from the lines beside it: a feature that runs along the border does not.
 */
function seamRatio(values, size) {
  const step = (x0, y0, x1, y1) => Math.abs(values[(y0 * size + x0) * 4] - values[(y1 * size + x1) * 4]);
  let worst = 0;
  for (const vertical of [false, true]) {
    const lines = Array.from({ length: size }, (_, along) => {
      const next = (along + 1) % size;
      let sum = 0;
      for (let across = 0; across < size; across += 1) {
        sum += vertical ? step(across, along, across, next) : step(along, across, next, across);
      }
      return sum;
    });
    // An edge may fall on one line or straddle two, so bands of three are what compare fairly.
    const bands = lines.map((sum, along) => lines.at(along - 1) + sum + lines[(along + 1) % size]);
    const strongest = bands[size - 1] / Math.max(...bands.slice(1, size - 2));
    const abrupt = lines[size - 1] / Math.max(lines[size - 2], lines[0], Number.EPSILON);
    worst = Math.max(worst, Math.min(strongest, abrupt));
  }
  return worst;
}

const { presets } = parse(await readFile(resolve(root, 'config/surface-presets.yaml'), 'utf8'));
const minimumFor = (family) => ({ ...limits.minimumDeviation, ...limits.families?.[family] });

const failures = await withSurfaceLab(async (page, problems) => {
  const failed = [];
  const fail = (message) => { failed.push(message); console.error(`FAIL ${message}`); };
  for (const check of await page.evaluate(() => window.ptlSurfaceLab.check())) {
    if (check.error > check.tolerance) fail(`${check.name}: ${check.error} > ${check.tolerance}`);
    else console.log(`ok   ${check.name} (${check.error.toExponential(1)})`);
  }
  const bake = async (id, seed) => {
    await page.evaluate(([name, size, value]) => window.ptlSurfaceLab.show(name, size, value), [id, limits.size, seed]);
    const maps = {};
    for (const map of ['color', 'normal', 'arm']) {
      maps[map] = (await page.evaluate((name) => window.ptlSurfaceLab.read(name), map)).values;
    }
    return maps;
  };
  for (const id of await page.evaluate(() => window.ptlSurfaceLab.presets)) {
    const before = failed.length;
    const { color, normal, arm } = await bake(id);
    const flat = [color, normal, arm].flat();
    if (flat.some((value) => !Number.isFinite(value))) fail(`${id}: a map holds values that are not finite`);
    const albedo = color.filter((_, index) => index % 4 !== 3);
    const [low, high] = albedo.reduce(([a, b], value) => [Math.min(a, value), Math.max(b, value)], [1, 0]);
    if (low < limits.albedo.min || high > limits.albedo.max) fail(`${id}: albedo spans ${low.toFixed(3)} to ${high.toFixed(3)}`);
    const measured = {
      color: deviation(color, [0, 1, 2]),
      normal: deviation(normal, [0, 1]),
      occlusion: deviation(arm, [0]),
      roughness: deviation(arm, [1])
    };
    const minimum = minimumFor(presets[id].family);
    for (const [name, value] of Object.entries(measured)) {
      if (value < minimum[name]) fail(`${id}: ${name} is flat (${value.toFixed(4)})`);
    }
    const ratio = Math.max(seamRatio(color, limits.size), seamRatio(arm, limits.size));
    if (!(ratio <= limits.seamRatio)) fail(`${id}: seam is ${ratio.toFixed(2)} times its strongest interior line`);
    if (failed.length === before) {
      console.log(`ok   ${id} ${Object.entries(measured).map(([name, value]) => `${name} ${value.toFixed(3)}`).join(', ')}, seam ${ratio.toFixed(2)}`);
    }
  }
  const [first] = await page.evaluate(() => window.ptlSurfaceLab.presets);
  const [one, again, other] = [await bake(first), await bake(first), await bake(first, 4242)];
  if (one.color.some((value, index) => value !== again.color[index])) fail(`${first}: two bakes of one recipe differ`);
  if (one.color.every((value, index) => value === other.color[index])) fail(`${first}: the seed changes nothing`);
  for (const problem of new Set(problems)) fail(`browser: ${problem}`);
  return failed;
}, { webgl: process.argv.includes('--webgl') });

if (failures.length > 0) throw new Error(`${failures.length} surface checks failed.`);
console.log('Surface checks passed.');
