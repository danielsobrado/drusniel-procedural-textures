#!/usr/bin/env node
/**
 * Photographs the dressed surface scenes, a fresh page for each.
 *
 * Usage: node scripts/capture-scenes.mjs [--out dir] [--only id,id] [--webgl] [--oversample 2]
 *
 * WebGPU needs a full Chrome: set CHROME_BIN and pass --native. Without it the scenes use WebGL2.
 */
import { spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { chromium } from 'playwright';

const HOST = '127.0.0.1';
const PORT = 4350;
const TIMEOUT_MS = 180_000;
const SCENES = ['cobble', 'dungeon', 'hall', 'deck', 'soil', 'snow', 'boulder', 'pinewood', 'swamp', 'steppe', 'mist', 'cinder', 'sea', 'aurora'];
const EXPECTED = /GPU stall due to ReadPixels|powerPreference option/u;

function option(name, fallback) {
  const index = process.argv.indexOf(`--${name}`);
  return index < 0 ? fallback : process.argv[index + 1];
}

const root = resolve(import.meta.dirname, '..');
const out = resolve(option('out', 'tmp/scenes'));
const only = option('only', '').split(',').filter(Boolean);
const oversample = Number(option('oversample', '2'));
const isNative = process.argv.includes('--native');
const isWebgl = process.argv.includes('--webgl') || !isNative;
await mkdir(out, { recursive: true });

const server = spawn(
  process.execPath,
  [resolve(root, 'node_modules/vite/bin/vite.js'), '--host', HOST, '--port', String(PORT), '--strictPort'],
  { cwd: root, stdio: 'ignore' }
);
let browser = null;
try {
  const base = `http://${HOST}:${PORT}/surface-scenes.html`;
  const deadline = Date.now() + 60_000;
  while (!await fetch(base).then((response) => response.ok, () => false)) {
    if (Date.now() > deadline || server.exitCode !== null) throw new Error(`No server on port ${PORT}.`);
    await new Promise((done) => setTimeout(done, 150));
  }
  browser = await chromium.launch({
    executablePath: process.env.CHROME_BIN,
    args: ['--enable-unsafe-webgpu', '--ignore-gpu-blocklist', '--enable-gpu', '--use-angle=d3d11', '--force_high_performance_gpu']
  });
  for (const id of only.length > 0 ? only : SCENES) {
    const started = Date.now();
    const page = await browser.newPage({ viewport: { width: 640, height: 360 } });
    page.setDefaultTimeout(TIMEOUT_MS);
    const problems = [];
    page.on('console', (message) => {
      if (['error', 'warning'].includes(message.type()) && !EXPECTED.test(message.text())) problems.push(message.text());
    });
    page.on('pageerror', (error) => problems.push(error.stack ?? error.message));
    await page.goto(`${base}?capture&scene=${id}${isWebgl ? '&webgl' : ''}`, { waitUntil: 'load' });
    let failed = false;
    page.on('pageerror', () => { failed = true; });
    while (!failed && !await page.evaluate(() => window.ptlSurfaceScenes !== undefined)) {
      if (Date.now() - started > TIMEOUT_MS) failed = true;
      await new Promise((done) => setTimeout(done, 100));
    }
    if (failed) throw new Error(`Scene ${id} did not start:\n${problems.join('\n')}`);
    const built = Date.now();
    const image = await page.evaluate((scale) => window.ptlSurfaceScenes.photograph(1920, 1080, scale), oversample);
    await writeFile(join(out, `${id}.png`), Buffer.from(image.split(',')[1], 'base64'));
    console.log(`${id}: built in ${built - started} ms, drawn in ${Date.now() - built} ms`);
    for (const problem of [...new Set(problems)].slice(0, 4)) console.warn(`  ${problem.slice(0, 500)}`);
    await page.close();
  }
} finally {
  await browser?.close();
  server.kill();
}
