// SPDX-License-Identifier: AGPL-3.0-only
// No White Noise source: the web page has no counterpart in the apps. After `handle` in the proof script of spike #177.
//
// GET /npub1…, /nprofile1…   the profile page: asks relays for the kind-0 profile, answers HTML with Open Graph tags
// GET /npub1…/photo          the profile photo, fetched by the page so that visitors never contact the photo's host
// GET /.well-known/…         the files that let the apps claim on.peoples.chat links, once their variables are set
// GET /page.<version>.css, /page.<version>.js, /favicon.<version>.svg   the page's files under names that change with
//                            their content, cached for a year; /page.css, /page.js, /favicon.svg and an old version
//                            are the current file, cached for an hour
// GET /privacy               the privacy and terms note, linked from the foot of both faces (#372)
// GET /, /index.html         301 to peoples.chat (ROOT_REDIRECT)
// anything over plain http   301 to the same address on https, once PUBLIC_ORIGIN is https
//
// It stores nothing. Profiles are kept in memory for a few minutes, for as long as the process lives; a cache in front
// (Cache-Control below) does the real caching. Only web-standard APIs (fetch, WebSocket, Request, Response).
import { type PageFile, pageFiles, splitVersion, versionedPath, versionOf } from "./assets.ts";
import { type Config, configFromEnv } from "./config.ts";
import { PRIVACY_PATH, renderPage, renderPrivacy } from "./html.ts";
import { decodeKey, encodeNpub } from "./nostr.ts";
import { imageURL, parseProfile } from "./profile.ts";
import { type Lookup, lookUp } from "./relays.ts";
import { en } from "./strings.ts";

export type Handler = (req: Request) => Promise<Response>;

const FOUND_TTL_MS = 5 * 60_000;
const MISSING_TTL_MS = 30_000;
const MAX_CACHED = 1000;
const PHOTO_MAX_BYTES = 2_000_000;
const PHOTO_TIMEOUT_MS = 3000;
const PHOTO_MAX_REDIRECTS = 3;
const PHOTO_TYPES = /^image\/(jpeg|png|webp|gif|avif)$/;
const KEY_PATH = /^\/((?:npub1|nprofile1)[02-9ac-hj-np-z]+)(\/photo)?$/;

const PAGE_CSP = "default-src 'none'; img-src 'self'; style-src 'self'; script-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";
/** The privacy note has no script. */
const NOTE_CSP = "default-src 'none'; img-src 'self'; style-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";

export function createHandler(config: Config, files: readonly PageFile[] = pageFiles): Handler {
  // Each file's version, from its content, once, when the page starts (crypto.subtle is asynchronous).
  const versioned = Promise.all(files.map(async (file) => ({ ...file, version: await versionOf(file.body) })));
  const cache = new Map<string, { at: number; lookup: Lookup }>();
  const pending = new Map<string, Promise<Lookup>>();

  /** One lookup per key at a time, and a recent answer from memory. */
  const profileOf = async (pubkey: string): Promise<Lookup> => {
    const hit = cache.get(pubkey);
    if (hit && Date.now() - hit.at < (hit.lookup.event ? FOUND_TTL_MS : MISSING_TTL_MS)) return hit.lookup;
    const running = pending.get(pubkey);
    if (running) return running;
    const lookup = lookUp(pubkey, config.relays, { timeoutMs: config.timeoutMs, graceMs: 300 }).finally(() => pending.delete(pubkey));
    pending.set(pubkey, lookup);
    const result = await lookup;
    cache.delete(pubkey);
    cache.set(pubkey, { at: Date.now(), lookup: result });
    if (cache.size > MAX_CACHED) cache.delete(cache.keys().next().value!);
    return result;
  };

  return async (req) => {
    const response = await route(req);
    return req.method === "HEAD" ? new Response(null, { status: response.status, headers: response.headers }) : response;
  };

  async function route(req: Request): Promise<Response> {
    if (req.method !== "GET" && req.method !== "HEAD") return text(405, en.onlyGet, { Allow: "GET, HEAD" });
    const url = new URL(req.url);
    // The page has no home of its own: its root leads to peoples.chat, in one step even from plain http.
    if (url.pathname === "/" || url.pathname === "/index.html") return redirect(config.rootRedirect);
    if (config.origin.startsWith("https://") && schemeOf(req, url) === "http") {
      // Same host (without a port, which belonged to http), path and query. The part after # is not here: browsers
      // never send it, and keep it across the redirect themselves.
      const secure = new URL(url);
      secure.protocol = "https:";
      secure.port = "";
      secure.hash = "";
      return redirect(secure.href, { Vary: "X-Forwarded-Proto" });
    }
    switch (url.pathname) {
      case "/.well-known/assetlinks.json":
        return wellKnown(assetLinks(config));
      case "/.well-known/apple-app-site-association":
        return wellKnown(appleAssociation(config));
    }
    const assets = await versioned;
    const plain = assets.find((file) => file.path === url.pathname);
    if (plain) return asset(plain.body, plain.type, ASSET_CACHE);
    const named = splitVersion(url.pathname);
    const file = named && assets.find((file) => file.path === named.path);
    // Only the current version is the same forever. An old or made-up one gets the current file, briefly: a page
    // cached before a deploy keeps working, and its own version comes back once the cache has let go of it.
    if (file) return asset(file.body, file.type, named.version === file.version ? VERSIONED_CACHE : ASSET_CACHE);
    const href = (path: string) => {
      const file = assets.find((file) => file.path === path);
      return file ? versionedPath(path, file.version) : path;
    };
    if (url.pathname === PRIVACY_PATH) {
      return new Response(renderPrivacy(config, href), {
        headers: {
          "Content-Type": "text/html; charset=utf-8",
          "X-Robots-Tag": "noindex, nofollow",
          "Content-Security-Policy": NOTE_CSP,
          "Referrer-Policy": "no-referrer",
          "X-Content-Type-Options": "nosniff",
          "Cache-Control": "public, max-age=300",
        },
      });
    }
    const match = KEY_PATH.exec(url.pathname);
    if (!match) return text(404, en.notFound);
    const decoded = decodeKey(match[1]!);
    if (!decoded) return text(404, en.notAKey);
    const lookup = await profileOf(decoded.pubkey);
    const profile = parseProfile(lookup.event, { allowHttp: config.allowHttpPhotos });
    if (match[2]) return photo(profile.picture, config.allowHttpPhotos);
    const html = renderPage(encodeNpub(decoded.pubkey), profile, config, href);
    return new Response(html, {
      headers: {
        "Content-Type": "text/html; charset=utf-8",
        "X-Robots-Tag": "noindex, nofollow",
        "Content-Security-Policy": PAGE_CSP,
        "Referrer-Policy": "no-referrer",
        "X-Content-Type-Options": "nosniff",
        // A missing profile is cached briefly, so that a new account's page appears soon.
        "Cache-Control": lookup.event ? "public, max-age=300" : "public, max-age=30",
        "Server-Timing": `relays;dur=${lookup.ms}`,
      },
    });
  }
}

/** The photo, fetched from wherever the profile points, each redirect checked as the first address is. */
async function photo(picture: string | undefined, allowHttp: boolean): Promise<Response> {
  let target = picture;
  try {
    for (let hop = 0; target && hop <= PHOTO_MAX_REDIRECTS; hop++) {
      const got = await fetch(target, { signal: AbortSignal.timeout(PHOTO_TIMEOUT_MS), redirect: "manual", headers: { Accept: "image/*" } });
      if (got.status >= 300 && got.status < 400) {
        const next = got.headers.get("location");
        target = next ? imageURL(new URL(next, target).href, { allowHttp })?.href : undefined;
        continue;
      }
      const type = (got.headers.get("content-type") ?? "").split(";")[0]!.trim().toLowerCase();
      if (!got.ok || !got.body || !PHOTO_TYPES.test(type)) return text(404, en.noPhoto);
      const body = await readAtMost(got.body, PHOTO_MAX_BYTES);
      if (!body) return text(404, en.noPhoto);
      return new Response(body, {
        headers: {
          "Content-Type": type,
          "Cache-Control": "public, max-age=86400",
          "X-Content-Type-Options": "nosniff",
          "Content-Security-Policy": "default-src 'none'; sandbox",
        },
      });
    }
  } catch {
    // Unreachable, too slow or refused: the page shows initials instead.
  }
  return text(404, en.noPhoto);
}

async function readAtMost(stream: ReadableStream<Uint8Array>, max: number): Promise<Uint8Array<ArrayBuffer> | undefined> {
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  let length = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    length += value.byteLength;
    if (length > max) {
      await reader.cancel();
      return undefined;
    }
    chunks.push(value);
  }
  const body = new Uint8Array(length);
  let at = 0;
  for (const chunk of chunks) {
    body.set(chunk, at);
    at += chunk.byteLength;
  }
  return body;
}

/**
 * How the visitor reached us: `X-Forwarded-Proto` when a proxy or CDN in front sets it (Bunny does; the first value
 * is the visitor's own), else the request's own URL.
 */
function schemeOf(req: Request, url: URL): "http" | "https" | undefined {
  const forwarded = req.headers.get("x-forwarded-proto")?.split(",")[0]!.trim().toLowerCase();
  const scheme = forwarded || url.protocol.slice(0, -1);
  return scheme === "http" || scheme === "https" ? scheme : undefined;
}

/** A permanent redirect, cached only as long as a page (`max-age=300`), so that a mistake does not stick for long. */
const redirect = (location: string, headers: Record<string, string> = {}) =>
  new Response(null, { status: 301, headers: { Location: location, "Cache-Control": "public, max-age=300", ...headers } });

const HANDLE_ALL_URLS = "delegate_permission/common.handle_all_urls";

/**
 * Android App Links: the app's id and the SHA-256 of each certificate it is signed with (Play's and the upload key).
 * With `ANDROID_LINK_PATHS`, also the paths the app takes, as a Dynamic App Links relation extension, for the newer
 * verifier (#461); older verifiers ignore the field.
 */
export function assetLinks(config: Config): unknown {
  if (!config.androidCertSha256.length) return undefined;
  const statement: Record<string, unknown> = {
    relation: [HANDLE_ALL_URLS],
    target: { namespace: "android_app", package_name: config.appId, sha256_cert_fingerprints: config.androidCertSha256 },
  };
  if (config.androidLinkPaths.length) {
    statement.relation_extensions = {
      [HANDLE_ALL_URLS]: { dynamic_app_link_components: config.androidLinkPaths.map((path) => ({ "/": path })) },
    };
  }
  return [statement];
}

/** iOS universal links for the paths the app reads, `/npub1…` and `/nprofile1…`. */
export function appleAssociation(config: Config): unknown {
  if (!config.appleTeamId) return undefined;
  return { applinks: { details: [{ appIDs: [`${config.appleTeamId}.${config.appId}`], components: [{ "/": "/npub1*" }, { "/": "/nprofile1*" }] }] } };
}

function wellKnown(body: unknown): Response {
  if (body === undefined) return text(404, en.notSetUp);
  // Both are served as JSON, without a redirect.
  return new Response(JSON.stringify(body), { headers: { "Content-Type": "application/json", "Cache-Control": "public, max-age=3600" } });
}

/** A file under its current version's name never changes. */
const VERSIONED_CACHE = "public, max-age=31536000, immutable";
/** A file under its plain name, or an old version's, changes with the next deploy. */
const ASSET_CACHE = "public, max-age=3600";

const asset = (body: string, type: string, cacheControl: string) =>
  new Response(body, { headers: { "Content-Type": type, "Cache-Control": cacheControl, "X-Content-Type-Options": "nosniff" } });

function text(status: number, message: string, headers: Record<string, string> = {}): Response {
  return new Response(message, { status, headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "public, max-age=60", ...headers } });
}

/** The page with its settings from the environment: what Bunny and the local server run. */
let fromEnv: Handler | undefined;
export function handle(req: Request): Promise<Response> {
  const env = (globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env ?? {};
  fromEnv ??= createHandler(configFromEnv(env));
  return fromEnv(req);
}
