# Surfaces

Surfaces are repeating PBR materials baked through many small passes, rather than one
shader evaluated per pixel. A pass can read its neighbours, so bevels, erosion, curvature,
occlusion and runoff come from the finished relief instead of being painted on.

Import them from the runtime's `surface` entry point:

```ts
import { SurfaceBaker, surfacePreset } from '@drusniel/ptl-runtime/surface';

const baker = new SurfaceBaker(renderer);
const recipe = surfacePreset('brick-english');
recipe.seed = 4242;
const wall = await baker.bake(recipe, { size: 1024, anisotropy: 8 });

material.map = wall.color;
material.normalMap = wall.normal;
material.aoMap = material.roughnessMap = material.metalnessMap = wall.arm;
wall.color.repeat.setScalar(wallMetres / wall.tileMetres);
```

`renderer` is a `WebGPURenderer`; its WebGL2 backend works too. Dispose the surface when
nothing wears it, and the baker when no more bakes are due.

## What a bake returns

| Map | Channels |
| --- | --- |
| `color` | Albedo (sRGB), relief |
| `normal` | Tangent-space normal |
| `arm` | Occlusion, roughness, metalness, relief |
| `masks` | Moss affinity, water affinity, sparkle or glow or translucency, drip edge or leaf cutout |

Maps are 8 bits a channel with mipmaps: about 22 MB for all four at 1024, 5.6 MB at 512.
`heightRange` is the relief in metres. `glowColour` is what the glow mask emits.

Snow, moss and wetness are not baked in unless a recipe asks for them. The masks say where they would settle; the host
decides whether they do, with its own shaders or the layers below.

## Layers

`@drusniel/ptl-runtime/layers` lays coverings over a surface in the material's own shader.

```ts
import { bakeLayerTextures, bakedInputs, dressSurface } from '@drusniel/ptl-runtime/layers';

const textures = await bakeLayerTextures(renderer); // once for each renderer
const material = new MeshStandardNodeMaterial();
const dressed = dressSurface(bakedInputs(surface, uv().div(surface.tileMetres)), {
  textures,
  layers: [{ layer: 'dirt', amount: 0.4 }, { layer: 'moss', amount: 0.6, body: '#59702c' }]
});
dressed.applyTo(material);
dressed.uniforms.moss!.amount!.value = 0.8; // never recompiles
```

| Layer | Settles |
| --- | --- |
| `moss`, `lichen` | Joints and upward faces; open stone and wood |
| `dirt`, `soot` | Hollows and ledges; hollows and broad clouds |
| `streaks`, `damp` | Down walls from edges; up walls from the ground |
| `wear`, `bleach` | Raised edges; faces open to the sky |
| `snow`, `sand` | Upward faces, burying relief from the joints up. Grey `sand` is ash |
| `frost`, `wet` | Raised faces; everywhere, with puddles in level hollows |
| `litter` | Whole leaves on level ground |
| `rust` | Metal, spreading from joints and running down |

- Layers lie in the order given, each at most once. One that is not listed adds nothing to the
  shader; one at amount 0 changes nothing but still costs its reads.
- Every setting takes a value, which becomes a uniform, or a node: a painted mask, a
  per-instance attribute, a season. Defaults and named sets are in `config/surface-layers.yaml`.
- `position` (metres), `normal` and `up` are in the object's own frame, so a world that moves
  its origin does not make coverings swim. They default to the mesh's local position and normal
  and +Y. Pass `position` for scaled or instanced meshes, and `height` where the object's own Y
  is not its height above the ground.
- Any surface works: `dressSurface({ color }, …)` is enough. Relief, occlusion, roughness and a
  `normal` or `slope` let coverings settle into it.
- The result also holds plain nodes (`color`, `roughness`, `normal`, …) and each layer's
  `coverage`. `layerSet(id)` returns a named set to use or change.

Add a layer as a builder in `src/layers/catalogue` with its defaults in the YAML. Read noise
through `Site`, which shares every texture read between layers.

## Families

| Family | Layout |
| --- | --- |
| `masonry` | Stretcher, English, Flemish, header, stack and random bonds; uncoursed rubble |
| `roof` | Overlapping flat tile, pantile and barrel, with slipped and missing tiles |
| `thatch` | Bundled reed in courses |
| `wood` | Boards, end grain or unjointed timber cut from a growth-ring model |
| `rock` | Beds, joints, crystals and veins |
| `ground` | Soil, sand ripples, dried mud or ridged salt under stones, leaves or needles laid size by size |
| `snow`, `ice` | Drifts, sastrugi, crust, melt; buried cracks and bubbles |
| `moss` | Hummocks that melt together, covered in leafy shoots |
| `leaf` | A sheet of separate leaves with veins and a cutout |
| `bark` | Furrowed plates, flaking scales or smooth peeling bark, charred and alight if asked |
| `blades` | Combed, overlapping blades: turf, hide or kelp |
| `cloth`, `rope` | Woven threads with stripes, seams and folds; laid strands |
| `lava` | Broken crust over a glow, or ropy flows |
| `facet` | Rock broken into flat slabs or shell-shaped scoops |
| `bone`, `chitin` | Porous or carved bone; overlapping ridged plates |

Add a material as a preset in `config/surface-presets.yaml`; every parameter and its default
is in `config/surface-families.yaml`. Run `npm run generate:surface-config` after editing
either. A preset needs code only when it needs a new layout.

Some families take extra passes, each skipped at 0, its default:

| Parameter | Adds |
| --- | --- |
| `masonry` `inlay`, `fissures` | Carved figures and braids, plain or metal; cracks that can glow |
| `wood` `lap` | Clinker lap with rivets |
| `rock` `ore`, `barnacles` | Metal nuggets with patina; shells on wet stone |
| `rock` and `facet` `growth` | Leafy moss rooted in hollows and on ledges |
| `ground` `roots`, `flooded`, `shells` | Roots over the soil; standing water with scum; seashells |
| `weather` `coat` | A baked covering on any family: tar, slime, ash, lichen or rime |

`coat` and `growth` are part of the material. Coverings that come and go still belong to the
host or the layers.

## Preset groups

Every preset names a `group` from the list at the top of `config/surface-presets.yaml`.
`SURFACE_PRESET_GROUPS` returns them in order as `{ id, label, presets }`, and
`surfacePreset(id).group` is a preset's own. The lab lists presets under these headings.

Seven groups each cover one kind of land:

| Group | Presets |
| --- | --- |
| Pinewood | `pinewood-bark`, `pinewood-floor`, `pinewood-outcrop`, `pinewood-ore`, `pinewood-barrow` |
| Swamp | `swamp-bark`, `swamp-peat`, `swamp-duckweed`, `swamp-planks`, `swamp-masonry`, `swamp-scrap` |
| Steppe | `steppe-turf`, `steppe-earth`, `steppe-boards`, `steppe-monolith`, `steppe-tar`, `steppe-hide`, `steppe-cloth` |
| Mist isles | `mist-slab`, `mist-moss`, `mist-carved`, `mist-bone`, `mist-chitin`, `mist-turf` |
| Cinder land | `cinder-crust`, `cinder-flow`, `cinder-ash`, `cinder-bark`, `cinder-fortress`, `cinder-obsidian` |
| Open sea | `sea-rock`, `sea-hull`, `sea-sail`, `sea-shingle`, `sea-rope`, `sea-kelp` |
| Frozen north | `aurora-ice`, `aurora-bark`, `aurora-crust`, `aurora-turf`, `aurora-stone`, `aurora-shingle` |

A surface can be drained of hue for a host that tints it: `weather: { fade: 1, exposure: 1.4 }`.

## Working on them

- `npm run dev`, then open `/surface-lab.html` to browse presets, seeds and light angles.
- `npm run surfaces:capture -- --only roof-slate` saves lit renders.
- `/surface-scenes.html?scene=cobble` shows the `norse-*` presets and the surface layers on full scenes:
  `cobble` (village lane), `dungeon` (crypt), `hall`, `deck` (jetty), `soil` (garden), `snow` (cabin),
  `boulder` (meadow), and one for each biome: `pinewood`, `swamp`, `steppe`, `mist`, `cinder`, `sea`
  and `aurora`. `node scripts/capture-scenes.mjs` saves them. Each is composed for its
  opening view; some edges show if you orbit far from it. `&whole` draws every shape at its finest, and `&steady` keeps the
  detail from following the speed of the machine.
- `npm run layers:capture -- --layers moss --amounts 0.5,1` saves layers over six materials on
  walls, a slope and floors. `--sets all` does the named sets.
- `npm run test:layers` checks in a browser that layers at 0 change nothing, that amounts never
  recompile, and that a host's own nodes can be dressed.
- `npm run test:surfaces` bakes every preset on software WebGPU and checks operators, seams,
  albedo range, flat channels and determinism. Add `-- --webgl` for the WebGL2 backend.

## Iterating with an MCP client

`.mcp.json` offers `texture-studio`, a Model Context Protocol server for improving scenes and materials by eye. Claude Code finds
it when started in this folder and asks once whether to use it. Other clients run `node scripts/mcp/server.mjs`.

| Tool | What it does |
| --- | --- |
| `list` | Scenes, materials, and the pictures saved so far |
| `capture_scene` | Photographs a scene from the opening view, or turned and nearer, and saves it under a label |
| `capture_material` | Bakes a material and saves a lit picture of it |
| `compare` | Before beside after, how many pixels differ, and the two places that differ most |
| `measure_scene` | Milliseconds a frame and triangles drawn |

Capture under `before`, change the code, capture under `after`, compare. The source is read afresh for each picture, so nothing is
restarted. It needs Chrome (or `CHROME_BIN`) and about 2.5 GB of free memory. Pictures go to `artifacts/studio/`, which Git ignores,
and the browser closes after five minutes without work.

## How they are made

A kernel is one pass. Everything that differs between recipes is a uniform, so each shader
compiles once and all recipes of a family share it. Do not branch on recipe values in
`build`, and do not fold several kernels into one: large shaders are what made a single
cobble take 45 s to compile.

Every noise and lattice takes its period, and lacunarity is exactly two, so tiles close
without cross-fading. Hashes are integer arithmetic, so all GPUs agree.

## Limits

- The visual graph editor does not run on this engine. Its neighbourhood nodes (blur, bevel,
  slope blur, flood fill and others) are still inert.
- Leaf veins are analytic rather than grown, and mipmaps do not preserve cutout coverage.
- Relief is 8-bit, which is enough for normals and blending but will terrace in close
  parallax mapping.
