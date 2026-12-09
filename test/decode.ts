// SPDX-License-Identifier: AGPL-3.0-only
// Reading QR codes back, for the tests only: jsQR (Apache-2.0, a development dependency), never part of the page.
import jsqr from "jsqr";

// jsQR is CommonJS: Node hands over `module.exports`, the function its types call `default`.
const jsQR = jsqr as unknown as typeof jsqr.default;

/** The text and version of the QR code in an RGBA image, or undefined when there is none to read. */
export function decodeRgba(rgba: Uint8ClampedArray, width: number, height: number): { text: string; version: number } | undefined {
  const found = jsQR(rgba, width, height, { inversionAttempts: "dontInvert" });
  return found ? { text: found.data, version: found.version } : undefined;
}

/** Modules as RGBA pixels, black on white with the quiet zone of four modules, as the page draws them. */
export function pixels(modules: boolean[][], scale = 4): { rgba: Uint8ClampedArray; n: number } {
  const n = (modules.length + 8) * scale;
  const rgba = new Uint8ClampedArray(n * n * 4).fill(255);
  modules.forEach((row, y) =>
    row.forEach((dark, x) => {
      if (!dark) return;
      for (let dy = 0; dy < scale; dy++) {
        for (let dx = 0; dx < scale; dx++) {
          const at = (((y + 4) * scale + dy) * n + (x + 4) * scale + dx) * 4;
          rgba.fill(0, at, at + 3);
        }
      }
    }),
  );
  return { rgba, n };
}
