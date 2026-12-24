import { DataTexture, MeshStandardNodeMaterial } from 'three/webgpu';
import { float, vec3 } from 'three/tsl';
import { describe, expect, it } from 'vitest';
import {
  LAYER_IDS, LAYER_SET_IDS, dressSurface, layerSet, type LayerTextures, type LayerUse
} from '../src/layers';
import type { Vec3 } from '../src/surface/nodes/types';

const map = new DataTexture(new Uint8Array(4), 1, 1);
const textures: LayerTextures = { noise: map, moss: map, litter: map, dispose: () => undefined };
const base = { color: vec3(0.5, 0.4, 0.3) as Vec3 };
const dress = (layers: readonly LayerUse[]) => dressSurface(base, { layers, textures });

describe('surface layers', () => {
  it('builds every layer and every named set over a surface that only has a colour', () => {
    for (const layer of LAYER_IDS) expect(Object.keys(dress([{ layer } as LayerUse]).coverage)).toEqual([layer]);
    for (const id of LAYER_SET_IDS) {
      const layers = layerSet(id);
      expect(Object.keys(dress(layers).coverage)).toEqual(layers.map(({ layer }) => layer));
    }
  });

  it('exposes values as uniforms and leaves nodes to the host', () => {
    const { uniforms } = dress([{ layer: 'moss', amount: float(0.5), body: '#ffffff' }]);
    expect(uniforms.moss).not.toHaveProperty('amount');
    expect(uniforms.moss!.body!.value).toMatchObject({ r: 1, g: 1, b: 1 });
  });

  it('adds nothing for layers that are not listed', () => {
    expect(dress([])).toMatchObject({ coverage: {}, uniforms: {} });
  });

  it('dresses a material', () => {
    const material = new MeshStandardNodeMaterial();
    const dressed = dress(layerSet('winter'));
    expect(dressed.applyTo(material)).toBe(material);
    expect(material.colorNode).toBe(dressed.color);
    expect(material.normalNode).toBe(dressed.normal);
  });

  it('refuses mistakes by name', () => {
    expect(() => dress([{ layer: 'slime' } as never])).toThrow('Unknown surface layer: slime');
    expect(() => dress([{ layer: 'moss', hue: 1 } as never])).toThrow('no setting hue');
    expect(() => dress([{ layer: 'moss', amount: Number.NaN }])).toThrow('amount does not accept');
    expect(() => dress([{ layer: 'moss', body: 'green' }])).toThrow('body does not accept');
    expect(() => dress([{ layer: 'moss' }, { layer: 'moss' }])).toThrow('laid twice');
    expect(() => layerSet('nowhere')).toThrow('Unknown layer set');
  });

  it('hands out sets that can be changed', () => {
    layerSet('winter')[0]!.amount = 0;
    expect(layerSet('winter')[0]!.amount).not.toBe(0);
  });
});
