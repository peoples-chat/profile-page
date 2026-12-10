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
| Both faces | "Privacy and terms", a small link at the foot of the page, to `/privacy`. |
| `/privacy` | The privacy and terms note: what the page shows, what it fetches (naming the relays in `RELAYS`), what the server sees (and that neither the page nor its host keeps access logs), no tracking, who runs it (the Alexandra Institute; ping@peoples.chat; the source, AGPL-3.0) and a link to the terms on the website, `https://peoples.chat/terms`. Plain HTML, no script, `noindex`. Its words are in `src/strings.ts` (`en.privacy`); Brian reviews them before they go live, and its "Last changed" line changes with them. |
| `/npub1…/photo` | The profile's photo, fetched by the page, so that the visitor never contacts the photo's host. |
| `/.well-known/assetlinks.json` | Android App Links for each key in `ANDROID_CERT_SHA256` (Play's app signing key and the upload key), once it is set; 404 until then. The one statement also carries the paths in `ANDROID_LINK_PATHS` as a Dynamic App Links relation extension. See [Android App Links](#android-app-links). |
| `/.well-known/apple-app-site-association` | iOS universal links, once `APPLE_TEAM_ID` is set; 404 until then. |
| `/page.<version>.css`, `/page.<version>.js`, `/favicon.<version>.svg` | The page's style, script and icon, under the names the page links: `<version>` is the first 10 hex digits of the file's SHA-256, worked out once when the page starts. The current version is cached for a year (`public, max-age=31536000, immutable`); an old or unknown version gets the current file, cached for an hour, so that a page cached before a deploy keeps working. Nothing is loaded from another host. |
| `/page.css`, `/page.js`, `/favicon.svg` | The same files without a version, cached for an hour. The page no longer links them. |
| `/`, `/index.html` | `301` to `https://peoples.chat/` (`ROOT_REDIRECT`). The page has no home of its own. |
| Anything over plain `http://` | `301` to the same address on `https://`, once `PUBLIC_ORIGIN` is `https://`. See [Redirects](#redirects). |

### Redirects

The page makes its redirects itself, in `handle()`, so that they are the same under Node and as a Bunny script and
need no setting on the pull zone.

- **http to https.** A link typed or pasted without `https://`, or an old one, should still open the profile, and an
  invite should not travel in the clear. So a request that came over plain http gets a `301` to the same host, path
  and query on `https://` (the standard port; an http port is dropped). The scheme is the one in `X-Forwarded-Proto`
  when a CDN or proxy in front sets it (Bunny does; its first value counts), else the request's own. This happens only
  when `PUBLIC_ORIGIN` is an `https://` origin, so that `npm start` and `npm run dev` on `http://localhost` keep working.
  `/.well-known/` files are redirected from http too, never from https: the apps fetch them over https, where they
  answer as before (404 until set).
- **`/` to peoples.chat.** `on.peoples.chat` only holds profiles; someone who opens it bare wants the app's site. In
  one step, also from http.
- **The `#…` part** (an invitation token) is never in a redirect: browsers do not send it, so the server cannot see it,
  and a browser keeps it across a redirect by itself. `test/browser.test.ts` follows one over real TLS.
- Redirects carry `Cache-Control: public, max-age=300`, as the pages, so that a mistake does not stick in browsers for
  long, and `Vary: X-Forwarded-Proto` on the one to https. There is no `Strict-Transport-Security` header yet.

### Android App Links

`assetlinks.json` holds one statement: the relation `delegate_permission/common.handle_all_urls`, and the target, the
app (`APP_ID`) with each key in `ANDROID_CERT_SHA256`. Unless `ANDROID_LINK_PATHS` is set empty, the statement also
carries the paths the app takes on this host, as a relation extension:

```json
"relation_extensions": {
  "delegate_permission/common.handle_all_urls": {
    "dynamic_app_link_components": [{ "/": "/npub1*" }, { "/": "/nprofile1*" }]
  }
}
```

**What it is for.** Newer Android verifiers (the ones that know Dynamic App Links) can read the paths a site allows
from the site itself, next to the paths in the app's manifest. Android 16 on the lab Pixel did not verify
`on.peoples.chat` while the statement had none (`pm get-app-links`: `1024`), so the extension is there for that
verifier (#461). **Older verifiers ignore the field** and still go by the relation, the target and the app's manifest,
so it changes nothing for them. Keep `ANDROID_LINK_PATHS` in step with the app's manifest. It is an experiment: if the
Pixel still says `1024` with it, it stays (it is harmless) and the cause is elsewhere.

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
npm run screenshots -- screenshots   # both faces, alone and with Show QR code open, and the privacy note; phone and computer width, light and dark
```

The tests start their own relay (`test/relay.ts`, NIP-01 in memory) and their own page server, each on a free port, and
publish signed profiles to that relay. Nothing reaches a public relay. The QR tests read the drawn code back with jsQR
(Apache-2.0), a development dependency the page itself never loads.

## Settings

All are environment variables; on Bunny they are the script's variables and secrets.

| Variable | Default | What |
| --- | --- | --- |
| `RELAYS` | The app's account relays: `relay.us.whitenoise.chat`, `relay.eu.whitenoise.chat`, `nos.lol`, `relay.primal.net`, `whitenoise.nostrdev.com`, `relay.peoples.chat` | Comma-separated `wss://` addresses to ask for profiles |
| `PUBLIC_ORIGIN` | `https://on.peoples.chat` | The page's own address, for the Open Graph tags. When it is `https://`, plain http is redirected to https (`npm start` and `npm run dev` set it to `http://localhost:<port>`) |
| `ROOT_REDIRECT` | `https://peoples.chat/` | Where `/` and `/index.html` lead. Only an `https://` address counts |
| `GET_APP` | `https://peoples.chat/` | Where "Get the app" and "Get peoples.chat" lead when no platform's variable is set, and without script |
| `GET_APP_IOS`, `GET_APP_ANDROID`, `GET_APP_MACOS`, `GET_APP_WINDOWS`, `GET_APP_LINUX` | unset | Where they lead on each platform, chosen by the page's script from the browser. Brian decides these |
| `ANDROID_CERT_SHA256` | unset | The SHA-256 of each Android signing certificate (`AA:BB:…`, 32 bytes), comma-separated. List both: the **app signing key**, which Google Play signs the app with when it installs it from Play, and the **upload key**, which signs the APKs we build and install ourselves. Both are in the Play Console under Test and release > App integrity (App signing tab: "App signing key certificate" and "Upload key certificate", SHA-256). `assetlinks.json` lists them in this order, upper case, without duplicates. One entry that is not 32 bytes makes the whole setting invalid (404, as unset), so that a typo never publishes half a list |
| `ANDROID_LINK_PATHS` | `/npub1*,/nprofile1*` | The paths the app takes, comma-separated, as in the app's manifest, for the Dynamic App Links extension in `assetlinks.json` ([Android App Links](#android-app-links)). Each starts with `/`; `*` matches anything. Set empty for no extension. One entry that is not a path (an empty one, or one with a space, `?`, `#` or a quote) makes the whole setting count as empty, so that a typo never publishes half a list. `apple-app-site-association` keeps its own two paths |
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
  whether a script can open a WebSocket out to a relay. **No Bunny redirect rule is needed** (no edge rule, no "Force
  SSL"): the script redirects http to https and `/` to peoples.chat itself ([Redirects](#redirects)), from the
  `X-Forwarded-Proto` Bunny sets. Leave `PUBLIC_ORIGIN` at `https://on.peoples.chat`.
- **A server.** `node src/serve.ts` behind a TLS proxy (Caddy, nginx) that forwards to `127.0.0.1:8787`, and plain
  http too, with `X-Forwarded-Proto` set: Caddy sets it by itself; nginx needs
  `proxy_set_header X-Forwarded-Proto $scheme;`, or every https request would be redirected to itself.
- **DNS.** A `CNAME` from `on.peoples.chat` to the pull zone, or an `A` record to the server.
- **After a deploy, no cache purge is needed.** The page links its style, script and icon by names that change with
  their content (`/page.<version>.js`), so new HTML always asks for the new files, and a cache in front can keep each
  name for a year. Pages are cached for 5 minutes, so a deploy is everywhere within 5 minutes. The version is in the
  path, not in a query string, so this holds even where a cache ignores query strings.

## What the host sees

The page's own note at `/privacy` says this in plain words for visitors; keep the two in step.

- **For each page:** the visitor's network address, the key in the address, and the browser's user agent, in passing,
  as for any web request. The page writes no log and sets no cookie. Bunny keeps access logs unless they are turned off
  on the pull zone; turn them off before the page goes live, because the note at `/privacy` promises that neither the
  page nor its host keeps access logs.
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
