import type { PartId } from "@/lib/bus";
import type { StopId } from "@/world/stops";

export const EMAIL = "felix@felixdawodu.com";
export const PHONE = "+234 812 893 9779";

export const SOCIALS = [
  { name: "GitHub", href: "https://github.com/Felixdiamond" },
  { name: "LinkedIn", href: "https://www.linkedin.com/in/felix-dawodu-ba2b08211" },
  { name: "X", href: "https://x.com/ayanesenpai_" },
  { name: "WhatsApp", href: "https://wa.me/2348128939779" },
];

/** One thought per group, one line per string. The breaks are part of the sentence. */
export const STATEMENT = [
  ["Most developers stop", "at the framework."],
  ["I keep going."],
  ["Through the runtime.", "Past the API."],
  ["Down to the metal."],
];

/** Three depths, each pinned to the layer of the console it describes. */
export const DEPTHS: { stop: StopId; title: string; text: string; tools: string[] }[] = [
  {
    stop: "interface",
    title: "Interface",
    text: "High-performance UIs that feel engineered, not decorated.",
    tools: ["Next.js", "TypeScript", "GSAP", "R3F"],
  },
  {
    stop: "infrastructure",
    title: "Infrastructure",
    text: "AI pipelines, APIs, and backends that stay up under load.",
    tools: ["Python", "FastAPI", "Docker", "CI/CD"],
  },
  {
    stop: "bare",
    title: "Metal",
    text: "Firmware, drivers, edge AI. Hardware for when software isn't enough.",
    tools: ["ESP32", "Termux", "Linux", "C++"],
  },
];

export type Project = {
  id: "biometrics" | "dubber" | "gateway" | "chromaflow" | "phone";
  title: string;
  text: string;
  tools: string[];
  href?: string;
  /** The name you type in the terminal to open it. */
  bin: string;
};

export const PROJECTS: Project[] = [
  {
    id: "biometrics",
    title: "School Biometrics",
    text: "An identity and attendance system for schools, built end to end. I wrote the driver interface for the Futronic fingerprint scanner, the fingerprint and face recognition pipelines, and the web dashboard staff actually use. It runs in production, so the repo stays private.",
    tools: ["Driver interface", "Fingerprint", "Face recognition", "Web UI"],
    bin: "biometrics",
  },
  {
    id: "dubber",
    title: "VideoTranslator",
    text: "Re-voices video in 8 languages using WhisperX alignment, NLLB translation and Qwen3-TTS voice cloning, while Demucs splits the track so the background music survives the dub. Models load in sequence to fit one GPU's VRAM.",
    tools: ["WhisperX", "NLLB-200", "Qwen3-TTS", "Demucs", "FFmpeg"],
    href: "https://github.com/Felixdiamond/videoTranslator",
    bin: "videotranslator",
  },
  {
    id: "gateway",
    title: "Free AI Gateway",
    text: "An OpenAI-compatible API that answers with ChatGPT, Gemini or Grok by driving real browser sessions. No keys, no subscriptions. Tab pooling, per-session locks and patient timeouts do the ugly work underneath.",
    tools: ["FastAPI", "zendriver", "Chromium", "Docker"],
    href: "https://github.com/Felixdiamond/free-ai-gateway",
    bin: "gateway",
  },
  {
    id: "chromaflow",
    title: "Chromaflow",
    text: "Pulls a palette from your wallpaper and rebuilds the Marble GNOME theme around it, so the whole desktop follows the art. The most-starred thing I've shipped, and Linux ricers are a demanding audience.",
    tools: ["Python", "PyQt5", "pywal", "GNOME"],
    href: "https://github.com/Felixdiamond/chromaflow",
    bin: "chromaflow",
  },
  {
    id: "phone",
    title: "DeepSeek on Android",
    text: "A one-line installer that puts a local LLM on a budget phone: Termux, proot Debian, Ollama, Open WebUI. The 1.5B model runs on an Infinix with 4GB of RAM and a Unisoc chip that had other plans.",
    tools: ["Termux", "Ollama", "proot", "Bash"],
    href: "https://github.com/Felixdiamond/deepseek-on-android",
    bin: "deepseek",
  },
];

export const VOICES = [
  {
    quote:
      "After Felix optimized our website, our traffic increased by 50%. We can't thank them enough! I've never met a web developer who truly cares about their clients' success like Felix does.",
    name: "Ebisintei Dennis",
    role: "Founder, Lomosoft",
  },
  {
    quote:
      "He excels in crafting high-quality code that is easy to understand and maintain. He is a great team player and is always willing to help others.",
    name: "Omonike Blessing",
    role: "Business owner, Elijah Graphics",
  },
  {
    quote:
      "Collaborating with Felix was an absolute pleasure. His professionalism, promptness, and dedication to delivering exceptional results were evident throughout our project. If you're seeking to elevate your website and elevate your brand, Felix is the ideal partner.",
    name: "Emmanuel Oye",
    role: "CEO, O.G Creations",
  },
];

export const CAREER = [
  {
    when: "2022-2023",
    title: "full-stack developer @ lomosoft / chainkoffee",
    lines: ["modular microservices & REST APIs", "data throughput up 30%"],
  },
  {
    when: "2023-now",
    title: "freelance systems engineer @ independent",
    lines: [
      "school biometrics: scanner driver, face rec, web",
      "GPU dubbing pipeline + reverse-engineered AI gateway",
      "CLI automation cutting client workflows 90%",
    ],
  },
  {
    when: "2026-now",
    title: "IoT engineering intern @ koolboks, lagos",
    lines: ["solar-freezer door sensors on the production line", "the I2C wire-colour lesson, permanently burned in"],
  },
];

export const PARTS: { id: PartId; title: string; kind: string; status: string; text: string }[] = [
  {
    id: "deck",
    title: "ESP Deck",
    kind: "Embedded, KiCad",
    status: "PCB rev A",
    text: "A handheld console from scratch: ESP32, OLED, custom firmware. Currently graduating from breadboard to its own KiCad PCB. You're standing in it.",
  },
  {
    id: "fan",
    title: "Tiny ML",
    kind: "Edge AI on an ESP32",
    status: "Online",
    text: "A keyword-spotting model living on an ESP32 in under 1MB of RAM. No cloud, no internet. It hears “fan on” and obeys.",
  },
  {
    id: "plant",
    title: "Plant Link",
    kind: "AgTech, sensors",
    status: "Field test",
    text: "An ESP32 soil station reading moisture, pH, and N-P-K. Plants can’t talk. This is a way for them to.",
  },
  {
    id: "bridge",
    title: "Pad Bridge",
    kind: "USB to BLE",
    status: "Daily driver",
    text: "A ₦2,500 knockoff gamepad speaks USB-A and phones don’t. An ESP32-S3 sits between, reading USB and re-broadcasting as native Bluetooth.",
  },
  {
    id: "coil",
    title: "Coil Gun",
    kind: "High voltage, physics",
    status: "Concept",
    text: "Experimental resonant transformer and magnetic propulsion studies.",
  },
  {
    id: "adder",
    title: "1-bit CPU",
    kind: "Architecture",
    status: "Rebuilt",
    text: "A full adder out of bare logic gates, torn down and rebuilt flush after the first rat’s nest taught me why clean circuits debug faster.",
  },
];
