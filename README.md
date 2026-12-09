# profile-page

The page behind `https://on.peoples.chat/<npub>`: what someone without the app sees when they open a peoples.chat
profile link or scan its QR code. It is one TypeScript function, `handle(req: Request): Promise<Response>`, that runs
under Node on a developer's machine, and later as a Bunny standalone script or on a server. It has no runtime
dependencies and holds no identities: it reads public profiles from Nostr relays and stores nothing.

It is meant to live in a repository of its own (proposed: `peoples-chat/profile-page`). Until that repository exists it
is the `profile-page/` folder of the app's repository, and nothing in it depends on the app.

## What it serves

| Path | Answer |
| --- | --- |
| `/npub1…`, `/nprofile1…` | The profile face: photo, name, about text, the key with Copy, "Open in peoples.chat" (`peopleschat://<npub>`), "Get peoples.chat", "Open in White Noise" (`marmot://profile/<npub>`) and "Open in Nostr" (`nostr:<npub>`). Open Graph tags, `noindex`. |
| `/npub1…#<token>` | The invite face, on top of the same page: "Emil Dahl invited you to chat", the three steps, "Get the app", "I already have it" (`peopleschat://<npub>#<token>`) and "Install the app, then open this link again". The key, White Noise and Nostr stay below. The server never sees the part after `#`: a few lines of script on the page read it. |
| Both faces | "Show QR code", a quiet button under "Get peoples.chat" (profile face) and under "I already have it" (invite face). It opens an overlay with a QR code of exactly the address in the address bar, `#<token>` included, the line "Scan with your phone's camera to open this page there" and Close (Esc and a click outside close it too), so that someone who opened a link on a computer can carry the page to their phone, where the app is. The page's script draws the code in the browser with the page's own encoder (`src/qr.ts`: byte mode, error correction M, a quiet zone of four modules, black on white in both themes). Neither the server nor any other site is asked for it. |
| `/npub1…/photo` | The profile's photo, fetched by the page, so that the visitor never contacts the photo's host. |
| `/.well-known/assetlinks.json` | Android App Links, once `ANDROID_CERT_SHA256` is set; 404 until then. |
| `/.well-known/apple-app-site-association` | iOS universal links, once `APPLE_TEAM_ID` is set; 404 until then. |
| `/page.css`, `/page.js`, `/favicon.svg` | The page's style, script and icon. Nothing is loaded from another host. |

A profile counts only when its event id and Schnorr signature check out (`src/nostr.ts`), so a relay cannot hand out a
made-up profile for someone's key. Names and about texts are shown as plain text, cleaned as White Noise cleans them
(`src/profile.ts`, from `ContentSanitizer.swift`). An `nprofile`'s relay hints are ignored, as the app ignores them: a
link cannot make the page connect to a host of its choosing.

## Run it

Node 24 or later; there is no build step (Node runs the TypeScript directly).

```sh
npm run dev     # with a relay on this machine and one sample person: prints the two links to open
npm start       # against the real relays: open http://localhost:8787/npub1…
```

`npm run dev` needs no internet. `npm start` asks the public relays below for each profile you open.

## Test it

```sh
npm install                          # TypeScript and Playwright, for the checks and the browser test only
npx playwright install chromium      # unless Google Chrome is installed
npm test                             # every test, against a relay the tests start on this machine
npm run check                        # the type check
npm run screenshots -- screenshots   # both faces, alone and with Show QR code open, phone and computer width, light and dark
```

The tests start their own relay (`test/relay.ts`, NIP-01 in memory) and their own page server, each on a free port, and
publish signed profiles to that relay. Nothing reaches a public relay. The QR tests read the drawn code back with jsQR
(Apache-2.0), a development dependency the page itself never loads.

## Settings

All are environment variables; on Bunny they are the script's variables and secrets.

| Variable | Default | What |
| --- | --- | --- |
| `RELAYS` | The app's account relays: `relay.us.whitenoise.chat`, `relay.eu.whitenoise.chat`, `nos.lol`, `relay.primal.net`, `whitenoise.nostrdev.com`, `relay.peoples.chat` | Comma-separated `wss://` addresses to ask for profiles |
| `PUBLIC_ORIGIN` | `https://on.peoples.chat` | The page's own address, for the Open Graph tags |
| `GET_APP` | `https://peoples.chat/` | Where "Get the app" and "Get peoples.chat" lead when no platform's variable is set, and without script |
| `GET_APP_IOS`, `GET_APP_ANDROID`, `GET_APP_MACOS`, `GET_APP_WINDOWS`, `GET_APP_LINUX` | unset | Where they lead on each platform, chosen by the page's script from the browser. Brian decides these |
| `ANDROID_CERT_SHA256` | unset | The SHA-256 of the Android signing certificate (`AA:BB:…`, 32 bytes) |
| `APPLE_TEAM_ID` | unset | The Apple developer team ID (10 characters) |
| `APP_ID` | `dk.alexandra.peoples.chat` | The app's id on Android and iOS |
| `RELAY_TIMEOUT_MS` | `2500` | The longest a page waits for relays (at most 10 000) |
| `PORT`, `HOST` | `8787`, `127.0.0.1` | Where `npm start` listens |
| `ALLOW_HTTP_PHOTOS` | unset | `1` lets photos come over plain http from any host. For tests and `npm run dev` only |

## Deploy it

Deploying is its own card (#369 and #370 in the app's repository); this is what it will need.

- **Bunny.** `src/bunny.ts` is the entry point: it hands `handle` to `Bunny.v1.serve`. A standalone script takes one
  file, so bundle it first, for example `npx esbuild src/bunny.ts --bundle --format=esm --outfile=dist/bunny.js`, and
  paste or upload `dist/bunny.js`. Give the script its own pull zone with the hostname `on.peoples.chat`, set the
  variables above, and turn the pull zone's access log off. Spike #177 found the one thing not yet tried on Bunny:
  whether a script can open a WebSocket out to a relay.
- **A server.** `node src/serve.ts` behind a TLS proxy (Caddy, nginx) that forwards to `127.0.0.1:8787`.
- **DNS.** A `CNAME` from `on.peoples.chat` to the pull zone, or an `A` record to the server.

## What the host sees

- **For each page:** the visitor's network address, the key in the address, and the browser's user agent, in passing,
  as for any web request. The page writes no log and sets no cookie. Bunny keeps access logs unless they are turned off
  on the pull zone; turn them off.
- **Never:** what follows `#` in the link (the invitation token). Browsers do not send it; only the page's script in the
  visitor's browser reads it, to set the "I already have it" link and to draw "Show QR code".
- **In memory, for a few minutes:** the profiles it has fetched (public data, signed by their owners), so that a link
  shared in a group chat does not ask the relays once per person. A restart forgets them. Nothing is written to disk.
- **Relays** see the page's address (not the visitor's) and which key it asked for. **Photo hosts** see the page's
  address, not the visitor's.
- The page has no accounts, no analytics and no third-party scripts or fonts. Its `Content-Security-Policy` allows only
  its own host.

## Licence

AGPL-3.0-only, as the app. See `LICENSE`. The QR encoder in `src/qr.ts` is our own, written after the structure of
Project Nayuki's QR Code generator library (MIT); no code of a library is vendored.
