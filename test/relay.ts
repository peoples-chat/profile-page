// SPDX-License-Identifier: AGPL-3.0-only
// A Nostr relay on this machine for the tests and `npm run dev`: NIP-01's EVENT, REQ, CLOSE, EOSE and OK over a
// WebSocket, with events kept in memory. Not a real relay: it checks nothing and forgets everything when it stops.
// The same server answers plain HTTP GETs from `files`, so that a profile's photo can live on this machine too.
import { createHash } from "node:crypto";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import type { Duplex } from "node:stream";
import type { NostrEvent } from "../src/nostr.ts";

type Filter = { kinds?: number[]; authors?: string[]; ids?: string[]; limit?: number };

export type Relay = {
  /** `ws://127.0.0.1:<port>` */
  url: string;
  /** `http://127.0.0.1:<port>`, for `files`. */
  http: string;
  events: NostrEvent[];
  files: Map<string, { type: string; body: Uint8Array }>;
  /** How many REQs the relay has had, to tell whether the page asked or answered from memory. */
  requests: number;
  /** When set, the relay holds every REQ this long before it answers. */
  delayMs: number;
  /** When set, the relay never answers a REQ. */
  silent: boolean;
  stop(): Promise<void>;
};

const GUID = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11";

export async function startRelay(port = 0): Promise<Relay> {
  const sockets = new Set<Duplex>();
  const relay: Relay = {
    url: "",
    http: "",
    events: [],
    files: new Map(),
    requests: 0,
    delayMs: 0,
    silent: false,
    stop: async () => {
      for (const socket of sockets) socket.destroy();
      server.closeAllConnections();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    },
  };
  const server: Server = createServer((req, res) => {
    const file = relay.files.get(req.url ?? "");
    if (!file) {
      res.writeHead(404).end();
      return;
    }
    res.writeHead(200, { "Content-Type": file.type, "Content-Length": file.body.byteLength }).end(file.body);
  });
  server.on("upgrade", (req, socket) => {
    const key = req.headers["sec-websocket-key"];
    if (typeof key !== "string") return socket.destroy();
    const accept = createHash("sha1").update(key + GUID).digest("base64");
    socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`);
    sockets.add(socket);
    socket.on("close", () => sockets.delete(socket));
    socket.on("error", () => socket.destroy());
    let buffer = Buffer.alloc(0);
    socket.on("data", (chunk: Buffer) => {
      buffer = Buffer.concat([buffer, chunk]);
      for (;;) {
        const frame = readFrame(buffer);
        if (!frame) break;
        buffer = buffer.subarray(frame.size);
        if (frame.opcode === 0x8) {
          socket.end(writeFrame(0x8, Buffer.alloc(0)));
          return;
        }
        if (frame.opcode === 0x9) socket.write(writeFrame(0xa, frame.payload));
        if (frame.opcode === 0x1) onMessage(frame.payload.toString("utf8"), (message) => socket.writable && socket.write(writeFrame(0x1, Buffer.from(JSON.stringify(message)))));
      }
    });
  });

  function onMessage(text: string, send: (message: unknown) => void) {
    let message: unknown;
    try {
      message = JSON.parse(text);
    } catch {
      return send(["NOTICE", "invalid: not JSON"]);
    }
    if (!Array.isArray(message)) return;
    if (message[0] === "EVENT") {
      const event = message[1] as NostrEvent;
      relay.events.push(event);
      return send(["OK", event.id, true, ""]);
    }
    if (message[0] === "REQ") {
      relay.requests++;
      if (relay.silent) return;
      const sub = message[1] as string;
      const filters = message.slice(2) as Filter[];
      const answer = () => {
        for (const filter of filters) {
          const found = relay.events.filter((e) => matches(filter, e)).sort((a, b) => b.created_at - a.created_at);
          for (const event of found.slice(0, filter.limit ?? found.length)) send(["EVENT", sub, event]);
        }
        send(["EOSE", sub]);
      };
      if (relay.delayMs) setTimeout(answer, relay.delayMs);
      else answer();
    }
  }

  await new Promise<void>((resolve) => server.listen(port, "127.0.0.1", resolve));
  const { port: bound } = server.address() as AddressInfo;
  relay.url = `ws://127.0.0.1:${bound}`;
  relay.http = `http://127.0.0.1:${bound}`;
  return relay;
}

const matches = (filter: Filter, event: NostrEvent) =>
  (!filter.kinds || filter.kinds.includes(event.kind)) && (!filter.authors || filter.authors.includes(event.pubkey)) && (!filter.ids || filter.ids.includes(event.id));

/** One WebSocket frame from a client (always masked), or nothing while it is incomplete. */
function readFrame(buffer: Buffer): { opcode: number; payload: Buffer; size: number } | undefined {
  if (buffer.length < 2) return undefined;
  const opcode = buffer[0]! & 0x0f;
  const masked = (buffer[1]! & 0x80) !== 0;
  let length = buffer[1]! & 0x7f;
  let at = 2;
  if (length === 126) {
    if (buffer.length < 4) return undefined;
    length = buffer.readUInt16BE(2);
    at = 4;
  } else if (length === 127) {
    if (buffer.length < 10) return undefined;
    length = Number(buffer.readBigUInt64BE(2));
    at = 10;
  }
  const maskAt = at;
  if (masked) at += 4;
  if (buffer.length < at + length) return undefined;
  const payload = Buffer.from(buffer.subarray(at, at + length));
  if (masked) for (let i = 0; i < payload.length; i++) payload[i]! ^= buffer[maskAt + (i % 4)]!;
  return { opcode, payload, size: at + length };
}

/** One unmasked, unfragmented frame from the server. */
function writeFrame(opcode: number, payload: Buffer): Buffer {
  const head = payload.length < 126 ? Buffer.from([0x80 | opcode, payload.length]) : payload.length < 65536 ? Buffer.alloc(4) : Buffer.alloc(10);
  if (payload.length >= 126) {
    head[0] = 0x80 | opcode;
    if (payload.length < 65536) {
      head[1] = 126;
      head.writeUInt16BE(payload.length, 2);
    } else {
      head[1] = 127;
      head.writeBigUInt64BE(BigInt(payload.length), 2);
    }
  }
  return Buffer.concat([head, payload]);
}
