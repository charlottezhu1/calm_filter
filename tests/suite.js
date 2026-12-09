// Page tests for the extension, run in a browser by harness.html (node tests/run.mjs opens it for you).
// The extension's real files run against fake X and Bluesky pages (frame.html), so this checks the
// extension's behavior, not X's or Bluesky's current markup.

window.__store = { data: {}, listeners: [] };

var NEG = 'I hate this terrible awful war';      // HAN
var POS = 'I love this wonderful day';           // HAP
var NEU = 'The meeting is at noon';              // NEU

var wait = function(ms) { return new Promise(function(r) { setTimeout(r, ms); }); };
function ok(cond, msg) { if (!cond) throw new Error(msg || 'expected true'); }
function eq(actual, expected, msg) {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error((msg ? msg + ': ' : '') + 'expected ' + JSON.stringify(expected) + ' but got ' + JSON.stringify(actual));
  }
}
async function until(fn, ms) {
  var end = Date.now() + (ms || 5000);
  while (!fn()) {
    if (Date.now() > end) throw new Error('timed out waiting');
    await wait(10);
  }
}

function resetStore(seed) {
  window.__store.data = JSON.parse(JSON.stringify(seed || {}));
  window.__store.listeners = [];
  window.__store.messages = [];
}

// ---- a fake page (one browser tab) ----
async function openPage(site, opts) {
  opts = opts || {};
  var frame = document.createElement('iframe');
  frame.style.cssText = 'width:900px;height:500px;border:1px solid #ccc;';
  frame.src = 'frame.html?site=' + site + (opts.nav ? '&nav=' + opts.nav : '') + (opts.layout ? '&layout=' + opts.layout : '');
  document.getElementById('frames').appendChild(frame);
  await until(function() { return frame.contentWindow && frame.contentWindow.ready; });
  var w = frame.contentWindow;
  if (w.loadError) throw new Error(w.loadError);
  await wait(30);   // let the stored counters load
  var page = {
    w: w,
    frame: frame,
    doc: w.document,
    box: function() { return w.document.getElementById('box_chart_id'); },
    btn: function(titleStart) { return page.box().querySelector('button[title^="' + titleStart + '"]'); },
    title: function() { return page.box().querySelector('#box_chart_title').textContent.trim() + ' ' + page.box().querySelector('.calm-meta').textContent; },
    counters: function() { return w.counters; },
    posts: function() { return w.postElements(); },
    add: function(id, text) { return w.addPost(id, text); },
    // add posts and wait for the extension to notice
    feed: async function(list) {
      list.forEach(function(p) { w.addPost(p[0], p[1]); });
      await wait(60);
    },
    save: async function() { w.saveCounters(); await wait(40); },
    // the stored settings changed, like the popup's switches
    setSetting: async function(obj) { w.chrome.storage.local.set(obj); await wait(60); },
    switchTo: async function(index) {
      var select = page.box().querySelector('select');
      select.value = w.counters[index].id;
      select.dispatchEvent(new w.Event('change'));
      await wait(40);
    },
    click: async function(titleStart) { page.btn(titleStart).click(); await wait(40); },
    // type a new name into the rename box and finish with Enter (or cancel with Escape)
    rename: async function(text, key) {
      page.box().querySelector('.calm-name').click();
      var input = page.box().querySelector('#box_chart_title input');
      if (!input) throw new Error('rename box did not open');
      input.value = text;
      input.dispatchEvent(new w.KeyboardEvent('keydown', { key: key || 'Enter', bubbles: true }));
      input.dispatchEvent(new w.FocusEvent('blur'));   // a hidden test frame may not really lose focus
      await wait(40);
    },
    close: function() {
      var win = frame.contentWindow;
      frame.remove();
      window.__store.listeners = window.__store.listeners.filter(function(l) { return l.win !== win; });
    }
  };
  return page;
}

function addThreadPost(page, site, id, text, above, below, list) {
  var item = page.add(id, text);
  var row = page.doc.createElement('div');
  var textNode = item.querySelector(page.w.CalmFilterSite.textSelector);
  var timestamp = item.querySelector('a');
  var up = above ? '<div></div>' : '';
  var down = below ? '<div></div>' : '';
  if (site === 'x') {
    row.dataset.testid = 'cellInnerDiv';
    item.innerHTML = '<div><div><div><div>' + up + '<div></div></div></div>' +
      '<div><div><div data-testid="Tweet-User-Avatar"></div>' + down + '</div><div class="test-body"></div></div></div></div>';
    item.prepend(timestamp);
  } else {
    row.dataset.listRow = '';
    item.setAttribute('href', timestamp.getAttribute('href'));
    var connector = '<div style="width:2px;flex-grow:1"></div>';
    item.innerHTML = '<div><div>' + (above ? connector : '') + '</div><div></div></div>' +
      '<div><div><div>Avatar</div>' + (below ? connector : '') + '</div><div class="test-body"></div></div>';
  }
  item.querySelector('.test-body').appendChild(textNode);
  (list || page.doc.getElementById('feed')).appendChild(row);
  row.appendChild(item);
  return row;
}

// ---- results ----
// test() only describes a test; runAll() runs them one at a time, each starting from empty storage.
var results = [];
function test(group, name, fn) { return { group: group, name: name, fn: fn }; }
async function runOne(t) {
  resetStore();
  try {
    await t.fn();
    results.push({ group: t.group, name: t.name, ok: true });
  } catch (e) {
    results.push({ group: t.group, name: t.name, ok: false, error: String(e && e.message || e) });
  }
  document.getElementById('frames').textContent = '';   // drop the frames this test opened
  var done = results.filter(function(r) { return r.ok; }).length;
  document.getElementById('summary').textContent = done + ' of ' + results.length + ' passed so far';
}

// The same tests run once for X and once for Bluesky.
function pageTests(site) {
  var T = function(name, fn) { return test(site, name, fn); };
  return [

    // ---- loading and placement ----
    T('manifest scripts load without errors', async function() {
      var p = await openPage(site);
      eq(p.w.errors, [], 'script errors');
      ok(typeof p.w.SentiStrength === 'object' && typeof p.w.CALM_CATEGORIES === 'object' && typeof p.w.CalmFilterSite === 'object', 'globals missing');
    }),
    T('chart appears below the right-hand search and stays there while scrolling', async function() {
      var p = await openPage(site);
      ok(!p.box(), 'no chart before any post');
      await p.feed([[1, POS]]);
      ok(p.box(), 'chart created');
      ok(p.box().parentElement === p.doc.getElementById('col'), 'chart is in the right rail');
      var search = p.doc.getElementById('anchor').getBoundingClientRect();
      var chart = p.box().getBoundingClientRect();
      ok(chart.top >= search.bottom && chart.left === search.left, 'chart aligns below search');
      p.w.scrollTo(0, 250);
      eq(p.w.scrollY, 250, 'scrolled the feed');
      eq(p.box().getBoundingClientRect().top, chart.top, 'chart stays pinned');
      eq(p.w.errors, [], 'script errors');
    }),
    T('chart moves to the bottom-right corner when the nav is too narrow', async function() {
      var p = await openPage(site, { nav: 'narrow' });
      await p.feed([[1, POS]]);
      eq(p.w.getComputedStyle(p.box()).position, 'fixed');
      ok(p.box().parentElement === p.doc.body, 'chart is on the body');
    }),

    T('a mobile-width chart opens, closes, and returns to the nav on resize', async function() {
      var p = await openPage(site);
      await p.feed([[1, NEU]]);
      var chart = p.box();
      var trigger = chart.querySelector('.calm-trigger');
      var panel = chart.querySelector('.calm-panel');
      eq(trigger.querySelector('.calm-launch-icon').textContent, '😠', 'shows the angry face in the launcher');
      p.frame.style.width = '360px';
      eq(p.w.innerWidth, 360);
      p.w.dispatchEvent(new p.w.Event('resize'));
      await until(function() { return chart.hasAttribute('data-floating'); });
      ok(!trigger.hidden && panel.hidden, 'shows only the trigger at first');
      var bounds = trigger.getBoundingClientRect();
      ok(bounds.left >= 0 && bounds.right <= 360 && bounds.bottom < 460, 'fits above the mobile nav');
      trigger.click();
      ok(!panel.hidden && trigger.getAttribute('aria-expanded') === 'true', 'opens the panel');
      p.btn('Pause').dispatchEvent(new p.w.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      ok(panel.hidden && p.doc.activeElement === trigger, 'Escape closes the panel and returns focus');
      p.frame.style.width = '900px';
      eq(p.w.innerWidth, 900);
      p.w.dispatchEvent(new p.w.Event('resize'));
      await until(function() { return chart.parentElement === p.doc.getElementById('col'); });
      ok(trigger.hidden && !panel.hidden, 'shows the full panel in the nav again');
    }),
    T('chart follows live theme changes and replacement of the navigation', async function() {
      var p = await openPage(site);
      await p.feed([[1, NEU]]);
      var chart = p.box();
      p.doc.body.style.backgroundColor = '#15202b';
      await until(function() { return chart.dataset.theme === 'dim'; });
      p.doc.body.style.backgroundColor = '#000';
      await until(function() { return chart.dataset.theme === 'dark'; });
      p.doc.body.style.backgroundColor = '#fff';
      await until(function() { return chart.dataset.theme === 'light'; });

      var column = p.doc.getElementById('col');
      var replacement = column.cloneNode(false);
      replacement.appendChild(p.doc.getElementById('anchor').cloneNode(true));
      var spacer = p.doc.getElementById('spacer');
      if (spacer) replacement.appendChild(spacer.cloneNode(true));
      column.replaceWith(replacement);
      await until(function() { return chart.parentElement === replacement; });
      ok(p.box() === chart, 'the same panel is mounted after navigation');
    }),

    // ---- scoring, borders, hiding ----
    T('posts are scored into the right categories', async function() {
      var p = await openPage(site);
      await p.setSetting({ filterHan: false });
      await p.feed([[1, NEG], [2, POS], [3, NEU]]);
      var c = p.counters()[0];
      eq(c.n, 3, 'n');
      eq([c.counts.HAN, c.counts.HAP, c.counts.NEU], [1, 1, 1], 'HAN, HAP, NEU');
    }),
    T('HAN posts are hidden and affect markers are off by default', async function() {
      var p = await openPage(site);
      await p.feed([[1, NEG], [2, POS], [3, NEU]]);
      var posts = p.posts();
      eq(p.w.getComputedStyle(posts[0]).display, 'none', 'HAN hidden');
      eq(p.doc.querySelectorAll('.calm-post-marker').length, 0, 'no markers by default');
    }),
    T('hiding a connected parent hides its replies and restores them when filtering is off', async function() {
      var p = await openPage(site);
      var parent = addThreadPost(p, site, 1, NEG, false, true);
      var child = addThreadPost(p, site, 2, NEU, true, true);
      var nested = addThreadPost(p, site, 3, null, true, false);
      var neighbor = addThreadPost(p, site, 4, POS, false, true);
      var otherReply = addThreadPost(p, site, 5, NEU, true, false);
      await wait(60);
      var hidden = function(row) { return p.w.getComputedStyle(row).display === 'none'; };
      eq([parent, child, nested, neighbor, otherReply].map(hidden), [true, true, true, false, false]);
      eq(p.counters()[0].n, 2, 'the hidden branch does not count');
      var historyPosts = window.__store.messages.find(function(message) { return message.type === 'calm-history-record'; }).posts;
      eq(historyPosts.map(function(post) { return [post.reason, post.scored]; }),
         [['tone', true], ['reply', true], ['reply', false], [null, true], [null, true]]);
      parent.remove();
      var late = addThreadPost(p, site, 6, POS, true, false);
      await wait(60);
      ok(hidden(child) && hidden(nested), 'known branch stays hidden while the parent is virtualized out');
      ok(!hidden(late), 'a continuation without a connected hidden parent stays visible');
      await p.setSetting({ filterHan: false });
      ok(!hidden(child) && !hidden(nested), 'turning the filter off restores their rows');
    }),
    T('history records scores with filtering on and keeps excerpts only for hidden posts', async function() {
      var seed = { filterHan: false };
      resetStore(seed);
      var p = await openPage(site);
      var records = function() {
        return window.__store.messages.filter(function(message) { return message.type === 'calm-history-record'; })
          .flatMap(function(message) { return message.posts; });
      };
      await p.feed([[1, NEG], [2, POS]]);
      eq(records().length, 0, 'filter off');
      await p.setSetting({ filterHan: true });
      eq(records().map(function(post) { return [post.filtered, post.excerpt]; }), [[true, NEG], [false, '']]);
      await p.feed([[1, NEG], [2, POS], [3, null]]);
      eq(records().length, 2, 're-rendered and textless posts do not add records');
    }),
    T('popup switches: toggle markers independently of hiding posts and the chart', async function() {
      var p = await openPage(site);
      await p.feed([[1, NEG], [2, POS]]);
      await p.setSetting({ showColors: true });
      var marker = p.posts()[1].querySelector('.calm-post-marker');
      eq(marker.dataset.calmCategory, 'HAP');
      eq(marker.getAttribute('aria-label'), 'Intense positive');
      eq(marker.title, '😄 Intense positive');
      eq(p.w.getComputedStyle(marker).width, '6px', 'marker uses a small dot');
      eq(p.w.getComputedStyle(p.posts()[0]).display, 'none', 'markers leave HAN filtering on');
      await p.setSetting({ filterHan: false });
      ok(p.w.getComputedStyle(p.posts()[0]).display !== 'none', 'HAN shown again');
      eq(p.posts()[0].querySelector('.calm-post-marker').dataset.calmCategory, 'HAN');
      await p.setSetting({ showColors: false });
      eq(p.doc.querySelectorAll('.calm-post-marker').length, 0, 'markers removed');
      await p.setSetting({ showChart: false });
      eq(p.box().style.display, 'none', 'chart hidden');
      await p.feed([[3, POS]]);
      eq(p.counters()[0].n, 3, 'still counting while the chart is hidden');
      await p.setSetting({ showChart: true });
      eq(p.box().style.display, '', 'chart shown');
    }),
    T('repeated, textless and re-rendered posts are handled', async function() {
      var p = await openPage(site);
      await p.setSetting({ showColors: true });
      await p.feed([[1, POS], [1, POS], [2, null]]);
      eq(p.counters()[0].n, 1, 'same id counted once, textless skipped');
      p.posts()[0].remove();                    // the page re-renders the post
      var again = p.add(1, POS);
      await wait(60);
      eq(p.counters()[0].n, 1, 'still one');
      eq(again.querySelector('.calm-post-marker').dataset.calmCategory, 'HAP', 'marker put back on the new element');
    }),
    T('posts that load later (infinite scroll) are counted', async function() {
      var p = await openPage(site);
      await p.feed([[1, POS], [2, NEU], [3, NEG]]);
      await p.feed([[4, POS], [5, POS]]);
      await wait(100);
      await p.feed([[6, NEU]]);
      eq(p.counters()[0].n, 5);
      ok(/5 posts/.test(p.title()), 'title shows 5 posts, got ' + p.title());
    }),
    T('counts first viewport entry and samples the screen when adding or resuming', async function() {
      var p = await openPage(site);
      var first = p.add(1, POS);
      var blocked = p.add(2, NEG);
      var later = p.add(3, NEU);
      first.style.height = '500px';
      later.style.height = '500px';
      await until(function() { return p.counters()[0].n === 1; });
      ok(blocked.hasAttribute('data-calm-hidden'), 'filtered posts stay out');
      p.w.scrollTo(0, later.offsetTop - p.w.innerHeight);
      eq(later.getBoundingClientRect().top, p.w.innerHeight, 'the edge of the post touches the viewport');
      await wait(80);
      eq(p.counters()[0].n, 1, 'edge contact has no visible area');
      p.w.scrollBy(0, 1);
      await until(function() { return p.counters()[0].n === 2; });
      p.w.scrollTo(0, later.offsetTop);
      await p.click('Start');
      eq(p.counters().map(function(c) { return c.n; }), [2, 1]);
      eq(p.counters()[1].counts.NEU, 1, 'only what is currently visible is picked up');
      await p.click('Pause');
      p.w.scrollTo(0, 0);
      await wait(80);
      eq(p.counters().map(function(c) { return c.n; }), [2, 1], 'scrolling back does not duplicate a post or add to a paused counter');
      await p.click('Resume');
      eq(p.counters().map(function(c) { return c.n; }), [2, 2], 'the on-screen post counts in the resumed counter');
    }),
    T('background tabs start counting when visible', async function() {
      var p = await openPage(site);
      Object.defineProperty(p.doc, 'hidden', { value: true, configurable: true });
      await p.feed([[1, NEU]]);
      eq(p.counters()[0].n, 0);
      delete p.doc.hidden;
      p.doc.dispatchEvent(new p.w.Event('visibilitychange'));
      await until(function() { return p.counters()[0].n === 1; });
    }),

    // ---- the distributions ----
    T('first run starts with Affect distribution', async function() {
      var p = await openPage(site);
      await p.feed([[1, POS]]);
      eq(p.counters().map(function(c) { return c.name; }), ['Affect distribution']);
      ok(p.title().indexOf('Affect distribution') === 0 && /1 post/.test(p.title()), p.title());
      eq(p.counters()[0].running, true, 'running');
      ok(p.box().querySelector('.calm-switcher').hidden, 'switcher hidden with one');
    }),
    T('Add makes Distribution 2 and 3, then the button goes', async function() {
      var p = await openPage(site);
      await p.feed([[1, POS], [2, NEU]]);
      await p.click('Start');
      await p.click('Start');
      eq(p.counters().map(function(c) { return c.name; }), ['Affect distribution', 'Affect Distribution 2', 'Affect Distribution 3']);
      ok(p.btn('Start').hidden, 'Add hidden at 3');
      eq(p.counters().map(function(c) { return c.n; }), [2, 2, 2], 'new ones pick up what is on screen');
    }),
    T('a freed slot gets its own default name back', async function() {
      var p = await openPage(site);
      await p.feed([[1, POS]]);
      await p.click('Start'); await p.click('Start');
      await p.switchTo(1);
      await p.click('Delete');                                   // delete Affect Distribution 2
      ok(!p.btn('Start').hidden, 'Add is back');
      await p.click('Start');
      eq(p.counters().map(function(c) { return c.name; }), ['Affect distribution', 'Affect Distribution 3', 'Affect Distribution 2']);
    }),
    T('every running distribution counts, whichever one is showing', async function() {
      var p = await openPage(site);
      await p.feed([[1, POS]]);
      await p.click('Start');
      await p.feed([[2, POS], [3, NEU]]);
      eq(p.counters().map(function(c) { return c.n; }), [3, 3]);
      await p.switchTo(0);
      await p.feed([[4, POS]]);
      eq(p.counters().map(function(c) { return c.n; }), [4, 4], 'switching the view does not change counting');
    }),
    T('pause stops one distribution, resume picks up the screen', async function() {
      var p = await openPage(site);
      await p.feed([[1, POS]]);
      await p.click('Start');
      await p.switchTo(1);
      await p.click('Pause');
      eq(p.counters()[1].running, false);
      ok(/paused/i.test(p.title()), 'title says paused: ' + p.title());
      ok(/paused/i.test(p.box().querySelectorAll('option')[1].textContent), 'switcher marks it paused');
      await p.feed([[2, POS], [3, NEU]]);
      eq(p.counters().map(function(c) { return c.n; }), [3, 1], 'only the running one counts');
      await p.switchTo(0);
      await p.feed([[4, NEU]]);
      eq(p.counters().map(function(c) { return c.n; }), [4, 1], 'viewing another does not resume it');
      await p.switchTo(1);
      await p.click('Resume');
      eq(p.counters()[1].running, true);
      eq(p.counters()[1].n, 4, 'picked up the posts on screen');
    }),
    T('only extras can be deleted, including when the primary is renamed', async function() {
      var p = await openPage(site);
      await p.feed([[1, NEG], [2, POS]]);
      var id = p.counters()[0].id;
      await p.rename('Custom primary name');
      ok(p.btn('Delete').hidden, 'the renamed primary still has no delete control');
      p.w.deleteCounter();
      eq(p.counters()[0].id, id);
      await p.click('Start');
      ok(!p.btn('Delete').hidden, 'the extra has a delete control');
      await p.click('Delete');
      eq(p.counters().length, 1, 'one click deleted the extra');
      eq(p.counters()[0].name, 'Custom primary name');
      ok(p.btn('Delete').hidden, 'delete is hidden on the primary again');
      await p.feed([[3, NEG]]);
      eq(p.counters()[0].n, 1, 'deleting the extra does not add hidden posts to the primary');
      eq(p.w.getComputedStyle(p.posts()[2]).display, 'none', 'HAN hiding still works');
    }),
    T('rename: save, cancel, empty, odd text', async function() {
      var p = await openPage(site);
      await p.feed([[1, POS]]);
      await p.rename('  x.com/FoxNews  ');
      eq(p.counters()[0].name, 'x.com/FoxNews', 'trimmed and saved');
      ok(/^x\.com\/FoxNews 1 post$/.test(p.title()), p.title());
      await p.rename('zzz', 'Escape');
      eq(p.counters()[0].name, 'x.com/FoxNews', 'Escape cancels');
      await p.rename('   ');
      eq(p.counters()[0].name, 'x.com/FoxNews', 'empty keeps the old name');
      var evil = '<img src=x onerror="window.pwned=1">';
      await p.rename(evil);
      eq(p.counters()[0].name, evil);
      ok(!p.box().querySelector('img') && !p.w.pwned, 'shown as text, not as HTML');
    }),
    T('typing a name does not trigger the site shortcuts', async function() {
      var p = await openPage(site);
      await p.feed([[1, POS]]);
      var leaked = 0;
      ['keydown', 'keyup', 'keypress'].forEach(function(type) { p.doc.addEventListener(type, function() { leaked++; }); });
      p.box().querySelector('.calm-name').click();
      var input = p.box().querySelector('#box_chart_title input');
      ['keydown', 'keyup', 'keypress'].forEach(function(type) {
        input.dispatchEvent(new p.w.KeyboardEvent(type, { key: 'j', bubbles: true }));
      });
      eq(leaked, 0);
    }),
    T('switcher lists names with live n and changes the chart', async function() {
      var p = await openPage(site);
      await p.feed([[1, POS]]);
      await p.click('Start');
      var options = function() { return Array.prototype.map.call(p.box().querySelectorAll('option'), function(o) { return o.textContent; }); };
      eq(options(), ['Affect distribution (n=1)', 'Affect Distribution 2 (n=1)']);
      await p.feed([[2, POS], [3, NEU]]);
      eq(options(), ['Affect distribution (n=3)', 'Affect Distribution 2 (n=3)'], 'n stays current');
      await p.switchTo(0);
      ok(p.title().indexOf('Affect distribution') === 0, p.title());
      await p.rename('Home');
      ok(options()[0] === 'Home (n=3)', 'rename shows in the list: ' + options()[0]);
    }),
    T('chart percentages match the counts', async function() {
      var p = await openPage(site);
      await p.setSetting({ filterHan: false });
      await p.feed([[1, NEG], [2, POS], [3, POS], [4, NEU]]);
      var c = p.counters()[0];
      var total = c.counts.HAN + c.counts.LAN + c.counts.NEU + c.counts.LAP + c.counts.HAP;
      eq(p.w.affectPercent(c.counts, 'HAP'), Math.round(c.counts.HAP / total * 100));
      var values = p.box().querySelectorAll('.calm-legend-value');
      eq(Array.from(values, function(value) { return value.textContent; }), ['25%', '0%', '25%', '0%', '50%']);
      eq(c.n, 4);
      ok(total >= c.n, 'category counts add up to at least n');
    }),
    T('the compact emoji legend reveals plain-language category names', async function() {
      var p = await openPage(site);
      await p.feed([[1, NEG], [2, NEU]]);
      var buttons = p.box().querySelectorAll('.calm-legend-button');
      var emojis = p.box().querySelectorAll('.calm-legend-emoji');
      var segments = p.box().querySelectorAll('.calm-segment');
      var detail = p.box().querySelector('.calm-legend-detail');
      eq(emojis[0].textContent, '😠');
      Array.from(emojis).forEach(function(emoji, index) {
        var swatch = p.w.getComputedStyle(emoji, '::before');
        eq(swatch.width, '9px', 'visible color swatch');
        eq(swatch.backgroundColor, p.w.getComputedStyle(segments[index]).backgroundColor, 'same color as chart segment');
      });
      ok(detail.hidden, 'details are out of the way initially');
      buttons[0].click();
      eq(detail.textContent, 'Intense negative (HAN)');
      eq(buttons[0].getAttribute('aria-expanded'), 'true');
      buttons[2].click();
      eq(detail.textContent, 'Neutral (NEU)');
      eq(buttons[0].getAttribute('aria-expanded'), 'false');
      buttons[2].click();
      ok(detail.hidden, 'same button closes the detail');
    }),

    // ---- saved data ----
    T('a reload keeps distributions, pauses and counts without double counting', async function() {
      var p = await openPage(site);
      await p.feed([[1, POS], [2, POS], [3, NEU]]);
      await p.click('Start');
      await p.switchTo(1);
      await p.click('Pause');
      await p.rename('BBC');
      await p.save();
      p.close();

      var q = await openPage(site);
      await q.feed([[1, POS], [2, POS], [3, NEU]]);   // the same posts are on screen again
      eq(q.counters().map(function(c) { return [c.name, c.n, c.running]; }),
         [['Affect distribution', 3, true], ['BBC', 3, false]]);
      ok(/BBC/.test(q.title()) && /paused/i.test(q.title()), 'showing the paused one: ' + q.title());
      await q.feed([[4, POS]]);
      eq(q.counters().map(function(c) { return c.n; }), [4, 3], 'paused stays paused after reload');
    }),
    T('a primary deleted by an older version is restored alongside saved extras', async function() {
      var seed = {};
      seed['viewportCounters:' + site] = [{ id: 'extra', slot: 2, name: 'My extra', n: 8, counts: { NEU: 8 }, running: false }];
      seed['viewportActiveCounter:' + site] = 'extra';
      resetStore(seed);
      var p = await openPage(site);
      await p.feed([[1, POS]]);
      eq(p.counters().map(function(c) { return [c.name, c.n]; }), [['Affect distribution', 1], ['My extra', 8]]);
      ok(p.title().startsWith('My extra'), 'the active extra stays selected');
      await p.save();
      p.close();
      var q = await openPage(site);
      await q.feed([[1, POS]]);
      eq(q.counters().map(function(c) { return c.n; }), [1, 8], 'saved counts survive reload without duplicates');
    }),
    T('the real save timer writes to storage, under this site only', async function() {
      var p = await openPage(site);
      await p.feed([[1, POS]]);
      ok(!window.__store.data['viewportCounters:' + site], 'nothing saved yet');
      await wait(2300);
      var saved = window.__store.data['viewportCounters:' + site];
      ok(saved && saved[0].n === 1, 'saved after the delay');
      var other = site === 'x' ? 'bluesky' : 'x';
      eq(Object.keys(window.__store.data).filter(function(k) { return k.slice(-(other.length + 1)) === ':' + other; }), [], 'nothing under the other site');
    }),
    T('old saved data is migrated; bad data cannot break it', async function() {
      var old = { id: 'o1', name: 'Affect Distribution 1', n: 5, counts: { HAN: 1, LAN: 0, NEU: 4, LAP: 0, HAP: 0 }, ids: { '1': 1 } };
      var seed = {};
      seed['counters:' + site] = [old, { id: 'o2', name: 'x.com/FoxNews', n: 2, counts: { NEU: 2 }, ids: {}, running: false }];
      seed['activeCounter:' + site] = 'o1';
      resetStore(seed);
      var p = await openPage(site);
      await p.feed([[1, POS]]);
      eq(p.counters().map(function(c) { return c.name; }), ['Affect distribution', 'x.com/FoxNews'], 'old default renamed, custom kept');
      eq(p.counters().map(function(c) { return c.n; }), [1, 0], 'earlier totals do not enter the viewport distribution');
      ok(!p.counters()[1].running && p.w.activeId === 'o1', 'paused and active states carry forward');
      await p.save();
      eq(window.__store.data['counters:' + site][0], old, 'earlier counts remain stored');
      p.close();

      var junk = [null, 5, 'x', { id: 1 }, { id: 'a', name: 'n', counts: null },
        { id: 'b', name: new Array(80).join('x'), n: 'lots', counts: { HAN: -3, LAN: 'NaN' }, ids: null },
        { id: 'c', name: 'c', counts: {}, ids: {} }, { id: 'd', name: 'd', counts: {}, ids: {} }, { id: 'e', name: 'e', counts: {}, ids: {} }];
      seed = {};
      seed['counters:' + site] = junk;
      seed['activeCounter:' + site] = 'nope';
      resetStore(seed);
      var q = await openPage(site);
      await q.feed([[1, POS]]);
      eq(q.w.errors, [], 'no script errors');
      ok(q.counters().length <= 3, 'at most 3');
      ok(q.counters().every(function(c) { return c.name.length <= 40 && typeof c.n === 'number'; }), 'names and counts cleaned');

      seed = {};
      seed['counters:' + site] = 'garbage';
      seed['activeCounter:' + site] = 7;
      resetStore(seed);
      var r = await openPage(site);
      await r.feed([[1, POS]]);
      eq(r.counters().length, 1, 'unreadable data starts fresh');
      eq(r.w.errors, [], 'no script errors');
    }),
    T('two tabs stay in sync', async function() {
      var a = await openPage(site);
      var b = await openPage(site);
      await a.feed([[1, POS], [2, NEU]]);
      var mine = a.counters();
      await a.save();
      await wait(40);
      ok(a.counters() === mine, 'a tab does not reload its own save');
      eq(b.counters().map(function(c) { return c.n; }), [2], 'the other tab adopted it');
      await b.click('Start');
      await b.save();
      await wait(40);
      eq(a.counters().length, 2, 'and the other way round');
    }),
    T('a reloaded extension or a failing save does not break the page', async function() {
      var p = await openPage(site);
      await p.feed([[1, POS]]);
      p.w.failStorage = true;
      await p.save();
      await p.feed([[2, POS]]);
      p.w.failStorage = false;
      p.w.chrome.runtime.id = undefined;    // what a page sees after the extension is reloaded
      await p.feed([[3, POS]]);
      await p.save();
      eq(p.w.errors, [], 'no script errors');
      eq(p.counters()[0].n, 3, 'still counting');
    })
  ];
}

// ---- the popup (same for both sites) ----
async function openPopup(seed) {
  resetStore(seed);
  var html = await (await fetch('../chrome_extension/settings.html')).text();
  var stub = '<script src="' + new URL('chrome-stub.js', location.href).href + '"><\/script>';
  html = html.replace('<script src="chart.js">', stub + '<script src="chart.js">');
  var frame = document.createElement('iframe');
  frame.style.cssText = 'width:260px;height:420px;border:1px solid #ccc;';
  frame.srcdoc = '<base href="' + new URL('../chrome_extension/', location.href).href + '">' + html;
  document.getElementById('frames').appendChild(frame);
  await until(function() { return frame.contentDocument && frame.contentDocument.getElementById('counterList') && frame.contentWindow.chrome; });
  await wait(80);
  var w = frame.contentWindow;
  var downloads = [], blobs = {}, copied = [];
  var n = 0;
  w.URL.createObjectURL = function(blob) { var u = 'blob:test' + (++n); blobs[u] = blob; return u; };
  w.HTMLAnchorElement.prototype.click = function() { downloads.push({ name: this.download, blob: blobs[this.getAttribute('href')] }); };
  Object.defineProperty(w.navigator, 'clipboard', { value: { writeText: function(t) { copied.push(t); return Promise.resolve(); } } });
  var d = w.document;
  return {
    w: w, d: d, downloads: downloads, copied: copied,
    rows: function() { return Array.prototype.map.call(d.querySelectorAll('#counterList label'), function(l) { return l.textContent.replace(/\s+/g, ' ').trim(); }); },
    boxes: function() { return d.querySelectorAll('#counterList input'); },
    click: async function(id) { d.getElementById(id).click(); await wait(300); }
  };
}

var SEED = [
  { id: 'a', name: 'Affect distribution', startedOn: 'https://x.com/home', n: 10, counts: { HAN: 2, LAN: 1, NEU: 3, LAP: 1, HAP: 3 } },
  { id: 'b', name: 'x.com/FoxNews', startedOn: 'https://x.com/FoxNews', n: 4, counts: { HAN: 4, LAN: 0, NEU: 0, LAP: 0, HAP: 0 } },
  { id: 'c', name: 'x.com/FoxNews', startedOn: 'https://x.com/FoxNews', n: 1, counts: { HAN: 0, LAN: 0, NEU: 1, LAP: 0, HAP: 0 } }
];
var SEED_BSKY = [
  { id: 'd', name: 'Affect distribution', startedOn: 'https://bsky.app/', n: 6, counts: { HAN: 0, LAN: 0, NEU: 0, LAP: 2, HAP: 4 } }
];
var BOTH = { 'viewportCounters:x': SEED, 'viewportCounters:bluesky': SEED_BSKY };

function popupTests() {
  var T = function(name, fn) { return test('popup', name, fn); };
  return [
    T('lists every distribution with its n', async function() {
      var pop = await openPopup(BOTH);
      eq(pop.rows().map(function(r) { return r.replace(/\s+/g, ''); }),
         ['AffectdistributionX\u00B7n=10', 'x.com/FoxNewsX\u00B7n=4', 'x.com/FoxNewsX\u00B7n=1',
          'AffectdistributionBluesky\u00B7n=6'], 'X first, then Bluesky, each tagged');
      ok(Array.prototype.every.call(pop.boxes(), function(b) { return b.checked; }), 'all ticked');
    }),
    T('with nothing saved it says so and disables the buttons', async function() {
      var pop = await openPopup({});
      ok(/No distributions yet/.test(pop.d.getElementById('emptyCounters').textContent) && !pop.d.getElementById('emptyCounters').hidden, 'message');
      ok(['downloadPng', 'downloadJson', 'copyJson'].every(function(id) { return pop.d.getElementById(id).disabled; }), 'buttons disabled');
    }),
    T('unticking everything disables the buttons', async function() {
      var pop = await openPopup(BOTH);
      Array.prototype.forEach.call(pop.boxes(), function(b) { b.click(); });
      ok(['downloadPng', 'downloadJson', 'copyJson'].every(function(id) { return pop.d.getElementById(id).disabled; }), 'disabled');
    }),
    T('live export updates retain the selection and use the latest counts', async function() {
      var pop = await openPopup(BOTH);
      var first = pop.boxes()[0];
      first.click();
      first.focus();
      var changed = Object.assign({}, SEED[0], { n: 11 });
      pop.w.chrome.storage.local.set({ 'viewportCounters:x': [changed, SEED[1]], showChart: false });
      await until(function() { return pop.boxes().length === 3; });
      ok(pop.rows()[0].endsWith('n=11'), 'updated post count');
      ok(pop.boxes()[0] === first && !first.checked && pop.d.activeElement === first, 'keeps checkbox selection and focus');
      ok(!pop.d.getElementById('showChart').checked, 'switch follows storage');
    }),
    T('JSON download has the selected distributions', async function() {
      var pop = await openPopup(BOTH);
      pop.boxes()[2].click();                       // untick the last one
      await pop.click('downloadJson');
      eq(pop.downloads.length, 1);
      eq(pop.downloads[0].name, 'affect-distribution.json');
      var data = JSON.parse(await pop.downloads[0].blob.text());
      eq(data.map(function(e) { return e.site + ':' + e.name; }),
         ['x:Affect distribution', 'x:x.com/FoxNews', 'bluesky:Affect distribution']);
      eq(data[0].started_on, 'https://x.com/home');
      eq(data[0].n, 10);
      eq(data[0].count_scope, 'viewport');
      eq(data[0].HAN, { count: 2, pct: 20 });
      eq(data[0].HAP, { count: 3, pct: 30 });
      eq(data[1].HAN, { count: 4, pct: 100 });
    }),
    T('pre-viewport totals are omitted from the popup and its exports', async function() {
      var pop = await openPopup({ 'viewportCounters:x': [SEED[0]], 'counters:x': SEED, 'counters:bluesky': SEED_BSKY });
      eq(pop.rows().length, 1);
      ok(pop.boxes()[0].checked, 'the current viewport counter is selected');
      await pop.click('copyJson');
      var data = JSON.parse(pop.copied[0]);
      eq(data.map(function(entry) { return [entry.site, entry.n, entry.count_scope]; }), [['x', 10, 'viewport']]);
    }),
    T('Copy JSON puts the same JSON on the clipboard', async function() {
      var pop = await openPopup(BOTH);
      await pop.click('copyJson');
      eq(pop.copied.length, 1);
      var data = JSON.parse(pop.copied[0]);
      eq(data.length, 4);
      eq(data[0].name, 'Affect distribution');
      ok(/Copied/.test(pop.d.getElementById('status').textContent), 'status says copied');
    }),
    T('PNG download: one file each, safe names, a real image', async function() {
      var pop = await openPopup(BOTH);
      pop.d.getElementById('downloadPng').click();
      await until(function() { return pop.downloads.length >= 4; });   // images are encoded asynchronously
      eq(pop.downloads.map(function(d) { return d.name; }),
         ['Affect distribution.png', 'x.com_FoxNews.png', 'x.com_FoxNews (2).png', 'Affect distribution (2).png']);
      var bmp = await createImageBitmap(pop.downloads[1].blob);
      eq([bmp.width, bmp.height], [600, 220]);
      var canvas = document.createElement('canvas');
      canvas.width = 600; canvas.height = 220;
      var ctx = canvas.getContext('2d');
      ctx.drawImage(bmp, 0, 0);
      var px = ctx.getImageData(300, 93, 1, 1).data;      // middle of the bar: all HAN
      eq(Array.from(px), [191, 85, 106, 255], 'PNG uses the same HAN accent as the chart');
      var corner = ctx.getImageData(3, 3, 1, 1).data;      // white background
      ok(corner[0] > 250 && corner[1] > 250 && corner[2] > 250, 'white background');
    }),
    T('the switches write to storage and change the page', async function() {
      var pop = await openPopup({});
      var p = await openPage('x');
      await p.feed([[1, NEG], [2, POS]]);
      eq(p.w.getComputedStyle(p.posts()[0]).display, 'none');
      var box = pop.d.getElementById('filterHan');
      ok(box.checked, 'on by default');
      var status = p.box().querySelector('.calm-heading [role="status"]');
      eq(status.textContent, 'Filter on');
      await p.click('Pause');
      eq(status.textContent, 'Filter on', 'pausing the counter does not change the filter');
      box.click();                                          // switch it off in the popup
      await until(function() { return status.textContent === 'Filter off'; });
      eq(window.__store.data.filterHan, false);
      ok(p.w.getComputedStyle(p.posts()[0]).display !== 'none', 'HAN post is back on the page');
      var markers = pop.d.getElementById('showColors');
      ok(!markers.checked, 'markers are off by default in the popup');
      markers.click();
      await until(function() { return p.doc.querySelectorAll('.calm-post-marker').length === 2; });
      eq(window.__store.data.showColors, true);
      box.click();
      await until(function() { return status.textContent === 'Filter on'; });
      eq(p.w.getComputedStyle(p.posts()[0]).display, 'none');
      eq(pop.d.querySelector('.popup-history').getAttribute('href'), 'history.html', 'the popup links to the archive');
    })
  ];
}

// ---- X and Bluesky never mix ----
function separationTests() {
  var T = function(name, fn) { return test('x vs bluesky', name, fn); };
  return [
    T('each site counts only its own posts and keeps its own distributions', async function() {
      var x = await openPage('x');
      var b = await openPage('bluesky');
      await x.feed([[1, POS], [2, NEU]]);
      await b.feed([[1, NEU]]);
      await x.click('Start');                         // a second distribution on X only
      await x.rename('x.com/FoxNews');
      await b.click('Pause');                         // and a pause on Bluesky only
      await x.save(); await b.save();
      eq(x.counters().map(function(c) { return [c.name, c.n, c.running]; }),
         [['Affect distribution', 2, true], ['x.com/FoxNews', 2, true]], 'X');
      eq(b.counters().map(function(c) { return [c.name, c.n, c.running]; }),
         [['Affect distribution', 1, false]], 'Bluesky');
      ok(window.__store.data['viewportCounters:x'] && window.__store.data['viewportCounters:bluesky'], 'saved separately');
      eq(window.__store.data['viewportCounters:x'].length, 2);
      eq(window.__store.data['viewportCounters:bluesky'].length, 1);
    }),
    T('changes on one site are never adopted by the other', async function() {
      var x = await openPage('x');
      var b = await openPage('bluesky');
      await b.feed([[1, POS]]);
      var before = JSON.stringify(b.counters());
      await x.feed([[1, NEG], [2, NEG], [3, POS]]);
      await x.click('Start');
      await x.click('Delete');                           // delete the extra on X
      await x.save();
      await wait(80);
      eq(JSON.stringify(b.counters()), before, 'Bluesky untouched');
      eq(x.counters().length, 1, 'X retains its primary');
      ok(b.btn('Pause'), 'Bluesky still shows its distribution');
    }),
    T('each site restores only its own after a reload', async function() {
      var x = await openPage('x');
      var b = await openPage('bluesky');
      await x.feed([[1, POS], [2, POS]]);
      await b.feed([[1, NEU]]);
      await x.save(); await b.save();
      x.close(); b.close();
      var x2 = await openPage('x');
      var b2 = await openPage('bluesky');
      await x2.feed([[1, POS], [2, POS]]);
      await b2.feed([[1, NEU]]);
      eq(x2.counters().map(function(c) { return c.n; }), [2], 'X');
      eq(b2.counters().map(function(c) { return c.n; }), [1], 'Bluesky');
    }),
    T('the two sites declare different storage keys', async function() {
      var x = await openPage('x');
      var b = await openPage('bluesky');
      eq(x.w.CalmFilterSite.key, 'x');
      eq(b.w.CalmFilterSite.key, 'bluesky');
      eq(x.w.KEYS.counters, 'viewportCounters:x');
      eq(b.w.KEYS.counters, 'viewportCounters:bluesky');
    })
  ];
}

// ---- run everything ----
function redditAndThreadsTests() {
  return [
    test('Reddit', 'scores the body with the title, docks in the right rail, and archives the author', async function() {
      var p = await openPage('reddit');
      await p.feed([[1, NEG], [2, NEU]]);
      eq(p.counters()[0].n, 1);
      ok(p.posts()[0].hasAttribute('data-calm-hidden'), 'the negative body filters its post');
      ok(!p.posts()[1].hasAttribute('data-calm-hidden'), 'unrelated post stays visible');
      eq(p.box().parentElement.id, 'right-sidebar-contents');
      var widgetGap = function() {
        return p.box().querySelector('.calm-panel').getBoundingClientRect().top - p.box().getBoundingClientRect().top;
      };
      eq(widgetGap(), 0, 'the feed uses its existing spacing');
      p.posts()[0].setAttribute('view-context', 'CommentsPage');
      eq(widgetGap(), 12, 'the widget has a gap below the header on post pages');
      var record = window.__store.messages.find(function(m) { return m.type === 'calm-history-record'; }).posts[0];
      eq(record.handle, 'TestRedditor');
      ok(record.excerpt.includes('A post title') && record.excerpt.includes(NEG), record.excerpt);
      await p.save();
      eq(window.__store.data['viewportCounters:reddit'][0].n, 1);
    }),
    test('Reddit', 'hides replies according to their parent thing ID', async function() {
      var p = await openPage('reddit');
      p.add(1, NEU);
      var tree = p.doc.createElement('shreddit-comment-tree');
      tree.setAttribute('post-id', 't3_1');
      tree.innerHTML = [
        ['parent', '', NEG], ['child', 'children-t1_parent-0', NEU], ['other', '', POS]
      ].map(function(row) {
        return '<shreddit-comment permalink="/r/example/comments/1/comment/' + row[0] + '/" author="Tester" slot="' + row[1] + '">' +
          '<details open><div slot="comment">' + row[2] + '</div></details></shreddit-comment>';
      }).join('');
      p.doc.getElementById('feed').appendChild(tree);
      await wait(60);
      var comments = Array.from(tree.children);
      var hidden = function(comment) { return comment.hasAttribute('data-calm-hidden'); };
      eq(comments.map(hidden), [true, true, false]);
      eq(p.counters()[0].n, 2, 'the post and the visible comment count');
      await p.setSetting({ filterHan: false });
      eq(comments.map(hidden), [false, false, false]);
      eq(p.counters()[0].n, 4, 'revealed comments count upon entering view');
    }),
    test('Reddit', 'the tone dot shares the first line of a Markdown comment', async function() {
      var p = await openPage('reddit');
      await p.setSetting({ showColors: true });
      var comment = p.doc.createElement('shreddit-comment');
      comment.setAttribute('permalink', '/r/example/comments/1/comment/alignment/');
      comment.innerHTML = '<div class="md" slot="comment"><p>' + NEU + '</p><p>Another paragraph.</p></div>';
      p.doc.getElementById('feed').appendChild(comment);
      await until(function() { return comment.querySelector('.calm-post-marker'); });

      var marker = comment.querySelector('.calm-post-marker');
      var paragraph = comment.querySelector('p');
      eq(marker.parentElement, paragraph);
      var text = p.doc.createRange();
      text.selectNode(paragraph.lastChild);
      var firstLine = text.getClientRects()[0];
      var bounds = marker.getBoundingClientRect();
      var center = (bounds.top + bounds.bottom) / 2;
      ok(center >= firstLine.top && center <= firstLine.bottom, 'dot sits inside the first text line');

      var newFirst = p.doc.createElement('p');
      newFirst.textContent = 'Updated first paragraph.';
      paragraph.before(newFirst);
      await until(function() { return marker.parentElement === newFirst; });
      eq(comment.querySelectorAll('.calm-post-marker').length, 1);
      await p.setSetting({ showColors: false });
      ok(!comment.querySelector('.calm-post-marker'), 'turning dots off removes the nested marker');
    }),
    test('Reddit', 'a visible reply does not count its offscreen parent', async function() {
      var p = await openPage('reddit');
      p.w.scrollTo(0, 600);
      p.doc.getElementById('feed').innerHTML =
        '<shreddit-comment permalink="/r/example/comments/1/comment/parent/">' +
          '<div slot="comment">' + POS + '</div><div style="height:650px"></div>' +
          '<shreddit-comment permalink="/r/example/comments/1/comment/child/">' +
            '<div slot="comment">' + NEU + '</div></shreddit-comment></shreddit-comment>';
      await until(function() { return p.counters()[0].n > 0; });
      eq(p.counters()[0].n, 1);
      eq(p.counters()[0].counts.NEU, 1, 'only the reply entered view');
      p.w.scrollTo(0, 0);
      await until(function() { return p.counters()[0].n === 2; });
    }),
    test('Threads', 'scores post copy, keeps the floating launcher, and archives the permalink', async function() {
      var p = await openPage('threads');
      await p.feed([[1, NEG], [2, 'OK'], [3, null]]);
      eq(p.counters()[0].n, 1, 'filtered and media-only cards are excluded');
      ok(p.posts()[0].hasAttribute('data-calm-hidden'), 'negative post hidden');
      ok(!p.posts()[1].hasAttribute('data-calm-hidden'), 'negative control label is excluded');
      ok(p.box().hasAttribute('data-floating'), 'chart uses floating launcher');
      var record = window.__store.messages.find(function(m) { return m.type === 'calm-history-record'; }).posts[0];
      eq(record.url, 'https://www.threads.com/@test.threads/post/1');
      await p.save();
      eq(window.__store.data['viewportCounters:threads'][0].n, 1);
    }),
    test('Threads', 'hides replies in the post page and preserves its ancestors and other columns', async function() {
      var p = await openPage('threads');
      p.w.history.replaceState(null, '', '/@test.threads/post/2');
      function add(id, text, name) {
        var post = p.add(id, text);
        var section = p.doc.createElement('div');
        section.dataset.pagelet = name;
        post.replaceWith(section);
        section.appendChild(post);
        return post;
      }
      var ancestor = add(1, NEU, 'threads_post_page_0');
      var parent = add(2, NEG, 'threads_post_page_1');
      var reply = add(3, POS, 'threads_post_page_{n}');
      var other = add(4, POS, 'threads_search_results_0');
      await wait(60);
      eq([ancestor, parent, reply, other].map(function(post) { return post.hasAttribute('data-calm-hidden'); }), [false, true, true, false]);
    }),
    test('popup', 'exports Reddit and Threads distributions separately', async function() {
      var pop = await openPopup({ 'viewportCounters:reddit': [SEED[0]], 'viewportCounters:threads': [SEED[0]] });
      ok(pop.rows()[0].includes('Reddit'), pop.rows()[0]);
      ok(pop.rows()[1].includes('Threads'), pop.rows()[1]);
      await pop.click('copyJson');
      eq(JSON.parse(pop.copied[0]).map(function(entry) { return entry.site; }), ['reddit', 'threads']);
    })
  ];
}

async function runAll() {
  var tests = pageTests('x').concat(pageTests('bluesky'), separationTests(), popupTests(), redditAndThreadsTests());
  tests.push(test('X conversation', 'a hidden focal post hides unconnected replies within its conversation only', async function() {
    var p = await openPage('x');
    p.w.history.replaceState(null, '', '/u/status/2');
    var ancestor = addThreadPost(p, 'x', 1, POS, false, false);
    var focus = addThreadPost(p, 'x', 2, NEG, false, false);
    var directReply = addThreadPost(p, 'x', 3, NEU, false, false);
    var otherList = p.doc.getElementById('feed').appendChild(p.doc.createElement('div'));
    var unrelated = addThreadPost(p, 'x', 4, POS, false, false, otherList);
    await wait(60);
    var laterReply = addThreadPost(p, 'x', 5, POS, false, false);
    await wait(60);
    var visible = function(row) { return row.getClientRects().length > 0; };
    eq([ancestor, focus, directReply, laterReply, unrelated].map(visible), [true, false, false, false, true]);
    await p.setSetting({ filterHan: false });
    ok([focus, directReply, laterReply].every(visible), 'disabling the filter restores the conversation');
  }));
  tests.push(test('X fixed search', 'sidebar content scrolls behind an opaque header around the pinned chart', async function() {
    var p = await openPage('x');
    await p.feed([[1, NEU]]);
    var box = p.box();
    var chart = box.getBoundingClientRect();
    var header = p.doc.getElementById('anchor').getBoundingClientRect();
    var sidebar = p.doc.getElementById('sidebar-content');
    var background = p.w.getComputedStyle(box, '::before');
    eq(chart.top - header.bottom, 8, 'the gap starts at the full search header');
    eq(background.backgroundColor, 'rgb(247, 248, 250)', 'matches the native search header');
    var gapY = chart.top - 4;
    p.w.scrollTo(0, 200);
    ok(sidebar.getBoundingClientRect().top < gapY, 'the sidebar card scrolls underneath the gap');
    var x = chart.left + 18;
    ok(box.contains(p.doc.elementFromPoint(x, gapY)), 'the upper gap is protected by the header');
    ok(box.contains(p.doc.elementFromPoint(x, chart.bottom + 6)), 'the lower gap is protected by the header');
    ok(sidebar.contains(p.doc.elementFromPoint(x, chart.bottom + 18)), 'the sidebar remains interactive below the header');
  }));
  tests.push(test('new X layout', 'scores posts and keeps the chart below search in the sticky right rail', async function() {
    var p = await openPage('x', { layout: 'xweb' });
    await p.feed([[1, POS], [2, NEG]]);
    eq(p.counters()[0].n, 1);
    eq(p.posts()[1].getClientRects().length, 0, 'intensely negative post is hidden');
    eq(p.box().previousElementSibling.id, 'anchor', 'right below search');
    var top = p.box().getBoundingClientRect().top;
    p.w.scrollTo(0, 200);
    eq(p.w.scrollY, 200);
    eq(p.box().getBoundingClientRect().top, top, 'stays in place on scroll');
  }));
  for (var i = 0; i < tests.length; i++) await runOne(tests[i]);
  var passed = results.filter(function(r) { return r.ok; }).length;
  document.getElementById('summary').textContent = passed + ' of ' + results.length + ' passed';
  var list = document.getElementById('list');
  results.forEach(function(r) {
    var li = document.createElement('li');
    li.className = r.ok ? 'pass' : 'fail';
    li.textContent = (r.ok ? 'PASS ' : 'FAIL ') + '[' + r.group + '] ' + r.name + (r.ok ? '' : ' - ' + r.error);
    list.appendChild(li);
  });
  document.getElementById('out').textContent = JSON.stringify(results);
  document.title = 'done';
}
