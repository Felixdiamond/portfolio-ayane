import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import type { Button } from "@/lib/bus";
import { makeCanvas } from "./canvas";
import { film } from "./kit";
import type { Arrival } from "./arrival";
import { damp } from "./math";
import { weather } from "./surface";
import { GLASS_H, GLASS_W } from "./glass";

const BODY_W = 13;
const BODY_H = 6.5;
const BODY_R = 1.7;

export function roundedShape(w: number, h: number, r: number, target: THREE.Shape | THREE.Path = new THREE.Shape(), cx = 0, cy = 0) {
  const x = cx - w / 2;
  const y = cy - h / 2;
  target.moveTo(x + r, y);
  target.lineTo(x + w - r, y);
  target.absarc(x + w - r, y + r, r, -Math.PI / 2, 0, false);
  target.lineTo(x + w, y + h - r);
  target.absarc(x + w - r, y + h - r, r, 0, Math.PI / 2, false);
  target.lineTo(x + r, y + h);
  target.absarc(x + r, y + h - r, r, Math.PI / 2, Math.PI, false);
  target.lineTo(x, y + r);
  target.absarc(x + r, y + r, r, Math.PI, Math.PI * 1.5, false);
  return target;
}

/** Snap into place with a little overshoot, starting at time a. */
const pop = (t: number, a: number) => {
  const k = Math.min(1, Math.max(0, (t - a) / 0.24)) - 1;
  return Math.max(0.001, 1 + 2.7 * k * k * k + 1.7 * k * k);
};

const DPAD: [number, number] = [-4.95, 0.35];
const KEYS: { id: Button; at: [number, number] }[] = [
  { id: "a", at: [5.45, 0.85] },
  { id: "b", at: [4.45, -0.25] },
];

/**
 * What shows through the shell. three's own version reads the scene 24 times
 * per pixel, to smooth glass much rougher than this, and works out how much
 * the slab swallows from scratch each time, though it is equally thick
 * everywhere. One read per colour, and one sum.
 */
const clear = (() => {
  const all = THREE.ShaderChunk.transmission_pars_fragment;
  const at = all.indexOf("vec4 transmittedLight;");
  const lens = /* glsl */ `
    float deep = thickness * length( modelMatrix[ 0 ].xyz );
    float lod = log2( transmissionSamplerSize.x ) * applyIorToRoughness( roughness, ior );
    float halfSpread = ( ior - 1.0 ) * 0.025 * dispersion;
    vec3 iors = vec3( ior - halfSpread, ior, ior + halfSpread );
    vec3 through;
    for ( int i = 0; i < 3; i ++ ) {
      vec4 out4 = projMatrix * ( viewMatrix * vec4( position + refract( - v, n, 1.0 / iors[ i ] ) * deep, 1.0 ) );
      through[ i ] = textureLod( transmissionSamplerMap, out4.xy / out4.w * 0.5 + 0.5, lod )[ i ];
    }
    through *= diffuseColor * pow( attenuationColor, vec3( deep / attenuationDistance ) );
    return vec4( ( 1.0 - EnvironmentBRDF( n, v, specularColor, specularF90, roughness ) ) * through, 1.0 );
  }
#endif
`;
  return all.slice(0, at) + lens;
})();

/** A handheld you can see into. Shell, buttons and screws; no logic lives here. */
export class Console {
  readonly group = new THREE.Group();
  readonly front = new THREE.Group();
  readonly back = new THREE.Group();
  readonly panel = new THREE.Group();
  readonly hitTargets: THREE.Mesh[] = [];
  private shellMaterials: THREE.MeshPhysicalMaterial[] = [];
  private solidMaterials: THREE.MeshStandardMaterial[] = [];
  private dpad = new THREE.Group();
  private keys = new Map<Button, THREE.Mesh>();
  private held = new Set<Button>();
  private ribbon!: THREE.Mesh;
  private plate: THREE.Mesh;
  private arriving = { front: true, back: true };

  constructor(quality: "high" | "low") {
    const shell = this.shellMaterial(quality);

    /* Faceplate, with openings for the glass and the controls */
    const face = roundedShape(BODY_W, BODY_H, BODY_R) as THREE.Shape;
    face.holes.push(roundedShape(GLASS_W + 0.1, GLASS_H + 0.1, 0.46, new THREE.Path()) as THREE.Path);
    face.holes.push(new THREE.Path().absarc(DPAD[0], DPAD[1], 1.02, 0, Math.PI * 2, true));
    for (const k of KEYS) face.holes.push(new THREE.Path().absarc(k.at[0], k.at[1], 0.5, 0, Math.PI * 2, true));
    for (let i = 0; i < 4; i++) {
      face.holes.push(roundedShape(0.09, 0.85, 0.045, new THREE.Path(), 4.5 + i * 0.27, -1.95) as THREE.Path);
    }
    const faceGeo = new THREE.ExtrudeGeometry(face, { depth: 0.1, bevelEnabled: true, bevelThickness: 0.09, bevelSize: 0.09, bevelOffset: -0.09, bevelSegments: 5, curveSegments: 28 });
    const lid = new THREE.Mesh(faceGeo, shell);

    /* Side wall: one continuous translucent rim */
    const rim = roundedShape(BODY_W, BODY_H, BODY_R) as THREE.Shape;
    rim.holes.push(roundedShape(BODY_W - 0.34, BODY_H - 0.34, BODY_R - 0.17, new THREE.Path()) as THREE.Path);
    const rimGeo = new THREE.ExtrudeGeometry(rim, { depth: 0.68, bevelEnabled: true, bevelThickness: 0.05, bevelSize: 0.05, bevelOffset: -0.05, bevelSegments: 3, curveSegments: 28 });
    rimGeo.translate(0, 0, -0.78);
    const wall = new THREE.Mesh(rimGeo, shell);
    this.front.add(lid, wall);

    /* Back half */
    const backShape = roundedShape(BODY_W, BODY_H, BODY_R) as THREE.Shape;
    const backGeo = new THREE.ExtrudeGeometry(backShape, { depth: 0.32, bevelEnabled: true, bevelThickness: 0.16, bevelSize: 0.16, bevelOffset: -0.16, bevelSegments: 5, curveSegments: 28 });
    backGeo.translate(0, 0, -1.36);
    this.back.add(new THREE.Mesh(backGeo, shell));
    // Nearest first. What a pane covers is then skipped, rather than worked out in full and painted over
    if (quality === "high") [lid.renderOrder, wall.renderOrder] = [-2, -1];

    /* Buttons */
    const ink = this.solid("#15181a", 0.5);
    const key = weather(new THREE.MeshStandardMaterial({ color: "#e0793c", metalness: 1, roughness: 0.27 }), { smudge: 0.22, scratch: 0.3, bump: 0.05, bumpScale: 30 });
    const cross = new THREE.Shape();
    const a = 0.31;
    const b = 0.9;
    cross.moveTo(-a, b); cross.lineTo(a, b); cross.lineTo(a, a); cross.lineTo(b, a); cross.lineTo(b, -a); cross.lineTo(a, -a);
    cross.lineTo(a, -b); cross.lineTo(-a, -b); cross.lineTo(-a, -a); cross.lineTo(-b, -a); cross.lineTo(-b, a); cross.lineTo(-a, a);
    cross.closePath();
    const crossGeo = new THREE.ExtrudeGeometry(cross, { depth: 0.3, bevelEnabled: true, bevelThickness: 0.07, bevelSize: 0.06, bevelOffset: -0.06, bevelSegments: 4 });
    this.dpad.add(new THREE.Mesh(crossGeo, ink));
    this.dpad.position.set(DPAD[0], DPAD[1], 0.06);
    const dish = new THREE.Mesh(new THREE.SphereGeometry(0.2, 24, 12), this.solid("#0d0f10", 0.6));
    dish.scale.z = 0.28;
    dish.position.z = 0.35;
    this.dpad.add(dish);
    this.front.add(this.dpad);

    for (const k of KEYS) {
      const profile: THREE.Vector2[] = [];
      // A shallow thumb dish, then the rounded shoulder
      for (let i = 0; i <= 8; i++) profile.push(new THREE.Vector2((i / 8) * 0.31, 0.3 + (i / 8) ** 2 * 0.036));
      for (let i = 0; i <= 8; i++) {
        const t = (i / 8) * (Math.PI / 2);
        profile.push(new THREE.Vector2(0.33 + Math.sin(t) * 0.1, 0.24 + Math.cos(t) * 0.1));
      }
      profile.push(new THREE.Vector2(0.43, -0.1));
      profile.reverse();
      const cap = new THREE.LatheGeometry(profile, 40);
      cap.rotateX(Math.PI / 2);
      const mesh = new THREE.Mesh(cap, key);
      mesh.position.set(k.at[0], k.at[1], 0.06);
      this.front.add(mesh);
      this.keys.set(k.id, mesh);
    }
    for (const x of [-0.42, 0.42]) {
      const pill = new THREE.Mesh(new RoundedBoxGeometry(0.62, 0.17, 0.2, 3, 0.08), ink);
      pill.position.set(x, -2.5, 0.2);
      pill.rotation.z = 0.35;
      this.front.add(pill);
    }

    /* Invisible, generous hit areas for raycasting */
    const ghost = new THREE.MeshBasicMaterial({ visible: false });
    const target = (id: Button, x: number, y: number, w: number, h: number) => {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), ghost);
      m.position.set(x, y, 0.42);
      m.userData.button = id;
      this.front.add(m);
      this.hitTargets.push(m);
    };
    target("left", DPAD[0] - 0.7, DPAD[1], 0.8, 1.1);
    target("right", DPAD[0] + 0.7, DPAD[1], 0.8, 1.1);
    target("up", DPAD[0], DPAD[1] + 0.75, 0.7, 0.8);
    target("down", DPAD[0], DPAD[1] - 0.75, 0.7, 0.8);
    for (const k of KEYS) target(k.id, k.at[0], k.at[1], 1.05, 1.05);

    /* Display module: the black glass-bonded plate the pixels sit on */
    const plate = (this.plate = new THREE.Mesh(new RoundedBoxGeometry(GLASS_W - 0.06, GLASS_H - 0.06, 0.14, 3, 0.06), new THREE.MeshBasicMaterial({ color: "#050607", fog: false })));
    plate.position.z = -0.085;
    this.panel.add(plate);

    /* Brass screws */
    const brass = weather(new THREE.MeshStandardMaterial({ color: "#cfd4d6", metalness: 1, roughness: 0.26 }), { smudge: 0.2, scratch: 0.4 });
    this.solidMaterials.push(brass);
    for (const [x, y] of [[-5.55, 2.35], [5.55, 2.35], [-5.55, -2.35], [5.55, -2.35]]) {
      const head = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.17, 0.08, 24), brass);
      head.rotation.x = Math.PI / 2;
      head.position.set(x, y, 0.21);
      this.front.add(head);
      const slot = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.035, 0.03), ink);
      slot.position.set(x, y, 0.246);
      slot.rotation.z = x * y;
      this.front.add(slot);
    }

    this.hardware(ink, brass);
    this.group.add(this.front, this.back, this.panel, this.ribbon);
  }

  /** The unglamorous parts that make it an object: posts, print, a battery, a flex cable. */
  private hardware(standoff: THREE.Material, screw: THREE.Material) {
    for (const [x, y] of [[-5.55, 2.35], [5.55, 2.35], [-5.55, -2.35], [5.55, -2.35], [-3.7, -2.55], [3.7, 2.6]]) {
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.23, 0.4, 36).rotateX(Math.PI / 2) as THREE.BufferGeometry, standoff);
      post.position.set(x, y, -0.95);
      const boss = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.085, 0.42, 24).rotateX(Math.PI / 2) as THREE.BufferGeometry, screw);
      boss.position.copy(post.position);
      this.back.add(post, boss);
    }

    const print = (text: string, x: number, y: number, size: number, weight = 640, turn = 0, stretch = "expanded") => {
      const px = 72;
      const c = makeCanvas(8, 8);
      const ctx = c.getContext("2d")!;
      const font = `${weight} ${stretch} ${px}px Archivo, sans-serif`;
      ctx.font = font;
      c.width = Math.ceil(ctx.measureText(text).width) + 12;
      c.height = px * 1.3;
      ctx.font = font;
      ctx.fillStyle = "#fff";
      ctx.textBaseline = "middle";
      ctx.fillText(text, 6, c.height / 2);
      const map = new THREE.CanvasTexture(c);
      map.anisotropy = 8;
      const mesh = new THREE.Mesh(
        new THREE.PlaneGeometry((size * c.width) / c.height, size),
        film({ map, color: "#dfe9eb", opacity: 0.85, roughness: 0.7 })
      );
      mesh.position.set(x, y, 0.196);
      mesh.rotation.z = turn;
      mesh.renderOrder = 3;
      this.front.add(mesh);
    };
    print("A", 5.98, 0.42, 0.24, 700);
    print("B", 4.98, -0.68, 0.24, 700);
    print("start", 0.58, -2.8, 0.17, 560);
    print("select", -0.3, -2.8, 0.17, 560);
    print("AYANE-01", -4.92, -1.62, 0.27, 760);
    print("Made in Lagos, Nigeria", -4.92, -1.9, 0.125, 520, 0, "normal");

    const pack = new THREE.Group();
    const foil = weather(new THREE.MeshStandardMaterial({ color: "#aeb6ba", metalness: 1, roughness: 0.36 }), { smudge: 0.3, bump: 0.35, bumpScale: 5 });
    const cell = new THREE.Mesh(new RoundedBoxGeometry(4.6, 2.9, 0.26, 4, 0.12), foil);
    const tape = new THREE.Mesh(new RoundedBoxGeometry(4.62, 0.36, 0.268, 2, 0.05), this.solid("#d8742f", 0.55));
    tape.position.y = 1.2;
    const label = makeCanvas(620, 260);
    const l = label.getContext("2d")!;
    l.fillStyle = "#101214";
    l.font = "760 expanded 64px Archivo, sans-serif";
    l.fillText("LiPo 3.7V", 14, 84);
    l.font = "500 32px Archivo, sans-serif";
    l.fillText("Do not puncture, solder", 16, 146);
    l.fillText("or ask it to work weekends", 16, 188);
    const lt = new THREE.CanvasTexture(label);
    lt.anisotropy = 8;
    const sticker = new THREE.Mesh(new THREE.PlaneGeometry(3.1, 1.3), film({ map: lt, roughness: 0.7 }));
    sticker.position.set(-0.4, -0.35, 0.134);
    pack.add(cell, tape, sticker);
    pack.position.set(0.6, 0, -0.98);
    this.back.add(pack);

    /* Flex cable from the display to the board; its curve is recomputed as the layers part */
    const strip = new THREE.PlaneGeometry(1, 1, 1, 28);
    const lines = makeCanvas(256, 64);
    const f = lines.getContext("2d")!;
    f.fillStyle = "#6e3410";
    f.fillRect(0, 0, 256, 64);
    f.fillStyle = "#f0a05c";
    for (let i = 0; i < 16; i++) f.fillRect(10 + i * 15, 0, 7, 64);
    const ft = new THREE.CanvasTexture(lines);
    ft.colorSpace = THREE.SRGBColorSpace;
    ft.anisotropy = 8;
    this.ribbon = new THREE.Mesh(strip, new THREE.MeshPhysicalMaterial({ map: ft, metalness: 0.55, roughness: 0.32, clearcoat: 0.7, clearcoatRoughness: 0.2, emissive: "#ff5a1c", emissiveMap: ft, side: THREE.DoubleSide }));
    this.ribbon.frustumCulled = false;
  }

  /** Hang the flex between the back of the display and its connector on the board. */
  drape(panelZ: number, boardZ: number, visible: boolean) {
    this.ribbon.visible = visible;
    if (!visible) return;
    const p = this.ribbon.geometry.attributes.position as THREE.BufferAttribute;
    const a = panelZ - 0.16;
    const b = boardZ + 0.05;
    const gap = Math.abs(a - b);
    for (let i = 0; i <= 28; i++) {
      const t = i / 28;
      const u = 1 - t;
      // Leaves the display heading down, arrives at the board heading up
      const y = u ** 3 * -1.55 + 3 * u * u * t * (-1.9 - gap * 0.22) + 3 * u * t * t * (-2.0 - gap * 0.16) + t ** 3 * -1.35;
      const z = u ** 3 * a + 3 * u * u * t * (a - gap * 0.12) + 3 * u * t * t * (b + gap * 0.12) + t ** 3 * b;
      for (const s of [0, 1]) p.setXYZ(i * 2 + s, 1.35 + (s - 0.5) * 1.15, y, z);
    }
    p.needsUpdate = true;
    this.ribbon.geometry.computeVertexNormals();
    // It carries more the further it is pulled
    (this.ribbon.material as THREE.MeshPhysicalMaterial).emissiveIntensity = Math.min(1.5, Math.max(0, gap - 0.9) * 0.55);
  }

  private shellMaterial(quality: "high" | "low") {
    const m =
      quality === "high"
        ? new THREE.MeshPhysicalMaterial({
            color: "#e9f1f2",
            transmission: 1,
            thickness: 1.35,
            roughness: 0.045,
            ior: 1.52,
            dispersion: 6,
            attenuationColor: new THREE.Color("#4e636c"),
            attenuationDistance: 2.2,
            specularIntensity: 1,
            envMapIntensity: 1.5,
          })
        : new THREE.MeshPhysicalMaterial({
            color: "#8fa4ab",
            transparent: true,
            opacity: 0.26,
            roughness: 0.08,
            metalness: 0,
            envMapIntensity: 2.4,
            depthWrite: false,
          });
    // Handled glass: smudges in the gloss, a few hairlines, a little waviness
    weather(m, {
      smudge: 0.1,
      smudgeScale: 0.7,
      bump: 0.07,
      bumpScale: 1.1,
      extra: (s) => {
        // Glass is seen at its edges: cold light travels inside the slab and leaves at the rim, warmer low down
        s.fragmentShader = s.fragmentShader.replace(
          "#include <emissivemap_fragment>",
          `#include <emissivemap_fragment>
          float rimF = pow(1.0 - abs(dot(normalize(vNormal), normalize(vViewPosition))), 3.2);
          vec3 rimC = mix(vec3(1.0, 0.42, 0.16), vec3(0.62, 0.86, 0.95), smoothstep(-3.0, 1.2, vWear.y));
          totalEmissiveRadiance += rimC * rimF * 0.55;`
        );
        s.fragmentShader = s.fragmentShader
          .replace("#include <transmission_pars_fragment>", clear)
          // Whatever falls on clear glass goes through it, so there is no use working out how it would scatter
          .replace("#include <lights_fragment_maps>", THREE.ShaderChunk.lights_fragment_maps.replace("iblIrradiance += getIBLIrradiance( geometryNormal );", ""));
      },
    });
    this.shellMaterials.push(m);
    return m;
  }

  private solid(color: string, roughness: number) {
    const m = weather(new THREE.MeshPhysicalMaterial({ color, roughness, clearcoat: 0.25, clearcoatRoughness: 0.35 }), { bump: 0.35, bumpScale: 46, smudge: 0.2 });
    this.solidMaterials.push(m);
    return m;
  }

  press(b: Button) {
    this.held.add(b);
  }

  release(b: Button) {
    this.held.delete(b);
  }

  /** `eye` is where the camera is, seen from in here; `t` is the arrival's clock, 0 to 1. */
  update(dt: number, explode: number, time: number, a: Arrival, eye: THREE.Vector3, t: number) {
    const tilt = (a: Button, b: Button) => (Number(this.held.has(a)) - Number(this.held.has(b))) * 0.13;
    this.dpad.rotation.y = damp(this.dpad.rotation.y, tilt("right", "left"), 22, dt);
    this.dpad.rotation.x = damp(this.dpad.rotation.x, tilt("down", "up"), 22, dt);
    this.keys.forEach((mesh, id) => {
      mesh.position.z = damp(mesh.position.z, this.held.has(id) ? -0.08 : 0.06, 26, dt);
      mesh.scale.setScalar(pop(t, id === "b" ? 0.6 : 0.64));
    });
    this.dpad.scale.setScalar(pop(t, 0.56));
    const hover = explode * 0.07;
    this.front.position.set(0, Math.sin(time * 0.8) * hover, explode * 4.6);
    this.back.position.set(0, Math.sin(time * 0.8 + 2.2) * hover, -explode * 5.2 - a.back * 30);
    this.back.rotation.set(a.back * 0.5, a.back * -0.9, a.back * 0.35);
    // The faceplate comes from behind the camera, along its line of sight: you are pulled out through the window
    if (a.front > 0) this.front.position.addScaledVector(eye, a.front * (1 + 3 / eye.length()));
    this.arriving = { front: a.front < 1, back: a.back < 1 };
  }

  /** Shells leave the stage before the camera goes inside. */
  setVisible(shell: number, panel: number, plate: boolean, opened = 1) {
    this.front.visible = shell > 0.01 && this.arriving.front;
    this.back.visible = shell > 0.01 && this.arriving.back;
    this.panel.visible = panel > 0.01;
    this.plate.visible = plate && opened > 0;
    // It opens the way a tube comes on: a line first, then a picture
    this.plate.scale.set(Math.min(1, opened * 2.5), Math.max(0.004, opened * 1.6 - 0.6), 1);
  }
}
