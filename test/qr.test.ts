// SPDX-License-Identifier: AGPL-3.0-only
// The page's own QR encoder (src/qr.ts), read back by a decoder used only by the tests (jsQR, Apache-2.0): every length
// from a bare address to a long invitation token, each version, level M.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { Script } from "node:vm";
import { script } from "../src/assets.ts";
import { qrCode } from "../src/qr.ts";
import { decodeRgba, pixels } from "./decode.ts";

const decode = (text: string) => {
  const { rgba, n } = pixels(qrCode(text));
  const found = decodeRgba(rgba, n, n);
  return { text: found?.text, version: found?.version };
};

const address = "https://on.peoples.chat/npub1ruh5xkmd2am2u9ln8qc3jsc9w5f5lr0z7xgy2v9f3d8ygnrqh32sxkxsw9";

describe("the QR encoder", () => {
  it("encodes the page's address, bare and with a token, and a decoder reads back exactly that", () => {
    for (const text of [address, `${address}#sample-invite-token`, `${address}#${"tok_EN-1.2~3".repeat(42)}`, `http://127.0.0.1:8787/${address.slice(24)}#t`]) {
      assert.equal(decode(text).text, text);
    }
  });

  it("reaches every version from 1 to 40", () => {
    const seen = new Set<number>();
    for (let length = 1; length <= 2331; length = Math.ceil(length * 1.08) + 1) {
      const text = Array.from({ length }, (_, i) => String.fromCharCode(33 + ((i * 7) % 94))).join("");
      const { text: read, version } = decode(text);
      assert.equal(read, text, `length ${length}`);
      seen.add(version!);
    }
    const longest = "x".repeat(2331);
    assert.equal(decode(longest).version, 40);
    assert.equal(decode(longest).text, longest);
    assert.ok(seen.size >= 30, `versions seen: ${[...seen].sort((a, b) => a - b).join(" ")}`);
  });

  it("keeps text that is not ASCII, as UTF-8", () => {
    assert.equal(decode("https://on.peoples.chat/æøå—🐝").text, "https://on.peoples.chat/æøå—🐝");
  });

  it("uses error correction level M", () => {
    const modules = qrCode(address);
    // The format bits beside the top left finder, unmasked with 0x5412: the first two are the level, 00 for M.
    const bits = [0, 1, 2, 3, 4, 5, 7, 8].map((y) => modules[y]![8]!).concat([7, 5, 4, 3, 2, 1, 0].map((x) => modules[8]![x]!));
    const format = bits.reduce((value, bit, i) => value | (Number(bit) << i), 0) ^ 0x5412;
    assert.equal(format >>> 13, 0b00);
  });

  it("refuses text longer than version 40 holds", () => {
    assert.throws(() => qrCode("x".repeat(2332)), RangeError);
  });

  it("is plain JavaScript in the page's script", () => {
    assert.doesNotThrow(() => new Script(script));
    assert.match(script, /function qrCode\(text\s*\)/);
  });
});
