// SPDX-License-Identifier: AGPL-3.0-only
// No White Noise source. An https front for the browser test, as Bunny or a TLS proxy stands in front of the page: it
// takes https on a free port and hands each request to the page over http, with X-Forwarded-Proto: https. Its
// certificate is made here, self-signed, for this test only (the browser is told to accept it), so that no certificate
// or key is kept in the repository and no tool beyond Node is needed.
import { generateKeyPairSync, sign } from "node:crypto";
import { createServer } from "node:https";
import type { AddressInfo } from "node:net";

const tlv = (tag: number, ...parts: Uint8Array[]) => {
  const body = Buffer.concat(parts);
  const n = body.length;
  const length = n < 0x80 ? [n] : n < 0x100 ? [0x81, n] : [0x82, n >> 8, n & 0xff];
  return Buffer.concat([Buffer.from([tag, ...length]), body]);
};
const sequence = (...parts: Uint8Array[]) => tlv(0x30, ...parts);
const ECDSA_SHA256 = sequence(tlv(0x06, Buffer.from([0x2a, 0x86, 0x48, 0xce, 0x3d, 0x04, 0x03, 0x02])));

/** A self-signed X.509 (v1) certificate for `name` with a new P-256 key, in PEM. */
export function selfSigned(name: string): { key: string; cert: string } {
  const { privateKey, publicKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
  const subject = sequence(tlv(0x31, sequence(tlv(0x06, Buffer.from([0x55, 0x04, 0x03])), tlv(0x0c, Buffer.from(name)))));
  const tbs = sequence(
    tlv(0x02, Buffer.from([0x01])), // serial number
    ECDSA_SHA256,
    subject,
    sequence(tlv(0x17, Buffer.from("250101000000Z")), tlv(0x17, Buffer.from("350101000000Z"))),
    subject,
    publicKey.export({ type: "spki", format: "der" }),
  );
  const der = sequence(tbs, ECDSA_SHA256, tlv(0x03, Buffer.from([0]), sign("sha256", tbs, privateKey)));
  const pem = (label: string, bytes: Buffer) => `-----BEGIN ${label}-----\n${bytes.toString("base64").replace(/.{64}/g, "$&\n")}\n-----END ${label}-----\n`;
  return { key: privateKey.export({ type: "pkcs8", format: "pem" }) as string, cert: pem("CERTIFICATE", der) };
}

/** An https server on 127.0.0.1 that forwards every request to `origin` (the page over http) and says it came over https. */
export async function startTlsFront(origin: string): Promise<{ port: number; seen: string[]; stop: () => Promise<void> }> {
  const seen: string[] = [];
  const server = createServer(selfSigned("localhost"), async (req, res) => {
    seen.push(req.url ?? "");
    const got = await fetch(origin + req.url, { headers: { "X-Forwarded-Proto": "https" }, redirect: "manual" });
    res.writeHead(got.status, Object.fromEntries(got.headers));
    res.end(Buffer.from(await got.arrayBuffer()));
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  return {
    port: (server.address() as AddressInfo).port,
    seen,
    stop: async () => {
      server.closeAllConnections();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    },
  };
}
