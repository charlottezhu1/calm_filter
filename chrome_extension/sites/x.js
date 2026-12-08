// X serves both the original layout and a newer layout with a sticky right rail.
var xWebLayout = document.documentElement.hasAttribute('data-app-version');
var CalmFilterSite = {
  key: 'x',
  postSelector: xWebLayout ? 'main li article:not([data-slot="embedded-tweet-frame"] article)' : '[data-testid="tweet"]',
  textSelector: xWebLayout ? 'div[dir="auto"][lang]:not([data-slot="embedded-tweet-frame"] *)' : '[data-testid="tweetText"]',

  getId: function (item) {
    if (!xWebLayout) return item.querySelector('time')?.parentElement.href;
    var href = item.closest('[role="link"][data-href]')?.getAttribute('data-href') ||
               item.querySelector('a[href*="/status/"]')?.href;
    return href && new URL(href, 'https://x.com').href;
  },

  postRow: function (item) {
    return item.closest(xWebLayout ? 'li' : '[data-testid="cellInnerDiv"]') || item;
  },

  threadLinks: function (item) {
    if (xWebLayout) return null;
    var above = item.querySelector(':scope > div:last-child > div > div:first-child > div');
    var avatar = item.querySelector('[data-testid="Tweet-User-Avatar"]');
    return { above: above?.children.length === 2, below: avatar?.parentElement.children.length > 1 };
  },

  conversation: function (row, item) {
    return row !== item ? row.parentElement : null;
  },

  chartPlacement: function () {
    var rail = document.querySelector(xWebLayout ? 'main ~ aside' : '[data-testid="sidebarColumn"]');
    var search = rail?.querySelector('form[role="search"], form[aria-label="Search"], [data-testid="SearchBox_Search_Input"]');
    if (!search) return null;
    var header = search;
    if (!xWebLayout) {
      for (var parent = search; parent !== rail; parent = parent.parentElement) {
        if (getComputedStyle(parent).position !== 'fixed') continue;
        header = parent;
        break;
      }
    }
    var column = rail.querySelector(xWebLayout ? ':scope > div > div:last-child' : ':scope > div > div > div > div > div');
    if (!column?.contains(header) || column === header) column = header.parentElement;
    var anchor = header;
    while (anchor.parentElement !== column) anchor = anchor.parentElement;

    // The original X layout has a fixed search field and a native spacer below it.
    // Keep the chart and its spacer after the search spacer so the sidebar keeps its spacing.
    if (!xWebLayout) {
      var next = anchor.nextElementSibling;
      if (next && !next.children.length && !next.textContent.trim() &&
          !next.hasAttribute('data-calm-chart-spacer') && next.getBoundingClientRect().height > 0) anchor = next;
    }
    return { anchor: anchor, search: search, header: header, fixed: !xWebLayout };
  }
};
