// SPDX-License-Identifier: AGPL-3.0-only
// "Show QR code" in a real browser, against the local relay: the code the page draws, read back by a decoder used only
// by the tests, holds exactly the address in the address bar, `#` part and all; the token never reaches the server; the
// overlay opens and closes by mouse and keyboard, at phone and computer width, light and dark.
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import type { Browser, Locator, Page } from "playwright";
import { launch } from "./browser.ts";
import { decodeRgba } from "./decode.ts";
import { EMIL, npubOf, startWorld } from "./fixtures.ts";

type World = Awaited<ReturnType<typeof startWorld>>;

const TOKEN = "tok_EN-1.2~3";

describe("Show QR code", () => {
  let world: World;
  let browser: Browser;
  const npub = npubOf(EMIL);
  const errors: string[] = [];

  before(async () => {
    world = await startWorld();
    browser = await launch();
  });
  after(async () => {
    await browser?.close();
    await world?.stop();
  });

  /** The page, with every address the browser asked for and every answer it got. */
  async function open(path: string, options: { width?: number; colorScheme?: "light" | "dark" } = {}) {
    const context = await browser.newContext({ viewport: { width: options.width ?? 390, height: 844 }, colorScheme: options.colorScheme ?? "light" });
    const page = await context.newPage();
    const requests: string[] = [];
    const answers: Promise<string>[] = [];
    page.on("request", (request) => requests.push(request.url()));
    page.on("response", (response) => answers.push(response.text().catch(() => "")));
    page.on("console", (message) => message.type() === "error" && errors.push(message.text()));
    page.on("pageerror", (error) => errors.push(error.message));
    await page.goto(world.page + path);
    await page.waitForFunction(() => !document.getElementById("copy")?.hidden);
    return { page, requests, answers };
  }

  /** The one "Show QR code" button the face shows, found as a screen reader finds it: by its role and its text. */
  const showQr = (page: Page) => page.getByRole("button", { name: "Show QR code" });

  /** A canvas's pixels, carried out of the browser as base64 (a JSON array of them is slow). */
  const pixelsOf = (canvas: HTMLCanvasElement) => {
    const { data, width, height } = canvas.getContext("2d")!.getImageData(0, 0, canvas.width, canvas.height);
    let binary = "";
    for (let i = 0; i < data.length; i += 0x8000) binary += String.fromCharCode(...data.subarray(i, i + 0x8000));
    return { base64: btoa(binary), width, height };
  };
  const decodePixels = ({ base64, width, height }: { base64: string; width: number; height: number }) =>
    decodeRgba(new Uint8ClampedArray(Buffer.from(base64, "base64")), width, height)?.text;

  /** What the drawn canvas holds, read from its pixels. */
  async function readCanvas(page: Page) {
    return decodePixels(await page.getByTestId("qr-code").evaluate(pixelsOf));
  }

  /** What a camera would read: a screenshot of the overlay as it is on screen, decoded. */
  async function readScreenshot(target: Locator) {
    const png = (await target.screenshot()).toString("base64");
    const blank = await browser.newPage();
    try {
      await blank.setContent(`<img src="data:image/png;base64,${png}"><canvas></canvas>`);
      const canvas = blank.locator("canvas");
      await blank.locator("img").evaluate(async (image: HTMLImageElement) => {
        await image.decode();
        const canvas = document.querySelector("canvas")!;
        canvas.width = image.naturalWidth;
        canvas.height = image.naturalHeight;
        canvas.getContext("2d")!.drawImage(image, 0, 0);
      });
      return decodePixels(await canvas.evaluate(pixelsOf));
    } finally {
      await blank.close();
    }
  }

  it("shows one quiet button on each face: under Get peoples.chat, and under I already have it", async () => {
    const profile = await open(`/${npub}`);
    assert.equal(await showQr(profile.page).count(), 1);
    assert.equal(await showQr(profile.page).getAttribute("data-testid"), "show-qr");
    assert.equal(await profile.page.getByTestId("invite-show-qr").isVisible(), false);
    const below = (page: Page, above: string, testid: string) =>
      page.evaluate(([a, b]) => document.querySelector(`[data-testid="${a}"]`)!.nextElementSibling === document.querySelector(`[data-testid="${b}"]`), [above, testid]);
    assert.equal(await below(profile.page, "get-app", "show-qr"), true);
    await profile.page.context().close();

    const invite = await open(`/${npub}#${TOKEN}`);
    assert.equal(await showQr(invite.page).count(), 1);
    assert.equal(await showQr(invite.page).getAttribute("data-testid"), "invite-show-qr");
    assert.equal(await invite.page.getByTestId("show-qr").isVisible(), false);
    assert.equal(await below(invite.page, "invite-open", "invite-show-qr"), true);
    await invite.page.context().close();
  });

  for (const [face, path] of [
    ["profile", `/${npub}`],
    ["invite", `/${npub}#${TOKEN}`],
  ] as const) {
    it(`draws exactly the address being viewed on the ${face} face, read back from the canvas and from a screenshot`, async () => {
      const { page, requests, answers } = await open(path);
      const before = requests.length;
      await showQr(page).click();
      await page.getByTestId("qr-dialog").waitFor();
      assert.equal(await page.getByTestId("qr-line").textContent(), "Scan with your phone's camera to open this page there");
      assert.equal(await readCanvas(page), world.page + path);
      assert.equal(await readCanvas(page), page.url());
      assert.equal(await readScreenshot(page.getByTestId("qr-code")), world.page + path);
      // Drawn here: no request to the server or to any other site.
      assert.equal(requests.length, before);
      for (const url of requests) assert.ok(url.startsWith(world.page), url);
      if (face === "invite") {
        // What reached the server, and all it sent back, without the token.
        for (const url of requests) assert.ok(!url.includes(TOKEN), url);
        for (const body of await Promise.all(answers)) assert.ok(!body.includes(TOKEN));
      }
      await page.context().close();
    });
  }

  it("follows the address when what follows # changes", async () => {
    const { page } = await open(`/${npub}`);
    await showQr(page).click();
    await page.evaluate(() => (location.hash = "#later-token"));
    await page.waitForFunction(() => location.hash === "#later-token");
    assert.equal(await readCanvas(page), `${world.page}/${npub}#later-token`);
    await page.context().close();
  });

  it("closes with Close, Esc and a click outside, and gives focus back to the button", async () => {
    const { page } = await open(`/${npub}#${TOKEN}`);
    const dialog = page.getByTestId("qr-dialog");
    const button = showQr(page);
    const focused = () => page.evaluate(() => document.activeElement?.getAttribute("data-testid"));

    // By keyboard: Tab to the button, Enter opens, focus moves in to Close, Tab stays inside, Esc closes.
    await button.focus();
    await page.keyboard.press("Enter");
    await dialog.waitFor();
    assert.equal(await focused(), "qr-close");
    await page.keyboard.press("Tab");
    assert.equal(await page.evaluate(() => document.getElementById("qr")!.contains(document.activeElement) || document.activeElement === document.body), true);
    await page.keyboard.press("Escape");
    await dialog.waitFor({ state: "hidden" });
    assert.equal(await focused(), "invite-show-qr");

    await button.click();
    await page.getByTestId("qr-close").click();
    await dialog.waitFor({ state: "hidden" });
    assert.equal(await focused(), "invite-show-qr");

    await button.click();
    await dialog.waitFor();
    await page.getByTestId("qr-line").click();
    assert.equal(await dialog.isVisible(), true, "a click inside keeps it open");
    await page.mouse.click(5, 5);
    await dialog.waitFor({ state: "hidden" });
    assert.equal(await focused(), "invite-show-qr");
    await page.context().close();
  });

  it("fits a phone and a computer, light and dark, with dark modules on a white ground that a camera reads", async () => {
    for (const width of [390, 1280]) {
      for (const colorScheme of ["light", "dark"] as const) {
        for (const path of [`/${npub}`, `/${npub}#${TOKEN}`]) {
          const { page } = await open(path, { width, colorScheme });
          await showQr(page).click();
          const dialog = page.getByTestId("qr-dialog");
          await dialog.waitFor();
          const box = (await dialog.boundingBox())!;
          const label = `${width} ${colorScheme} ${path}`;
          assert.ok(box.x >= 0 && box.y >= 0 && box.x + box.width <= width && box.y + box.height <= 844, label);
          const code = (await page.getByTestId("qr-code").boundingBox())!;
          assert.ok(code.width >= 200, `${label}: ${code.width} px wide`);
          assert.equal(await readScreenshot(dialog), world.page + path, label);
          // Only black and white, in both themes; the quiet zone's corner white, the first dark pixel along the
          // diagonal (the top left finder) four modules in.
          const drawn = await page.getByTestId("qr-code").evaluate((canvas: HTMLCanvasElement) => {
            const { data, width } = canvas.getContext("2d")!.getImageData(0, 0, canvas.width, canvas.height);
            const colours = new Set<string>();
            for (let i = 0; i < data.length; i += 4) colours.add(`${data[i]},${data[i + 1]},${data[i + 2]},${data[i + 3]}`);
            let firstDark = 0;
            while (data[(firstDark * width + firstDark) * 4] === 255) firstDark++;
            return { colours: [...colours].sort(), corner: Array.from(data.slice(0, 4)), firstDark, width };
          });
          assert.deepEqual(drawn.colours, ["0,0,0,255", "255,255,255,255"], label);
          assert.deepEqual(drawn.corner, [255, 255, 255, 255], label);
          // n modules across, quiet zone of 4: the finder starts at 4/n of the width.
          const n = Math.round(drawn.width / (drawn.firstDark / 4));
          assert.equal((n - 8 - 17) % 4, 0, `${label}: ${n} modules`);
          assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, label);
          await page.context().close();
        }
      }
    }
  });

  it("says so when the address is too long for a code", async () => {
    const { page } = await open(`/${npub}#${"x".repeat(2400)}`);
    await showQr(page).click();
    await page.getByTestId("qr-too-long").waitFor();
    assert.equal(await page.getByTestId("qr-code").isVisible(), false);
    assert.equal(await page.getByTestId("qr-too-long").textContent(), "This address is too long for a QR code.");
    await page.context().close();
  });

  it("breaks no rule of the Content-Security-Policy and throws nothing", () => {
    assert.deepEqual(errors, []);
  });
});
