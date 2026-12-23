export type Canvas2D = OffscreenCanvas & { getContext(id: "2d", o?: CanvasRenderingContext2DSettings): OffscreenCanvasRenderingContext2D };
export type Ctx = OffscreenCanvasRenderingContext2D;

/** The world runs in a worker, where there is no document to make a canvas with. */
export function makeCanvas(w: number, h: number) {
  const canvas = new OffscreenCanvas(Math.max(1, Math.round(w)), Math.max(1, Math.round(h))) as Canvas2D;
  // Whoever asks first decides how it is painted. By the GPU, one big texture holds up everything on the
  // page that is waiting to be shown, the loading screen above all. This way only this thread has to wait
  canvas.getContext("2d", { willReadFrequently: true });
  return canvas;
}
