# Calm Filter

A browser extension that scores the affect of each post in your X, Bluesky, Reddit, or Threads feed, shows the mix of affect you have seen, and can hide high-arousal negative posts. Scoring uses a JavaScript port of [SentiStrength](http://sentistrength.wlv.ac.uk/) and runs entirely in your browser. The extension makes no network requests.

Each post is placed in one or more of five categories:

| Code | Meaning |
|------|---------|
| HAN | High Arousal Negative |
| LAN | Low Arousal Negative |
| NEU | Neutral |
| LAP | Low Arousal Positive |
| HAP | High Arousal Positive |

## Install

1. Download this repository (green *Code* button, then *Download ZIP*) and unzip it.
2. Load the extension for your browser.
   - **Chrome or Edge** — Open `chrome://extensions` (or `edge://extensions`), turn on *Developer mode*, click *Load unpacked*, and select `chrome_extension/`.
   - **Firefox (140 or newer)** — Run `node tools/build-firefox.mjs` from the repository root. In `about:debugging#/runtime/this-firefox`, click *Load Temporary Add-on* and select `dist/firefox/manifest.json`. It stays until Firefox restarts.
3. Open [X](https://x.com), [Bluesky](https://bsky.app), [Reddit](https://www.reddit.com), or [Threads](https://www.threads.com). The chart uses the right sidebar where available. Select the floating icon on other layouts.

Click the Calm Filter icon to turn on or off hiding HAN posts, post affect markers, and the distribution card, and to export. Post affect markers are off by default. The box keeps up to 3 counters. The first, *Affect distribution*, follows you through every feed. **Add** starts up to two more, and **⏸** pauses one. Each running counter adds a scored post or comment once, when it first enters the viewport in a visible tab. A small switcher swaps between distributions, clicking the name renames one, and the trash icon deletes an extra counter right away. The primary distribution is always available, and the popup's *Export distributions* section saves them as PNG or JSON, or copies the JSON. See [chrome_extension/README.md](chrome_extension/README.md) for the details and for how the scoring works.

Open **Review filtered posts** from the chart or popup to see the last seven days of filtering. The dashboard links to hidden posts and compares filtered and scored posts by account. History begins with this version and stays in the current browser.

## Verify the scorer

The JavaScript scorer matches the original Java SentiStrength. To check it yourself (needs Node.js and Java):

```bash
node tools/diff_vs_java.js fuzz 20000
```

## Repository layout

```
chrome_extension/   the extension (this is all you need to use it; sites/ holds the X and Bluesky code)
tools/              scripts that build the scorer's data and check it against the Java version
third_party/        SentiStrength English word lists (October 2019)
analysis/           analysis scripts and checks against study data (data not included)
```

## License

SentiStrength and its word lists are free for academic, non-commercial use only. Check the licence before sharing the extension more widely.
