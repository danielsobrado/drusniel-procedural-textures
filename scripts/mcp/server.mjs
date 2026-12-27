#!/usr/bin/env node
/**
 * A Model Context Protocol server for working on the scenes and materials by eye: photograph, change the code, photograph again, compare.
 *
 * It speaks over standard input and output; `.mcp.json` tells Claude Code how to start it. Pictures go to `artifacts/studio/<label>/`.
 */
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { parse } from 'yaml';
import { serve } from './protocol.mjs';
import { Studio } from './studio.mjs';

const root = resolve(import.meta.dirname, '../..');
const { version } = JSON.parse(await readFile(resolve(root, 'package.json'), 'utf8'));
const { presets } = parse(await readFile(resolve(root, 'config/surface-presets.yaml'), 'utf8'));
const index = await readFile(resolve(root, 'src/scenes/index.ts'), 'utf8');
const scenes = /SCENES = \{([^}]*)\}/u.exec(index)?.[1].split(',').map((name) => name.trim()).filter(Boolean);
if (scenes === undefined || scenes.length === 0) throw new Error('src/scenes/index.ts lists no scenes.');
const materials = Array.isArray(presets) ? presets.map(({ id }) => id) : Object.keys(presets);

const label = (description, fallback) => ({ type: 'string', pattern: '^[a-z0-9][a-z0-9-]{0,40}$', description: `${description} "${fallback}" when left out.` });
const crop = { type: 'array', items: { type: 'number', minimum: 0, maximum: 1 }, minItems: 4, maxItems: 4, description: 'Part to look at closely: left, top, width and height as shares of the picture, such as [0.4, 0.5, 0.2, 0.2].' };
const webgl = { type: 'boolean', description: 'Draw with WebGL2 instead of WebGPU.' };
const scene = { type: 'string', enum: scenes, description: 'Which scene.' };

const text = (words) => ({ type: 'text', text: words });
const image = (url) => ({ type: 'image', mimeType: url.slice(5, url.indexOf(';')), data: url.slice(url.indexOf(',') + 1) });
const remarks = (problems) => problems.length === 0 ? '' : `\nThe browser reported:\n${problems.slice(0, 5).join('\n')}`;

function checkCrop(part) {
  if (part === undefined) return;
  const [x, y, w, h] = part;
  if (x < 0 || y < 0 || w <= 0 || h <= 0 || x + w > 1.0001 || y + h > 1.0001) throw new Error('"crop" must lie within the picture: left + width and top + height at most 1.');
}

const studio = new Studio();
const tools = [
  {
    name: 'list', description: 'Lists the scenes, the materials, and the pictures saved so far under each label.',
    inputSchema: { type: 'object', properties: {} }, annotations: { readOnlyHint: true },
    run: async () => {
      const shelves = Object.entries(await studio.shelves()).map(([name, pictures]) => `  ${name}: ${pictures.join(', ')}`);
      return [text(`Scenes: ${scenes.join(', ')}\n\nMaterials: ${materials.join(', ')}\n\nSaved pictures:\n${shelves.join('\n') || '  none'}`)];
    }
  },
  {
    name: 'capture_scene',
    description: 'Photographs a scene from the source as it stands, at 1920x1080, saves it under a label and shows it. Takes about half a minute. Take one under "before" ahead of a change and one under "after" when it is made, then compare.',
    inputSchema: {
      type: 'object', required: ['scene'],
      properties: {
        scene, label: label('Where to save it.', 'after'),
        turn: { type: 'number', minimum: -180, maximum: 180, description: 'Degrees to walk round from the opening view.' },
        distance: { type: 'number', minimum: 0.3, maximum: 2, description: 'Distance from what is looked at, as a share of the opening one.' },
        crop, webgl
      }
    },
    run: async ({ crop: part, label: to = 'after', turn = 0, distance = 1, webgl: isWebgl = false, ...rest }) => {
      checkCrop(part);
      const { name, path, problems } = await studio.scene({ ...rest, label: to, turn, distance, webgl: isWebgl });
      return [text(`Saved "${name}" under "${to}": ${path}${remarks(problems)}`), image(await studio.look(to, name, part))];
    }
  },
  {
    name: 'capture_material',
    description: 'Bakes a material from the source as it stands, saves a lit picture of it under a label and shows it.',
    inputSchema: {
      type: 'object', required: ['material'],
      properties: {
        material: { type: 'string', enum: materials, description: 'Which material.' }, label: label('Where to save it.', 'after'),
        size: { type: 'number', enum: [256, 512, 1024, 2048], description: 'Pixels along one side of the baked maps. 1024 when left out.' }, crop, webgl
      }
    },
    run: async ({ crop: part, label: to = 'after', size = 1024, webgl: isWebgl = false, material }) => {
      checkCrop(part);
      const { name, path, problems } = await studio.material({ material, size, label: to, webgl: isWebgl });
      return [text(`Saved "${name}" under "${to}": ${path}${remarks(problems)}`), image(await studio.look(to, name, part))];
    }
  },
  {
    name: 'compare',
    description: 'Shows a saved picture before a change (left) beside the one after it (right), says how far they differ, and picks out the two places that differ most.',
    inputSchema: {
      type: 'object', required: ['name'],
      properties: { name: { type: 'string', pattern: '^[a-z0-9][a-z0-9.-]*$', description: 'Name of the picture as saved, such as "cinder".' }, before: label('Label of the old one.', 'before'), after: label('Label of the new one.', 'after'), crop }
    },
    annotations: { readOnlyHint: true },
    run: async ({ name, before = 'before', after = 'after', crop: part }) => {
      checkCrop(part);
      const { any, share, seen, light, image: sheet } = await studio.compare({ name, before, after, crop: part });
      const words = any === 0 ? 'No pixel differs.' : `${(share * 100).toFixed(2)}% of pixels differ, ${(seen * 100).toFixed(2)}% of them all by enough to see. The new one is ${(light * 100).toFixed(1)}% as bright.`;
      return [text(`${name}: "${before}" on the left, "${after}" on the right. ${words}`), image(sheet)];
    }
  },
  {
    name: 'measure_scene',
    description: 'Times a scene live at 1920x1080 and counts its triangles. Other work on the PC makes frames slower, so measure before and after a change close together, more than once. Aim for a median under 14 ms on WebGPU and 16.7 ms on WebGL2.',
    inputSchema: { type: 'object', required: ['scene'], properties: { scene, webgl } }, annotations: { readOnlyHint: true },
    run: async ({ scene: id, webgl: isWebgl = false }) => {
      const { median, slow, triangles, calls, problems } = await studio.measure({ scene: id, webgl: isWebgl });
      return [text(`${id} on ${isWebgl ? 'WebGL2' : 'WebGPU'}: ${median.toFixed(1)} ms a frame, 1 in 20 takes ${slow.toFixed(1)} ms or more. ${(triangles / 1e6).toFixed(2)} million triangles in ${calls} draws.${remarks(problems)}`)];
    }
  }
];

for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => void studio.close().finally(() => process.exit(0)));
await serve({
  name: 'texture-studio', version, tools,
  instructions: 'For improving the scenes and materials of this project by eye. Capture under "before", change the code, capture under "after", compare, and measure scenes whose drawing changed. The code is read afresh for every picture, so nothing has to be restarted.'
});
await studio.close();
process.exit(0);
