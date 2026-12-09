Calm Filter: a browser extension for X, Bluesky, Reddit, and Threads that scores post affect in your feed.

What it does
------------
- Scores the affect of each post in your feed. On Reddit it combines the post title with the text body and scores displayed comments separately. On Threads it scores the post text.
- Shows the affect distribution of the posts you've seen. Each emoji has a color swatch matching its segment in the bar. Select an emoji to see the category name.
- Hides high-arousal negative (HAN) posts.
- Keeps up to 3 distributions (a main one that follows all your browsing, and others for particular feeds), each of which you can pause, rename and export as PNG or JSON.

How it works
------------
Each post is scored with SentiStrength (Thelwall et al. 2010), re-implemented in JavaScript (`sentistrength.js`) so it runs in the page with no server. It returns a positive score (1 to 5) and a negative score (-1 to -5), using its word list plus rules for negation, booster words, emoticons, repeated letters and "!". The two scores are mapped to categories (a post can fall in more than one):

- High Arousal Negative (HAN)
- Low Arousal Negative (LAN)
- Neutral (NEU)
- Low Arousal Positive (LAP)
- High Arousal Positive (HAP)

Cutoffs, as in the original paper: HAN = negative score of -3 or lower; LAN = -2; HAP = positive score of 3 or higher; LAP = 2; NEU = positive 1 and negative -1.

`sentistrength.js` is a port of the SentiStrength Java code with its default English settings, and matches the Java jar's output exactly on 100,000+ test strings (`tools/diff_vs_java.js`). `sentistrength_data.js` holds the SentiStrength English word lists (October 2019 release, folder `third_party/SentiStrength/`), packed by `tools/build_ss_data.js`. SentiStrength and its word lists are free for academic, non-commercial use only; check the licence before sharing this extension more widely.

Switches
--------
Click the Calm Filter icon to open the switches. Changes apply immediately.

- **Hide intensely negative posts**: hides high-arousal negative (HAN) posts. Turning it off shows them again.
- **Show post tone dots**: adds a small colored dot before the text of each scored post. Hover over the dot to see the affect categories. The markers are off by default.
- **Show tone chart**: shows or hides the distribution box. Running distributions keep counting while the box is hidden.

The hide filter and distribution card are on by default.

Counters and export
-------------------
The box shows one distribution at a time. From top to bottom it has the distribution's name, its chart, and a row with the post count and controls. A dropdown beside the name appears when there is more than one distribution.

- **Which one counts:** every running distribution counts each scored post or comment the first time it enters the viewport in a visible tab. Which one is showing only decides which chart you look at.
- **Affect distribution** is the permanent primary counter. It follows you through every feed you visit. The other two, **Affect Distribution 2** and **3**, are for looking at particular feeds.
- **Add** (bottom right) starts the next distribution, up to 3 in total, for example when you open a feed you want to look at on its own. It also counts the posts already on screen. Earlier distributions keep counting. At 3 the button is hidden.
- **Pause / play** (below the chart, next to the delete button) pauses or resumes the distribution that is showing. A paused distribution stops adding posts wherever you go and shows "paused" next to its count, and in the switcher. Pause the ones you do not want to keep counting when you move to another feed. Resuming counts what is on screen.
- The dropdown beside the counter name swaps between distributions and lists each with its current n.
- Select the name to rename it, for example to `x.com/FoxNews`. Press Enter or click away to save, Escape to cancel. An empty name keeps the old one.
- **Delete** (trash icon next to the pause button) removes an extra distribution straight away. The primary distribution has no delete control.
- Everything is saved in the browser, together with the posts already counted and whether each is paused, so a reload keeps it and does not count the same posts again. Each platform has its own distributions. Several open tabs of the same site stay in sync.

The popup's **Export distributions** section lists the viewport counters. Tick the distributions you want to export.

- **PNG**: one image per counter, named after the counter (characters that are not allowed in file names, such as `/`, become `_`). Always black text on white, whatever the site's theme.
- **JSON**: one file with an entry per counter: its site (`x`, `bluesky`, `reddit`, or `threads`), its name, the page it was started on (`started_on`), `n`, `count_scope` (`viewport`), and the count and percent for HAN, LAN, NEU, LAP and HAP.
- **Copy JSON**: the same JSON on the clipboard.

Percentages are of the category counts, which can add up to more than `n` because one post can be in two categories. They match the bar.

Filter history
--------------
The chart's history button and the popup's **Review filtered posts** link open a seven-day archive. Each entry includes the filter date, platform, account when available, a short excerpt, and a link to the original. Opening an original from the archive makes that post visible on its own page. Connected replies disappear with their parent and are labeled separately in the archive.

While filtering is enabled, the extension counts each distinct scored post once per account and stores excerpts only for posts it hides. The dashboard shows counts and filter rates for those observed posts. It suggests reviewing accounts with at least five scored posts, at least three posts filtered for tone, and a filter rate of at least 40%. The dashboard links to accounts and their filtered examples so readers can decide whether to unfollow or block them.

This history begins with the updated extension. It stays in this browser and can be cleared from the dashboard. Posts beyond the seven-day window are excluded from results and pruned when the extension starts or uses the history.

Installation
------------
1. Download and unzip the folder.
2. Load the extension for your browser.
   - **Chrome or Edge** — Open `chrome://extensions` (or `edge://extensions`), turn on **Developer mode**, click **Load unpacked**, and select `chrome_extension/`.
   - **Firefox (140 or newer)** — Run `node tools/build-firefox.mjs` from the repository root. In `about:debugging#/runtime/this-firefox`, click **Load Temporary Add-on** and select `dist/firefox/manifest.json`. It stays until Firefox restarts. Run the build command again after updating the source files.
3. Confirm that Calm Filter appears in the list and is enabled.
4. Open x.com, bsky.app, reddit.com, or threads.com. The chart uses the right sidebar where available. Select the floating icon on other layouts.

Limitations
-----------
- Supports X, Bluesky, current Reddit, and Threads in Chrome, Edge and Firefox. Firefox support is new and has not yet been tried in a real Firefox.
- The distribution counts scored posts and comments that intersect the viewport, including partial visibility. Items blocked before appearing and items loaded offscreen do not contribute to the chart. The seven-day filter history uses its own scoring and filtering totals.
- Counts are saved in the browser, not sent anywhere. Every running distribution counts every post you see, so pause the ones you do not want counting when you move to another feed.
- After updating the extension files, reload the extension on the extensions page and refresh the site. An already open tab keeps running the old version until it is refreshed.
