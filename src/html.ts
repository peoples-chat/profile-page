// SPDX-License-Identifier: AGPL-3.0-only
// No White Noise source: the web page has no counterpart in the apps. After `page` in the proof script of spike #177.
// "Open in White Noise" opens `marmot://profile/<npub>`, the link White Noise itself makes (whitenoise-ios
// `Shared/DeepLink.swift`, `DeepLink.profile(npub:).url`), so that a phone's camera reaching this page can hand it on.
//
// Both faces are in the page. The server never sees what follows `#`; the page's script shows the invite face when an
// invitation token is there (`assets.ts`).
import { logo, qrIcon } from "./assets.ts";
import type { Config } from "./config.ts";
import { firstName, initials, type Profile } from "./profile.ts";
import { en, type Paragraph } from "./strings.ts";

export function esc(value: string): string {
  return value.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}

/** `npub1abcd…wxyz`, the name of someone without a profile. */
export const shortKey = (npub: string) => `${npub.slice(0, 10)}…${npub.slice(-6)}`;

/** Where the privacy and terms note is, linked from the foot of both faces. */
export const PRIVACY_PATH = "/privacy";

/** A relay's name for people: its host, as `nos.lol`. */
const relayName = (relay: string) => {
  try {
    return new URL(relay).host;
  } catch {
    return relay;
  }
};

/** A paragraph of the note as HTML: its words escaped, its links as links. */
const words = (paragraph: Paragraph) =>
  (typeof paragraph === "string" ? [paragraph] : paragraph)
    .map((part) => (typeof part === "string" ? esc(part) : `<a href="${esc(part.href)}">${esc(part.text)}</a>`))
    .join("");

/**
 * The privacy and terms note (#372): what the page shows, what it fetches, what the host sees, no tracking, who runs
 * it, and a link to the terms. Plain HTML without script; the relays it names are the ones this page asks (`RELAYS`).
 */
export function renderPrivacy(config: Config, href: (path: string) => string = (path) => path, t = en): string {
  const note = t.privacy;
  const sections = note
    .sections(config.relays.map(relayName))
    .map(
      (section) =>
        `<section>\n<h2>${esc(section.heading)}</h2>\n${section.paragraphs.map((paragraph) => `<p>${words(paragraph)}</p>`).join("\n")}\n</section>`,
    )
    .join("\n");
  return `<!doctype html>
<html lang="${t.lang}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(`${note.title} · peoples.chat`)}</title>
<meta name="robots" content="noindex, nofollow">
<meta name="referrer" content="no-referrer">
<link rel="canonical" href="${esc(config.origin + PRIVACY_PATH)}">
<link rel="icon" href="${esc(href("/favicon.svg"))}" type="image/svg+xml">
<link rel="stylesheet" href="${esc(href("/page.css"))}">
</head>
<body data-testid="privacy">
<div class="page">
<header class="top"><a class="brand" href="https://peoples.chat/">${logo(32)}<span>${esc(t.logo)}</span></a></header>
<main class="doc">
<h1>${esc(note.title)}</h1>
<p class="updated" data-testid="privacy-updated">${esc(note.updated)}</p>
<p>${esc(note.intro)}</p>
${sections}
</main>
</div>
</body>
</html>
`;
}

/**
 * The page. `href` gives the address of each of the page's files (`/page.css`, `/page.js`, `/favicon.svg`): the handler
 * passes their versioned names, so that a cache never pairs this HTML with an older script or style.
 */
export function renderPage(npub: string, profile: Profile, config: Config, href: (path: string) => string = (path) => path, t = en): string {
  const name = profile.name ?? shortKey(npub);
  const title = t.title(name);
  const description = profile.about ?? t.description;
  const photo = profile.picture ? `/${npub}/photo` : undefined;
  const avatar = photo
    ? `<img class="avatar" src="${photo}" alt="${esc(t.photo(name))}" width="96" height="96" data-testid="photo">`
    : `<div class="avatar" aria-hidden="true" data-testid="initials">${esc(initials(profile.name))}</div>`;
  const getAppData = Object.entries(config.getAppBy)
    .map(([platform, url]) => ` data-get-app-${platform}="${esc(url)}"`)
    .join("");
  const steps = t.steps(profile.name ? firstName(profile.name) : undefined);
  const getApp = esc(config.getApp);
  // Hidden until the page's script runs: it draws the code in the browser, from the whole address with its `#` part.
  const showQr = (testid: string, only = "") =>
    `<button type="button" class="button quiet${only ? ` ${only}` : ""}" data-show-qr aria-haspopup="dialog" aria-controls="qr" hidden data-testid="${testid}">${qrIcon}<span>${esc(t.showQr)}</span></button>`;
  return `<!doctype html>
<html lang="${t.lang}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<meta name="robots" content="noindex, nofollow">
<meta name="referrer" content="no-referrer">
<meta name="description" content="${esc(description)}">
<meta property="og:type" content="profile">
<meta property="og:site_name" content="peoples.chat">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(description)}">
<meta property="og:url" content="${esc(`${config.origin}/${npub}`)}">
${photo ? `<meta property="og:image" content="${esc(config.origin + photo)}">\n` : ""}<meta name="twitter:card" content="summary">
<link rel="canonical" href="${esc(`${config.origin}/${npub}`)}">
<link rel="icon" href="${esc(href("/favicon.svg"))}" type="image/svg+xml">
<link rel="stylesheet" href="${esc(href("/page.css"))}">
<script src="${esc(href("/page.js"))}" defer></script>
</head>
<body data-npub="${npub}" data-testid="page"${getAppData}>
<div class="page">
<header class="top"><a class="brand" href="https://peoples.chat/">${logo(32)}<span>${esc(t.logo)}</span></a></header>
<main>
<div class="who">
${avatar}
<h1 class="not-invite" data-testid="name">${esc(name)}</h1>
</div>
<section id="invite" class="only-invite" hidden data-testid="invite">
<h1 data-testid="invite-title">${esc(t.invited(name))}</h1>
<ol class="steps" data-testid="invite-steps">
${steps.map((step, i) => `<li><span class="n" aria-hidden="true">${i + 1}</span><span>${esc(step)}</span></li>`).join("\n")}
</ol>
<div class="actions">
<a class="button primary" href="${getApp}" data-get-app data-testid="invite-get-app">${esc(t.inviteGetApp)}</a>
<a class="button secondary" id="open-invite" href="peopleschat://${npub}" data-testid="invite-open">${esc(t.inviteHaveApp)}</a>
${showQr("invite-show-qr")}
</div>
<p class="note" data-testid="invite-note">${esc(t.inviteNote)}</p>
<div class="divider" role="presentation"></div>
</section>
${profile.about ? `<p class="about" data-testid="about">${esc(profile.about)}</p>\n` : ""}<div class="key">
<span class="label" id="key-label">${esc(t.key)}</span>
<div class="key-row"><code id="key" aria-labelledby="key-label" data-testid="key">${npub}</code><button type="button" class="copy" id="copy" hidden data-copy="${esc(t.copy)}" data-copied="${esc(t.copied)}" data-testid="copy">${esc(t.copy)}</button></div>
</div>
<div class="actions">
<a class="button primary not-invite" href="peopleschat://${npub}" data-testid="open-app">${esc(t.openInApp)}</a>
<a class="button secondary not-invite" href="${getApp}" data-get-app data-testid="get-app">${esc(t.getApp)}</a>
${showQr("show-qr", "not-invite")}
</div>
<div class="others" aria-label="${esc(t.otherApps)}">
<a class="button outline" href="marmot://profile/${npub}" data-testid="open-white-noise">${esc(t.openInWhiteNoise)}</a>
<a class="button outline" href="nostr:${npub}" data-testid="open-nostr">${esc(t.openInNostr)}</a>
</div>
</main>
<footer class="foot"><a href="${PRIVACY_PATH}" data-testid="privacy-link">${esc(t.privacyLink)}</a></footer>
</div>
<dialog id="qr" class="qr" aria-labelledby="qr-line" data-testid="qr-dialog">
<div class="qr-box">
<canvas id="qr-code" role="img" aria-label="${esc(t.qrLabel)}" data-testid="qr-code"></canvas>
<p class="qr-too-long" id="qr-too-long" hidden data-testid="qr-too-long">${esc(t.qrTooLong)}</p>
<p class="qr-line" id="qr-line" data-testid="qr-line">${esc(t.qrLine)}</p>
<button type="button" class="button outline" id="qr-close" autofocus data-testid="qr-close">${esc(t.close)}</button>
</div>
</dialog>
</body>
</html>
`;
}
