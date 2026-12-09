// SPDX-License-Identifier: AGPL-3.0-only
// The privacy and terms note (#372): served at /privacy, linked from the foot of both faces, and true to what the page
// does: it names the relays the page asks, sets no cookie, and has the browser load nothing from another host.
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import type { Browser, Page } from "playwright";
import { configFromEnv, DEFAULT_RELAYS } from "../src/config.ts";
import { createHandler } from "../src/handler.ts";
import { launch } from "./browser.ts";
import { EMIL, npubOf, startWorld } from "./fixtures.ts";

type World = Awaited<ReturnType<typeof startWorld>>;

const npub = npubOf(EMIL);
const HEADINGS = ["What the page shows", "What the page fetches", "What our server sees", "No tracking", "Who runs the page", "Terms"];

const get = async (world: World, path: string) => {
  const res = await fetch(world.page + path, { headers: { "X-Forwarded-Proto": "https" }, redirect: "manual" });
  return { res, body: await res.text() };
};

/** The text of each element `tag` in `html`, tags and all, in order. */
const texts = (html: string, tag: string) => [...html.matchAll(new RegExp(`<${tag}[^>]*>([^<]*)</${tag}>`, "g"))].map((m) => m[1]!);

describe("the privacy and terms note", () => {
  let world: World;
  before(async () => {
    world = await startWorld({ env: { PUBLIC_ORIGIN: "https://on.peoples.chat" } });
  });
  after(() => world.stop());

  it("is at /privacy: what the page shows, what it fetches, what the server sees, no tracking, who runs it, and the terms", async () => {
    const { res, body } = await get(world, "/privacy");
    assert.equal(res.status, 200);
    assert.equal(res.headers.get("content-type"), "text/html; charset=utf-8");
    assert.deepEqual(texts(body, "h1"), ["Privacy and terms"]);
    assert.deepEqual(texts(body, "h2"), HEADINGS);
    assert.match(body, /<title>Privacy and terms · peoples\.chat<\/title>/);
    // The date of this change, which Brian approved.
    assert.match(body, /data-testid="privacy-updated">Last changed 9 December 2026<\/p>/);
    assert.match(body, /<link rel="canonical" href="https:\/\/on\.peoples\.chat\/privacy">/);
    const words = texts(body, "p").join("\n");
    for (const claim of [/the relays see our server&#39;s address, not yours/i, /the site the photo is on never sees you/, /never sends that part/, /No cookies, no analytics, no ads/, /nothing on disk/, /We log nothing: neither the page nor its host keeps access logs\./])
      assert.match(words, claim);
    // The host is not named, and the terms are not in the note but on the website.
    assert.doesNotMatch(body, /bunny|writes none of this down|free to use|vouch/i);
  });

  it("names who runs the page, how to reach them, its source and licence, and links to the terms", async () => {
    const { body } = await get(world, "/privacy");
    const runs = /<h2>Who runs the page<\/h2>\n((?:<p>.*<\/p>\n)+)<\/section>/.exec(body)?.[1];
    assert.equal(
      runs,
      [
        `<p>The page is run by the Alexandra Institute: <a href="https://alexandra.dk">https://alexandra.dk</a>.</p>`,
        `<p>Questions, or a profile to report: <a href="mailto:ping@peoples.chat">ping@peoples.chat</a>.</p>`,
        `<p>The page is free software under the AGPL-3.0 licence. Its source: <a href="https://github.com/peoples-chat/profile-page">https://github.com/peoples-chat/profile-page</a>.</p>`,
        "",
      ].join("\n"),
    );
    assert.match(body, /<h2>Terms<\/h2>\n<p>Terms: <a href="https:\/\/peoples\.chat\/terms">https:\/\/peoples\.chat\/terms<\/a><\/p>\n<\/section>/);
    // One contact address, the site's own; none made up.
    assert.deepEqual([...new Set(body.match(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g))], ["ping@peoples.chat"]);
  });

  it("names the relays this page really asks", async () => {
    const { body } = await get(world, "/privacy");
    assert.match(body, new RegExp(`asks these Nostr relays for it: ${new URL(world.relay.url).host}\\.`));
    // And the app's relays by default, by their names.
    const res = await createHandler(configFromEnv({}))(new Request("https://on.peoples.chat/privacy", { headers: { "X-Forwarded-Proto": "https" } }));
    const hosts = DEFAULT_RELAYS.map((relay) => new URL(relay).host);
    assert.match(await res.text(), new RegExp(`asks these Nostr relays for it: ${hosts.join(", ").replaceAll(".", "\\.")}\\.`));
  });

  it("has no script, asks not to be indexed, and is cached as briefly as a profile", async () => {
    const { res, body } = await get(world, "/privacy");
    assert.doesNotMatch(body, /<script/);
    const csp = res.headers.get("content-security-policy")!;
    assert.match(csp, /default-src 'none'/);
    assert.doesNotMatch(csp, /script-src/);
    assert.equal(res.headers.get("x-robots-tag"), "noindex, nofollow");
    assert.equal(res.headers.get("referrer-policy"), "no-referrer");
    assert.equal(res.headers.get("cache-control"), "public, max-age=300");
    assert.match(body, /<link rel="stylesheet" href="\/page\.[0-9a-f]{10}\.css">/);
  });

  it("is linked from the foot of the page, the same on both faces", async () => {
    const { body } = await get(world, `/${npub}`);
    // After <main>, outside the parts that only one face shows; the browser test below sees it on both.
    assert.match(body, /<\/main>\n<footer class="foot"><a href="\/privacy" data-testid="privacy-link">Privacy and terms<\/a><\/footer>/);
  });

  it("is redirected to https as the profiles are", async () => {
    const res = await fetch(`${world.page}/privacy`, { headers: { "X-Forwarded-Proto": "http" }, redirect: "manual" });
    assert.equal(res.status, 301);
    assert.equal(res.headers.get("location"), `https://${new URL(world.page).hostname}/privacy`);
  });

  it("is true that nothing sets a cookie", async () => {
    for (const path of ["/privacy", `/${npub}`, `/${npub}/photo`, "/page.js", "/page.css", "/favicon.svg", "/", "/nothing"]) {
      const { res } = await get(world, path);
      assert.equal(res.headers.get("set-cookie"), null, path);
    }
  });
});

describe("the privacy note in a browser", () => {
  let world: World;
  let browser: Browser;
  before(async () => {
    world = await startWorld();
    browser = await launch();
  });
  after(async () => {
    await browser?.close();
    await world?.stop();
  });

  /** Every request the browser makes while `run` runs, as full addresses. */
  async function requestsOf(page: Page, run: () => Promise<void>): Promise<string[]> {
    const seen: string[] = [];
    page.on("request", (request) => seen.push(request.url()));
    await run();
    return seen;
  }

  for (const [face, hash] of [
    ["profile", ""],
    ["invite", "#tok_372"],
  ] as const) {
    it(`is a visible link at the foot of the ${face} face, and opens the note`, async () => {
      const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
      const page = await context.newPage();
      const errors: string[] = [];
      page.on("pageerror", (error) => errors.push(error.message));
      page.on("console", (message) => message.type() === "error" && errors.push(message.text()));
      const requests = await requestsOf(page, async () => {
        await page.goto(`${world.page}/${npub}${hash}`);
        await page.waitForFunction(() => !document.getElementById("copy")?.hidden);
        assert.equal(await page.getByTestId("invite").isVisible(), face === "invite");
        const link = page.getByRole("link", { name: "Privacy and terms" });
        assert.equal(await link.isVisible(), true);
        await link.click();
        await page.getByTestId("privacy").waitFor();
      });
      assert.equal(new URL(page.url()).pathname, "/privacy");
      assert.equal(await page.getByRole("heading", { level: 1 }).textContent(), "Privacy and terms");
      assert.deepEqual(await page.getByRole("heading", { level: 2 }).allTextContents(), HEADINGS);
      // "Your browser loads nothing from any other site": every request went to the page's own host, and none
      // carried the token.
      const own = new URL(world.page).origin;
      assert.ok(requests.length > 0);
      for (const url of requests) assert.equal(new URL(url).origin, own, url);
      if (hash) assert.ok(requests.every((url) => !url.includes("tok_372")), requests.join(" "));
      // The note is styled by the page's own style and fits a phone.
      assert.equal(await page.evaluate(() => getComputedStyle(document.body).backgroundColor), "rgb(253, 253, 251)");
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
      assert.deepEqual(errors, []);
      // Back returns to the face it came from, the token with it.
      await page.goBack();
      await page.waitForFunction(() => !document.getElementById("copy")?.hidden);
      assert.equal(new URL(page.url()).hash, hash);
      await context.close();
    });
  }
});
