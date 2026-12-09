// SPDX-License-Identifier: AGPL-3.0-only
// No White Noise source. The entry point of the Bunny standalone script: the same handler as `serve.ts` runs locally.
// `BunnySDK.net.http.serve` does exactly this (edge-script-sdk libs/bunny-sdk/src/net/serve.ts); calling the global
// keeps the page free of dependencies. Deploying is its own card (#369, #370); see README.md.
import { handle } from "./handler.ts";

const bunny = (globalThis as { Bunny?: { v1: { serve(handler: (req: Request) => Promise<Response>): void } } }).Bunny;
if (bunny) bunny.v1.serve(handle);
