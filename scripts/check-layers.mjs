#!/usr/bin/env node
/** Checks in a browser what run-time layers promise. Add --webgl for the WebGL2 backend, --native for a real GPU. */
import { withSurfaceLab } from './lib-surface-browser.mjs';

const PORT = 4360;
const EDGE = 256;
/** Largest mean channel difference, of 255, that still counts as the same picture. */
const SAME = 0.05;
const CHANGED = 2;

const failures = await withSurfaceLab(async (page, problems) => {
  const found = await page.evaluate(async (edge) => {
    const lab = window.ptlSurfaceLab;
    const pixels = async () => {
      const image = new Image();
      image.src = await lab.photograph(edge);
      await image.decode();
      const context = Object.assign(document.createElement('canvas'), { width: edge, height: edge }).getContext('2d');
      context.drawImage(image, 0, 0);
      return context.getImageData(0, 0, edge, edge).data;
    };
    const difference = (a, b) => a.reduce((sum, value, index) => sum + Math.abs(value - b[index]), 0) / a.length;
    await lab.show('cobble-setts', 512);
    await lab.layer({ layers: [] });
    const bare = await pixels();
    const idle = {};
    const present = {};
    for (const layer of lab.layers.ids) {
      await lab.layer({ layers: [{ layer, amount: 0 }] });
      idle[layer] = difference(await pixels(), bare);
      const programs = lab.programs();
      lab.layers.dressed.uniforms[layer].amount.value = 0.8;
      present[layer] = difference(await pixels(), bare);
      if (lab.programs() !== programs) idle[`${layer} recompiled`] = Infinity;
    }
    await lab.layer({ layers: [], plain: true });
    const plain = await pixels();
    await lab.layer({ layers: lab.layers.layerSet('mossy-ruin'), plain: true });
    present['mossy-ruin on a plain host material'] = difference(await pixels(), plain);
    return { idle, present };
  }, EDGE);
  const failed = [];
  for (const [name, change] of Object.entries(found.idle)) {
    if (!(change <= SAME)) failed.push(`${name}: changes the surface at amount 0 by ${change}`);
  }
  for (const [name, change] of Object.entries(found.present)) {
    console.log(`${name}: ${change.toFixed(1)}`);
    if (!(change >= CHANGED)) failed.push(`${name}: changes the surface by only ${change}`);
  }
  return [...failed, ...problems];
}, { webgl: process.argv.includes('--webgl'), port: PORT });

if (failures.length > 0) {
  console.error(failures.join('\n'));
  process.exitCode = 1;
} else console.log('Layer checks passed.');
