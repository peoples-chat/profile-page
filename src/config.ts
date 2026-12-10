// SPDX-License-Identifier: AGPL-3.0-only
// No White Noise source. The page's settings, all from environment variables, so that the same code runs on a
// developer's machine, as a Bunny script (variables and secrets reach it as process.env) and on a server.

/** The account relays of the app (`src-tauri/src/runtime/deployment.rs`, ACCOUNT_RELAYS): White Noise's and ours. */
export const DEFAULT_RELAYS = [
  "wss://relay.us.whitenoise.chat",
  "wss://relay.eu.whitenoise.chat",
  "wss://nos.lol",
  "wss://relay.primal.net",
  "wss://whitenoise.nostrdev.com",
  "wss://relay.peoples.chat",
];

/** The app's id on Android and iOS (`src-tauri/tauri.conf.json`, identifier). */
export const DEFAULT_APP_ID = "dk.alexandra.peoples.chat";

export const PLATFORMS = ["ios", "android", "macos", "windows", "linux"] as const;
export type Platform = (typeof PLATFORMS)[number];

export type Config = {
  /** Where the page is served, for its Open Graph tags: `https://on.peoples.chat`. */
  origin: string;
  relays: string[];
  /** Where "Get the app" and "Get peoples.chat" lead when no platform variable is set, or without script. */
  getApp: string;
  /** Where they lead on each platform, once Brian has said (`GET_APP_IOS` and so on). */
  getAppBy: Partial<Record<Platform, string>>;
  /** Where `/` and `/index.html` lead: the page has no home of its own (`ROOT_REDIRECT`). */
  rootRedirect: string;
  appId: string;
  /**
   * For `/.well-known/assetlinks.json`: the SHA-256 of each Android signing certificate (Google Play's app signing key
   * and the upload key), upper case, in the order given, without duplicates. Empty when unset or invalid.
   */
  androidCertSha256: string[];
  /**
   * For `/.well-known/assetlinks.json`: the paths the app takes, as Dynamic App Links components (`/npub1*`), for the
   * newer Android verifier (`ANDROID_LINK_PATHS`). Empty when set empty or invalid: then the statement has no extension.
   */
  androidLinkPaths: string[];
  /** For `/.well-known/apple-app-site-association`. */
  appleTeamId?: string;
  /** Photos only from https, except in tests and local runs that serve them from this machine. */
  allowHttpPhotos: boolean;
  timeoutMs: number;
};

type Env = Record<string, string | undefined>;

const httpsUrl = (value: string | undefined) => {
  if (!value) return undefined;
  try {
    return new URL(value).protocol === "https:" ? value : undefined;
  } catch {
    return undefined;
  }
};

const FINGERPRINT = /^([0-9A-F]{2}:){31}[0-9A-F]{2}$/;

/**
 * `ANDROID_CERT_SHA256`: one or more SHA-256 fingerprints, separated by commas, spaces around them allowed. One entry
 * that is not 32 colon-separated hex bytes (an empty one included) makes the whole setting invalid, so that a typo
 * never publishes half a list.
 */
export function certFingerprints(value: string | undefined): string[] {
  if (!value?.trim()) return [];
  const fingerprints = value.split(",").map((entry) => entry.trim().toUpperCase());
  if (!fingerprints.every((fingerprint) => FINGERPRINT.test(fingerprint))) return [];
  return [...new Set(fingerprints)];
}

/** The paths in the app's manifest for `on.peoples.chat`, and in `apple-app-site-association`. */
export const DEFAULT_ANDROID_LINK_PATHS = ["/npub1*", "/nprofile1*"];

/** A path pattern as Dynamic App Links take it: starts with `/`, no spaces, quotes, `?` or `#`. */
const LINK_PATH = /^\/[^\s"'?#\\]*$/;

/**
 * `ANDROID_LINK_PATHS`: path patterns separated by commas, spaces around them allowed. Unset gives the default; set but
 * blank gives none. One entry that is not a path (an empty one included) makes the whole setting none, as with
 * `ANDROID_CERT_SHA256`, so that a typo never publishes half a list.
 */
export function linkPaths(value: string | undefined): string[] {
  if (value === undefined) return DEFAULT_ANDROID_LINK_PATHS;
  if (!value.trim()) return [];
  const paths = value.split(",").map((entry) => entry.trim());
  if (!paths.every((path) => LINK_PATH.test(path))) return [];
  return [...new Set(paths)];
}

export function configFromEnv(env: Env): Config {
  const relays = (env.RELAYS ?? "")
    .split(",")
    .map((relay) => relay.trim())
    .filter((relay) => /^wss?:\/\/[^\s/]+\/?$/.test(relay));
  const getAppBy: Config["getAppBy"] = {};
  for (const platform of PLATFORMS) {
    const url = httpsUrl(env[`GET_APP_${platform.toUpperCase()}`]);
    if (url) getAppBy[platform] = url;
  }
  const timeout = Number(env.RELAY_TIMEOUT_MS);
  return {
    origin: (env.PUBLIC_ORIGIN || "https://on.peoples.chat").replace(/\/+$/, ""),
    relays: relays.length ? relays : DEFAULT_RELAYS,
    getApp: httpsUrl(env.GET_APP) ?? "https://peoples.chat/",
    getAppBy,
    rootRedirect: httpsUrl(env.ROOT_REDIRECT) ?? "https://peoples.chat/",
    appId: env.APP_ID || DEFAULT_APP_ID,
    androidCertSha256: certFingerprints(env.ANDROID_CERT_SHA256),
    androidLinkPaths: linkPaths(env.ANDROID_LINK_PATHS),
    appleTeamId: /^[A-Z0-9]{10}$/.test(env.APPLE_TEAM_ID ?? "") ? env.APPLE_TEAM_ID : undefined,
    allowHttpPhotos: env.ALLOW_HTTP_PHOTOS === "1",
    timeoutMs: Number.isFinite(timeout) && timeout > 0 ? Math.min(timeout, 10_000) : 2500,
  };
}
