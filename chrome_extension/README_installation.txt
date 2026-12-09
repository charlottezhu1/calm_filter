Calm Filter: installation
=========================

1. Download and unzip the folder.
2. For Chrome or Edge, open chrome://extensions (or edge://extensions), turn on "Developer mode", click "Load unpacked", and select the chrome_extension folder.
   For Firefox (140 or newer), run node tools/build-firefox.mjs from the repository root. In about:debugging#/runtime/this-firefox, click "Load Temporary Add-on" and select dist/firefox/manifest.json. It stays until Firefox restarts. Run the build command again after updating the source files.
3. Confirm that Calm Filter appears in the list and is enabled.
4. Open x.com, bsky.app, reddit.com, or threads.com. The chart uses the right sidebar where available. Select the floating icon on other layouts.

Click the Calm Filter icon to open the switches (Hide intensely negative posts, Show post tone dots, Show tone chart). Post affect markers are off by default. Changes apply immediately. The same popup has "Export distributions", which saves the counters as PNG or JSON, or copies the JSON.

In the distribution box, the first counter, "Affect distribution", follows you through every feed. "Add" (bottom right) starts up to two more, the pause button stops a counter adding posts, the dropdown (beside the name) swaps between counters, clicking the name renames it, and the trash icon deletes an extra counter right away. Every running counter counts each scored post once. The primary counter stays available.

After updating the extension files, click the reload icon for Calm Filter on the extensions page and refresh the site.
