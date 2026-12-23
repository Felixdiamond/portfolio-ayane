import * as THREE from "three";
import { makeCanvas } from "./canvas";
import { clamp } from "./math";
import type { WordBox } from "./protocol";

type Letter = { mesh: THREE.Mesh; word: number; x: number; w: number; h: number; z: number; vz: number; rx: number; ry: number; vx: number; vy: number };

/**
 * The name, inside the scene, so the shell can refract it. The page lays
 * the words out; here every letter is its own object. They lean away from
 * the pointer, take the shock when the console lands, and step aside when
 * someone starts to play.
 */
export class Name {
  readonly group = new THREE.Group();
  private letters: Letter[] = [];
  private boxes: WordBox[] = [];
  private materials: THREE.MeshBasicMaterial[] = [];

  build(boxes: WordBox[]) {
    this.group.clear();
    this.materials.forEach((m) => {
      m.map?.dispose();
      m.dispose();
    });
    this.materials = [];
    this.letters = [];
    this.boxes = boxes;
    boxes.forEach((box, word) => {
      const font = `${box.weight} expanded ${box.size}px ${box.family}`;
      const probe = makeCanvas(4, 4).getContext("2d")!;
      probe.font = font;
      if ("letterSpacing" in probe) probe.letterSpacing = box.spacing;
      const full = probe.measureText(box.text);
      const stretch = box.w / full.width;
      const baseline = (box.h - (full.fontBoundingBoxAscent + full.fontBoundingBoxDescent)) / 2 + full.fontBoundingBoxAscent;
      const pad = box.size * 0.2;
      Array.from(box.text).forEach((ch, i) => {
        const from = probe.measureText(box.text.slice(0, i)).width * stretch;
        const wide = probe.measureText(ch).width * stretch;
        const w = wide + pad * 2;
        const h = box.h + pad * 2;
        const scale = Math.min(2, 1024 / Math.max(w, h));
        const c = makeCanvas(w * scale, h * scale);
        const ctx = c.getContext("2d")!;
        ctx.scale(scale, scale);
        ctx.font = font;
        ctx.fillStyle = "#fff";
        ctx.translate(pad, baseline + pad);
        ctx.scale(stretch, 1);
        ctx.fillText(ch, 0, 0);
        const map = new THREE.CanvasTexture(c);
        map.anisotropy = 8;
        // Two passes: a hard-edged opaque core the shell can refract, and a soft one for clean edges
        const core = new THREE.MeshBasicMaterial({ map, alphaTest: 0.92, fog: false, side: THREE.DoubleSide });
        const soft = new THREE.MeshBasicMaterial({ map, transparent: true, forceSinglePass: true, depthWrite: false, fog: false, side: THREE.DoubleSide });
        this.materials.push(core, soft);
        const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), core);
        const edge = new THREE.Mesh(mesh.geometry, soft);
        edge.renderOrder = -1;
        edge.position.z = 0.001;
        mesh.add(edge);
        mesh.frustumCulled = edge.frustumCulled = false;
        this.group.add(mesh);
        this.letters.push({ mesh, word, x: from - pad, w, h, z: 0, vz: 0, rx: 0, ry: 0, vx: 0, vy: 0 });
      });
    });
  }

  /** Something heavy just landed at this point on screen. */
  shock(at: [number, number][], x: number, y: number, power: number) {
    for (const l of this.letters) {
      const [wx, wy] = at[l.word] ?? [0, 0];
      const dx = wx + l.x + l.w / 2 - x;
      const dy = wy + l.h / 2 - y;
      const d = Math.hypot(dx, dy) + 1;
      const k = (power * 420) / (d + 220);
      l.vz -= k * 17;
      l.vy += (dx / d) * k * 5.5;
      l.vx += (dy / d) * k * 5.5;
    }
  }

  update(
    at: [number, number][],
    camera: THREE.PerspectiveCamera,
    view: { w: number; h: number; shiftX: number; shiftY: number; depth: number },
    pointer: { x: number; y: number; on: boolean },
    aside: number,
    color: THREE.Color,
    dt: number
  ) {
    const { w, h, shiftX, shiftY, depth } = view;
    const unit = (2 * depth * Math.tan((camera.fov * Math.PI) / 360)) / h;
    this.group.position.copy(camera.position);
    this.group.quaternion.copy(camera.quaternion);
    for (const m of this.materials) m.color.copy(color);
    const step = Math.min(dt, 0.033);
    for (const l of this.letters) {
      const [wx, wy] = at[l.word] ?? [0, 0];
      const cx = wx + l.x + l.w / 2;
      const cy = wy + (this.boxes[l.word]?.h ?? 0) / 2;
      let tz = 0;
      let tx = 0;
      let ty = 0;
      if (pointer.on) {
        const dx = cx - pointer.x;
        const dy = cy - pointer.y;
        const reach = l.h * 0.95;
        const near = Math.exp(-(dx * dx + dy * dy) / (reach * reach));
        tz = -2.6 * near;
        ty = clamp(dx / reach, -1, 1) * 0.62 * near;
        tx = clamp(dy / reach, -1, 1) * 0.5 * near;
      }
      // Springs, a little underdamped, so letters settle instead of stopping
      l.vz += ((tz - l.z) * 90 - l.vz * 9) * step;
      l.vx += ((tx - l.rx) * 90 - l.vx * 8) * step;
      l.vy += ((ty - l.ry) * 90 - l.vy * 8) * step;
      l.z += l.vz * step;
      l.rx += l.vx * step;
      l.ry += l.vy * step;
      const slide = (l.word === 0 ? -1 : 1) * aside * aside * w * 1.15;
      const m = l.mesh;
      m.visible = cx + l.w + slide > 0 && cx - l.w + slide < w && cy + l.h > 0 && cy - l.h < h;
      m.position.set((cx + slide - w / 2 - shiftX) * unit, -(cy - h / 2 + shiftY) * unit, -depth + l.z);
      m.rotation.set(l.rx, l.ry, 0);
      m.scale.set(l.w * unit, l.h * unit, 1);
    }
  }
}
