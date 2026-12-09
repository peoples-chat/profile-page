// SPDX-License-Identifier: AGPL-3.0-only
// The profile fields, as whitenoise-ios `ContentSanitizer.swift` cleans them (and its tests, `ContentSanitizerTests`).
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { displayName, imageURL, initials, multilineText } from "../src/profile.ts";

describe("ContentSanitizer, translated", () => {
  it("names: one line, no controls, bidi or invisible characters, at most 80 characters", () => {
    assert.equal(displayName("  Emil\n\tDahl  "), "Emil Dahl");
    assert.equal(displayName("‮Emil​‍"), "Emil");
    assert.equal(displayName("\u0007ㅤ"), undefined);
    assert.equal(displayName("a".repeat(100)), "a".repeat(80));
    // Counted in graphemes; a zero-width joiner is a format character, which names lose, as in White Noise.
    assert.equal(displayName("👍🏽".repeat(81)), "👍🏽".repeat(80));
    assert.equal(displayName("👨‍👩‍👧"), "👨👩👧");
    assert.equal(displayName(42), undefined);
  });

  it("about: keeps lines, at most one blank line in a row, at most 1000 characters", () => {
    assert.equal(multilineText("one\r\ntwo\r\r\r\rthree\u0000"), "one\ntwo\n\nthree");
    assert.equal(multilineText("x".repeat(1200))!.length, 1000);
    assert.equal(multilineText("   "), undefined);
  });

  it("photos: https on a public host and the standard port, nothing else", () => {
    assert.equal(imageURL("https://blossom.example/a.png")?.href, "https://blossom.example/a.png");
    for (const bad of [
      "http://blossom.example/a.png",
      "data:image/png;base64,AAAA",
      "javascript:alert(1)",
      "https://user:pw@blossom.example/a.png",
      "https://blossom.example:8443/a.png",
      "https://localhost/a.png",
      "https://127.0.0.1/a.png",
      "https://0x7f.1/a.png",
      "https://2130706433/a.png",
      "https://10.1.2.3/a.png",
      "https://192.168.1.1/a.png",
      "https://169.254.169.254/latest",
      "https://100.64.0.1/a.png",
      "https://[::1]/a.png",
      "https://[::ffff:127.0.0.1]/a.png",
      "https://[fd00::1]/a.png",
      "https://[fe80::1]/a.png",
      "https://[2002:7f00:1::]/a.png",
      `https://blossom.example/${"a".repeat(2100)}`,
    ]) {
      assert.equal(imageURL(bad), undefined, bad);
    }
    assert.equal(imageURL("https://[2606:4700::1111]/a.png")?.hostname, "[2606:4700::1111]");
    assert.equal(imageURL("http://127.0.0.1:9/a.png", { allowHttp: true })?.port, "9");
  });

  it("initials for the placeholder", () => {
    assert.equal(initials("Emil Dahl"), "ED");
    assert.equal(initials("émile"), "É");
    assert.equal(initials("(Sofie) Lund Berg"), "SL");
    assert.equal(initials(undefined), "");
  });
});
