// SPDX-License-Identifier: AGPL-3.0-only
// The page's Nostr code: keys, event ids and signatures.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { decodeKey, encodeNprofile, encodeNpub, eventId, fromHex, schnorrVerify, toHex, verifyEvent } from "../src/nostr.ts";
import { profileEvent, publicKey, schnorrSign } from "./sign.ts";

describe("BIP-340", () => {
  // From BIP-340's test-vectors.csv, rows 0 and 1.
  const vectors = [
    {
      secret: 3n,
      pubkey: "f9308a019258c31049344f85f89d5229b531c845836f99b08601f113bce036f9",
      aux: "0000000000000000000000000000000000000000000000000000000000000000",
      message: "0000000000000000000000000000000000000000000000000000000000000000",
      sig: "e907831f80848d1069a5371b402410364bdf1c5f8307b0084c55f1ce2dca821525f66a4a85ea8b71e482a74f382d2ce5ebeee8fdb2172f477df4900d310536c0",
    },
    {
      secret: 0xb7e151628aed2a6abf7158809cf4f3c762e7160f38b4da56a784d9045190cfefn,
      pubkey: "dff1d77f2a671c5f36183726db2341be58feae1da2deced843240f7b502ba659",
      aux: "0000000000000000000000000000000000000000000000000000000000000001",
      message: "243f6a8885a308d313198a2e03707344a4093822299f31d0082efa98ec4e6c89",
      sig: "6896bd60eeae296db48a229ff71dfe071bde413e6d43f917dc8dcf8c78de33418906d11ac976abccb20b091292bff4ea897efcb639ea871cfa95f6de339e4b0a",
    },
  ];

  it("signs and checks BIP-340's test vectors", async () => {
    for (const v of vectors) {
      assert.equal(publicKey(v.secret), v.pubkey);
      assert.equal(toHex(await schnorrSign(v.secret, fromHex(v.message), fromHex(v.aux))), v.sig);
      assert.equal(await schnorrVerify(fromHex(v.sig), fromHex(v.message), fromHex(v.pubkey)), true);
    }
  });

  it("refuses a changed message, signature or key", async () => {
    const v = vectors[1]!;
    const flip = (hex: string, at: number) => fromHex(hex.slice(0, at) + (hex[at] === "0" ? "1" : "0") + hex.slice(at + 1));
    assert.equal(await schnorrVerify(fromHex(v.sig), flip(v.message, 5), fromHex(v.pubkey)), false);
    assert.equal(await schnorrVerify(flip(v.sig, 70), fromHex(v.message), fromHex(v.pubkey)), false);
    assert.equal(await schnorrVerify(flip(v.sig, 3), fromHex(v.message), fromHex(v.pubkey)), false);
    assert.equal(await schnorrVerify(fromHex(v.sig), fromHex(v.message), fromHex(vectors[0]!.pubkey)), false);
    // A key that is not on the curve (BIP-340 row 5) and an s at or above the group order.
    assert.equal(await schnorrVerify(fromHex(v.sig), fromHex(v.message), fromHex("eefdea4cdb677750a420fee807eacf21eb9898ae79b9768766e4faa04a2d4a34")), false);
    assert.equal(await schnorrVerify(fromHex(v.sig.slice(0, 64) + "f".repeat(64)), fromHex(v.message), fromHex(v.pubkey)), false);
  });
});

describe("events", () => {
  it("checks a profile's id and signature, and nothing else passes", async () => {
    const event = await profileEvent(7n, { name: "emil" });
    assert.equal(event.id, await eventId(event));
    assert.equal(await verifyEvent(event), true);
    assert.equal(await verifyEvent({ ...event, content: '{"name":"mallory"}' }), false);
    assert.equal(await verifyEvent({ ...event, created_at: event.created_at + 1 }), false);
    const other = await profileEvent(8n, { name: "emil" });
    assert.equal(await verifyEvent({ ...event, sig: other.sig }), false);
    assert.equal(await verifyEvent({ ...other, pubkey: event.pubkey }), false);
    for (const bad of [null, "x", {}, { ...event, tags: [[1]] }, { ...event, id: event.id.toUpperCase() }]) assert.equal(await verifyEvent(bad), false);
  });
});

describe("NIP-19", () => {
  const pubkey = "3bf0c63fcb93463407af97a5e5ee64fa883d107ef9e558472c4eb9aaaefa459d";
  const npub = "npub180cvv07tjdrrgpa0j7j7tmnyl2yr6yr7l8j4s3evf6u64th6gkwsyjh6w6";

  it("reads NIP-19's own example and writes it back", () => {
    assert.deepEqual(decodeKey(npub), { pubkey });
    assert.equal(encodeNpub(pubkey), npub);
    const nprofile = "nprofile1qqsrhuxx8l9ex335q7he0f09aej04zpazpl0ne2cgukyawd24mayt8gpp4mhxue69uhhytnc9e3k7mgpz4mhxue69uhkg6nzv9ejuumpv34kytnrdaksjlyr9p";
    assert.deepEqual(decodeKey(nprofile), { pubkey });
  });

  it("drops an nprofile's relay hints", () => {
    const nprofile = encodeNprofile(pubkey, ["wss://relay.example.com"]);
    assert.deepEqual(decodeKey(nprofile), { pubkey });
  });

  it("refuses what is not a key", () => {
    for (const bad of [
      npub.slice(0, -1) + (npub.endsWith("q") ? "p" : "q"),
      npub.toUpperCase(),
      "nsec180cvv07tjdrrgpa0j7j7tmnyl2yr6yr7l8j4s3evf6u64th6gkwsyjh6w6",
      encodeNprofile(pubkey).replace(/.$/, "x"),
      "npub1",
      "npub1" + "q".repeat(2000),
    ]) {
      assert.equal(decodeKey(bad), undefined, bad);
    }
  });
});
