// SPDX-License-Identifier: AGPL-3.0-only
// The redirects the page makes itself, in `handle()`, so that they work the same under Node and as a Bunny script:
// plain http to the same address on https (only when PUBLIC_ORIGIN is https), and `/` to peoples.chat.
//
// What follows # in an address is never part of a redirect: browsers do not send it, so the server cannot see it, and a
// browser keeps it across a redirect by itself (the Location has none; browser.test.ts follows one). Where a client
// sends it anyway, the server drops it from the Location rather than echo it.
import assert from "node:assert/strict";
import { connect } from "node:net";
import { after, before, describe, it } from "node:test";
import { encodeNprofile } from "../src/nostr.ts";
import { EMIL, npubOf, startWorld } from "./fixtures.ts";
import { publicKey } from "./sign.ts";

type World = Awaited<ReturnType<typeof startWorld>>;

const npub = npubOf(EMIL);

/** One request, without following a redirect; `proto` is the X-Forwarded-Proto a proxy in front would set. */
const get = (world: World, path: string, proto?: string, method = "GET") =>
  fetch(world.page + path, { method, redirect: "manual", headers: proto ? { "X-Forwarded-Proto": proto } : {} });

/** A request written by hand, for a Host header or a # that fetch would not send. */
function raw(world: World, target: string, host: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const socket = connect(Number(new URL(world.page).port), "127.0.0.1", () =>
      socket.end(`GET ${target} HTTP/1.1\r\nHost: ${host}\r\nConnection: close\r\n\r\n`),
    );
    let answer = "";
    socket.on("data", (chunk) => (answer += chunk.toString()));
    socket.on("end", () => resolve(answer));
    socket.on("error", reject);
  });
}

function assertRedirect(res: Response, location: string) {
  assert.equal(res.status, 301, `${res.url} → ${res.headers.get("location")}`);
  assert.equal(res.headers.get("location"), location);
  assert.equal(res.headers.get("cache-control"), "public, max-age=300");
  assert.equal(res.headers.get("strict-transport-security"), null);
}

describe("with PUBLIC_ORIGIN on https", () => {
  let world: World;
  let https: string;
  before(async () => {
    world = await startWorld({ env: { PUBLIC_ORIGIN: "https://on.peoples.chat" } });
    https = `https://${new URL(world.page).hostname}`;
  });
  after(() => world.stop());

  it("sends a profile over plain http to the same address on https", async () => {
    for (const path of [`/${npub}`, `/${encodeNprofile(publicKey(EMIL), [])}`, `/${npub}/photo`]) {
      const res = await get(world, path);
      assertRedirect(res, https + path);
      assert.equal(res.headers.get("vary"), "X-Forwarded-Proto");
    }
  });

  it("keeps the query string", async () => {
    assertRedirect(await get(world, `/${npub}?utm_source=chat&x=%C3%A6`), `${https}/${npub}?utm_source=chat&x=%C3%A6`);
  });

  it("sends an invite over plain http to https without ever seeing its token", async () => {
    // fetch, like a browser, drops the # part before asking; the browser puts it back after the redirect.
    assertRedirect(await get(world, `/${npub}#secret-invite-token`), `${https}/${npub}`);
    // A client that sends the # part anyway does not get it back.
    const answer = await raw(world, `/${npub}#secret-invite-token`, "on.peoples.chat");
    assert.match(answer, /^HTTP\/1\.1 301 /);
    assert.match(answer, new RegExp(`\r\nlocation: https://on\\.peoples\\.chat/${npub}\r\n`, "i"));
    assert.ok(!answer.includes("secret-invite-token"), answer);
  });

  it("keeps the host the visitor asked for, without the http port", async () => {
    const answer = await raw(world, `/${npub}?a=1`, "on.peoples.chat:80");
    assert.match(answer, new RegExp(`\r\nlocation: https://on\\.peoples\\.chat/${npub}\\?a=1\r\n`, "i"));
  });

  it("sends /.well-known/ over plain http to https, and never redirects it from https", async () => {
    for (const file of ["assetlinks.json", "apple-app-site-association"]) {
      assertRedirect(await get(world, `/.well-known/${file}`), `${https}/.well-known/${file}`);
      const secure = await get(world, `/.well-known/${file}`, "https");
      assert.equal(secure.status, 404);
      assert.equal(secure.headers.get("location"), null);
      assert.equal(await secure.text(), "Not set up yet.");
    }
  });

  it("does not redirect what came over https, by X-Forwarded-Proto from the proxy or CDN in front", async () => {
    for (const proto of ["https", "HTTPS", "https, http"]) {
      const res = await get(world, `/${npub}?x=1`, proto);
      assert.equal(res.status, 200, proto);
      assert.match(await res.text(), /Emil Dahl/);
    }
    assert.equal((await get(world, "/page.css", "https")).status, 200);
  });

  it("redirects what the proxy says came over plain http", async () => {
    assertRedirect(await get(world, `/${npub}`, "http"), `${https}/${npub}`);
    assertRedirect(await get(world, `/${npub}`, "http, https"), `${https}/${npub}`);
  });

  it("redirects HEAD as GET, and still answers 405 to anything else", async () => {
    assertRedirect(await get(world, `/${npub}`, undefined, "HEAD"), `${https}/${npub}`);
    assert.equal((await get(world, `/${npub}`, undefined, "POST")).status, 405);
  });

  it("sends / and /index.html to peoples.chat, from http in one step and from https", async () => {
    for (const path of ["/", "/index.html", "/?x=1"]) {
      assertRedirect(await get(world, path), "https://peoples.chat/");
      assertRedirect(await get(world, path, "https"), "https://peoples.chat/");
    }
  });
});

describe("with PUBLIC_ORIGIN on http, as npm start and npm run dev", () => {
  let world: World;
  before(async () => {
    world = await startWorld({ env: { PUBLIC_ORIGIN: "http://localhost:8787" } });
  });
  after(() => world.stop());

  it("does not redirect plain http", async () => {
    for (const path of [`/${npub}`, `/${npub}?x=1`, "/page.css"]) assert.equal((await get(world, path)).status, 200, path);
    assert.equal((await get(world, "/.well-known/assetlinks.json")).status, 404);
    assert.equal((await get(world, `/${npub}`, "http")).status, 200);
  });

  it("still sends / to peoples.chat", async () => {
    assertRedirect(await get(world, "/"), "https://peoples.chat/");
  });
});

describe("ROOT_REDIRECT", () => {
  it("is where / leads, and only an https address counts", async () => {
    for (const [value, expected] of [
      ["https://peoples.chat/da/", "https://peoples.chat/da/"],
      ["http://peoples.chat/", "https://peoples.chat/"],
      ["not a url", "https://peoples.chat/"],
    ] as const) {
      const world = await startWorld({ env: { ROOT_REDIRECT: value } });
      try {
        assertRedirect(await get(world, "/"), expected);
      } finally {
        await world.stop();
      }
    }
  });
});
