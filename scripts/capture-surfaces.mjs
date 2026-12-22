#!/usr/bin/env node
/**
 * Bakes surface presets and saves a lit render of each.
 *
 * Usage: node scripts/capture-surfaces.mjs [--out dir] [--size 512] [--only id,id] [--native] [--webgl]
 */
import { mkdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { withSurfaceLab } from './lib-surface-browser.mjs';

const IMAGE_EDGE = 768;

function option(name, fallback) {
  const index = process.argv.indexOf(`--${name}`);
  return index < 0 ? fallback : process.argv[index + 1];
}

const out = resolve(option('out', 'tmp/surfaces'));
const size = Number(option('size', '512'));
const only = option('only', '')?.split(',').filter(Boolean);
await mkdir(out, { recursive: true });

await withSurfaceLab(async (page, problems) => {
  const ids = only.length > 0 ? only : await page.evaluate(() => window.ptlSurfaceLab.presets);
  for (const id of ids) {
    const result = await page.evaluate(([name, edge]) => window.ptlSurfaceLab.show(name, edge), [id, size]);
    const image = await page.evaluate((edge) => window.ptlSurfaceLab.photograph(edge), IMAGE_EDGE);
    await writeFile(join(out, `${id}.png`), Buffer.from(image.split(',')[1], 'base64'));
    console.log(`${id}: ${Math.round(result.milliseconds)} ms, ${result.kernels} kernels compiled`);
  }
  if (problems.length > 0) throw new Error(`The browser reported problems:\n${[...new Set(problems)].join('\n')}`);
}, { webgl: process.argv.includes('--webgl') });
