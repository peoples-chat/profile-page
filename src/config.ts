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
  /** For `/.well-known/assetlinks.json`: the SHA-256 of the Android signing certificate. */
  androidCertSha256?: string;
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
    androidCertSha256: /^([0-9A-F]{2}:){31}[0-9A-F]{2}$/i.test(env.ANDROID_CERT_SHA256 ?? "") ? env.ANDROID_CERT_SHA256!.toUpperCase() : undefined,
    appleTeamId: /^[A-Z0-9]{10}$/.test(env.APPLE_TEAM_ID ?? "") ? env.APPLE_TEAM_ID : undefined,
    allowHttpPhotos: env.ALLOW_HTTP_PHOTOS === "1",
    timeoutMs: Number.isFinite(timeout) && timeout > 0 ? Math.min(timeout, 10_000) : 2500,
  };
}
