// SPDX-License-Identifier: AGPL-3.0-only
// No White Noise source: the web page has no counterpart in the apps. After `lookUp` in the proof script of spike #177.
//
// Asks relays for a person's newest kind-0 profile over NIP-01 (REQ, EVENT, EOSE), with the WebSocket of the platform.
// A profile counts only when its id and signature check out, so a relay cannot hand out a made-up profile for a key.
import { type NostrEvent, verifyEvent } from "./nostr.ts";

export type Lookup = { event?: NostrEvent; relays: { url: string; ms: number; outcome: string }[]; ms: number };

export type LookupOptions = {
  /** The longest a page waits for relays. Crawlers give up after a few seconds. */
  timeoutMs: number;
  /** After the first relay has sent a profile, how long the others get to send a newer one. */
  graceMs: number;
};

export const LOOKUP_DEFAULTS: LookupOptions = { timeoutMs: 2500, graceMs: 300 };

/** The most events the page takes from one relay for one key: one is asked for. */
const MAX_EVENTS_PER_RELAY = 5;
/** The largest frame read from a relay. A kind-0 event is a few kilobytes. */
const MAX_FRAME_BYTES = 256 * 1024;

/** The newest valid kind-0 event of `pubkey` on `relays`, with how long each relay took. */
export async function lookUp(pubkey: string, relays: string[], options: LookupOptions = LOOKUP_DEFAULTS): Promise<Lookup> {
  const started = Date.now();
  const result: Lookup = { relays: [], ms: 0 };
  const candidates: NostrEvent[] = [];
  await new Promise<void>((done) => {
    let open = relays.length;
    let grace: ReturnType<typeof setTimeout> | undefined;
    const sockets: WebSocket[] = [];
    const finish = () => {
      clearTimeout(deadline);
      clearTimeout(grace);
      for (const socket of sockets) {
        try {
          socket.close();
        } catch {
          // Already closed.
        }
      }
      done();
    };
    const deadline = setTimeout(finish, options.timeoutMs);
    const settle = (url: string, outcome: string) => {
      if (result.relays.some((r) => r.url === url)) return;
      result.relays.push({ url, ms: Date.now() - started, outcome });
      if (--open === 0) finish();
      else if (candidates.length && !grace) grace = setTimeout(finish, options.graceMs);
    };
    for (const url of relays) {
      let socket: WebSocket;
      try {
        socket = new WebSocket(url);
      } catch {
        settle(url, "could not open");
        continue;
      }
      sockets.push(socket);
      let received = 0;
      const sub = `p${Math.random().toString(36).slice(2, 10)}`;
      socket.onopen = () => socket.send(JSON.stringify(["REQ", sub, { kinds: [0], authors: [pubkey], limit: 1 }]));
      socket.onerror = () => settle(url, "error");
      socket.onclose = () => settle(url, "closed");
      socket.onmessage = (message) => {
        if (typeof message.data !== "string" || message.data.length > MAX_FRAME_BYTES) return;
        let frame: unknown;
        try {
          frame = JSON.parse(message.data);
        } catch {
          return;
        }
        if (!Array.isArray(frame) || frame[1] !== sub) return;
        if (frame[0] === "EVENT") {
          const event = frame[2] as NostrEvent | undefined;
          if (event?.kind === 0 && event.pubkey === pubkey && ++received <= MAX_EVENTS_PER_RELAY) candidates.push(event);
        } else if (frame[0] === "EOSE" || frame[0] === "CLOSED") {
          try {
            socket.send(JSON.stringify(["CLOSE", sub]));
          } catch {
            // The relay went away; nothing to close.
          }
          settle(url, frame[0] === "EOSE" ? "answered" : "refused");
        }
      };
    }
    if (open === 0) finish();
  });
  for (const url of relays) if (!result.relays.some((r) => r.url === url)) result.relays.push({ url, ms: Date.now() - started, outcome: "timed out" });
  result.event = await newestValid(candidates);
  result.ms = Date.now() - started;
  return result;
}

/** NIP-01's order for replaceable events: the newest, and of two at the same second the one with the lowest id. */
async function newestValid(events: NostrEvent[]): Promise<NostrEvent | undefined> {
  const ordered = [...events].sort((a, b) => b.created_at - a.created_at || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const seen = new Set<string>();
  for (const event of ordered) {
    if (seen.has(event.id)) continue;
    seen.add(event.id);
    if (await verifyEvent(event)) return event;
  }
  return undefined;
}
