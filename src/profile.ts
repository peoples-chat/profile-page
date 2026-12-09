// SPDX-License-Identifier: AGPL-3.0-only
// Translated from whitenoise-ios `Shared/ContentSanitizer.swift` (displayName, multilineText, imageURL and the host
// checks): a profile's fields are someone else's text, and the page shows them as plain text, never as markup or links.
// The parsing of the kind-0 event is after `parseProfile` in the proof script of spike #177.
import type { NostrEvent } from "./nostr.ts";

export type Profile = { name?: string; about?: string; picture?: string };

export const MAX_NAME = 80;
export const MAX_ABOUT = 1000;
const MAX_IMAGE_URL = 2048;
const SCALAR_BUDGET = 8;

/** ContentSanitizer.keepsTextScalar: no controls other than \n \t \r, no bidi marks, zero-width space, BOM or separators. */
// Built from strings with escaped escapes: Node's type stripping writes the line separator's escape in a regex literal
// out as the raw character, which ends the literal (and a comment).
const UNSAFE = new RegExp("[\\p{Cc}\\u200e\\u200f\\u202a-\\u202e\\u2066-\\u2069\\u061c\\u200b\\ufeff\\u2028\\u2029]", "gu");
const SAFE_WHITESPACE = /[\n\t\r]/;
/** ContentSanitizer.isInvisibleFormat: the Cf category and invisible letters and blanks. */
const INVISIBLE = new RegExp("[\\p{Cf}\\u115f\\u1160\\u3164\\uffa0\\u2800]", "gu");

const stripUnsafe = (value: string) => value.replace(UNSAFE, (c) => (SAFE_WHITESPACE.test(c) ? c : ""));

const segmenter = new Intl.Segmenter(undefined, { granularity: "grapheme" });

/** ContentSanitizer.boundedPrefix: at most `max` graphemes, and at most 8 scalars per grapheme. */
function boundedPrefix(value: string, max: number): string {
  let out = "";
  let count = 0;
  for (const { segment } of segmenter.segment(value)) {
    if (count++ === max) break;
    out += segment;
  }
  const scalars = Array.from(out);
  return scalars.length > max * SCALAR_BUDGET ? scalars.slice(0, max * SCALAR_BUDGET).join("") : out;
}

/** ContentSanitizer.singleLine. */
export function singleLine(raw: unknown, max: number): string | undefined {
  if (typeof raw !== "string") return undefined;
  const collapsed = stripUnsafe(raw).split(/\s+/u).filter(Boolean).join(" ");
  return collapsed ? boundedPrefix(collapsed, max) : undefined;
}

/** ContentSanitizer.displayName (visibleSingleLine). */
export function displayName(raw: unknown): string | undefined {
  const collapsed = singleLine(raw, MAX_NAME);
  const stripped = collapsed?.replace(INVISIBLE, "");
  return stripped ? boundedPrefix(stripped, MAX_NAME) : undefined;
}

/** ContentSanitizer.multilineText: newlines kept, runs of blank lines clamped, trimmed. */
export function multilineText(raw: unknown, max = MAX_ABOUT): string | undefined {
  if (typeof raw !== "string") return undefined;
  const cleaned = stripUnsafe(raw)
    .replace(/\r\n|\r/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  return cleaned ? boundedPrefix(cleaned, max) : undefined;
}

/** ContentSanitizer.imageURL: https with a public host and the standard port, no credentials. */
export function imageURL(raw: unknown, { allowHttp = false } = {}): URL | undefined {
  if (typeof raw !== "string") return undefined;
  const trimmed = raw.trim();
  if (!trimmed || new TextEncoder().encode(trimmed).length > MAX_IMAGE_URL) return undefined;
  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    return undefined;
  }
  // Only tests and local runs, which serve photos from this machine, pass allowHttp; they skip the host checks too.
  if (allowHttp && url.protocol === "http:") return url;
  if (url.protocol !== "https:" || url.username || url.password || !url.hostname) return undefined;
  if (url.port && url.port !== "443") return undefined;
  return isNonPublicHost(url.hostname) ? undefined : url;
}

/**
 * ContentSanitizer.isNonPublicHost, on the host as the URL parser leaves it: WHATWG URL parsing already turns every
 * legacy IPv4 spelling (`0x7f.1`, `2130706433`) into dotted decimal and IPv6 into hex groups in brackets.
 */
export function isNonPublicHost(host: string): boolean {
  const canonical = host.replace(/^\[|\]$/g, "").toLowerCase().replace(/\.+$/, "");
  if (!canonical || canonical === "localhost" || canonical.endsWith(".localhost")) return true;
  const v4 = ipv4Octets(canonical);
  if (v4) return isNonPublicIPv4(v4);
  if (canonical.includes(":")) {
    const bytes = ipv6Bytes(canonical);
    return bytes ? isNonPublicIPv6(bytes) : true;
  }
  return false;
}

function ipv4Octets(host: string): number[] | undefined {
  const pieces = host.split(".");
  if (pieces.length !== 4 || !pieces.every((p) => /^(0|[1-9]\d{0,2})$/.test(p) && Number(p) <= 255)) return undefined;
  return pieces.map(Number);
}

function isNonPublicIPv4(o: number[]): boolean {
  const [a, b, c] = o as [number, number, number, number];
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  if (a === 192 && b === 0 && c === 0) return true;
  if (a === 192 && ((b === 0 && c === 2) || (b === 88 && c === 99))) return true;
  if (a === 198 && (b === 18 || b === 19 || (b === 51 && c === 100))) return true;
  if (a === 203 && b === 0 && c === 113) return true;
  return a >= 224;
}

function ipv6Bytes(host: string): number[] | undefined {
  const halves = host.split("::");
  if (halves.length > 2) return undefined;
  const groups = (part: string | undefined) => (part ? part.split(":") : []);
  const head = groups(halves[0]);
  const tail = groups(halves[1]);
  const missing = 8 - head.length - tail.length;
  if (halves.length === 1 ? missing !== 0 : missing < 1) return undefined;
  const all = [...head, ...Array<string>(halves.length === 2 ? missing : 0).fill("0"), ...tail];
  if (!all.every((g) => /^[0-9a-f]{1,4}$/.test(g))) return undefined;
  return all.flatMap((g) => {
    const value = parseInt(g, 16);
    return [value >> 8, value & 0xff];
  });
}

type Prefix = { bytes: number[]; length: number };
const prefix = (address: string, length: number): Prefix => ({ bytes: ipv6Bytes(address)!, length });
const matches = (p: Prefix, address: number[]) => {
  const whole = Math.floor(p.length / 8);
  for (let i = 0; i < whole; i++) if (address[i] !== p.bytes[i]) return false;
  const rest = p.length % 8;
  if (!rest) return true;
  const mask = (0xff << (8 - rest)) & 0xff;
  return (address[whole]! & mask) === (p.bytes[whole]! & mask);
};
const NON_GLOBAL = [
  prefix("fec0::", 10),
  prefix("100::", 64),
  prefix("100:0:0:1::", 64),
  prefix("3fff::", 20),
  prefix("5f00::", 16),
  prefix("64:ff9b:1::", 48),
  prefix("2001:db8::", 32),
  prefix("2001::", 23),
];
const GLOBAL_EXCEPTIONS = [
  prefix("2001::", 32),
  prefix("2001:1::1", 128),
  prefix("2001:1::2", 128),
  prefix("2001:1::3", 128),
  prefix("2001:3::", 32),
  prefix("2001:4:112::", 48),
  prefix("2001:20::", 28),
  prefix("2001:30::", 28),
];

function isNonPublicIPv6(b: number[]): boolean {
  const zero = (from: number, to: number) => b.slice(from, to).every((x) => x === 0);
  if (NON_GLOBAL.some((p) => matches(p, b)) && !GLOBAL_EXCEPTIONS.some((p) => matches(p, b))) return true;
  if (zero(0, 16)) return true;
  if (zero(0, 15) && b[15] === 1) return true;
  if (zero(0, 10) && b[10] === 0xff && b[11] === 0xff) return isNonPublicIPv4(b.slice(12));
  if (zero(0, 8) && b[8] === 0xff && b[9] === 0xff && b[10] === 0 && b[11] === 0) return isNonPublicIPv4(b.slice(12));
  if (b[0] === 0 && b[1] === 0x64 && b[2] === 0xff && b[3] === 0x9b && zero(4, 12)) return isNonPublicIPv4(b.slice(12));
  if (zero(0, 12)) return isNonPublicIPv4(b.slice(12));
  if (b[0] === 0xff) return true;
  if (b[0] === 0x20 && b[1] === 0x02) return isNonPublicIPv4(b.slice(2, 6));
  if (b[0] === 0x20 && b[1] === 0x01 && b[2] === 0 && b[3] === 0) {
    return isNonPublicIPv4(b.slice(4, 8)) || isNonPublicIPv4(b.slice(12, 16).map((x) => x ^ 0xff));
  }
  return (b[0]! & 0xfe) === 0xfc || (b[0] === 0xfe && (b[1]! & 0xc0) === 0x80);
}

/** The profile in a kind-0 event: `display_name`, else `name`, the about text and a public https picture. */
export function parseProfile(event: NostrEvent | undefined, options: { allowHttp?: boolean } = {}): Profile {
  if (!event) return {};
  let raw: Record<string, unknown>;
  try {
    const parsed: unknown = JSON.parse(event.content);
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return {};
    raw = parsed as Record<string, unknown>;
  } catch {
    return {};
  }
  return {
    name: displayName(raw.display_name) ?? displayName(raw.name),
    about: multilineText(raw.about),
    picture: imageURL(raw.picture, options)?.href,
  };
}

/** The first word of a name, for "You land in your chat with Emil". */
export const firstName = (name: string) => name.split(" ")[0]!;

/** Up to two initials, for the round placeholder when there is no photo. */
export function initials(name: string | undefined): string {
  if (!name) return "";
  return name
    .split(" ")
    .map((word) => word.replace(/^[^\p{L}\p{N}]+/u, ""))
    .filter(Boolean)
    .slice(0, 2)
    .map((word) => [...segmenter.segment(word)][0]!.segment)
    .join("")
    .toUpperCase();
}
