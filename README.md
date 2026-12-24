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
| `world/` | The 3D, written against plain three.js. Runs in a Web Worker on an `OffscreenCanvas`, so its code never blocks the page. Its drawing still can: see below. |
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
first time it is used. The loading screen goes through the same GPU, so everything new gets a turn of its own with a gap
after it, or the loader would freeze.

### Keeping it smooth

A visitor's browser draws the page and the 3D on one thread. A worker does not get around that, so the budget is real:

- **Few shaders.** The first visit pays for each one, about a tenth of a second for the big ones. Whatever differs between
  two materials goes in a uniform, not in the source: every worn surface shares one program (`weather` in `surface.ts`),
  and so does everything see-through (`film` in `kit.ts`). Compile against the buffer you will draw into (`Lens.compile`).
- **An even rhythm.** `pace.ts` decides how often to draw and how finely. It measures the screen's refresh and what a frame
  costs, at two sizes, because about half of that is the same at any size. Every machine drops a frame now and then, and
  that proves nothing, so it only counts the ones the GPU had not finished. If there are too many it gives up pixels, but
  only so many, then rhythm, and it keeps asking for both back. A GPU needs seconds to get up to speed: do not judge it
  sooner. It is plain logic, so it can be tried on screens you do not own.
- **Sharp at any size.** The canvas keeps its size, because changing it shows. When the scene is drawn smaller than that,
  the last pass in `post.ts` enlarges it along its edges instead of across them. Grain goes on after, or it would be
  enlarged as well.
- **Nothing off screen.** The board skips the parts the camera cannot see, down to not moving them.

To see what a visitor sees, record a trace in DevTools and look at the GPU process. Frame counters in the page or the worker
can say 60 while the screen stands still. Test first visits with shaders the driver has not cached. On a machine you cannot
reach, have somebody type `top` in the terminal on the page: it names the GPU and says how finely and how often it draws.

### The parts

- `screen.ts` draws the 128x64 display with Canvas 2D: colour is a block's colour, alpha is its height. `pixels.ts` turns that into 8,192 blocks.
- `descent.ts` is the game. It knows nothing about rendering or input, so it can be simulated headlessly to tune difficulty.
- `board.ts` builds the board that `route.ts` laid out. `surface.ts` adds the wear.
- `parts/` is what stands on it, one file each, all of them working: they get a `Site` and return a `Part`. `kit.ts` is the
  box of pieces they are built from, `sculpt.ts` is the clay for anything made to be held.
- `post.ts` is the lens: bloom, depth of field, sharpening, grain.
- `senbonzakura.ts` is a secret.

Reduced motion, no WebGL, no GPU and no JavaScript are all handled: the text always survives.
