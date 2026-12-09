// SPDX-License-Identifier: AGPL-3.0-only
// No White Noise source: the web page has no counterpart in the apps. After the proof script of spike #177
// (`docs/spikes/177-bunny-page/profile-page.ts` at c37572e0 in peoples-chat/client).
//
// What the page needs of Nostr, with web-standard APIs only (BigInt and crypto.subtle), so that the same file runs on
// Node, on Bunny and in Deno: NIP-19 keys (npub, nprofile), the NIP-01 event id, and BIP-340 Schnorr signatures on
// secp256k1. Only checking: the page holds no secret key.

// --- NIP-19: npub and nprofile, in bech32 (BIP-173) ---

const CHARSET = "qpzry9x8gf2tvdw0s3jn54khce6mua7l";

function polymod(values: number[]): number {
  const gen = [0x3b6a57b2, 0x26508e6d, 0x1ea119fa, 0x3d4233dd, 0x2a1462b3];
  let chk = 1;
  for (const v of values) {
    const top = chk >> 25;
    chk = ((chk & 0x1ffffff) << 5) ^ v;
    for (let i = 0; i < 5; i++) if ((top >> i) & 1) chk ^= gen[i]!;
  }
  return chk;
}

const expand = (hrp: string) => [...[...hrp].map((c) => c.charCodeAt(0) >> 5), 0, ...[...hrp].map((c) => c.charCodeAt(0) & 31)];

function convert(data: number[], from: number, to: number, pad: boolean): number[] | undefined {
  let acc = 0;
  let bits = 0;
  const out: number[] = [];
  const max = (1 << to) - 1;
  for (const v of data) {
    acc = ((acc << from) | v) & 0xffffff;
    bits += from;
    while (bits >= to) {
      bits -= to;
      out.push((acc >> bits) & max);
    }
  }
  if (pad) {
    if (bits > 0) out.push((acc << (to - bits)) & max);
  } else if (bits >= from || ((acc << (to - bits)) & max)) {
    return undefined;
  }
  return out;
}

export const toHex = (bytes: Uint8Array | number[]) => Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");

export function fromHex(value: string): Uint8Array {
  if (!/^(?:[0-9a-f]{2})*$/.test(value)) throw new Error("not lowercase hex");
  return Uint8Array.from(value.match(/../g) ?? [], (h) => parseInt(h, 16));
}

/** The longest key the page reads: an nprofile with a few relay hints. Longer ones are not links people share. */
export const MAX_KEY_LENGTH = 1000;

/**
 * The public key (hex) in an npub or nprofile, or nothing when it is not a valid one. An nprofile's relay hints are
 * dropped, as the app drops them (`src/features/lock/links.ts`): the page asks its own relays, and a link cannot make
 * the page connect to a host of the link's choosing.
 */
export function decodeKey(value: string): { pubkey: string } | undefined {
  if (value.length > MAX_KEY_LENGTH || value !== value.toLowerCase()) return undefined;
  const at = value.lastIndexOf("1");
  if (at < 1) return undefined;
  const hrp = value.slice(0, at);
  const data = [...value.slice(at + 1)].map((c) => CHARSET.indexOf(c));
  if (data.some((d) => d < 0) || data.length < 6 || polymod([...expand(hrp), ...data]) !== 1) return undefined;
  const bytes = convert(data.slice(0, -6), 5, 8, false);
  if (!bytes) return undefined;
  if (hrp === "npub") return bytes.length === 32 ? { pubkey: toHex(bytes) } : undefined;
  if (hrp !== "nprofile") return undefined;
  for (let i = 0; i + 2 <= bytes.length; ) {
    const type = bytes[i]!;
    const length = bytes[i + 1]!;
    const field = bytes.slice(i + 2, i + 2 + length);
    if (field.length !== length) return undefined;
    // NIP-19: the first special (type 0) is the key.
    if (type === 0) return length === 32 ? { pubkey: toHex(field) } : undefined;
    i += 2 + length;
  }
  return undefined;
}

function encode(hrp: string, bytes: number[]): string {
  const data = convert(bytes, 8, 5, true)!;
  const mod = polymod([...expand(hrp), ...data, 0, 0, 0, 0, 0, 0]) ^ 1;
  const checksum = [0, 1, 2, 3, 4, 5].map((i) => (mod >> (5 * (5 - i))) & 31);
  return `${hrp}1${[...data, ...checksum].map((d) => CHARSET[d]).join("")}`;
}

export const encodeNpub = (pubkey: string) => encode("npub", [...fromHex(pubkey)]);

/** An nprofile with the key and the given relay hints (TLV types 0 and 1). */
export function encodeNprofile(pubkey: string, relays: string[] = []): string {
  const tlv = [0, 32, ...fromHex(pubkey)];
  for (const relay of relays) {
    const bytes = [...new TextEncoder().encode(relay)];
    tlv.push(1, bytes.length, ...bytes);
  }
  return encode("nprofile", tlv);
}

// --- NIP-01 events ---

export type NostrEvent = { id: string; pubkey: string; created_at: number; kind: number; tags: string[][]; content: string; sig: string };

export async function sha256(data: Uint8Array): Promise<Uint8Array> {
  return new Uint8Array(await crypto.subtle.digest("SHA-256", data as Uint8Array<ArrayBuffer>));
}

/** NIP-01: the SHA-256 of `[0, pubkey, created_at, kind, tags, content]`, serialised as JSON.stringify does. */
export async function eventId(event: Omit<NostrEvent, "id" | "sig">): Promise<string> {
  const serial = JSON.stringify([0, event.pubkey, event.created_at, event.kind, event.tags, event.content]);
  return toHex(await sha256(new TextEncoder().encode(serial)));
}

const isHex = (value: unknown, length: number): value is string => typeof value === "string" && value.length === length && /^[0-9a-f]+$/.test(value);

/** Whether `value` is a well-formed event whose id is its content's hash and whose signature is its author's. */
export async function verifyEvent(value: unknown): Promise<boolean> {
  const event = value as Partial<NostrEvent> | null;
  if (typeof event !== "object" || event === null) return false;
  if (!isHex(event.id, 64) || !isHex(event.pubkey, 64) || !isHex(event.sig, 128)) return false;
  if (!Number.isSafeInteger(event.created_at) || !Number.isSafeInteger(event.kind) || typeof event.content !== "string") return false;
  if (!Array.isArray(event.tags) || !event.tags.every((tag) => Array.isArray(tag) && tag.every((part) => typeof part === "string"))) return false;
  if ((await eventId(event as NostrEvent)) !== event.id) return false;
  return schnorrVerify(fromHex(event.sig), fromHex(event.id), fromHex(event.pubkey));
}

// --- secp256k1 and BIP-340 ---

export const P = 0xfffffffffffffffffffffffffffffffffffffffffffffffffffffffefffffc2fn;
export const N = 0xfffffffffffffffffffffffffffffffebaaedce6af48a03bbfd25e8cd0364141n;
const GX = 0x79be667ef9dcbbac55a06295ce870b07029bfcdb2dce28d959f2815b16f81798n;
const GY = 0x483ada7726a3c4655da4fbfc0e1108a8fd17b448a68554199c47d08ffb10d4b8n;

const mod = (a: bigint, m = P) => ((a % m) + m) % m;

function pow(base: bigint, exponent: bigint, m = P): bigint {
  let result = 1n;
  let b = mod(base, m);
  for (let e = exponent; e > 0n; e >>= 1n) {
    if (e & 1n) result = (result * b) % m;
    b = (b * b) % m;
  }
  return result;
}

/** A point in Jacobian coordinates (x = X/Z², y = Y/Z³); Z = 0 is the point at infinity. */
type Point = { x: bigint; y: bigint; z: bigint };
const INFINITY: Point = { x: 0n, y: 1n, z: 0n };
export const G: Point = { x: GX, y: GY, z: 1n };

function double(p: Point): Point {
  if (p.z === 0n || p.y === 0n) return INFINITY;
  const a = mod(p.x * p.x);
  const b = mod(p.y * p.y);
  const c = mod(b * b);
  const d = mod(2n * (mod((p.x + b) * (p.x + b)) - a - c));
  const e = mod(3n * a);
  const f = mod(e * e);
  const x = mod(f - 2n * d);
  return { x, y: mod(e * (d - x) - 8n * c), z: mod(2n * p.y * p.z) };
}

function add(p: Point, q: Point): Point {
  if (p.z === 0n) return q;
  if (q.z === 0n) return p;
  const z1z1 = mod(p.z * p.z);
  const z2z2 = mod(q.z * q.z);
  const u1 = mod(p.x * z2z2);
  const u2 = mod(q.x * z1z1);
  const s1 = mod(p.y * q.z * z2z2);
  const s2 = mod(q.y * p.z * z1z1);
  if (u1 === u2) return s1 === s2 ? double(p) : INFINITY;
  const h = mod(u2 - u1);
  const i = mod(4n * h * h);
  const j = mod(h * i);
  const r = mod(2n * (s2 - s1));
  const v = mod(u1 * i);
  const x = mod(r * r - j - 2n * v);
  return { x, y: mod(r * (v - x) - 2n * s1 * j), z: mod((mod((p.z + q.z) * (p.z + q.z)) - z1z1 - z2z2) * h) };
}

export function multiply(k: bigint, p: Point): Point {
  let result = INFINITY;
  for (let i = BigInt(k.toString(2).length - 1); i >= 0n; i--) {
    result = double(result);
    if ((k >> i) & 1n) result = add(result, p);
  }
  return result;
}

export function affine(p: Point): { x: bigint; y: bigint } | undefined {
  if (p.z === 0n) return undefined;
  const zinv = pow(p.z, P - 2n);
  const zinv2 = mod(zinv * zinv);
  return { x: mod(p.x * zinv2), y: mod(p.y * zinv2 * zinv) };
}

/** BIP-340 lift_x: the point with x-coordinate `x` and an even y, or nothing. */
function liftX(x: bigint): Point | undefined {
  if (x >= P) return undefined;
  const c = mod(x * x * x + 7n);
  const y = pow(c, (P + 1n) / 4n);
  if (mod(y * y) !== c) return undefined;
  return { x, y: y % 2n === 0n ? y : P - y, z: 1n };
}

export const toBigInt = (bytes: Uint8Array) => (bytes.length ? BigInt(`0x${toHex(bytes)}`) : 0n);
export const toBytes32 = (value: bigint) => fromHex(value.toString(16).padStart(64, "0"));

export async function taggedHash(tag: string, ...parts: Uint8Array[]): Promise<Uint8Array> {
  const tagHash = await sha256(new TextEncoder().encode(tag));
  const length = parts.reduce((sum, part) => sum + part.length, 0);
  const data = new Uint8Array(64 + length);
  data.set(tagHash, 0);
  data.set(tagHash, 32);
  let at = 64;
  for (const part of parts) {
    data.set(part, at);
    at += part.length;
  }
  return sha256(data);
}

/** BIP-340 Verify(pk, m, sig), for a 32-byte message. */
export async function schnorrVerify(sig: Uint8Array, message: Uint8Array, publicKey: Uint8Array): Promise<boolean> {
  if (sig.length !== 64 || message.length !== 32 || publicKey.length !== 32) return false;
  const point = liftX(toBigInt(publicKey));
  if (!point) return false;
  const r = toBigInt(sig.subarray(0, 32));
  const s = toBigInt(sig.subarray(32));
  if (r >= P || s >= N) return false;
  const e = mod(toBigInt(await taggedHash("BIP0340/challenge", sig.subarray(0, 32), publicKey, message)), N);
  // R = s·G − e·P
  const negated: Point = { x: point.x, y: P - point.y, z: 1n };
  const result = affine(add(multiply(s, G), multiply(e, negated)));
  return result !== undefined && result.y % 2n === 0n && result.x === r;
}
