// SPDX-License-Identifier: AGPL-3.0-only
// No White Noise source. A QR code encoder of our own (ISO/IEC 18004), so that the page needs no library and the code is
// drawn in the visitor's browser: the address it holds can carry an invitation token after `#`, which the server never
// sees. Byte mode, error correction level M, versions 1 to 40, the mask with the lowest penalty. It follows the
// structure of Project Nayuki's "QR Code generator library" (MIT), written anew here.
//
// `qrCode` is self-contained, with every helper and table inside it: the page's script embeds its source text
// (`assets.ts`), and the tests call it directly.

/**
 * The modules of the QR code for `text` (UTF-8, byte mode, level M), row by row, `true` for dark, without the quiet
 * zone. Throws a RangeError when the text does not fit in version 40 (2331 bytes).
 */
export function qrCode(text: string): boolean[][] {
  // Per version (index 1 to 40), for level M: error correction codewords per block, and the number of blocks.
  const ECC = [0, 10, 16, 26, 18, 24, 16, 18, 22, 22, 26, 30, 22, 22, 24, 24, 28, 28, 26, 26, 26, 26, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28];
  const BLOCKS = [0, 1, 1, 1, 2, 2, 4, 4, 4, 5, 5, 5, 8, 9, 9, 10, 10, 11, 13, 14, 16, 17, 17, 18, 20, 21, 23, 25, 26, 28, 29, 31, 33, 35, 37, 38, 40, 43, 45, 47, 49];
  const bytes = Array.from(new TextEncoder().encode(text));

  /** The modules left for data and error correction once the function patterns are drawn. */
  const rawModules = (v: number) => {
    let n = (16 * v + 128) * v + 64;
    if (v >= 2) {
      const align = Math.floor(v / 7) + 2;
      n -= (25 * align - 10) * align - 55;
      if (v >= 7) n -= 36;
    }
    return n;
  };
  const dataCodewords = (v: number) => Math.floor(rawModules(v) / 8) - ECC[v]! * BLOCKS[v]!;

  let version = 1;
  while (4 + (version < 10 ? 8 : 16) + 8 * bytes.length > 8 * dataCodewords(version)) {
    if (++version > 40) throw new RangeError("Too long for a QR code");
  }

  // The data: mode, length, bytes, terminator, padding.
  const bits: number[] = [];
  const put = (value: number, length: number) => {
    for (let i = length - 1; i >= 0; i--) bits.push((value >>> i) & 1);
  };
  put(0b0100, 4);
  put(bytes.length, version < 10 ? 8 : 16);
  for (const byte of bytes) put(byte, 8);
  const capacity = 8 * dataCodewords(version);
  put(0, Math.min(4, capacity - bits.length));
  put(0, (8 - (bits.length % 8)) % 8);
  for (let pad = 0xec; bits.length < capacity; pad ^= 0xec ^ 0x11) put(pad, 8);
  const data: number[] = [];
  for (let i = 0; i < bits.length; i += 8) data.push(bits.slice(i, i + 8).reduce((byte, bit) => (byte << 1) | bit, 0));

  // Reed-Solomon error correction over GF(2^8) with the polynomial 0x11D.
  const multiply = (x: number, y: number) => {
    let z = 0;
    for (let i = 7; i >= 0; i--) {
      z = (z << 1) ^ ((z >>> 7) * 0x11d);
      z ^= ((y >>> i) & 1) * x;
    }
    return z;
  };
  const eccLength = ECC[version]!;
  const divisor: number[] = new Array(eccLength).fill(0);
  divisor[eccLength - 1] = 1;
  for (let i = 0, root = 1; i < eccLength; i++, root = multiply(root, 2)) {
    for (let j = 0; j < eccLength; j++) {
      divisor[j] = multiply(divisor[j]!, root);
      if (j + 1 < eccLength) divisor[j] = divisor[j]! ^ divisor[j + 1]!;
    }
  }
  const remainder = (block: number[]) => {
    const rest: number[] = new Array(eccLength).fill(0);
    for (const byte of block) {
      const factor = byte ^ rest.shift()!;
      rest.push(0);
      for (let i = 0; i < eccLength; i++) rest[i] = rest[i]! ^ multiply(divisor[i]!, factor);
    }
    return rest;
  };

  // The blocks, each with its error correction, interleaved.
  const numBlocks = BLOCKS[version]!;
  const raw = Math.floor(rawModules(version) / 8);
  const shortBlocks = numBlocks - (raw % numBlocks);
  const shortLength = Math.floor(raw / numBlocks);
  const blocks: number[][] = [];
  for (let i = 0, at = 0; i < numBlocks; i++) {
    const block = data.slice(at, at + shortLength - eccLength + (i < shortBlocks ? 0 : 1));
    at += block.length;
    const ecc = remainder(block);
    if (i < shortBlocks) block.push(0);
    blocks.push(block.concat(ecc));
  }
  const codewords: number[] = [];
  for (let i = 0; i < blocks[0]!.length; i++) {
    blocks.forEach((block, j) => {
      if (i !== shortLength - eccLength || j >= shortBlocks) codewords.push(block[i]!);
    });
  }

  // The function patterns: finders, timing, alignment, and room for the format and version bits.
  const size = 4 * version + 17;
  const modules: boolean[][] = Array.from({ length: size }, () => new Array<boolean>(size).fill(false));
  const fixed: boolean[][] = Array.from({ length: size }, () => new Array<boolean>(size).fill(false));
  const set = (x: number, y: number, dark: boolean) => {
    modules[y]![x] = dark;
    fixed[y]![x] = true;
  };
  for (let i = 0; i < size; i++) {
    set(6, i, i % 2 === 0);
    set(i, 6, i % 2 === 0);
  }
  for (const [cx, cy] of [[3, 3], [size - 4, 3], [3, size - 4]] as const) {
    for (let dy = -4; dy <= 4; dy++) {
      for (let dx = -4; dx <= 4; dx++) {
        const x = cx + dx;
        const y = cy + dy;
        const distance = Math.max(Math.abs(dx), Math.abs(dy));
        if (x >= 0 && x < size && y >= 0 && y < size) set(x, y, distance !== 2 && distance !== 4);
      }
    }
  }
  const alignments: number[] = [];
  if (version > 1) {
    const count = Math.floor(version / 7) + 2;
    const step = version === 32 ? 26 : Math.ceil((4 * version + 4) / (2 * count - 2)) * 2;
    alignments.push(6);
    for (let at = size - 7; alignments.length < count; at -= step) alignments.splice(1, 0, at);
  }
  alignments.forEach((cx, i) =>
    alignments.forEach((cy, j) => {
      const last = alignments.length - 1;
      if ((i === 0 && j === 0) || (i === 0 && j === last) || (i === last && j === 0)) return;
      for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) set(cx + dx, cy + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
    }),
  );
  const drawFormat = (mask: number) => {
    // Level M is 0b00.
    let rest = mask;
    for (let i = 0; i < 10; i++) rest = (rest << 1) ^ ((rest >>> 9) * 0x537);
    const format = ((mask << 10) | rest) ^ 0x5412;
    const bit = (i: number) => ((format >>> i) & 1) === 1;
    for (let i = 0; i <= 5; i++) set(8, i, bit(i));
    set(8, 7, bit(6));
    set(8, 8, bit(7));
    set(7, 8, bit(8));
    for (let i = 9; i < 15; i++) set(14 - i, 8, bit(i));
    for (let i = 0; i < 8; i++) set(size - 1 - i, 8, bit(i));
    for (let i = 8; i < 15; i++) set(8, size - 15 + i, bit(i));
    set(8, size - 8, true);
  };
  drawFormat(0);
  if (version >= 7) {
    let rest = version;
    for (let i = 0; i < 12; i++) rest = (rest << 1) ^ ((rest >>> 11) * 0x1f25);
    const info = (version << 12) | rest;
    for (let i = 0; i < 18; i++) {
      const dark = ((info >>> i) & 1) === 1;
      const a = size - 11 + (i % 3);
      const b = Math.floor(i / 3);
      set(a, b, dark);
      set(b, a, dark);
    }
  }

  // The codewords, in two-module columns zigzagging up and down from the bottom right.
  for (let right = size - 1, i = 0; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let vertical = 0; vertical < size; vertical++) {
      for (let j = 0; j < 2; j++) {
        const x = right - j;
        const y = ((right + 1) & 2) === 0 ? size - 1 - vertical : vertical;
        if (!fixed[y]![x] && i < codewords.length * 8) {
          modules[y]![x] = ((codewords[i >>> 3]! >>> (7 - (i & 7))) & 1) === 1;
          i++;
        }
      }
    }
  }

  // The mask with the lowest penalty.
  const masks = [
    (x: number, y: number) => (x + y) % 2 === 0,
    (_x: number, y: number) => y % 2 === 0,
    (x: number, _y: number) => x % 3 === 0,
    (x: number, y: number) => (x + y) % 3 === 0,
    (x: number, y: number) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0,
    (x: number, y: number) => ((x * y) % 2) + ((x * y) % 3) === 0,
    (x: number, y: number) => (((x * y) % 2) + ((x * y) % 3)) % 2 === 0,
    (x: number, y: number) => (((x + y) % 2) + ((x * y) % 3)) % 2 === 0,
  ];
  const applyMask = (mask: number) => {
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) if (!fixed[y]![x] && masks[mask]!(x, y)) modules[y]![x] = !modules[y]![x];
  };
  const at = (x: number, y: number, vertical: boolean) => (vertical ? modules[x]![y]! : modules[y]![x]!);
  const penalty = () => {
    let score = 0;
    let dark = 0;
    for (const vertical of [false, true]) {
      for (let y = 0; y < size; y++) {
        let run = 1;
        for (let x = 0; x < size; x++) {
          if (x > 0 && at(x, y, vertical) === at(x - 1, y, vertical)) run++;
          else run = 1;
          if (run === 5) score += 3;
          else if (run > 5) score += 1;
          // A finder-like 1:1:3:1:1 with four light modules on one side (outside the code counts as light).
          if (x + 7 <= size) {
            const pattern = [1, 0, 1, 1, 1, 0, 1].every((v, k) => at(x + k, y, vertical) === (v === 1));
            const light = (from: number) => [0, 1, 2, 3].every((k) => from + k < 0 || from + k >= size || !at(from + k, y, vertical));
            if (pattern && (light(x - 4) || light(x + 7))) score += 40;
          }
        }
      }
    }
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        if (modules[y]![x]) dark++;
        const c = modules[y]![x];
        if (x + 1 < size && y + 1 < size && c === modules[y]![x + 1] && c === modules[y + 1]![x] && c === modules[y + 1]![x + 1]) score += 3;
      }
    }
    const total = size * size;
    return score + 10 * (Math.ceil(Math.abs(dark * 20 - total * 10) / total) - 1);
  };
  let best = 0;
  let lowest = Infinity;
  for (let mask = 0; mask < 8; mask++) {
    applyMask(mask);
    drawFormat(mask);
    const score = penalty();
    if (score < lowest) {
      best = mask;
      lowest = score;
    }
    applyMask(mask);
  }
  applyMask(best);
  drawFormat(best);
  return modules;
}
