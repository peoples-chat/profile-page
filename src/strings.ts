// SPDX-License-Identifier: AGPL-3.0-only
// No White Noise source. Every word the page shows, in one place, English first, so that a translation is one more
// object of the same shape. The invite face's words are those of the task (#399) and the design's board 7.2.1.

/** A link inside a paragraph, shown as `text` (its address unless given). */
export type Link = { href: string; text: string };
/** A paragraph: plain words, or words and links in order. */
export type Paragraph = string | readonly (string | Link)[];
const link = (href: string, text = href): Link => ({ href, text });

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
  privacyLink: "Privacy and terms",
  // The note behind "Privacy and terms" (#372), as Brian answered the review on 9 December 2026; he reviews it before
  // it goes live. Each section is a heading and its paragraphs; `relays` is filled in with the relays the page really
  // asks. The terms themselves are on the website (peoples.chat/terms); the note links to them.
  privacy: {
    title: "Privacy and terms",
    updated: "Last changed 9 December 2026",
    intro: "This page shows a peoples.chat profile to people who don't have the app yet. Here is what it does with your visit. In short: it shows only public information, and it doesn't track you.",
    sections: (relays: string[]): { heading: string; paragraphs: Paragraph[] }[] => [
      {
        heading: "What the page shows",
        paragraphs: [
          "Only what the person has published about themselves: their name, photo and about text, and their key. Anyone can read these. The page checks that they were signed with the person's key, so nobody else can change them, but it can't tell whether they are true.",
        ],
      },
      {
        heading: "What the page fetches",
        paragraphs: [
          `When you open a profile, our server asks these Nostr relays for it: ${relays.join(", ")}. The relays see our server's address, not yours.`,
          "Our server also fetches the person's photo and passes it on to you, so the site the photo is on never sees you.",
          "Your browser loads nothing from any other site: no fonts, no scripts, no images.",
        ],
      },
      {
        heading: "What our server sees",
        paragraphs: [
          "As with any website: your network address, the address you opened (with the person's key in it) and the name of your browser. We log nothing: neither the page nor its host keeps access logs.",
          "An invitation link has a code after its # sign. Your browser never sends that part, so our server never sees it. Only the page, in your browser, reads it: to open the app with it, and to draw the QR code.",
          "The page keeps the profiles it fetched in memory for a few minutes, so that it doesn't have to ask the relays again for every visitor. Then it forgets them. It stores nothing on disk.",
        ],
      },
      {
        heading: "No tracking",
        paragraphs: ["No cookies, no analytics, no ads, no accounts, and nothing from other companies. The page does not know who you are and does not try to find out."],
      },
      {
        heading: "Who runs the page",
        paragraphs: [
          ["The page is run by the Alexandra Institute: ", link("https://alexandra.dk"), "."],
          ["Questions, or a profile to report: ", link("mailto:ping@peoples.chat", "ping@peoples.chat"), "."],
          ["The page is free software under the AGPL-3.0 licence. Its source: ", link("https://github.com/peoples-chat/profile-page"), "."],
        ],
      },
      {
        heading: "Terms",
        paragraphs: [["Terms: ", link("https://peoples.chat/terms")]],
      },
    ],
  },
  notFound: "Nothing here.",
  notAKey: "That is not a valid key.",
  noPhoto: "No photo.",
  notSetUp: "Not set up yet.",
  onlyGet: "Only GET.",
};

export type Strings = typeof en;
