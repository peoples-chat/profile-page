// SPDX-License-Identifier: AGPL-3.0-only
// `npm run dev`: the page against a relay on this machine with one sample person, Emil Dahl, so that it runs without
// the internet and without asking public relays. `npm start` runs it against the real relays instead.
import { EMIL, npubOf, startWorld } from "./fixtures.ts";

const port = Number(process.env.PORT ?? 8787);
const world = await startWorld({ port, env: { PUBLIC_ORIGIN: `http://localhost:${port}` } });
const npub = npubOf(EMIL);
console.log(`Relay:        ${world.relay.url}`);
console.log(`Profile face: ${world.page}/${npub}`);
console.log(`Invite face:  ${world.page}/${npub}#sample-invite-token`);
console.log("Ctrl-C stops both.");
process.on("SIGINT", () => void world.stop().then(() => process.exit(0)));
