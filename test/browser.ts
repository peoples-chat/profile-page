// SPDX-License-Identifier: AGPL-3.0-only
// The browser for the browser test and the screenshots: the system Chrome when there is one, else Playwright's
// Chromium (`npx playwright install chromium`).
import { existsSync } from "node:fs";
import { chromium, type LaunchOptions } from "playwright";

const chromes = ["/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", "/opt/google/chrome/chrome"];

export const launch = (options: LaunchOptions = {}) =>
  chromium.launch({ channel: !process.env.CI && chromes.some((path) => existsSync(path)) ? "chrome" : undefined, ...options });
