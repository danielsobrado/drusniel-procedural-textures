# Farm shapes

`@drusniel/ptl-runtime/farm` gives the crops, orchard trees and fences of the garden scene to a game, as plain arrays.

```ts
import { growFarmShape } from '@drusniel/ptl-runtime/farm';

const { position, normal, color, growth, index } = growFarmShape('grain', 1, 'near');
```

| Shape | What it is | Size |
|---|---|---|
| `cabbage`, `leek`, `greens`, `gourd` | Vegetables. Odd seeds of `greens` have red stalks | 0.2 to 1.2 m; `cabbage` is one unit across |
| `bean` | Two crossed poles with beans up them | 0.84 m of a frame 2 m tall |
| `grain` | A handful of corn: wheat, barley or rye by the seed's remainder to 3 | 0.5 m across, 0.9 to 1.3 m tall |
| `flax` | Thin stems in blue flower | 0.5 m across |
| `apple`, `pear`, `olive` | Orchard trees | about 4 m tall |
| `vine` | A grapevine on its stake | 1.3 m of a row |
| `shoots` | Young green corn, thick as the garden scene's barley | a tuft 0.4 m across |
| `clods` | Crumbs of turned earth, pale: tint them to the soil | 0.5 m across |
| `stook` | Six sheaves leaned together to dry | 1.2 m tall |
| `spade`, `basket`, `scarecrow` | What is left standing in a field | life size |
| `hedge`, `wattle` | What goes round a field | lengths of 2 m |

Rows and edges run along z; everything stands at the origin, Y up, in metres.

- `color` is linear and has the plant's own shade in it, so one material serves a whole field.
- `growth` is two numbers a vertex: how far the wind moves it, and how much light comes through it. Wood has none of the second.
- Levels are `near`, `middle` and `far`. Leaves get fewer and larger with distance, so that a plant covers as much.

The same shape, seed and level always give the same arrays. Nothing here touches a page, a GPU or a clock, so a worker can make
them. `FARM_GENERATOR_VERSION` is raised when a shape changes.

The scenes and this entry point share `src/shapes/`; a shape is changed there once for both.
