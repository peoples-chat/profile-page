// SPDX-License-Identifier: AGPL-3.0-only
// The page's script in a real browser, against the local relay: the invite face appears only with a token after #,
// "I already have it" carries that token to the app, Copy copies the key, "Get the app" follows the platform, and the
// token survives the redirect from http to https.
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import type { Browser, Page } from "playwright";
import { launch } from "./browser.ts";
import { EMIL, npubOf, startWorld } from "./fixtures.ts";
import { startTlsFront } from "./tls.ts";

type World = Awaited<ReturnType<typeof startWorld>>;

describe("the page in a browser", () => {
  let world: World;
  let browser: Browser;
  const npub = npubOf(EMIL);
  const errors: string[] = [];

  before(async () => {
    world = await startWorld({
      env: { GET_APP_IOS: "https://apps.example/ios", GET_APP_ANDROID: "https://apps.example/android", GET_APP_MACOS: "https://apps.example/macos" },
    });
    browser = await launch();
  });
  after(async () => {
    await browser?.close();
    await world?.stop();
  });

  async function open(path: string, options: { width?: number; userAgent?: string } = {}): Promise<Page> {
    const context = await browser.newContext({ viewport: { width: options.width ?? 390, height: 844 }, userAgent: options.userAgent });
    await context.grantPermissions(["clipboard-read", "clipboard-write"], { origin: world.page });
    const page = await context.newPage();
    page.on("console", (message) => message.type() === "error" && errors.push(message.text()));
    page.on("pageerror", (error) => errors.push(error.message));
    await page.goto(world.page + path);
    await page.waitForFunction(() => !document.getElementById("copy")?.hidden);
    return page;
  }

  const visible = (page: Page, testid: string) => page.getByTestId(testid).isVisible();

  it("shows the profile face without a token: no invite, all four buttons", async () => {
    const page = await open(`/${npub}`);
    assert.equal(await visible(page, "invite"), false);
    for (const testid of ["name", "photo", "about", "key", "copy", "open-app", "get-app", "open-white-noise", "open-nostr"]) {
      assert.equal(await visible(page, testid), true, testid);
    }
    assert.equal(await page.getByTestId("photo").evaluate((img: HTMLImageElement) => img.naturalWidth), 192);
    await page.context().close();
  });

  it("shows the invite face with a token, and opens the app with it", async () => {
    const page = await open(`/${npub}#tok_EN-1.2~3`);
    assert.equal(await visible(page, "invite"), true);
    assert.equal(await page.getByTestId("invite-title").textContent(), "Emil Dahl invited you to chat");
    assert.deepEqual(await page.getByTestId("invite-steps").locator("li").allInnerTexts(), ["1\nGet the app", "2\nAdd your name", "3\nYou land in your chat with Emil"]);
    assert.equal(await page.getByTestId("invite-open").getAttribute("href"), `peopleschat://${npub}#tok_EN-1.2~3`);
    assert.equal(await page.getByTestId("invite-open").textContent(), "I already have it");
    assert.equal(await page.getByTestId("invite-get-app").textContent(), "Get the app");
    assert.equal(await page.getByTestId("invite-note").textContent(), "Install the app, then open this link again");
    // The other buttons stay below; the name and the app's own two are in the invite.
    for (const testid of ["key", "copy", "open-white-noise", "open-nostr", "about"]) assert.equal(await visible(page, testid), true, testid);
    for (const testid of ["name", "open-app", "get-app"]) assert.equal(await visible(page, testid), false, testid);
    await page.context().close();
  });

  it("follows the token when it changes, and ignores one that is not a token", async () => {
    const page = await open(`/${npub}#${encodeURIComponent("<b>x</b>")}`);
    assert.equal(await visible(page, "invite"), false);
    await page.evaluate(() => (location.hash = "#abc"));
    await page.getByTestId("invite").waitFor();
    assert.equal(await page.getByTestId("invite-open").getAttribute("href"), `peopleschat://${npub}#abc`);
    await page.evaluate(() => (location.hash = ""));
    await page.getByTestId("invite").waitFor({ state: "hidden" });
    assert.equal(await page.getByTestId("invite-open").getAttribute("href"), `peopleschat://${npub}`);
    await page.context().close();
  });

  it("copies the key", async () => {
    const page = await open(`/${npub}`);
    await page.getByTestId("copy").click();
    assert.equal(await page.evaluate(() => navigator.clipboard.readText()), npub);
    assert.equal(await page.getByTestId("copy").textContent(), "Copied");
    await page.context().close();
  });

  it("sends Get the app to the visitor's platform, and to peoples.chat where none is set", async () => {
    const agents = {
      "https://apps.example/ios": "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148",
      "https://apps.example/android": "Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 Chrome/131.0 Mobile Safari/537.36",
      "https://apps.example/macos": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/131.0 Safari/537.36",
      "https://peoples.chat/": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0 Safari/537.36",
    };
    for (const [expected, userAgent] of Object.entries(agents)) {
      const page = await open(`/${npub}#t`, { userAgent });
      assert.equal(await page.getByTestId("invite-get-app").getAttribute("href"), expected, userAgent);
      assert.equal(await page.getByTestId("get-app").getAttribute("href"), expected, userAgent);
      await page.context().close();
    }
  });

  it("keeps the token after # across the redirect from http to https, which the server never sees", async () => {
    // A page whose PUBLIC_ORIGIN is https redirects plain http to https on the same host and the standard port. Here
    // the host is on.peoples.test, which this browser alone resolves to this machine: its port 443 to an https front
    // that forwards to the page as Bunny does (test/tls.ts). The browser follows the redirect, and keeps the # part,
    // by itself: the page's Location has none, and neither server ever sees the token.
    const secure = await startWorld({ env: { PUBLIC_ORIGIN: "https://on.peoples.chat" } });
    const front = await startTlsFront(secure.page);
    const rules = `MAP on.peoples.test:443 127.0.0.1:${front.port}, MAP on.peoples.test 127.0.0.1`;
    const own = await launch({ args: [`--host-resolver-rules=${rules}`] });
    try {
      const page = await own.newPage({ ignoreHTTPSErrors: true, viewport: { width: 390, height: 844 } });
      page.on("pageerror", (error) => errors.push(error.message));
      const http = `http://on.peoples.test:${new URL(secure.page).port}/${npub}?ref=chat`;
      const response = await page.goto(`${http}#tok_EN-1`);
      const redirect = await response!.request().redirectedFrom()!.response();
      assert.equal(redirect!.status(), 301);
      assert.equal(await redirect!.headerValue("location"), `https://on.peoples.test/${npub}?ref=chat`);
      assert.equal(response!.status(), 200);
      assert.equal(page.url(), `https://on.peoples.test/${npub}?ref=chat#tok_EN-1`);
      await page.getByTestId("invite").waitFor();
      assert.equal(await page.getByTestId("invite-open").getAttribute("href"), `peopleschat://${npub}#tok_EN-1`);
      assert.equal(front.seen[0], `/${npub}?ref=chat`);
      assert.ok(front.seen.every((path) => !path.includes("tok_EN-1")), front.seen.join(" "));
    } finally {
      await own.close();
      await front.stop();
      await secure.stop();
    }
  });

  it("fits a phone and a computer without scrolling sideways, and breaks no rule of its Content-Security-Policy", async () => {
    for (const width of [390, 1280]) {
      for (const path of [`/${npub}`, `/${npub}#t`]) {
        const page = await open(path, { width });
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, `${width} ${path}`);
        await page.context().close();
      }
    }
    assert.deepEqual(errors, []);
  });

  it("loads its style, script and icon by their versioned names, cached for a year", async () => {
    const context = await browser.newContext();
    const page = await context.newPage();
    const loaded: { path: string; status: number; cache: string | undefined }[] = [];
    page.on("response", (res) => {
      const { pathname } = new URL(res.url());
      if (/^\/(page|favicon)\./.test(pathname)) loaded.push({ path: pathname, status: res.status(), cache: res.headers()["cache-control"] });
    });
    await page.goto(`${world.page}/${npub}`);
    await page.waitForFunction(() => !document.getElementById("copy")?.hidden);
    // The style applies: the page's background is the design's, not the browser's white.
    assert.equal(await page.evaluate(() => getComputedStyle(document.body).backgroundColor), "rgb(253, 253, 251)");
    const files = loaded.filter((file) => /\.(css|js)$/.test(file.path)).sort((a, b) => a.path.localeCompare(b.path));
    assert.equal(files.length, 2, JSON.stringify(loaded));
    for (const file of files) {
      assert.match(file.path, /^\/page\.[0-9a-f]{10}\.(css|js)$/);
      assert.equal(file.status, 200);
      assert.equal(file.cache, "public, max-age=31536000, immutable");
    }
    await context.close();
  });
});
