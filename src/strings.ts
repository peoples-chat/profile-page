// SPDX-License-Identifier: AGPL-3.0-only
// No White Noise source. Every word the page shows, in one place, English first, so that a translation is one more
// object of the same shape. The invite face's words are those of the task (#399) and the design's board 7.2.1.

export const en = {
  lang: "en",
  title: (name: string) => `${name} on peoples.chat`,
  description: "Message them on peoples.chat, the messenger that keeps working over radio.",
  logo: "peoples.chat",
  photo: (name: string) => `Photo of ${name}`,
  key: "Key",
  copy: "Copy",
  copied: "Copied",
  openInApp: "Open in peoples.chat",
  getApp: "Get peoples.chat",
  openInWhiteNoise: "Open in White Noise",
  openInNostr: "Open in Nostr",
  otherApps: "Other apps",
  invited: (name: string) => `${name} invited you to chat`,
  steps: (first: string | undefined) => ["Get the app", "Add your name", first ? `You land in your chat with ${first}` : "You land in your chat with them"],
  inviteGetApp: "Get the app",
  inviteHaveApp: "I already have it",
  inviteNote: "Install the app, then open this link again",
  showQr: "Show QR code",
  qrLine: "Scan with your phone's camera to open this page there",
  qrLabel: "QR code with the address of this page",
  qrTooLong: "This address is too long for a QR code.",
  close: "Close",
  notFound: "Nothing here.",
  notAKey: "That is not a valid key.",
  noPhoto: "No photo.",
  notSetUp: "Not set up yet.",
  onlyGet: "Only GET.",
};

export type Strings = typeof en;
