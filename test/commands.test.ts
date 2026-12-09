// SPDX-License-Identifier: AGPL-3.0-only
// The one-command starts of README.md: `npm start` (src/serve.ts) and `npm run dev` (test/dev.ts), each run as a
// process of its own on a free port, as a developer runs them.
import assert from "node:assert/strict";
import { type ChildProcess, spawn } from "node:child_process";
import { after, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { EMIL, npubOf } from "./fixtures.ts";
import { startRelay } from "./relay.ts";
import { profileEvent } from "./sign.ts";

const root = fileURLToPath(new URL("..", import.meta.url));
const children: ChildProcess[] = [];
after(() => {
  for (const child of children) child.kill();
});

/** Starts `script` and waits for the first line naming an http address; returns that address. */
function start(script: string, env: Record<string, string>): Promise<{ output: () => string; url: string }> {
  const child = spawn(process.execPath, [script], { cwd: root, env: { ...process.env, ...env }, stdio: ["ignore", "pipe", "pipe"] });
  children.push(child);
  let output = "";
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`${script} did not start:\n${output}`)), 20_000);
    const read = (chunk: Buffer) => {
      output += chunk.toString();
      const url = /(http:\/\/[\w.:[\]-]+)\//.exec(output)?.[1];
      if (url) {
        clearTimeout(timer);
        resolve({ output: () => output, url });
      }
    };
    child.stdout!.on("data", read);
    child.stderr!.on("data", read);
    child.on("exit", (code) => reject(new Error(`${script} ended with ${code}:\n${output}`)));
  });
}

describe("one command", () => {
  it("npm start serves the page, asking the relays it is given", async () => {
    const relay = await startRelay();
    try {
      relay.events.push(await profileEvent(EMIL, { name: "Emil Dahl" }));
      const { url } = await start("src/serve.ts", { PORT: "0", RELAYS: relay.url });
      const res = await fetch(`${url}/${npubOf(EMIL)}`);
      assert.equal(res.status, 200);
      assert.match(await res.text(), /data-testid="name">Emil Dahl</);
      assert.equal((await fetch(`${url}/.well-known/assetlinks.json`)).status, 404);
    } finally {
      await relay.stop();
    }
  });

  it("npm run dev serves both faces with a sample person, without the internet", async () => {
    const { output, url } = await start("test/dev.ts", { PORT: "0" });
    const res = await fetch(`${url}/${npubOf(EMIL)}`);
    assert.match(await res.text(), /Emil Dahl invited you to chat/);
    assert.equal((await fetch(`${url}/${npubOf(EMIL)}/photo`)).headers.get("content-type"), "image/png");
    assert.match(output(), /Invite face: +http:\/\/[^\s]+#sample-invite-token/);
  });
});
