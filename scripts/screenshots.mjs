/**
 * The reference pictures of this version: screenshots/<minor version>/<scene>.jpg, each with a <scene>.md that says how to
 * take it again. Scenes are the rows of screenshots/scenes.json; `npm run screenshots -- scene...` takes only those.
 */
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { createServer } from 'vite';
const ROOT = fileURLToPath(new URL('../', import.meta.url)), at = (path) => `${ROOT}/${path}`;
const SIZE = { width: 1920, height: 1080 };
const scenes = JSON.parse(readFileSync(at('screenshots/scenes.json'), 'utf8'));
const wanted = process.argv.slice(2).length > 0 ? process.argv.slice(2) : Object.keys(scenes);
const unknown = wanted.filter((id) => !scenes[id]);
if (unknown.length > 0) throw new Error(`No such scenes: ${unknown.join(', ')}`);
// The version the README tells of; patch versions share a folder.
const version = /^## V(\d+\.\d+)/mu.exec(readFileSync(at('README.md'), 'utf8'))?.[1] ?? JSON.parse(readFileSync(at('package.json'), 'utf8')).version.split('.').slice(0, 2).join('.');
const git = (...words) => execFileSync('git', words, { cwd: ROOT, encoding: 'utf8' }).trim();
const commit = `${git('rev-parse', '--short=9', 'HEAD')}${git('status', '--porcelain', '--', 'src', 'config') ? ' with changes not yet committed' : ''}`;
const folder = at(`screenshots/${version}`);

const guide = (id, { shows, shot }, byHand) => `# ${id}

![${shows}](${id}.jpg)

${shows}.

Version ${version}, commit ${commit}, ${SIZE.width} × ${SIZE.height}, drawn by ${DRAWN_BY}.

Take it again:

\`\`\`sh
npm run screenshots -- ${id}
\`\`\`

By hand: ${byHand}

\`\`\`json
${JSON.stringify(shot, null, 2)}
\`\`\`
`;

const DRAWN_BY = 'WebGPU, twice oversampled';
const BY_HAND = 'run `npm run dev` and open `/surface-scenes.html?scene=` with the scene below.';
const server = await (await createServer({ root: ROOT, logLevel: 'silent', server: { host: '127.0.0.1', port: 0, hmr: false } })).listen();
const browser = await chromium.launch({ channel: 'chromium', args: ['--enable-unsafe-webgpu', '--ignore-gpu-blocklist', '--enable-gpu', '--force_high_performance_gpu'] });
const take = async ({ scene }) => {
  const page = await browser.newPage({ viewport: { width: 640, height: 360 } });
  page.setDefaultTimeout(180_000);
  try {
    await page.goto(`${server.resolvedUrls.local[0]}surface-scenes.html?capture&scene=${scene}`, { waitUntil: 'load' });
    await page.waitForFunction(() => window.ptlSurfaceScenes);
    const url = await page.evaluate(async ({ width, height }) => {
      await window.ptlSurfaceScenes.settled();
      const picture = new Image();
      picture.src = await window.ptlSurfaceScenes.photograph(width, height, 2);
      await picture.decode();
      const canvas = Object.assign(document.createElement('canvas'), { width, height });
      canvas.getContext('2d').drawImage(picture, 0, 0, width, height);
      return canvas.toDataURL('image/jpeg', 0.88);
    }, SIZE);
    return Buffer.from(url.slice(url.indexOf(',') + 1), 'base64');
  } finally { await page.close(); }
};
const close = async () => { await browser.close(); await server.close(); };

mkdirSync(folder, { recursive: true });
const failed = [];
try {
  for (const id of wanted) {
    try {
      writeFileSync(`${folder}/${id}.jpg`, await take(scenes[id].shot));
      writeFileSync(`${folder}/${id}.md`, guide(id, scenes[id], BY_HAND));
      console.log('took', id);
    } catch (error) { failed.push(id); console.error('FAILED', id, error.message.split('\n')[0]); }
  }
} finally { await close(); }
if (failed.length > 0) process.exitCode = 1;
