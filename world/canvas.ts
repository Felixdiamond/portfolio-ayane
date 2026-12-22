export type Canvas2D = OffscreenCanvas & { getContext(id: "2d", o?: CanvasRenderingContext2DSettings): OffscreenCanvasRenderingContext2D };
export type Ctx = OffscreenCanvasRenderingContext2D;

/** The world runs in a worker, where there is no document to make a canvas with. */
export const makeCanvas = (w: number, h: number) => new OffscreenCanvas(Math.max(1, Math.round(w)), Math.max(1, Math.round(h))) as Canvas2D;
