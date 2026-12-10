// SPDX-License-Identifier: AGPL-3.0-only
// The page over HTTP, run against a relay on this machine (test/relay.ts): what the server answers for each path.
import assert from "node:assert/strict";
import { connect } from "node:net";
import { after, before, beforeEach, describe, it } from "node:test";
import { encodeNprofile } from "../src/nostr.ts";
import { EMIL, NOBODY, npubOf, startWorld } from "./fixtures.ts";
import { profileEvent, publicKey } from "./sign.ts";

type World = Awaited<ReturnType<typeof startWorld>>;

// Over https, as the TLS proxy or CDN in front of the page says it was (redirect.test.ts tests plain http).
const get = async (world: World, path: string, init?: RequestInit) => {
  const res = await fetch(world.page + path, { ...init, headers: { "X-Forwarded-Proto": "https", ...init?.headers } });
  return { res, body: await res.text() };
};

describe("the profile page against a local relay", () => {
  let world: World;
  const npub = npubOf(EMIL);
  before(async () => {
    world = await startWorld({ env: { PUBLIC_ORIGIN: "https://on.peoples.chat" } });
  });
  after(() => world.stop());

  it("shows the photo from its own host, the name, the about text and the key with Copy", async () => {
    const { res, body } = await get(world, `/${npub}`);
    assert.equal(res.status, 200);
    assert.equal(res.headers.get("content-type"), "text/html; charset=utf-8");
    assert.match(body, new RegExp(`<img class="avatar" src="/${npub}/photo" alt="Photo of Emil Dahl"`));
    assert.match(body, /<h1 class="not-invite" data-testid="name">Emil Dahl<\/h1>/);
    assert.match(body, /data-testid="about">Beekeeper in Aarhus\. Mostly here for the family group\.\nSay hi!<\/p>/);
    assert.match(body, new RegExp(`<code id="key"[^>]*>${npub}</code>`));
    assert.match(body, /data-testid="copy">Copy<\/button>/);
  });

  it("offers peoples.chat, getting it, White Noise and Nostr, each with the person's key", async () => {
    const { body } = await get(world, `/${npub}`);
    const link = (testid: string) => new RegExp(`<a [^>]*href="([^"]+)"[^>]*data-testid="${testid}">([^<]+)</a>`).exec(body)?.slice(1);
    assert.deepEqual(link("open-app"), [`peopleschat://${npub}`, "Open in peoples.chat"]);
    assert.deepEqual(link("get-app"), ["https://peoples.chat/", "Get peoples.chat"]);
    assert.deepEqual(link("open-white-noise"), [`marmot://profile/${npub}`, "Open in White Noise"]);
    assert.deepEqual(link("open-nostr"), [`nostr:${npub}`, "Open in Nostr"]);
  });

  it("has Open Graph tags with the page's own address, and asks not to be indexed", async () => {
    const { res, body } = await get(world, `/${npub}`);
    const meta = (property: string) => new RegExp(`<meta property="${property}" content="([^"]*)">`).exec(body)?.[1];
    assert.equal(meta("og:title"), "Emil Dahl on peoples.chat");
    assert.equal(meta("og:description"), "Beekeeper in Aarhus. Mostly here for the family group.\nSay hi!");
    assert.equal(meta("og:url"), `https://on.peoples.chat/${npub}`);
    assert.equal(meta("og:image"), `https://on.peoples.chat/${npub}/photo`);
    assert.equal(meta("og:type"), "profile");
    assert.match(body, /<meta name="robots" content="noindex, nofollow">/);
    assert.equal(res.headers.get("x-robots-tag"), "noindex, nofollow");
    assert.match(res.headers.get("content-security-policy")!, /default-src 'none'.*script-src 'self'/);
    assert.equal(res.headers.get("cache-control"), "public, max-age=300");
  });

  it("serves the photo itself, so that the visitor never contacts the photo's host", async () => {
    const { res } = await get(world, `/${npub}/photo`);
    assert.equal(res.status, 200);
    assert.equal(res.headers.get("content-type"), "image/png");
    assert.equal(res.headers.get("x-content-type-options"), "nosniff");
  });

  it("reads an nprofile and ignores its relay hints, and shows the npub", async () => {
    const before = world.relay.requests;
    const { res, body } = await get(world, `/${encodeNprofile(publicKey(EMIL), ["wss://relay.example.invalid"])}`);
    assert.equal(res.status, 200);
    assert.match(body, /Emil Dahl/);
    assert.match(body, new RegExp(`<link rel="canonical" href="https://on.peoples.chat/${npub}">`));
    assert.equal(world.relay.requests, before, "answered from memory: the same key as the npub");
  });

  it("asks the relay once for a key within a few minutes, and stores nothing else", async () => {
    const key = npubOf(0x77n);
    const before = world.relay.requests;
    await Promise.all([get(world, `/${key}`), get(world, `/${key}`), get(world, `/${key}/photo`)]);
    await get(world, `/${key}`);
    assert.equal(world.relay.requests, before + 1);
  });

  it("answers 404 for what is not a key, 405 for anything but GET, and HEAD without a body", async () => {
    assert.equal((await get(world, "/favicon.ico")).res.status, 404);
    assert.equal((await get(world, "/npub1notakey")).res.status, 404);
    assert.equal((await get(world, `/${npub.slice(0, -1)}q`)).res.status, 404);
    assert.equal((await get(world, `/${npub}/other`)).res.status, 404);
    assert.equal((await get(world, `/${npub.toUpperCase()}`)).res.status, 404);
    const post = await get(world, `/${npub}`, { method: "POST" });
    assert.equal(post.res.status, 405);
    assert.equal(post.res.headers.get("allow"), "GET, HEAD");
    const head = await get(world, `/${npub}`, { method: "HEAD" });
    assert.equal(head.res.status, 200);
    assert.equal(head.body, "");
  });

  it("has both faces in the page; the invite face is hidden until the script finds a token after #", async () => {
    const { body } = await get(world, `/${npub}`);
    assert.match(body, /<section id="invite" class="only-invite" hidden data-testid="invite">/);
    assert.match(body, /<h1 data-testid="invite-title">Emil Dahl invited you to chat<\/h1>/);
    const steps = [...body.matchAll(/<li><span class="n" aria-hidden="true">\d<\/span><span>([^<]+)<\/span><\/li>/g)].map((m) => m[1]);
    assert.deepEqual(steps, ["Get the app", "Add your name", "You land in your chat with Emil"]);
    assert.match(body, /data-testid="invite-get-app">Get the app<\/a>/);
    assert.match(body, /id="open-invite" href="peopleschat:\/\/npub1[^"]+" data-testid="invite-open">I already have it<\/a>/);
    assert.match(body, /data-testid="invite-note">Install the app, then open this link again<\/p>/);
    assert.match(body, /<script src="\/page\.[0-9a-f]{10}\.js" defer><\/script>/);
    const script = await get(world, "/page.js");
    assert.equal(script.res.headers.get("content-type"), "text/javascript; charset=utf-8");
    assert.match(script.body, /location\.hash/);
  });

  it("offers Show QR code on both faces, and leaves the code to the page's script", async () => {
    const { body } = await get(world, `/${npub}`);
    const buttons = [...body.matchAll(/<button type="button" class="button quiet([^"]*)" data-show-qr [^>]*hidden data-testid="([^"]+)">.*?<span>([^<]+)<\/span><\/button>/g)];
    assert.deepEqual(buttons.map((m) => [m[1], m[2], m[3]]), [["", "invite-show-qr", "Show QR code"], [" not-invite", "show-qr", "Show QR code"]]);
    assert.match(body, /<dialog id="qr" class="qr" aria-labelledby="qr-line" data-testid="qr-dialog">/);
    assert.match(body, /<canvas id="qr-code" role="img" aria-label="QR code with the address of this page" data-testid="qr-code"><\/canvas>/);
    assert.match(body, /id="qr-line" data-testid="qr-line">Scan with your phone&#39;s camera to open this page there<\/p>/);
    assert.match(body, /data-testid="qr-close">Close<\/button>/);
    // The encoder is in the page's script, served the same to everyone.
    assert.match((await get(world, "/page.js")).body, /function qrCode\(/);
  });

  it("never puts a token in what it sends, even when a client sends what follows #", async () => {
    const token = "secret-invite-token-439";
    // A browser drops the # part before asking; fetch does too.
    const fetched = await get(world, `/${npub}#${token}`);
    assert.equal(fetched.res.status, 200);
    assert.ok(!fetched.body.includes(token));
    // A client that sends it anyway, raw: no page for that path, and no echo of it.
    for (const target of [`/${npub}#${token}`, `/${npub}%23${token}`, `/page.js#${token}`]) {
      const raw = await new Promise<string>((resolve, reject) => {
        const { port } = new URL(world.page);
        const socket = connect(Number(port), "127.0.0.1", () => socket.end(`GET ${target} HTTP/1.1\r\nHost: localhost\r\nX-Forwarded-Proto: https\r\nConnection: close\r\n\r\n`));
        let answer = "";
        socket.on("data", (chunk) => (answer += chunk.toString()));
        socket.on("end", () => resolve(answer));
        socket.on("error", reject);
      });
      assert.ok(!raw.includes(token), `${target}: ${raw.slice(0, 200)}`);
    }
    for (const asset of ["/page.js", "/page.css"]) assert.ok(!(await get(world, asset)).body.includes(token));
  });
});

describe("what relays send", () => {
  let world: World;
  before(async () => {
    world = await startWorld();
  });
  after(() => world.stop());
  beforeEach(() => {
    world.relay.events.length = 0;
  });

  it("refuses a profile whose signature is not its author's", async () => {
    const secret = 0x101n;
    const real = await profileEvent(secret, { name: "Real" }, 100);
    const forged = { ...(await profileEvent(secret, { name: "Forged" }, 200)), content: JSON.stringify({ name: "Forged!" }) };
    const stolen = { ...(await profileEvent(0x102n, { name: "Stolen" }, 300)), pubkey: real.pubkey };
    world.relay.events.push(real, forged, stolen);
    // The relay sends only the newest (limit 1), which is not valid. With nothing valid, the page shows the key.
    const { body } = await get(world, `/${npubOf(secret)}`);
    assert.doesNotMatch(body, /Forged|Stolen/);
  });

  it("takes the newest valid profile", async () => {
    const secret = 0x103n;
    world.relay.events.push(await profileEvent(secret, { name: "Old" }, 100), await profileEvent(secret, { name: "New" }, 200));
    const { body } = await get(world, `/${npubOf(secret)}`);
    assert.match(body, /data-testid="name">New</);
  });

  it("shows profile fields as plain text: no markup, no controls or direction overrides, cut to length", async () => {
    const secret = 0x104n;
    const name = `<script>alert(1)</script>‮evil​ ${"x".repeat(100)}`;
    const about = `<b>bold</b> <a href="https://example.com">link</a>\u0007\n\n\n\nhttps://example.com`;
    world.relay.events.push(await profileEvent(secret, { name, about, picture: "javascript:alert(1)" }));
    const { body } = await get(world, `/${npubOf(secret)}`);
    const shown = /data-testid="name">([^<]*)</.exec(body)![1]!;
    assert.equal(shown, `&#60;script&#62;alert(1)&#60;/script&#62;evil ${"x".repeat(50)}`);
    assert.match(body, /data-testid="about">&#60;b&#62;bold&#60;\/b&#62; &#60;a href=&#34;https:\/\/example.com&#34;&#62;link&#60;\/a&#62;\n\nhttps:\/\/example.com<\/p>/);
    assert.doesNotMatch(body, /<script>alert|javascript:/);
    assert.match(body, /data-testid="initials">/);
  });

  it("without a profile, names the person by their key and caches that briefly", async () => {
    const npub = npubOf(NOBODY);
    const { res, body } = await get(world, `/${npub}`);
    assert.equal(res.status, 200);
    assert.match(body, new RegExp(`data-testid="name">${npub.slice(0, 10)}…${npub.slice(-6)}<`));
    assert.match(body, /You land in your chat with them/);
    assert.equal(res.headers.get("cache-control"), "public, max-age=30");
    assert.equal((await get(world, `/${npub}/photo`)).res.status, 404);
  });

  it("refuses a photo that is not an image or is too large", async () => {
    world.relay.files.set("/page.html", { type: "text/html", body: new TextEncoder().encode("<script>") });
    world.relay.files.set("/huge.png", { type: "image/png", body: new Uint8Array(2_000_001) });
    world.relay.events.push(await profileEvent(0x105n, { name: "A", picture: `${world.relay.http}/page.html` }));
    world.relay.events.push(await profileEvent(0x106n, { name: "B", picture: `${world.relay.http}/huge.png` }));
    world.relay.events.push(await profileEvent(0x107n, { name: "C", picture: `${world.relay.http}/missing.png` }));
    for (const secret of [0x105n, 0x106n, 0x107n]) assert.equal((await get(world, `/${npubOf(secret)}/photo`)).res.status, 404);
  });
});

describe("a slow relay", () => {
  it("does not hold the page longer than the timeout", async () => {
    const world = await startWorld({ env: { RELAY_TIMEOUT_MS: "300" } });
    try {
      world.relay.silent = true;
      const started = Date.now();
      const { res, body } = await get(world, `/${npubOf(EMIL)}`);
      assert.equal(res.status, 200);
      assert.ok(Date.now() - started < 2000);
      assert.doesNotMatch(body, /Emil Dahl/);
    } finally {
      await world.stop();
    }
  });
});

describe("the app's files under /.well-known", () => {
  it("answer 404 until their variables are set", async () => {
    const world = await startWorld();
    try {
      for (const file of ["assetlinks.json", "apple-app-site-association"]) {
        const { res, body } = await get(world, `/.well-known/${file}`);
        assert.equal(res.status, 404);
        assert.equal(body, "Not set up yet.");
      }
    } finally {
      await world.stop();
    }
  });

  it("are JSON for the app's id once set", async () => {
    const sha = Array.from({ length: 32 }, (_, i) => i.toString(16).padStart(2, "0").toUpperCase()).join(":");
    const world = await startWorld({ env: { ANDROID_CERT_SHA256: sha, APPLE_TEAM_ID: "ABCDE12345" } });
    try {
      const android = await get(world, "/.well-known/assetlinks.json");
      assert.equal(android.res.headers.get("content-type"), "application/json");
      assert.deepEqual(JSON.parse(android.body), [
        {
          relation: ["delegate_permission/common.handle_all_urls"],
          target: { namespace: "android_app", package_name: "dk.alexandra.peoples.chat", sha256_cert_fingerprints: [sha] },
          // ANDROID_LINK_PATHS's default (#461; test/assetlinks.test.ts).
          relation_extensions: {
            "delegate_permission/common.handle_all_urls": { dynamic_app_link_components: [{ "/": "/npub1*" }, { "/": "/nprofile1*" }] },
          },
        },
      ]);
      const apple = await get(world, "/.well-known/apple-app-site-association");
      assert.equal(apple.res.status, 200);
      assert.equal(apple.res.headers.get("content-type"), "application/json");
      assert.deepEqual(JSON.parse(apple.body), {
        applinks: { details: [{ appIDs: ["ABCDE12345.dk.alexandra.peoples.chat"], components: [{ "/": "/npub1*" }, { "/": "/nprofile1*" }] }] },
      });
    } finally {
      await world.stop();
    }
  });
});

describe("where Get the app leads", () => {
  it("is one variable per platform, given to the page's script, and peoples.chat until set", async () => {
    const world = await startWorld({ env: { GET_APP_IOS: "https://apps.apple.com/app/id1", GET_APP_ANDROID: "https://play.google.com/store/apps/details?id=x&y=1", GET_APP_LINUX: "http://insecure.example" } });
    try {
      const { body } = await get(world, `/${npubOf(EMIL)}`);
      assert.match(body, /data-get-app-ios="https:\/\/apps\.apple\.com\/app\/id1"/);
      assert.match(body, /data-get-app-android="https:\/\/play\.google\.com\/store\/apps\/details\?id=x&#38;y=1"/);
      assert.doesNotMatch(body, /data-get-app-linux|data-get-app-macos|data-get-app-windows/);
      assert.match(body, /href="https:\/\/peoples\.chat\/" data-get-app data-testid="invite-get-app"/);
    } finally {
      await world.stop();
    }
  });
});
