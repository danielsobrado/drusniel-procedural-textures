import { spawn } from 'node:child_process';
import { resolve } from 'node:path';
import { chromium } from 'playwright';

const HOST = '127.0.0.1';
const DEFAULT_PORT = 4327;
const START_TIMEOUT_MS = 60_000;
const PASS_TIMEOUT_MS = 600_000;
/** WebGL remarks on every pixel these tools read back. */
const READBACK_HINT = /GPU stall due to ReadPixels|powerPreference option/u;
/** Software WebGPU, so results do not depend on the machine's GPU. `--native` uses the real one. */
const SOFTWARE_ARGS = ['--enable-unsafe-webgpu', '--use-webgpu-adapter=swiftshader', '--ignore-gpu-blocklist'];
const NATIVE_ARGS = ['--enable-unsafe-webgpu', '--ignore-gpu-blocklist', '--enable-gpu', '--force_high_performance_gpu'];

async function waitForServer(url) {
  const deadline = Date.now() + START_TIMEOUT_MS;
  while (Date.now() < deadline) {
    if (await fetch(url).then((response) => response.ok, () => false)) return;
    await new Promise((done) => setTimeout(done, 200));
  }
  throw new Error('Timed out waiting for the surface lab.');
}

/** Opens the surface lab in a headless browser and hands its page to `work`. */
export async function withSurfaceLab(work, { webgl = false, port = DEFAULT_PORT, query = '' } = {}) {
  const root = resolve(import.meta.dirname, '..');
  const server = spawn(
    process.execPath,
    [resolve(root, 'node_modules/vite/bin/vite.js'), '--host', HOST, '--port', String(port), '--strictPort'],
    { cwd: root, stdio: 'ignore' }
  );
  let browser = null;
  try {
    const url = `http://${HOST}:${port}/surface-lab.html?capture${webgl ? '&webgl' : ''}${query}`;
    await waitForServer(url);
    browser = await chromium.launch({
      // The full Chromium: Playwright's headless shell may have no WebGPU.
      channel: 'chromium',
      executablePath: process.env.CHROME_BIN,
      args: process.argv.includes('--native') ? NATIVE_ARGS : SOFTWARE_ARGS
    });
    const page = await browser.newPage({ viewport: { width: 900, height: 900 } });
    page.setDefaultTimeout(PASS_TIMEOUT_MS);
    const problems = [];
    page.on('console', (message) => {
      const reported = message.type() === 'error' || message.type() === 'warning';
      if (reported && !READBACK_HINT.test(message.text())) problems.push(message.text());
    });
    page.on('pageerror', (error) => problems.push(error.message));
    await page.goto(url, { waitUntil: 'load' });
    await page.waitForFunction(() => window.ptlSurfaceLab !== undefined).catch((error) => {
      throw new Error(`Surface lab did not start: ${problems.join('\n') || error.message}`);
    });
    return await work(page, problems);
  } finally {
    await browser?.close();
    server.kill();
  }
}
