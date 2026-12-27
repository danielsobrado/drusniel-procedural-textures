import { existsSync } from 'node:fs';
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { freemem } from 'node:os';
import { join, relative, resolve } from 'node:path';
import { chromium } from 'playwright';
import { createServer } from 'vite';

const root = resolve(import.meta.dirname, '../..');
const shelf = resolve(root, 'artifacts/studio');
const HOST = '127.0.0.1';
const PORT = 4390;
const WAIT_MS = 240_000;
/** The browser and the page server are let go after this long without work, so that they do not sit on the graphics card. */
const IDLE_MS = 300_000;
/** A scene needs about this much memory; with less the browser would fail half way. */
const NEEDED_BYTES = 2.5e9;
const [WIDE, HIGH] = [1920, 1080];
const [WARM_FRAMES, FRAMES] = [30, 250];
const EXPECTED = /GPU stall due to ReadPixels|powerPreference option/u;
const FLAGS = [
  '--enable-unsafe-webgpu', '--ignore-gpu-blocklist', '--enable-gpu', '--use-angle=d3d11', '--force_high_performance_gpu', '--disable-gpu-vsync', '--disable-frame-rate-limit'
];

const encoded = async (path) => `data:image/png;base64,${(await readFile(path)).toString('base64')}`;

/** Draws the project's scenes and materials from the source as it stands, keeps the pictures by label, and compares them. */
export class Studio {
  #server = null;
  #browser = null;
  #line = Promise.resolve();
  #idle = null;

  /** Things on the graphics card go one at a time. */
  #alone(work) {
    const turn = this.#line.then(async () => {
      clearTimeout(this.#idle);
      try {
        return await work();
      } finally {
        this.#idle = setTimeout(() => void this.close(), IDLE_MS);
        this.#idle.unref();
      }
    });
    this.#line = turn.catch(() => undefined);
    return turn;
  }

  async #open() {
    // Live reloading would restart a page in the middle of its work; each picture loads the source afresh instead.
    this.#server ??= await createServer({ root, logLevel: 'silent', server: { host: HOST, port: PORT, hmr: false } }).then((server) => server.listen());
    if (this.#browser?.isConnected() !== true) {
      const executablePath = process.env.CHROME_BIN;
      this.#browser = await chromium.launch({ ...(executablePath === undefined ? { channel: 'chrome' } : { executablePath }), args: FLAGS });
    }
    return `http://${HOST}:${this.#server.httpServer.address().port}`;
  }

  /** Opens a page of the project, waits until `ready` is there, and hands the page to `work`. */
  async #page(path, ready, viewport, work) {
    if (freemem() < NEEDED_BYTES) throw new Error(`Only ${(freemem() / 1e9).toFixed(1)} GB of memory is free and a scene needs about ${NEEDED_BYTES / 1e9}. Close something and try again.`);
    const base = await this.#open();
    const page = await this.#browser.newPage({ viewport });
    page.setDefaultTimeout(WAIT_MS);
    const problems = [];
    let stop;
    const failed = new Promise((_, fail) => { stop = fail; });
    failed.catch(() => undefined);
    page.on('console', (message) => { if (message.type() === 'error' && !EXPECTED.test(message.text())) problems.push(message.text().slice(0, 600)); });
    page.on('pageerror', (error) => stop(new Error(`The page failed: ${error.stack ?? error.message}\n${problems.join('\n')}`.slice(0, 2500))));
    page.on('crash', () => stop(new Error('The page crashed, most likely for want of memory.')));
    try {
      return await Promise.race([failed, (async () => {
        await page.goto(`${base}/${path}`, { waitUntil: 'load' });
        await page.waitForFunction((name) => window[name] !== undefined, ready);
        return { ...await work(page), problems: [...new Set(problems)] };
      })()]);
    } finally {
      await page.close().catch(() => undefined);
    }
  }

  /** Works on pictures in a blank page, which has the canvas that Node lacks. */
  async #draw(work, given) {
    await this.#open();
    const page = await this.#browser.newPage();
    try {
      return await page.evaluate(work, given);
    } finally {
      await page.close();
    }
  }

  async #keep(label, name, image) {
    const path = join(shelf, label, `${name}.png`);
    await mkdir(join(shelf, label), { recursive: true });
    await writeFile(path, Buffer.from(image.split(',')[1], 'base64'));
    return relative(root, path).replaceAll('\\', '/');
  }

  scene({ scene, label, turn, distance, webgl }) {
    return this.#alone(async () => {
      const name = `${scene}${turn === 0 && distance === 1 ? '' : `-turn${turn}-at${distance}`}${webgl ? '-webgl' : ''}`;
      const { image, problems } = await this.#page(`surface-scenes.html?capture&scene=${scene}${webgl ? '&webgl' : ''}`, 'ptlSurfaceScenes', { width: 640, height: 360 }, async (page) => ({
        image: await page.evaluate(([degrees, share, wide, high]) => {
          if (degrees !== 0 || share !== 1) window.ptlSurfaceScenes.orbit(degrees, share);
          return window.ptlSurfaceScenes.photograph(wide, high, 2);
        }, [turn, distance, WIDE, HIGH])
      }));
      return { name, path: await this.#keep(label, name, image), problems };
    });
  }

  material({ material, label, size, webgl }) {
    return this.#alone(async () => {
      const name = `${material}${webgl ? '-webgl' : ''}`;
      const { image, problems } = await this.#page(`surface-lab.html?capture${webgl ? '&webgl' : ''}`, 'ptlSurfaceLab', { width: 900, height: 900 }, async (page) => ({
        image: await page.evaluate(async ([id, edge]) => {
          await window.ptlSurfaceLab.show(id, edge);
          return window.ptlSurfaceLab.photograph(1024);
        }, [material, size])
      }));
      return { name, path: await this.#keep(label, name, image), problems };
    });
  }

  /** Milliseconds a frame takes at 1920 by 1080, and what is drawn in it. */
  measure({ scene, webgl }) {
    return this.#alone(() => this.#page(`surface-scenes.html?steady&scene=${scene}${webgl ? '&webgl' : ''}`, 'ptlSurfaceScenes', { width: WIDE / 1.5, height: HIGH / 1.5 }, (page) => page.evaluate(async ([warm, count]) => {
      await window.ptlSurfaceScenes.settled();
      const gl = document.querySelector('canvas').getContext('webgl2');
      const pixel = new Uint8Array(4);
      const times = await new Promise((done) => {
        const spent = [];
        let last = performance.now();
        const frame = () => {
          // Reading a pixel back makes WebGL finish the frame, so that its whole cost is counted.
          if (gl !== null) {
            gl.bindFramebuffer(gl.READ_FRAMEBUFFER, null);
            gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
          }
          const now = performance.now();
          spent.push(now - last);
          last = now;
          if (spent.length < warm + count) requestAnimationFrame(frame);
          else done(spent.slice(warm).sort((a, b) => a - b));
        };
        requestAnimationFrame(frame);
      });
      return { median: times[times.length >> 1], slow: times[Math.floor(times.length * 0.95)], ...window.ptlSurfaceScenes.drawn() };
    }, [WARM_FRAMES, FRAMES])));
  }

  /** A saved picture made small enough to look at, whole or a part of it: [left, top, width, height] as shares. */
  look(label, name, crop, edge = 1280) {
    return this.#alone(async () => this.#draw(async ({ source, part, most }) => {
      const picture = new Image();
      picture.src = source;
      await picture.decode();
      const [x, y, w, h] = part ?? [0, 0, 1, 1];
      const [wide, high] = [picture.width * w, picture.height * h];
      const scale = Math.min(most / Math.max(wide, high), part === undefined ? 1 : 4);
      const canvas = document.createElement('canvas');
      [canvas.width, canvas.height] = [Math.round(wide * scale), Math.round(high * scale)];
      const pen = canvas.getContext('2d');
      pen.imageSmoothingQuality = 'high';
      pen.drawImage(picture, picture.width * x, picture.height * y, wide, high, 0, 0, canvas.width, canvas.height);
      return canvas.toDataURL('image/jpeg', 0.9);
    }, { source: await encoded(this.#find(label, name)), part: crop, most: edge }));
  }

  #find(label, name) {
    const path = join(shelf, label, `${name}.png`);
    if (!existsSync(path)) throw new Error(`There is no picture "${name}" under "${label}". Take it first, or ask for the list.`);
    return path;
  }

  /** Before beside after, and how far they differ. Without a crop it shows the two places that differ most. */
  compare({ name, before, after, crop }) {
    return this.#alone(async () => {
      const result = await this.#draw(async ({ sources, part }) => {
        const pictures = await Promise.all(sources.map(async (source) => {
          const picture = new Image();
          picture.src = source;
          await picture.decode();
          return picture;
        }));
        const [{ width, height }, other] = pictures;
        if (other.width !== width || other.height !== height) return { fault: `They differ in size: ${width}x${height} and ${other.width}x${other.height}.` };
        const [a, b] = pictures.map((picture) => {
          const pen = new OffscreenCanvas(width, height).getContext('2d');
          pen.drawImage(picture, 0, 0);
          return pen.getImageData(0, 0, width, height).data;
        });
        const EDGE = 48;
        const across = Math.ceil(width / EDGE);
        const cells = new Float64Array(across * Math.ceil(height / EDGE));
        let [seen, any, light, lit] = [0, 0, 0, 0];
        for (let y = 0; y < height; y += 1) {
          for (let x = 0; x < width; x += 1) {
            const at = (y * width + x) * 4;
            const [one, two] = [a, b].map((data) => (data[at] + data[at + 1] * 2 + data[at + 2]) / 4);
            const apart = Math.abs(one - two);
            if (a[at] !== b[at] || a[at + 1] !== b[at + 1] || a[at + 2] !== b[at + 2]) any += 1;
            if (apart > 12) seen += 1;
            light += one;
            lit += two;
            cells[Math.floor(y / EDGE) * across + Math.floor(x / EDGE)] += apart;
          }
        }
        const [w, h] = [Math.round(width / 4.8), Math.round(height / 4.8)];
        const places = [];
        if (part !== undefined) places.push([part[0] * width, part[1] * height, part[2] * width, part[3] * height]);
        else {
          places.push([0, 0, width, height]);
          for (const cell of [...cells.keys()].sort((p, q) => cells[q] - cells[p])) {
            if (cells[cell] === 0 || places.length === 3) break;
            const x = Math.min(Math.max(cell % across * EDGE + EDGE / 2 - w / 2, 0), width - w);
            const y = Math.min(Math.max(Math.floor(cell / across) * EDGE + EDGE / 2 - h / 2, 0), height - h);
            if (places.slice(1).every((place) => Math.abs(place[0] - x) > w * 0.8 || Math.abs(place[1] - y) > h * 0.8)) places.push([x, y, w, h]);
          }
        }
        const COLUMN = 760;
        const rows = places.map((place) => Math.round(COLUMN * place[3] / place[2]));
        const canvas = document.createElement('canvas');
        [canvas.width, canvas.height] = [COLUMN * 2 + 8, rows.reduce((sum, row) => sum + row + 8, -8)];
        const pen = canvas.getContext('2d');
        pen.imageSmoothingQuality = 'high';
        let top = 0;
        for (const [index, [x, y, wide, high]] of places.entries()) {
          for (const [side, picture] of pictures.entries()) pen.drawImage(picture, x, y, wide, high, side * (COLUMN + 8), top, COLUMN, rows[index]);
          top += rows[index] + 8;
        }
        const pixels = width * height;
        return { any, share: any / pixels, seen: seen / pixels, light: lit / Math.max(light, 1), image: canvas.toDataURL('image/jpeg', 0.9) };
      }, { sources: await Promise.all([before, after].map((label) => encoded(this.#find(label, name)))), part: crop });
      if (result.fault !== undefined) throw new Error(result.fault);
      return result;
    });
  }

  async shelves() {
    if (!existsSync(shelf)) return {};
    const labels = (await readdir(shelf, { withFileTypes: true })).filter((entry) => entry.isDirectory());
    return Object.fromEntries(await Promise.all(labels.map(async ({ name }) => [name, (await readdir(join(shelf, name))).filter((file) => file.endsWith('.png')).map((file) => file.slice(0, -4))])));
  }

  async close() {
    clearTimeout(this.#idle);
    const [browser, server] = [this.#browser, this.#server];
    [this.#browser, this.#server] = [null, null];
    await browser?.close().catch(() => undefined);
    await server?.close().catch(() => undefined);
  }
}
