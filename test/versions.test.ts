// SPDX-License-Identifier: AGPL-3.0-only
// The page's script, style and icon under names that change with their content (#442): a deploy changes the names in
// the HTML, so a cache in front (Bunny) never pairs new HTML with an old script, and nothing needs purging.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { after, before, describe, it } from "node:test";
import { type PageFile, pageFiles, splitVersion, versionedPath, versionOf } from "../src/assets.ts";
import { configFromEnv } from "../src/config.ts";
import { createHandler, type Handler } from "../src/handler.ts";
import { EMIL, npubOf, startWorld } from "./fixtures.ts";

type World = Awaited<ReturnType<typeof startWorld>>;

const npub = npubOf(EMIL);
const LONG = "public, max-age=31536000, immutable";
const SHORT = "public, max-age=3600";
/** In the order the page links them. */
const PATHS = ["/favicon.svg", "/page.css", "/page.js"];

const sha = (body: string) => createHash("sha256").update(body).digest("hex").slice(0, 10);
const fileAt = (path: string, files = pageFiles) => files.find((file) => file.path === path)!;

/** One request straight to the handler, over https as the CDN in front says. */
const get = (handler: Handler, path: string, method = "GET") =>
  handler(new Request(`https://on.peoples.chat${path}`, { method, headers: { "X-Forwarded-Proto": "https" } }));

/** The addresses the page links for its icon, style and script, in that order. */
async function linked(handler: Handler): Promise<string[]> {
  const body = await (await get(handler, `/${npub}`)).text();
  return [
    /<link rel="icon" href="([^"]+)" type="image\/svg\+xml">/.exec(body)?.[1] ?? "",
    /<link rel="stylesheet" href="([^"]+)">/.exec(body)?.[1] ?? "",
    /<script src="([^"]+)" defer><\/script>/.exec(body)?.[1] ?? "",
  ];
}

describe("versioned addresses for the page's files", () => {
  let world: World;
  let handler: Handler;
  let config: ReturnType<typeof configFromEnv>;
  before(async () => {
    world = await startWorld();
    config = configFromEnv({ RELAYS: world.relay.url, ALLOW_HTTP_PHOTOS: "1", RELAY_TIMEOUT_MS: "2000" });
    handler = createHandler(config);
  });
  after(() => world.stop());

  it("a version is the first 10 hex digits of the file's SHA-256", async () => {
    for (const file of pageFiles) assert.equal(await versionOf(file.body), sha(file.body), file.path);
    assert.equal(versionedPath("/page.js", "0123456789"), "/page.0123456789.js");
    assert.equal(versionedPath("/favicon.svg", "abcdef0123"), "/favicon.abcdef0123.svg");
    assert.deepEqual(splitVersion("/page.0123456789.css"), { path: "/page.css", version: "0123456789" });
    for (const path of ["/page.css", "/page.012345678.css", "/page.0123456789A.css", "/page.ABCDEF0123.css", "/a/page.0123456789.css"])
      assert.equal(splitVersion(path), undefined, path);
  });

  it("the HTML names the icon, style and script by their versions", async () => {
    const expected = PATHS.map((path) => versionedPath(path, sha(fileAt(path).body)));
    assert.deepEqual(await linked(handler), expected);
    for (const href of expected) assert.match(href, /^\/(page|favicon)\.[0-9a-f]{10}\.(css|js|svg)$/);
    // Over a real server too, as a browser asks for it.
    const body = await (await fetch(`${world.page}/${npub}`)).text();
    assert.ok(expected.every((href) => body.includes(`"${href}"`)));
  });

  it("a changed file gets a new version, and the HTML names the new one; unchanged files keep theirs", async () => {
    const changed: PageFile[] = pageFiles.map((file) => (file.path === "/page.js" ? { ...file, body: `${file.body}// deploy 2\n` } : file));
    const before = await linked(handler);
    const after = await linked(createHandler(config, changed));
    assert.notEqual(after[2], before[2]);
    assert.equal(after[2], versionedPath("/page.js", sha(fileAt("/page.js", changed).body)));
    assert.deepEqual(after.slice(0, 2), before.slice(0, 2));
    // The new handler serves the new script under its new name, for a year, and the old name briefly.
    const fresh = await get(createHandler(config, changed), after[2]!);
    assert.equal(fresh.headers.get("cache-control"), LONG);
    assert.match(await fresh.text(), /\/\/ deploy 2\n$/);
    const old = await get(createHandler(config, changed), before[2]!);
    assert.equal(old.headers.get("cache-control"), SHORT);
    assert.match(await old.text(), /\/\/ deploy 2\n$/);
  });

  it("serves a file under its current version for a year, immutable", async () => {
    for (const path of PATHS) {
      const file = fileAt(path);
      const res = await get(handler, versionedPath(path, sha(file.body)));
      assert.equal(res.status, 200, path);
      assert.equal(res.headers.get("cache-control"), LONG, path);
      assert.equal(res.headers.get("content-type"), file.type, path);
      assert.equal(res.headers.get("x-content-type-options"), "nosniff", path);
      assert.equal(await res.text(), file.body, path);
    }
  });

  it("serves an old or unknown version as the current file, with the short cache", async () => {
    for (const path of PATHS) {
      const file = fileAt(path);
      for (const version of ["0000000000", "abcdef0123"]) {
        const res = await get(handler, versionedPath(path, version));
        assert.equal(res.status, 200, `${path} ${version}`);
        assert.equal(res.headers.get("cache-control"), SHORT, `${path} ${version}`);
        assert.equal(res.headers.get("content-type"), file.type);
        assert.equal(await res.text(), file.body);
      }
    }
  });

  it("keeps /page.js, /page.css and /favicon.svg without a version, with the short cache", async () => {
    for (const path of PATHS) {
      const res = await get(handler, path);
      assert.equal(res.status, 200, path);
      assert.equal(res.headers.get("cache-control"), SHORT, path);
      assert.equal(await res.text(), fileAt(path).body);
    }
  });

  it("answers HEAD on a versioned file without a body, and 404 for a name that is not a version", async () => {
    const head = await get(handler, versionedPath("/page.js", sha(fileAt("/page.js").body)), "HEAD");
    assert.equal(head.status, 200);
    assert.equal(head.headers.get("cache-control"), LONG);
    assert.equal(await head.text(), "");
    for (const path of ["/page.v2.js", "/page.0123456789.mjs", "/other.0123456789.js", "/page.0123456789.js/x", "/page.0123456789"])
      assert.equal((await get(handler, path)).status, 404, path);
  });

  it("the Content-Security-Policy still allows the files: they are on the page's own host", async () => {
    const res = await get(handler, `/${npub}`);
    const csp = res.headers.get("content-security-policy")!;
    assert.match(csp, /script-src 'self'/);
    assert.match(csp, /style-src 'self'/);
    assert.match(csp, /img-src 'self'/);
    for (const href of await linked(handler)) assert.equal(new URL(href, "https://on.peoples.chat/").origin, "https://on.peoples.chat");
  });
});
