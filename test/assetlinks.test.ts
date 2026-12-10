// SPDX-License-Identifier: AGPL-3.0-only
// `/.well-known/assetlinks.json` with one or more Android signing keys in ANDROID_CERT_SHA256 (#452): Google Play's app
// signing key and the upload key, so that the app links verify whichever of the two signed the installed app.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { configFromEnv } from "../src/config.ts";
import { createHandler } from "../src/handler.ts";

/** Google Play's app signing key for the app, as `pm get-app-links` and the Play Console show it. */
const PLAY = "3B:AB:87:57:C7:57:10:22:A9:27:6C:BA:E8:67:BD:2C:9E:5E:42:D6:B1:80:FB:B0:AA:64:DA:55:AE:A5:6E:00";
/** A stand-in for the upload key (the factory's own APKs are signed with it). */
const UPLOAD = Array.from({ length: 32 }, (_, i) => (i * 7 + 3).toString(16).padStart(2, "0").toUpperCase()).join(":");

/** What the page answers for assetlinks.json, over https as the CDN in front says, with this ANDROID_CERT_SHA256. */
async function assetLinks(setting: string | undefined, more: Record<string, string> = {}) {
  const env: Record<string, string> = setting === undefined ? { ...more } : { ...more, ANDROID_CERT_SHA256: setting };
  const handler = createHandler(configFromEnv({ ...env, RELAYS: "ws://127.0.0.1:9" }));
  const res = await handler(new Request("https://on.peoples.chat/.well-known/assetlinks.json", { headers: { "X-Forwarded-Proto": "https" } }));
  const body = await res.text();
  return { status: res.status, body, json: res.status === 200 ? JSON.parse(body) : undefined };
}

const fingerprints = (json: any): string[] => {
  assert.equal(json.length, 1);
  assert.deepEqual(json[0].relation, ["delegate_permission/common.handle_all_urls"]);
  assert.equal(json[0].target.namespace, "android_app");
  assert.equal(json[0].target.package_name, "dk.alexandra.peoples.chat");
  return json[0].target.sha256_cert_fingerprints;
};

describe("assetlinks.json and ANDROID_CERT_SHA256", () => {
  it("lists one fingerprint, upper case, as before", async () => {
    const { status, json } = await assetLinks(PLAY.toLowerCase());
    assert.equal(status, 200);
    assert.deepEqual(fingerprints(json), [PLAY]);
  });

  it("lists two, Play's app signing key and the upload key, in the order given", async () => {
    assert.deepEqual(fingerprints((await assetLinks(`${PLAY},${UPLOAD}`)).json), [PLAY, UPLOAD]);
    assert.deepEqual(fingerprints((await assetLinks(`${UPLOAD},${PLAY}`)).json), [UPLOAD, PLAY]);
  });

  it("drops duplicates, also ones that differ only in case, keeping the first place", async () => {
    const { json } = await assetLinks(`${PLAY},${UPLOAD},${PLAY.toLowerCase()},${UPLOAD}`);
    assert.deepEqual(fingerprints(json), [PLAY, UPLOAD]);
  });

  it("allows spaces around the fingerprints and the commas", async () => {
    const { json } = await assetLinks(`  ${PLAY} ,\t${UPLOAD}  `);
    assert.deepEqual(fingerprints(json), [PLAY, UPLOAD]);
  });

  for (const [why, setting] of [
    ["a byte missing", `${PLAY},${UPLOAD.slice(0, -3)}`],
    ["a byte too many", `${PLAY.slice(0, -3)}:00:00,${UPLOAD}`],
    ["a letter that is not hex", `${PLAY},${UPLOAD.slice(0, -1)}G`],
    ["no colons", `${PLAY},${UPLOAD.replaceAll(":", "")}`],
    ["a space inside a fingerprint", `${PLAY},${UPLOAD.replace(":", ": ")}`],
    ["an empty entry", `${PLAY},,${UPLOAD}`],
    ["a trailing comma", `${PLAY},${UPLOAD},`],
    ["a semicolon for a comma", `${PLAY};${UPLOAD}`],
  ] as const) {
    it(`is not set up at all when one entry is bad (${why}): 404, as unset`, async () => {
      const { status, body } = await assetLinks(setting);
      assert.equal(status, 404);
      assert.equal(body, "Not set up yet.");
    });
  }

  it("answers 404 when unset or blank", async () => {
    for (const setting of [undefined, "", "  "]) {
      const { status, body } = await assetLinks(setting);
      assert.equal(status, 404);
      assert.equal(body, "Not set up yet.");
    }
  });
});

// ANDROID_LINK_PATHS (#461): the paths the app takes, as a Dynamic App Links relation extension, for the newer verifier
// (Android 16's adds relation extensions per host). Older verifiers ignore the field.
describe("assetlinks.json and ANDROID_LINK_PATHS", () => {
  /** The statement as it was before #461: relation and target only. */
  const plain = (fingerprints: string[]) => ({
    relation: ["delegate_permission/common.handle_all_urls"],
    target: { namespace: "android_app", package_name: "dk.alexandra.peoples.chat", sha256_cert_fingerprints: fingerprints },
  });
  const extension = (paths: string[]) => ({
    "delegate_permission/common.handle_all_urls": { dynamic_app_link_components: paths.map((path) => ({ "/": path })) },
  });

  it("carries /npub1* and /nprofile1* by default, next to an unchanged relation and target", async () => {
    const { status, json } = await assetLinks(`${PLAY},${UPLOAD}`);
    assert.equal(status, 200);
    assert.deepEqual(json, [{ ...plain([PLAY, UPLOAD]), relation_extensions: extension(["/npub1*", "/nprofile1*"]) }]);
  });

  it("is written as the issue's example: one statement, the extension under the relation's name", async () => {
    const { body } = await assetLinks(PLAY);
    const expected =
      '"relation_extensions":{"delegate_permission/common.handle_all_urls":' +
      '{"dynamic_app_link_components":[{"/":"/npub1*"},{"/":"/nprofile1*"}]}}';
    assert.ok(body.includes(expected), body);
  });

  it("carries the configured paths, in the order given, trimmed, without duplicates", async () => {
    const { json } = await assetLinks(PLAY, { ANDROID_LINK_PATHS: " /npub1* , /p/*,/npub1*" });
    assert.deepEqual(json, [{ ...plain([PLAY]), relation_extensions: extension(["/npub1*", "/p/*"]) }]);
  });

  it("has no extension when the setting is empty or blank: the statement as before", async () => {
    for (const setting of ["", "  "]) {
      const { status, json, body } = await assetLinks(`${PLAY},${UPLOAD}`, { ANDROID_LINK_PATHS: setting });
      assert.equal(status, 200);
      assert.deepEqual(json, [plain([PLAY, UPLOAD])]);
      assert.ok(!body.includes("relation_extensions"), body);
    }
  });

  for (const [why, setting] of [
    ["no leading slash", "/npub1*,nprofile1*"],
    ["an empty entry", "/npub1*,,/nprofile1*"],
    ["a trailing comma", "/npub1*,/nprofile1*,"],
    ["a space inside a path", "/npub1*,/n profile1*"],
    ["a query", "/npub1*?x=1"],
    ["a fragment", "/npub1*#token"],
    ["a quote", '/npub1*"'],
  ] as const) {
    it(`has no extension when one path is bad (${why}): the statement as before`, async () => {
      const { status, json } = await assetLinks(PLAY, { ANDROID_LINK_PATHS: setting });
      assert.equal(status, 200);
      assert.deepEqual(json, [plain([PLAY])]);
    });
  }

  it("still answers 404 without a signing key, whatever the paths", async () => {
    assert.equal((await assetLinks(undefined)).status, 404);
    assert.equal((await assetLinks(undefined, { ANDROID_LINK_PATHS: "/npub1*" })).status, 404);
  });

  it("leaves apple-app-site-association as it was", async () => {
    const env = { APPLE_TEAM_ID: "ABCDE12345", ANDROID_LINK_PATHS: "/x/*", RELAYS: "ws://127.0.0.1:9" };
    const res = await createHandler(configFromEnv(env))(
      new Request("https://on.peoples.chat/.well-known/apple-app-site-association", { headers: { "X-Forwarded-Proto": "https" } }),
    );
    assert.deepEqual(await res.json(), {
      applinks: { details: [{ appIDs: ["ABCDE12345.dk.alexandra.peoples.chat"], components: [{ "/": "/npub1*" }, { "/": "/nprofile1*" }] }] },
    });
  });
});
