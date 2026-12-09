// SPDX-License-Identifier: AGPL-3.0-only
// People for the tests, `npm run dev` and the screenshots: signed profiles, and a photo made here so that nothing is
// fetched from elsewhere.
import { crc32, deflateSync } from "node:zlib";
import { createHandler } from "../src/handler.ts";
import { configFromEnv } from "../src/config.ts";
import { encodeNpub } from "../src/nostr.ts";
import { serve } from "../src/serve.ts";
import { type Relay, startRelay } from "./relay.ts";
import { profileEvent, publicKey } from "./sign.ts";

export const EMIL = 0x1f2e3d4c5b6a79881726354453627180a9b8c7d6e5f4a3b2c1d0e0f1a2b3c4d5n;
export const NOBODY = 0x2a2b2c2d2e2f303132333435363738393a3b3c3d3e3f40414243444546474849n;
export const npubOf = (secret: bigint) => encodeNpub(publicKey(secret));

/** A PNG of `size`×`size` pixels: a soft diagonal gradient between two colours, like a photo's background. */
export function gradientPng(size: number, from: [number, number, number], to: [number, number, number]): Uint8Array {
  const rows: number[] = [];
  for (let y = 0; y < size; y++) {
    rows.push(0);
    for (let x = 0; x < size; x++) {
      const t = (x + y) / (2 * (size - 1));
      for (let c = 0; c < 3; c++) rows.push(Math.round(from[c]! + (to[c]! - from[c]!) * t));
    }
  }
  const chunk = (type: string, data: Buffer) => {
    const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
    const out = Buffer.alloc(12 + data.length);
    out.writeUInt32BE(data.length, 0);
    body.copy(out, 4);
    out.writeUInt32BE(crc32(body), 8 + data.length);
    return out;
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(size, 0);
  header.writeUInt32BE(size, 4);
  header[8] = 8; // bit depth
  header[9] = 2; // RGB
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", header),
    chunk("IDAT", deflateSync(Buffer.from(rows))),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

/** A relay with Emil Dahl's profile and photo on it, and the page served against that relay only. */
export async function startWorld(options: { port?: number; relayPort?: number; env?: Record<string, string> } = {}) {
  const relay: Relay = await startRelay(options.relayPort ?? 0);
  relay.files.set("/emil.png", { type: "image/png", body: gradientPng(192, [122, 168, 132], [58, 102, 71]) });
  relay.events.push(
    await profileEvent(EMIL, {
      name: "emil",
      display_name: "Emil Dahl",
      about: "Beekeeper in Aarhus. Mostly here for the family group.\nSay hi!",
      picture: `${relay.http}/emil.png`,
    }),
  );
  const env: Record<string, string> = { RELAYS: relay.url, ALLOW_HTTP_PHOTOS: "1", RELAY_TIMEOUT_MS: "2000", ...options.env };
  const handler = createHandler(configFromEnv({ ...env, PUBLIC_ORIGIN: env.PUBLIC_ORIGIN ?? "http://localhost" }));
  const page = await serve(handler, options.port ?? 0);
  return {
    relay,
    page: page.url,
    stop: async () => {
      page.server.closeAllConnections();
      await new Promise<void>((resolve) => page.server.close(() => resolve()));
      await relay.stop();
    },
  };
}
