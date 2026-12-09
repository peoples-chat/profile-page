// SPDX-License-Identifier: AGPL-3.0-only
// No White Noise source. The page's style, its few lines of script and the logo, served from the page's own host so
// that the Content-Security-Policy can allow nothing else. Colours are the design's Moss palette (light and dark, as
// `m-invited-start.dc.html` and `m-invited-start-dark.dc.html`); the logo is the design's in-app logo (`Main.dc.html`).
import { sha256, toHex } from "./nostr.ts";
import { qrCode } from "./qr.ts";

const GREEN = "#3A6647";
const GOLD = "#D4A53A";
const WAVE =
  "M26.35 34.72L26.83 32.86L27.18 31.62L27.52 30.47L27.86 29.43L28.18 28.50L28.34 28.07L28.58 27.49L28.88 26.80L29.02 26.51L29.22 26.13L29.37 26.44L29.50 26.74L29.71 27.24L29.85 27.61L30.07 28.21L30.21 28.65L30.51 29.61L30.88 30.96L31.18 32.15L31.48 33.45L31.95 35.58L32.19 36.61L32.51 37.91L32.76 38.84L33.00 39.70L33.17 40.25L33.51 41.30L33.76 42.01L33.93 42.46L34.12 42.92L34.30 43.34L34.56 43.90L34.78 44.31L35.06 44.80L35.28 45.13L35.55 45.50L35.80 45.81L36.09 46.11L36.32 46.32L36.65 46.58L36.95 46.76L37.23 46.91L37.59 47.06L37.91 47.16L38.15 47.21L38.40 47.24L38.58 47.26L38.83 47.26L39.09 47.24L39.34 47.21L39.58 47.16L39.89 47.06L40.12 46.98L40.45 46.82L40.72 46.66L40.99 46.47L41.24 46.27L41.54 45.99L41.73 45.79L41.98 45.49L42.19 45.22L42.42 44.89L42.64 44.54L42.87 44.15L43.07 43.77L43.27 43.38L43.55 42.77L43.75 42.30L43.93 41.84L44.21 41.12L44.40 40.59L44.67 39.79L44.95 38.92L45.22 38.00L45.50 37.03L45.78 36.01L46.06 34.94L46.18 34.42L46.22 34.12L46.22 33.96L46.20 33.66L46.13 33.36L46.08 33.21L45.96 32.93L45.81 32.67L45.62 32.43L45.40 32.22L45.15 32.03L45.02 31.96L44.74 31.82L44.45 31.73L44.15 31.68L44.00 31.66L43.69 31.67L43.39 31.71L43.24 31.75L42.95 31.85L42.68 31.99L42.43 32.17L42.20 32.37L42.10 32.48L41.91 32.73L41.77 33.00L41.70 33.14L41.61 33.43L41.26 34.81L40.82 36.38L40.48 37.53L40.14 38.57L39.82 39.50L39.66 39.93L39.42 40.51L39.12 41.20L38.98 41.49L38.78 41.87L38.63 41.56L38.50 41.26L38.29 40.76L38.15 40.39L37.93 39.79L37.79 39.35L37.49 38.39L37.12 37.04L36.82 35.85L36.52 34.55L36.05 32.42L35.81 31.39L35.49 30.09L35.24 29.16L35.00 28.30L34.83 27.75L34.49 26.70L34.24 25.99L34.07 25.54L33.88 25.08L33.70 24.66L33.44 24.10L33.22 23.69L32.94 23.20L32.72 22.87L32.45 22.50L32.20 22.19L31.91 21.89L31.68 21.68L31.35 21.42L31.05 21.24L30.77 21.09L30.41 20.94L30.09 20.84L29.85 20.79L29.60 20.76L29.42 20.74L29.17 20.74L28.91 20.76L28.66 20.79L28.42 20.84L28.11 20.94L27.88 21.02L27.55 21.18L27.28 21.34L27.01 21.53L26.76 21.73L26.54 21.93L26.32 22.16L26.06 22.46L25.81 22.78L25.58 23.11L25.36 23.46L25.15 23.82L24.95 24.20L24.73 24.62L24.54 25.04L24.26 25.68L23.88 26.65L23.69 27.15L23.42 27.94L23.23 28.51L22.96 29.38L22.50 30.97L22.22 31.99L21.94 33.06L21.85 33.43L21.80 33.73L21.78 33.88L21.79 34.19L21.80 34.34L21.87 34.64L21.92 34.79L22.04 35.07L22.19 35.33L22.29 35.45L22.38 35.57L22.60 35.78L22.72 35.88L22.98 36.04L23.26 36.18L23.40 36.23L23.70 36.30L23.85 36.32L24.00 36.34L24.31 36.33L24.46 36.32L24.76 36.25L25.05 36.15L25.19 36.08L25.32 36.01L25.57 35.83L25.69 35.74L25.90 35.52L26.09 35.27L26.16 35.14L26.23 35.00Z";

const LOGO_SHAPES = `<path fill="${GREEN}" d="M20 0H48A20 20 0 0 1 68 20V48A20 20 0 0 1 48 68H4A4 4 0 0 1 0 64V20A20 20 0 0 1 20 0Z"/><path fill="${GOLD}" d="M10.60 34.00a4.68 4.68 0 1 0 9.36 0a4.68 4.68 0 1 0 -9.36 0Z"/><path fill="${GOLD}" d="M48.04 34.00a4.68 4.68 0 1 0 9.36 0a4.68 4.68 0 1 0 -9.36 0Z"/><path fill="${GOLD}" d="${WAVE}"/>`;

/** The logo inline, for the page's header. */
export const logo = (size: number) => `<svg aria-hidden="true" width="${size}" height="${size}" viewBox="0 0 68 68">${LOGO_SHAPES}</svg>`;

/** A small QR glyph for "Show QR code", in the button's colour. */
export const qrIcon = `<svg aria-hidden="true" width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" stroke-width="1.6"><rect x="1.8" y="1.8" width="5.4" height="5.4" rx="1"/><rect x="10.8" y="1.8" width="5.4" height="5.4" rx="1"/><rect x="1.8" y="10.8" width="5.4" height="5.4" rx="1"/><path d="M10.8 10.8h2.4v2.4h-2.4zM13.2 13.2h3v3h-3zM15.6 10.8v.6M10.8 15.6h.6" stroke-linecap="round"/></svg>`;

/** The logo as a file, for the browser's tab. */
export const favicon = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 68 68">${LOGO_SHAPES}</svg>`;

export const css = `
:root {
  color-scheme: light dark;
  --bg: #FDFDFB; --text: #1E2A22; --muted: #566259; --border: #E1E6DE; --surface: #F2F5F0; --card: #FFFFFF;
  --primary: #3A6647; --on-primary: #FFFFFF; --link: #2F5A3D; --tint: #DCE8DD; --on-tint: #2C5237;
}
@media (prefers-color-scheme: dark) {
  :root {
    --bg: #121A15; --text: #EAEFE8; --muted: #9DAAA0; --border: #28342C; --surface: #18221C; --card: #121A15;
    --primary: #3B7550; --on-primary: #FFFFFF; --link: #9AD2AB; --tint: #213327; --on-tint: #A9D4B5;
  }
}
* { box-sizing: border-box; }
html { -webkit-text-size-adjust: 100%; }
body {
  margin: 0; min-height: 100vh; background: var(--bg); color: var(--text);
  font-family: 'Albert Sans', system-ui, -apple-system, 'Segoe UI', 'Helvetica Neue', Arial, sans-serif; font-size: 16px; line-height: 1.35;
}
[hidden] { display: none !important; }
a { color: var(--link); }
.page { max-width: 480px; margin: 0 auto; padding: 16px 24px 40px; display: flex; flex-direction: column; gap: 20px; }
.top { display: flex; align-items: center; padding: 4px 0; }
.brand { display: inline-flex; align-items: center; gap: 10px; color: var(--text); text-decoration: none; font-size: 17px; font-weight: 600; }
main { display: flex; flex-direction: column; align-items: stretch; gap: 18px; }
.who { display: flex; flex-direction: column; align-items: center; gap: 10px; padding-top: 24px; text-align: center; }
.avatar {
  width: 96px; height: 96px; flex-shrink: 0; border-radius: 50%; object-fit: cover; background: var(--tint); color: var(--on-tint);
  display: flex; align-items: center; justify-content: center; font-size: 32px; font-weight: 600;
}
h1 { margin: 4px 0 0; font-size: 26px; font-weight: 700; text-align: center; overflow-wrap: anywhere; }
.about { margin: 0; font-size: 15.5px; color: var(--muted); text-align: center; white-space: pre-line; overflow-wrap: anywhere; }
#invite { display: flex; flex-direction: column; gap: 18px; }
#invite h1 { margin: 0; }
.steps { list-style: none; margin: 0; padding: 14px 16px; border-radius: 16px; background: var(--surface); display: flex; flex-direction: column; gap: 12px; }
.steps li { display: flex; align-items: center; gap: 12px; font-size: 15.5px; }
.steps .n {
  width: 28px; height: 28px; flex-shrink: 0; border-radius: 50%; background: var(--tint); color: var(--on-tint);
  display: flex; align-items: center; justify-content: center; font-size: 14px; font-weight: 700;
}
.actions { display: flex; flex-direction: column; gap: 10px; }
.button {
  min-height: 52px; padding: 0 20px; border: 0; border-radius: 26px; font: inherit; font-size: 16px; font-weight: 600;
  display: flex; align-items: center; justify-content: center; text-align: center; text-decoration: none; cursor: pointer;
}
.button.primary { background: var(--primary); color: var(--on-primary); }
.button.secondary { background: transparent; color: var(--link); }
.button.outline { background: var(--card); color: var(--text); border: 1px solid var(--border); }
.note { margin: 0; font-size: 14px; color: var(--muted); text-align: center; }
.key { display: flex; flex-direction: column; gap: 6px; }
.label { font-size: 13px; font-weight: 700; color: var(--muted); }
.key-row { display: flex; align-items: center; gap: 10px; padding: 10px 10px 10px 16px; border: 1px solid var(--border); border-radius: 14px; background: var(--surface); }
.key code { flex: 1; min-width: 0; font: 13.5px/1.4 ui-monospace, 'SF Mono', Menlo, Consolas, monospace; word-break: break-all; color: var(--text); }
.copy {
  flex-shrink: 0; min-height: 36px; padding: 0 14px; border: 1px solid var(--border); border-radius: 18px; background: var(--card);
  color: var(--link); font: inherit; font-size: 14px; font-weight: 600; cursor: pointer;
}
.button.quiet { min-height: 44px; gap: 8px; background: transparent; color: var(--muted); font-size: 15px; }
.button.quiet:hover { color: var(--text); }
.qr {
  width: min(360px, calc(100vw - 32px)); max-height: calc(100vh - 32px); padding: 0; border: 1px solid var(--border); border-radius: 24px;
  background: var(--card); color: var(--text);
}
.qr::backdrop { background: rgba(10, 16, 12, 0.6); }
.qr-box { display: flex; flex-direction: column; align-items: center; gap: 16px; padding: 24px; text-align: center; }
/* Dark modules on a white ground with its quiet zone, in both themes, so that a phone's camera reads it. */
.qr canvas { display: block; width: 100%; max-width: 100%; height: auto; aspect-ratio: 1; border-radius: 8px; background: #FFFFFF; image-rendering: pixelated; }
.qr-line { margin: 0; font-size: 15.5px; }
.qr-too-long { margin: 0; color: var(--muted); }
.qr .button { align-self: stretch; }
.divider { height: 1px; background: var(--border); margin: 4px 0; }
.others { display: flex; flex-direction: column; gap: 10px; }
.foot { text-align: center; font-size: 14px; }
.foot a { color: var(--muted); }
.foot a:hover { color: var(--text); }
.doc { gap: 12px; }
.doc h1 { text-align: left; margin-top: 8px; }
.doc section { display: flex; flex-direction: column; gap: 8px; }
.doc h2 { margin: 14px 0 0; font-size: 18px; font-weight: 700; }
.doc p { margin: 0; font-size: 15.5px; line-height: 1.5; overflow-wrap: anywhere; }
.doc .updated { font-size: 14px; color: var(--muted); }
body.invite .not-invite { display: none !important; }
body:not(.invite) .only-invite { display: none !important; }
@media (min-width: 720px) {
  .page { padding-top: 32px; }
  main { padding: 8px 32px 32px; border: 1px solid var(--border); border-radius: 28px; background: var(--card); }
  .who { padding-top: 32px; }
}
`;

/**
 * Reads what follows `#`, which never reaches the server: an invitation token turns the page into its invite face, and
 * "I already have it" opens the app with it. Also sends "Get the app" to the visitor's platform, copies the key, and
 * draws "Show QR code" from the whole address, `#` part included, with the encoder of `qr.ts`.
 */
export const script = `(() => {
  const body = document.body;
  const npub = body.dataset.npub;
  const ua = navigator.userAgent;
  const platform = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1) ? "Ios"
    : /Android/.test(ua) ? "Android" : /Windows/.test(ua) ? "Windows" : /Macintosh|Mac OS X/.test(ua) ? "Macos"
    : /Linux|X11|CrOS/.test(ua) ? "Linux" : "";
  const target = platform && body.dataset["getApp" + platform];
  if (target) for (const link of document.querySelectorAll("[data-get-app]")) link.href = target;

  const invite = () => {
    const token = location.hash.slice(1);
    const valid = /^[A-Za-z0-9._~-]{1,512}$/.test(token);
    body.classList.toggle("invite", valid);
    document.getElementById("invite").hidden = !valid;
    document.getElementById("open-invite").href = valid ? "peopleschat://" + npub + "#" + token : "peopleschat://" + npub;
  };
  invite();
  addEventListener("hashchange", invite);

  const copy = document.getElementById("copy");
  const key = document.getElementById("key");
  copy.hidden = false;
  let timer;
  copy.addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(npub);
    } catch {
      const range = document.createRange();
      range.selectNodeContents(key);
      getSelection().removeAllRanges();
      getSelection().addRange(range);
      document.execCommand("copy");
    }
    copy.textContent = copy.dataset.copied;
    clearTimeout(timer);
    timer = setTimeout(() => (copy.textContent = copy.dataset.copy), 2000);
  });

  // "Show QR code": the whole address, with what follows #, drawn here in the browser and never sent anywhere.
  const qrCode = ${qrCode};
  const dialog = document.getElementById("qr");
  const canvas = document.getElementById("qr-code");
  const tooLong = document.getElementById("qr-too-long");
  const draw = () => {
    let modules;
    try {
      modules = qrCode(location.href);
    } catch {
      modules = undefined;
    }
    canvas.hidden = !modules;
    tooLong.hidden = !!modules;
    if (!modules) return;
    const quiet = 4;
    const n = modules.length + 2 * quiet;
    // A whole number of screen pixels per module, so that every module has the same size and sharp edges.
    const room = canvas.parentElement.clientWidth - 48;
    const cssModule = Math.max(1, Math.floor(room / n));
    canvas.style.width = canvas.style.height = n * cssModule + "px";
    const scale = Math.max(1, Math.round(cssModule * (devicePixelRatio || 1)));
    canvas.width = canvas.height = n * scale;
    const g = canvas.getContext("2d");
    g.fillStyle = "#FFFFFF";
    g.fillRect(0, 0, n * scale, n * scale);
    g.fillStyle = "#000000";
    modules.forEach((row, y) => row.forEach((dark, x) => dark && g.fillRect((x + quiet) * scale, (y + quiet) * scale, scale, scale)));
  };
  let opener;
  for (const button of document.querySelectorAll("[data-show-qr]")) {
    button.hidden = false;
    button.addEventListener("click", () => {
      opener = button;
      dialog.showModal();
      draw();
    });
  }
  document.getElementById("qr-close").addEventListener("click", () => dialog.close());
  // A click on the backdrop lands on the dialog itself; the box inside covers all of the dialog.
  dialog.addEventListener("click", (event) => event.target === dialog && dialog.close());
  dialog.addEventListener("close", () => opener && opener.isConnected && opener.focus());
  addEventListener("hashchange", () => dialog.open && draw());
})();
`;

/**
 * The page's files. Each is served at its plain path (`/page.js`) and at a name that changes with its content
 * (`/page.<version>.js`), which is the one the page links: a deploy changes the name, so a cache in front never hands out
 * an old script or style with new HTML, and needs no purge.
 */
export type PageFile = { path: string; body: string; type: string };

export const pageFiles: readonly PageFile[] = [
  { path: "/page.css", body: css, type: "text/css; charset=utf-8" },
  { path: "/page.js", body: script, type: "text/javascript; charset=utf-8" },
  { path: "/favicon.svg", body: favicon, type: "image/svg+xml" },
];

/** A file's version: the first 10 hex digits of the SHA-256 of its content. */
export const versionOf = async (body: string) => toHex(await sha256(new TextEncoder().encode(body))).slice(0, 10);

/** `/page.js` with `version` in its name: `/page.<version>.js`. */
export const versionedPath = (path: string, version: string) => path.replace(/(\.[a-z]+)$/, `.${version}$1`);

/** `/page.<10 hex digits>.js`, any version, split into the plain path and the version. */
export function splitVersion(path: string): { path: string; version: string } | undefined {
  const match = /^(\/[a-z]+)\.([0-9a-f]{10})(\.[a-z]+)$/.exec(path);
  return match ? { path: match[1]! + match[3]!, version: match[2]! } : undefined;
}
