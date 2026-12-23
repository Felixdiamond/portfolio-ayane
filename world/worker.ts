import { emit } from "@/lib/bus";
import { createWorld, type World } from "./index";
import type { FromWorld, ToWorld } from "./protocol";

const post = (m: FromWorld) => (self as unknown as Worker).postMessage(m);
let world: World | null = null;
post({ t: "step", step: "type" });
const early: ToWorld[] = [];

function handle(m: ToWorld) {
  if (!world) return void early.push(m);
  if (m.t === "event") (emit as (n: string, p: unknown) => void)(m.name, m.payload);
  else if (m.t === "probe") post({ t: "probe", state: world.probe() });
  else if (m.t !== "init") world.receive(m);
}

self.onmessage = async ({ data }: MessageEvent<ToWorld>) => {
  if (data.t !== "init") return handle(data);
  try {
    // A worker has its own, empty font set
    const fonts = (self as unknown as { fonts: FontFaceSet }).fonts;
    await Promise.all(
      data.fonts.map(async (f) => {
        const face = new FontFace(f.family, f.src, { weight: f.weight, stretch: f.stretch });
        fonts.add(await face.load());
      })
    ).catch(() => {});
    const built = await createWorld(data, post);
    world = built;
    early.splice(0).forEach(handle);
    built.start();
  } catch (error) {
    post({ t: "failed", reason: String(error) });
  }
};
