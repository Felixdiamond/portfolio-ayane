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

### The loading screen

Scrolling takes the console apart, from glass to copper. Loading puts it together, from copper to glass: the first thing
you see is its circuit board routing itself outwards from the bridge chip, and the last is the glass landing on top.

`world/route.ts` lays out the board. It is seeded maths and nothing else, so the page and the worker always agree on it.
`components/boot.inline.ts` travels inside the HTML and draws that board flat before any script has loaded, one trace at a
time. The worker reports each step as it really begins (`world/boot.ts`), and that is what lets more traces go. When the
last one is down, the 3D board is already underneath at the one distance where every trace lines up, so the flat one can be
taken away. `world/arrival.ts` is what happens next.

Before that, `rehearse()` draws every scene once where nobody can see, because a GPU only finishes building a shader the
first time it is used. Two rules keep that short: compile against the buffer you will draw into (`Lens.compile`), and put
numbers in uniforms, not in shader source, so materials can share programs (`surface.ts`).

### The parts

- `screen.ts` draws the 128x64 display with Canvas 2D: colour is a block's colour, alpha is its height. `pixels.ts` turns that into 8,192 blocks.
- `descent.ts` is the game. It knows nothing about rendering or input, so it can be simulated headlessly to tune difficulty.
- `board.ts` builds the board that `route.ts` laid out. `surface.ts` adds the wear.
- `post.ts` is the lens: bloom, depth of field, grain.
- `senbonzakura.ts` is a secret.

Reduced motion, no WebGL, no GPU and no JavaScript are all handled: the text always survives.
