// SPDX-License-Identifier: AGPL-3.0-only
// `npm run screenshots -- <folder>`: both faces of the page, alone and with "Show QR code" open, at phone (390 px) and
// computer (1280 px) width, light and dark, and the privacy note (#372), against the local relay with the sample person. Into `screenshots/` unless a folder is given.
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { DEFAULT_RELAYS } from "../src/config.ts";
import { launch } from "../test/browser.ts";
import { EMIL, npubOf, startWorld } from "../test/fixtures.ts";

const folder = process.argv[2] ?? "screenshots";
mkdirSync(folder, { recursive: true });
const world = await startWorld();
const browser = await launch();
try {
  const npub = npubOf(EMIL);
  for (const [face, path] of [
    ["profile", `/${npub}`],
    ["invite", `/${npub}#sample-invite-token`],
  ] as const) {
    for (const [size, viewport] of [
      ["phone", { width: 390, height: 844 }],
      ["desktop", { width: 1280, height: 800 }],
    ] as const) {
      for (const colorScheme of ["light", "dark"] as const) {
        const page = await browser.newPage({ viewport, colorScheme });
        await page.goto(world.page + path);
        await page.waitForFunction(() => !document.getElementById("copy")?.hidden);
        await page.getByTestId("photo").evaluate((img: HTMLImageElement) => img.decode());
        const file = join(folder, `${face}-${size}-${colorScheme}.png`);
        await page.screenshot({ path: file, fullPage: true });
        console.log(file);
        // The same face with "Show QR code" open: the overlay covers the screen, so the screen is what is shown.
        await page.getByRole("button", { name: "Show QR code" }).click();
        await page.getByTestId("qr-dialog").waitFor();
        const qr = join(folder, `${face}-${size}-${colorScheme}-qr.png`);
        await page.screenshot({ path: qr });
        console.log(qr);
        await page.close();
      }
    }
  }
  // The privacy and terms note, linked from the foot of both faces, naming the app's relays as it will live. The note
  // itself asks no relay, so this page server never contacts them.
  const live = await startWorld({ env: { RELAYS: DEFAULT_RELAYS.join(",") } });
  try {
    for (const [size, viewport] of [
      ["phone", { width: 390, height: 844 }],
      ["desktop", { width: 1280, height: 800 }],
    ] as const) {
      for (const colorScheme of ["light", "dark"] as const) {
        const page = await browser.newPage({ viewport, colorScheme });
        await page.goto(`${live.page}/privacy`);
        const file = join(folder, `privacy-${size}-${colorScheme}.png`);
        await page.screenshot({ path: file, fullPage: true });
        console.log(file);
        await page.close();
      }
    }
  } finally {
    await live.stop();
  }
} finally {
  await browser.close();
  await world.stop();
}
