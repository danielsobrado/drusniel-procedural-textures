#!/usr/bin/env node
/**
 * Lays run-time layers over baked surfaces on walls, a slope and floors, and saves contact sheets:
 * one sheet a layer, a column a material, a row an amount.
 *
 * Usage: node scripts/capture-layers.mjs [--layers id,id | --sets id,id] [--on preset,preset]
 *   [--amounts 0.5,1] [--camera whole|close|top|far] [--edge 480] [--out dir] [--native] [--webgl]
 */
import { mkdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { withSurfaceLab } from './lib-surface-browser.mjs';

const PORT = 4360;
const MATERIALS = ['brick-stretcher', 'ashlar-limestone', 'cobble-setts', 'rock-granite', 'wood-planks', 'roof-clay'];
const METAL_LAYERS = new Set(['rust']);

function option(name, fallback) {
  const index = process.argv.indexOf(`--${name}`);
  return index < 0 ? fallback : process.argv[index + 1];
}
const list = (name, fallback) => option(name, fallback).split(',').filter(Boolean);

const out = resolve(option('out', 'tmp/layers'));
const edge = Number(option('edge', '480'));
const size = Number(option('size', '1024'));
const camera = option('camera', 'whole');
const materials = list('on', MATERIALS.join(','));
const amounts = list('amounts', '0.5,1').map(Number);
await mkdir(out, { recursive: true });

/** Runs in the page: pastes photographs into one sheet. */
async function paste({ rows, edge: cell }) {
  const canvas = document.createElement('canvas');
  canvas.width = cell * rows[0].length;
  canvas.height = cell * rows.length;
  const context = canvas.getContext('2d');
  for (const [y, row] of rows.entries()) {
    for (const [x, source] of row.entries()) {
      const image = new Image();
      image.src = source;
      await image.decode();
      context.drawImage(image, x * cell, y * cell);
    }
  }
  return canvas.toDataURL('image/jpeg', 0.92);
}

await withSurfaceLab(async (page, problems) => {
  const all = await page.evaluate(() => ({ layers: window.ptlSurfaceLab.layers.ids, sets: window.ptlSurfaceLab.layers.sets }));
  const sets = option('sets', '') === 'all' ? all.sets : list('sets', '');
  const layers = sets.length > 0 ? [] : list('layers', all.layers.join(','));
  const subjects = [
    ...layers.map((id) => ({ id, rows: amounts.map((amount) => ({ layers: id === 'none' ? [] : [{ layer: id, amount }], metal: METAL_LAYERS.has(id) })) })),
    ...sets.map((id) => ({ id, rows: [{ set: id }] }))
  ];
  const shots = new Map(subjects.map(({ id, rows }) => [id, rows.map(() => [])]));
  for (const material of materials) {
    await page.evaluate(([id, edgeTexels]) => window.ptlSurfaceLab.show(id, edgeTexels), [material, size]);
    for (const { id, rows } of subjects) {
      for (const [row, { set, layers: laid, metal }] of rows.entries()) {
        await page.evaluate(([setId, uses, isMetal, view]) => {
          const lab = window.ptlSurfaceLab;
          return lab.layer({ layers: setId ? lab.layers.layerSet(setId) : uses, metal: isMetal, camera: view });
        }, [set, laid, metal, camera]);
        shots.get(id)[row].push(await page.evaluate((pixels) => window.ptlSurfaceLab.photograph(pixels), edge));
      }
    }
    console.log(`${material} done`);
  }
  for (const [id, rows] of shots) {
    const sheet = await page.evaluate(paste, { rows, edge });
    await writeFile(join(out, `${id}${camera === 'whole' ? '' : `-${camera}`}.jpg`), Buffer.from(sheet.split(',')[1], 'base64'));
  }
  if (problems.length > 0) throw new Error(`The browser reported problems:\n${[...new Set(problems)].map((text) => text.slice(0, 3000)).join('\n')}`);
}, { webgl: process.argv.includes('--webgl'), port: PORT });
