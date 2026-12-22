# felixdawodu.com

A portfolio that is one object: a handheld console, taken apart from glass to copper.

```bash
bun install
bun dev        # http://localhost:3000
bun run build
bun run lint
```

## How it is put together

| Where | What |
| --- | --- |
| `app/`, `components/`, `data/` | The page. Server-rendered text, complete without any 3D. Edit words in `data/index.ts`. |
| `world/` | The 3D, written against plain three.js. Runs in a Web Worker on an `OffscreenCanvas`, so it can never block the page. |
| `lib/stage.ts` | The bridge. Measures the page, sends scroll and pointer to the worker, relays events. |
| `lib/bus.ts` | Typed events. The only way the page and the world talk. |
| `lib/sound.ts` | Foley and ambience. Loads nothing until someone turns sound on. |

### The film

Scrolling interpolates between rows of one table, `world/stops.ts`. Each row is a camera, a light, a temperature
and how far apart the console is. An element with `data-stop="name"` in the page is where that row happens.
To add a scene: add a row, add a `<Beat stop="name">`.

`heat` (0 to 1) is the whole palette. Lamps, blocks, dust and sound all take their colour from it.

### The parts

- `screen.ts` draws the 128x64 display with Canvas 2D: colour is a block's colour, alpha is its height. `pixels.ts` turns that into 8,192 blocks.
- `descent.ts` is the game. It knows nothing about rendering or input, so it can be simulated headlessly to tune difficulty.
- `board.ts` routes its own traces from a seed. `surface.ts` adds the wear.
- `post.ts` is the lens: bloom, depth of field, grain.
- `senbonzakura.ts` is a secret.

Reduced motion, no WebGL, no GPU and no JavaScript are all handled: the text always survives.
