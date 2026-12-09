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
async function assetLinks(setting: string | undefined) {
  const env: Record<string, string> = setting === undefined ? {} : { ANDROID_CERT_SHA256: setting };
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
