// SPDX-License-Identifier: AGPL-3.0-only
// No White Noise source. Runs the page on this machine with Node: `npm start`, then open http://localhost:8787/npub1…
// The settings are the environment variables of README.md; PORT picks the port.
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { pathToFileURL } from "node:url";
import { type Handler, handle } from "./handler.ts";

/** Serves `handler` over HTTP on `port` (0 for any free one), on this machine only unless `host` says otherwise. */
export async function serve(handler: Handler, port: number, host = "127.0.0.1"): Promise<{ server: Server; url: string }> {
  const server = createServer((req, res) => void answer(handler, req, res));
  await new Promise<void>((resolve) => server.listen(port, host, resolve));
  const address = server.address() as AddressInfo;
  return { server, url: `http://${host.includes(":") ? `[${host}]` : host}:${address.port}` };
}

async function answer(handler: Handler, req: IncomingMessage, res: ServerResponse) {
  try {
    const url = new URL(req.url ?? "/", `http://${req.headers.host ?? "localhost"}`);
    const headers = new Headers();
    for (const [name, value] of Object.entries(req.headers)) if (typeof value === "string") headers.set(name, value);
    const response = await handler(new Request(url, { method: req.method, headers }));
    res.writeHead(response.status, Object.fromEntries(response.headers));
    res.end(Buffer.from(await response.arrayBuffer()));
  } catch (error) {
    console.error(error);
    if (!res.headersSent) res.writeHead(500, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("Something went wrong.");
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const port = Number(process.env.PORT ?? 8787);
  process.env.PUBLIC_ORIGIN ??= `http://localhost:${port}`;
  const { url } = await serve(handle, port, process.env.HOST ?? "127.0.0.1");
  console.log(`The profile page is on ${url}/<npub1…>`);
}
