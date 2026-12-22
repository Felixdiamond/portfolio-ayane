import type { Ctx } from "./canvas";

/** The 5x7 column font every SSD1306 OLED driver ships with. One byte per column, LSB on top. */
const RAW: Record<string, string> = {
  A: "7E1111117E", B: "7F49494936", C: "3E41414122", D: "7F4141221C", E: "7F49494941", F: "7F09090101",
  G: "3E41415132", H: "7F0808087F", I: "00417F4100", J: "2040413F01", K: "7F08142241", L: "7F40404040",
  M: "7F0204027F", N: "7F0408107F", O: "3E4141413E", P: "7F09090906", Q: "3E4151215E", R: "7F09192946",
  S: "4649494931", T: "01017F0101", U: "3F4040403F", V: "1F2040201F", W: "7F2018207F", X: "6314081463",
  Y: "0304780403", Z: "6151494543",
  "0": "3E5149453E", "1": "00427F4000", "2": "4261514946", "3": "2141454B31", "4": "1814127F10",
  "5": "2745454539", "6": "3C4A494930", "7": "0171090503", "8": "3649494936", "9": "064949291E",
  ".": "0060600000", ",": "0050300000", "-": "0808080808", "/": "2010080402", ":": "0036360000",
  "!": "00005F0000", "?": "0201510906", ">": "4122140800", "<": "0814224100", "+": "08083E0808",
  "=": "1414141414", "_": "4040404040", "'": "0005030000", "(": "001C224100", ")": "0041221C00",
  "%": "2313086462", "$": "242A7F2A12", "*": "14083E0814", "|": "00007F0000",
};
const GLYPHS = new Map<string, number[]>();
for (const [ch, hex] of Object.entries(RAW)) {
  GLYPHS.set(ch, hex.match(/../g)!.map((h) => parseInt(h, 16)));
}

export function textWidth(text: string, scale = 1) {
  return (text.length * 6 - 1) * scale;
}

export function drawText(ctx: Ctx, text: string, x: number, y: number, scale = 1) {
  for (const ch of text.toUpperCase()) {
    const cols = GLYPHS.get(ch);
    if (cols) {
      for (let c = 0; c < 5; c++) {
        for (let r = 0; r < 7; r++) {
          if (cols[c] & (1 << r)) ctx.fillRect(x + c * scale, y + r * scale, scale, scale);
        }
      }
    }
    x += 6 * scale;
  }
}
