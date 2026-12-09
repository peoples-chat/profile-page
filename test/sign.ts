// SPDX-License-Identifier: AGPL-3.0-only
// For the tests only: BIP-340 signing, so that the tests can put real, signed profiles on their relay. The page itself
// never signs and holds no secret key.
import { affine, eventId, G, multiply, N, type NostrEvent, taggedHash, toBigInt, toBytes32, toHex } from "../src/nostr.ts";

/** The x-only public key (hex) of a secret key. */
export function publicKey(secret: bigint): string {
  return toHex(toBytes32(affine(multiply(secret, G))!.x));
}

/** BIP-340 Sign(sk, m, a). */
export async function schnorrSign(secret: bigint, message: Uint8Array, aux: Uint8Array = new Uint8Array(32)): Promise<Uint8Array> {
  const point = affine(multiply(secret, G))!;
  const d = point.y % 2n === 0n ? secret : N - secret;
  const t = toBigInt(await taggedHash("BIP0340/aux", aux)) ^ d;
  const px = toBytes32(point.x);
  const k0 = toBigInt(await taggedHash("BIP0340/nonce", toBytes32(t), px, message)) % N;
  if (k0 === 0n) throw new Error("bad nonce");
  const r = affine(multiply(k0, G))!;
  const k = r.y % 2n === 0n ? k0 : N - k0;
  const rx = toBytes32(r.x);
  const e = toBigInt(await taggedHash("BIP0340/challenge", rx, px, message)) % N;
  const sig = new Uint8Array(64);
  sig.set(rx, 0);
  sig.set(toBytes32((k + e * d) % N), 32);
  return sig;
}

/** A signed kind-0 profile of `secret`, with `content` as its JSON. */
export async function profileEvent(secret: bigint, content: unknown, createdAt = 1_765_000_000): Promise<NostrEvent> {
  const unsigned = { pubkey: publicKey(secret), created_at: createdAt, kind: 0, tags: [] as string[][], content: typeof content === "string" ? content : JSON.stringify(content) };
  const id = await eventId(unsigned);
  const sig = await schnorrSign(secret, Uint8Array.from(id.match(/../g)!, (h) => parseInt(h, 16)));
  return { ...unsigned, id, sig: toHex(sig) };
}
