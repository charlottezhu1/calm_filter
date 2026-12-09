//////////////// Handle infinite scrolling ///////////////////////////////////
MutationObserver = window.MutationObserver || window.WebKitMutationObserver;

var observer = new MutationObserver(function(mutations) {
  if (mutations.some(function(mutation) { return !ui.box || !ui.box.contains(mutation.target); })) {
    runCALM();
  }
});

// Site-specific parts (post selector, text selector, post id, and the button the
// chart goes under) come from CalmFilterSite, defined by the sites/*.js script
// loaded before this one.
var Site = CalmFilterSite;

// Keep viewport counts separate from earlier counts of all rendered posts.
var KEYS = {
  counters: CALM_VIEWPORT_COUNTERS_PREFIX + Site.key,
  active: 'viewportActiveCounter:' + Site.key,
  writer: 'viewportCountersWriter:' + Site.key
};
var legacyCountersKey = CALM_LEGACY_COUNTERS_PREFIX + Site.key;
var legacyActiveKey = 'activeCounter:' + Site.key;

var defaultSettings = { filterHan: true, showColors: false, showChart: true };
var settings = Object.assign({}, defaultSettings);

// Up to MAX_COUNTERS named counters. Every running counter counts every post the user sees,
// wherever they browse; pausing a counter stops it adding more. The "active" counter is only
// the one whose chart is showing.
// Storage includes the IDs already counted, so a reload does not count them again.
var MAX_COUNTERS = 3;
var PRIMARY_SLOT = 1;
var counters = [];
var activeId = null;
var countersLoaded = false;
var writerId = Math.random().toString(36).slice(2);   // tells this tab's own saves from another tab's

chrome.storage.local.get(Object.keys(settings).concat(KEYS.counters, KEYS.active, legacyCountersKey, legacyActiveKey), function(res) {
  Object.keys(settings).forEach(function(key) {
    if (res[key] !== undefined) settings[key] = res[key];
  });
  if (res[KEYS.counters] === undefined && Array.isArray(res[legacyCountersKey])) {
    // Carry the setup forward while starting a fresh sample under the new rule.
    var startedOn = location.origin + location.pathname;
    var setup = res[legacyCountersKey].map(function(c) {
      return c?.counts ? { id: c.id, name: c.name, slot: c.slot, running: c.running, startedOn: startedOn, counts: {} } : null;
    });
    loadCounters(setup, res[legacyActiveKey]);
    scheduleSave();
  } else {
    loadCounters(res[KEYS.counters], res[KEYS.active]);
  }
  observer.observe(document, {
    subtree: true,
    childList: true
  });
  runCALM();
});
chrome.storage.onChanged.addListener(function(changes, area) {
  if (area !== 'local' || !countersLoaded) return;
  var countersChanged = changes[KEYS.counters] && !(changes[KEYS.writer] && changes[KEYS.writer].newValue === writerId);
  if (countersChanged) {
    // another tab of this site changed the counters: adopt them
    var running = new Set(counters.filter(function(c) { return c.running; }).map(function(c) { return c.id; }));
    loadCounters(changes[KEYS.counters].newValue, changes[KEYS.active] ? changes[KEYS.active].newValue : activeId);
    if (counters.some(function(c) { return c.running && !running.has(c.id); })) refreshViewport();
  }
  Object.keys(settings).forEach(function(key) {
    if (changes[key]) settings[key] = changes[key].newValue ?? defaultSettings[key];
  });
  if (changes.filterHan || changes.showColors) runCALM();
  if (countersChanged || changes.showChart || changes.filterHan) renderChart();
});
//////////////////////////////////////////////////////////////////////////////
var tweetSentiment = {};
var hiddenRows = new Set();
var threadPath;
var threadParents = new Map();
var hiddenThreadPosts = new Set();
var conversationReplies = new Set();

//////////////// Counters ////////////////////////////////////////////////////
function makeCounter(slot) {
  var counts = {};
  CALM_CATEGORIES.forEach(function(cat) { counts[cat.key] = 0; });
  return {
    id: slot === PRIMARY_SLOT ? 'default' : Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
    name: slot === PRIMARY_SLOT ? CALM_DEFAULT_DISTRIBUTION_NAME : 'Affect Distribution ' + slot,
    slot: slot,
    startedOn: location.origin + location.pathname,   // page where it was started, no query string
    n: 0,
    running: true,
    counts: counts,
    ids: {}
  };
}

// Stored data can be missing or malformed: keep only well-formed counters.
function cleanCounter(c) {
  if (!c || typeof c.id !== 'string' || typeof c.name !== 'string' || !c.counts) return null;
  var slot = Number.isInteger(c.slot) && c.slot >= PRIMARY_SLOT && c.slot <= MAX_COUNTERS ? c.slot : 0;
  if (!slot && CALM_LEGACY_DISTRIBUTION_NAMES.includes(c.name)) slot = PRIMARY_SLOT;
  var counts = {};
  CALM_CATEGORIES.forEach(function(cat) { counts[cat.key] = Number(c.counts[cat.key]) || 0; });
  return {
    id: c.id,
    name: c.name.slice(0, 40),
    slot: slot,
    startedOn: typeof c.startedOn === 'string' ? c.startedOn : '',
    n: Number(c.n) || 0,
    running: c.running !== false,
    counts: counts,
    ids: c.ids && typeof c.ids === 'object' ? c.ids : {}
  };
}

// Older versions could remove the primary or save counters without slot numbers.
function loadCounters(raw, active) {
  var saved = Array.isArray(raw) ? raw.slice(0, MAX_COUNTERS).map(cleanCounter).filter(Boolean) : [];
  var primary = saved.find(function(c) { return c.slot === PRIMARY_SLOT; });
  if (!primary) primary = saved[0]?.slot === 0 ? saved[0] : makeCounter(PRIMARY_SLOT);
  primary.slot = PRIMARY_SLOT;
  if (!primary.name || CALM_LEGACY_DISTRIBUTION_NAMES.includes(primary.name)) primary.name = CALM_DEFAULT_DISTRIBUTION_NAME;

  var extras = saved.filter(function(c) { return c !== primary; }).slice(0, MAX_COUNTERS - 1);
  var slots = new Set([PRIMARY_SLOT]);
  extras.forEach(function(c) {
    if (c.slot && !slots.has(c.slot)) slots.add(c.slot);
    else c.slot = 0;
  });
  extras.forEach(function(c) {
    if (!c.slot) {
      c.slot = PRIMARY_SLOT + 1;
      while (slots.has(c.slot)) c.slot++;
      slots.add(c.slot);
    }
    if (!c.name) c.name = 'Affect Distribution ' + c.slot;
  });
  counters = [primary].concat(extras);
  activeId = counters.some(function(c) { return c.id === active; }) ? active : counters[counters.length - 1].id;
  countersLoaded = true;
  if (Array.isArray(raw) && (raw.length !== counters.length || counters.some(function(c, i) {
    return c.id !== raw[i]?.id || c.slot !== raw[i]?.slot || c.name !== raw[i]?.name;
  }))) scheduleSave();
}

function activeCounter() {
  return counters.find(function(c) { return c.id === activeId; }) || counters[0];
}

// Counts the post into every running counter that has not seen it yet.
// Returns true when at least one counter changed.
function countPost(itemId, affect) {
  var changed = false;
  counters.forEach(function(c) {
    if (!c.running || c.ids[itemId]) return;
    c.ids[itemId] = 1;
    c.n += 1;
    CALM_CATEGORIES.forEach(function(cat) { if (affect[cat.key]) c.counts[cat.key] += 1; });
    changed = true;
  });
  return changed;
}

var saveTimer = null;
function scheduleSave() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(saveCounters, 2000);
}
function saveCounters() {
  clearTimeout(saveTimer);
  saveTimer = null;
  try {
    if (!countersLoaded || !chrome.runtime.id) return;
    var data = {};
    data[KEYS.counters] = counters;
    data[KEYS.active] = activeId;
    data[KEYS.writer] = writerId;
    chrome.storage.local.set(data, function() { void chrome.runtime.lastError; });
  } catch (e) {}
}
window.addEventListener('pagehide', saveCounters);

function addCounter() {
  if (counters.length >= MAX_COUNTERS) return;
  var slot = PRIMARY_SLOT + 1;
  while (counters.some(function(c) { return c.slot === slot; })) slot++;
  var c = makeCounter(slot);
  counters.push(c);
  switchTo(c.id);
  refreshViewport();
}

function switchTo(id) {
  activeId = id;
  scheduleSave();
  renderChart();
}

// Pause or resume the counter that is showing. A resumed counter picks up what is on screen.
function toggleRunning() {
  var c = activeCounter();
  if (!c) return;
  c.running = !c.running;
  scheduleSave();
  renderChart();
  if (c.running) refreshViewport();
}

//////////////// Viewport exposure ///////////////////////////////////////////
var observedPosts = new Map();
var viewportObserver = new IntersectionObserver(function(entries) {
  if (document.hidden) return;
  var changed = false;
  for (var entry of entries) {
    if (!entry.isIntersecting || !entry.intersectionRect.width || !entry.intersectionRect.height) continue;
    var post = observedPosts.get(entry.target);
    if (!post || entry.time < post.observedAt || !entry.target.isConnected || entry.target.closest('[data-calm-hidden]')) continue;
    if (countPost(post.id, post.affect)) changed = true;
  }
  if (changed) {
    scheduleSave();
    renderChart();
  }
// A small positive threshold also catches movement in from a zero-area edge contact.
}, { threshold: [0, 0.0000001] });

function syncViewportPosts(posts) {
  observedPosts.forEach(function(post, target) {
    if (posts.get(target)?.id !== post.id) viewportObserver.unobserve(target);
  });
  var now = performance.now();
  posts.forEach(function(post, target) {
    var previous = observedPosts.get(target);
    if (previous?.id === post.id) {
      post.observedAt = previous.observedAt;
    } else {
      post.observedAt = now;
      viewportObserver.observe(target);
    }
  });
  observedPosts = posts;
}

// Ask for fresh intersections when a counter starts or the tab becomes visible.
function refreshViewport() {
  viewportObserver.disconnect();
  viewportObserver.takeRecords();
  var now = performance.now();
  observedPosts.forEach(function(post, target) {
    post.observedAt = now;
    viewportObserver.observe(target);
  });
}

document.addEventListener('visibilitychange', function() {
  if (!document.hidden) refreshViewport();
  else if (saveTimer !== null) saveCounters();
});

function deleteCounter() {
  var counter = activeCounter();
  if (!counter || counter.slot === PRIMARY_SLOT) return;
  counters = counters.filter(function(c) { return c !== counter; });
  switchTo(counters[counters.length - 1].id);
}

// Click a counter name to rename it. Enter or clicking away saves, Escape cancels,
// an empty name keeps the old one.
function renameCounter(nameSpan) {
  var counter = activeCounter();
  if (nameSpan.hidden || !counter) return;
  var id = counter.id;
  var input = document.createElement('input');
  input.type = 'text';
  input.maxLength = 40;
  input.value = nameSpan.textContent;
  input.setAttribute('aria-label', 'Distribution name');
  var cancelled = false;
  // keep X's and Bluesky's keyboard shortcuts from reacting to typing
  ['keydown', 'keyup', 'keypress'].forEach(function(type) {
    input.addEventListener(type, function(e) {
      e.stopPropagation();
      if (type !== 'keydown') return;
      if (e.key === 'Escape') { cancelled = true; input.blur(); }
      if (e.key === 'Enter') input.blur();
    });
  });
  input.addEventListener('blur', function() {
    if (!input.isConnected) return;
    var value = input.value.trim();
    var target = counters.filter(function(c) { return c.id === id; })[0];
    if (!cancelled && value && target) {
      target.name = value;
      scheduleSave();
    }
    input.remove();
    nameSpan.hidden = false;
    renderChart();
    if (document.activeElement === document.body) nameSpan.focus();
  });
  nameSpan.hidden = true;
  nameSpan.parentNode.insertBefore(input, nameSpan);
  input.focus();
  input.select();
}
//////////////////////////////////////////////////////////////////////////////

//////////////// Function to do the task /////////////////////////////////////
function updateAffectMarker(textElement, affect) {
  if (!textElement) return;
  var marker = textElement.querySelector('.calm-post-marker');
  if (!settings.showColors || !affect) {
    marker?.remove();
    return;
  }
  var categories = CALM_CATEGORIES.filter(function(cat) { return affect[cat.key]; });
  if (!categories.length) return;
  var target = Site.markerTarget?.(textElement) || textElement;
  if (!marker) {
    marker = chartElement('span', 'calm-post-marker');
    marker.setAttribute('role', 'img');
  }
  if (marker.parentElement !== target) target.prepend(marker);
  var label = categories.map(function(cat) { return cat.label; }).join(', ');
  if (marker.getAttribute('aria-label') === label) return;
  marker.title = categories.map(function(cat) { return cat.emoji + ' ' + cat.label; }).join(' · ');
  marker.setAttribute('aria-label', label);
  marker.dataset.calmCategory = categories[0].key;
  marker.style.setProperty('--calm-category', categories[0].color);
}

function runCALM() {
  var items = document.querySelectorAll(Site.postSelector);
  var path = location.pathname + location.search + location.hash;
  if (threadPath !== path) {
    threadPath = path;
    threadParents.clear();
    hiddenThreadPosts.clear();
    conversationReplies.clear();
  }
  var thread = settings.filterHan && (Site.conversation || Site.replyTo) && calmHistoryPost(location.pathname, Site.key);
  var conversations = new Set();
  var rendered = new Map();
  var hide = new Set();
  var scored = new Map();

  for (var item of items) {
    var itemId = Site.getId(item);
    if (!itemId) continue;
    var text = Site.textElement ? Site.textElement(item) : item.querySelector(Site.textSelector);
    var itemText = Site.postText ? Site.postText(item, text) : text?.innerText;
    if (itemText && !tweetSentiment[itemId]) tweetSentiment[itemId] = getSentiment(itemText);
    var affect = tweetSentiment[itemId];
    updateAffectMarker(text, affect);
    if (affect) scored.set(Site.viewportTarget?.(item, text) || item, { id: itemId, affect: affect });
    if (!settings.filterHan) continue;

    var row = Site.postRow(item);
    var post = calmFeedPost(itemId, Site.getAuthor?.(item));
    var id = post?.id || itemId;
    var links = Site.threadLinks?.(item, text);
    var previous = rendered.get(row.previousElementSibling);
    // Retain links already observed when the site unloads a parent while scrolling.
    if (links?.above && previous?.below) threadParents.set(id, previous.id);
    var reply = Site.replyTo?.(item, thread);
    var parent = reply?.parent || (links?.above && threadParents.get(id));
    var conversation = thread && Site.conversation?.(row, item);
    if (conversation) {
      if (id === thread.id) conversations.add(conversation);
      else if (conversations.has(conversation)) conversationReplies.add(id);
    }
    var hiddenWithAnchor = conversation && id !== thread.id && conversationReplies.has(id) && hiddenThreadPosts.has(thread.id);
    var reviewing = calmIsReviewingPost(post);
    var reason = null;
    if (!reviewing) {
      if (affect?.HAN) reason = 'tone';
      else if (hiddenThreadPosts.has(parent) || hiddenThreadPosts.has(reply?.root) || hiddenWithAnchor) reason = 'reply';
      queueCalmHistory(post, reason, itemText, Boolean(affect));
    }
    if (reason) {
      hiddenThreadPosts.add(id);
      // Only collapse the outer row when it belongs to this single post.
      hide.add(row !== item && row.querySelectorAll(Site.postSelector).length === 1 ? row : item);
    } else {
      hiddenThreadPosts.delete(id);
    }
    rendered.set(row, { id: id, below: links?.below });
  }

  hiddenRows.forEach(function(row) { if (!hide.has(row)) row.removeAttribute('data-calm-hidden'); });
  hide.forEach(function(row) { if (!row.hasAttribute('data-calm-hidden')) row.setAttribute('data-calm-hidden', ''); });
  hiddenRows = hide;
  scored.forEach(function(post, target) {
    if (target.closest('[data-calm-hidden]')) scored.delete(target);
  });
  syncViewportPosts(scored);
  flushCalmHistory();
  if (items.length && !ui.box) renderChart();
  else if (ui.box && settings.showChart) placeChart();
}
//////////////////////////////////////////////////////////////////////////////

var NAV_MIN_WIDTH = 176;
var ui = { expanded: false };
var mobileLayout = matchMedia('(max-width: 600px)');
var darkPreference = matchMedia('(prefers-color-scheme: dark)');
var themeObserver = new MutationObserver(placeChart);
var columnObserver = new ResizeObserver(placeChart);
var chartObserver = new ResizeObserver(syncChartSpacer);
window.addEventListener('resize', placeChart);
mobileLayout.addEventListener('change', placeChart);
darkPreference.addEventListener('change', updateTheme);

function updateTheme() {
  if (!ui.box) return;
  var theme = darkPreference.matches ? 'dark' : 'light';
  for (var node = ui.themeSource; node; node = node.parentElement) {
    var background = getComputedStyle(node).backgroundColor.match(/[\d.]+/g);
    if (!background || background.length < 3 || (background.length === 4 && Number(background[3]) < .5)) continue;
    var brightness = .2126 * background[0] + .7152 * background[1] + .0722 * background[2];
    theme = brightness < 19 ? 'dark' : brightness < 110 ? 'dim' : 'light';
    break;
  }
  if (ui.box.dataset.theme !== theme) ui.box.dataset.theme = theme;
}

function watchLayout(column, search, themeSource) {
  if (ui.column !== column || ui.search !== search) {
    columnObserver.disconnect();
    if (column) columnObserver.observe(column);
    if (search && search !== column) columnObserver.observe(search);
  }
  if (ui.column === column && ui.search === search && ui.themeSource === themeSource) return;
  ui.column = column;
  ui.search = search;
  ui.themeSource = themeSource;
  themeObserver.disconnect();
  var targets = new Set();
  [themeSource, search, column].forEach(function(node) {
    for (; node; node = node.parentElement) targets.add(node);
  });
  targets.forEach(function(node) {
    themeObserver.observe(node, {
      attributes: true,
      attributeFilter: ['class', 'style', 'data-theme', 'data-color-mode', 'data-color-scheme']
    });
  });
}

function syncChartSpacer() {
  if (!ui.spacer.isConnected) return;
  var height = Math.ceil(ui.box.getBoundingClientRect().height);
  if (ui.spacer.style.height !== height + 'px') ui.spacer.style.height = height + 'px';
}

// Match the right-hand search as the site's layout and routes change.
function placeChart() {
  if (!ui.box || !settings.showChart) return;
  var placement = Site.chartPlacement();
  var anchor = placement?.anchor;
  var search = placement?.search;
  var column = placement?.column || anchor?.parentElement;
  var bounds = search?.getBoundingClientRect();
  var sample = document.querySelector(Site.textSelector);
  watchLayout(column, search, (sample && sample.parentElement) || column || document.body);
  var docked = !mobileLayout.matches && bounds && bounds.width >= NAV_MIN_WIDTH;
  var fixed = Boolean(docked && placement.fixed);
  ui.box.toggleAttribute('data-floating', !docked);
  ui.box.toggleAttribute('data-fixed-rail', fixed);
  if (docked) {
    if (placement.prepend) {
      if (column.firstElementChild !== ui.box) column.prepend(ui.box);
    } else if (anchor.nextElementSibling !== ui.box) {
      anchor.after(ui.box);
    }
  } else if (ui.box.parentElement !== document.body) {
    document.body.appendChild(ui.box);
  }
  if (fixed) {
    var header = placement.header;
    var background = getComputedStyle(header).backgroundColor;
    ui.box.style.setProperty('--calm-dock-left', bounds.left + 'px');
    ui.box.style.setProperty('--calm-search-bottom', Math.max(0, header.getBoundingClientRect().bottom) + 'px');
    ui.box.style.setProperty('--calm-dock-width', bounds.width + 'px');
    if (background.startsWith('rgb(')) ui.box.style.setProperty('--calm-dock-background', background);
    else ui.box.style.removeProperty('--calm-dock-background');
    if (ui.box.nextElementSibling !== ui.spacer) ui.box.after(ui.spacer);
  } else if (ui.spacer.isConnected) {
    ui.spacer.remove();
  }
  updateTheme();
  updateDisclosure();
  syncChartSpacer();
}

function updateDisclosure() {
  var floating = ui.box.hasAttribute('data-floating');
  ui.trigger.hidden = !floating;
  ui.panel.hidden = floating && !ui.expanded;
  ui.trigger.setAttribute('aria-expanded', String(!ui.panel.hidden));
}

function chartElement(tag, className, text) {
  var element = document.createElement(tag);
  if (className) element.className = className;
  if (text) element.textContent = text;
  return element;
}

function makeButton(text, title, onClick) {
  var button = chartElement('button', 'calm-button', text);
  button.type = 'button';
  button.title = title;
  button.addEventListener('click', onClick);
  return button;
}

// The controls use the same line icons in light and dark themes.
var ICON_SHAPES = {
  pause: '<path d="M4 2v8M8 2v8"/>',
  play: '<path d="m4 2 6 4-6 4z" fill="currentColor" stroke="none"/>',
  trash: '<path d="M2 3h8M4.5 3V1.5h3V3m-4.8 0 .6 7.2h5.4l.6-7.2"/>',
  chevron: '<path d="m3 5 3 3 3-3"/>'
};

function makeIcon(icon) {
  var svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 12 12');
  svg.setAttribute('width', '13');
  svg.setAttribute('height', '13');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '1.6');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('aria-hidden', 'true');
  svg.innerHTML = ICON_SHAPES[icon];
  return svg;
}

function setIcon(button, icon, name) {
  if (button.dataset.icon === icon) return;
  button.dataset.icon = icon;
  button.title = name;
  button.setAttribute('aria-label', name);
  button.replaceChildren(makeIcon(icon));
}

function ensureBox() {
  if (ui.box) return;
  ui.box = chartElement('div', 'calm-ui');
  ui.box.id = 'box_chart_id';
  ui.spacer = chartElement('div');
  ui.spacer.setAttribute('data-calm-chart-spacer', '');
  ui.spacer.setAttribute('aria-hidden', 'true');
  chartObserver.observe(ui.box);

  ui.panel = chartElement('section', 'calm-panel');
  ui.panel.id = 'calm-distribution-panel';
  ui.panel.setAttribute('aria-label', 'Post tone chart');

  ui.switcher = chartElement('div', 'calm-switcher');
  ui.select = chartElement('select');
  ui.select.title = 'Switch distribution';
  ui.select.setAttribute('aria-label', 'Switch distribution');
  ui.select.addEventListener('change', function() { switchTo(ui.select.value); });
  ui.switcher.append(makeIcon('chevron'), ui.select);

  var head = chartElement('div', 'calm-heading');
  ui.title = chartElement('h3');
  ui.title.id = 'box_chart_title';
  ui.name = makeButton('', 'Rename distribution', function() { renameCounter(ui.name); });
  ui.name.className = 'calm-name';
  ui.n = chartElement('span', 'calm-meta');
  ui.n.title = 'Counts each scored post or comment once when it enters the viewport';
  ui.title.appendChild(ui.name);
  ui.filterStatus = chartElement('span', 'calm-filter-status');
  ui.filterStatus.setAttribute('role', 'status');
  var headingActions = chartElement('div', 'calm-heading-actions');
  headingActions.append(ui.switcher, ui.filterStatus);
  head.append(ui.title, headingActions);

  var graph = chartElement('div');
  var track = chartElement('div', 'calm-track');
  track.setAttribute('aria-hidden', 'true');
  var legend = chartElement('ul', 'calm-legend');
  legend.setAttribute('aria-label', 'Post tone categories');
  var legendDetail = chartElement('p', 'calm-legend-detail');
  legendDetail.id = 'calm-legend-detail';
  legendDetail.hidden = true;
  var openCategory = null;
  ui.categories = CALM_CATEGORIES.map(function(category) {
    var segment = chartElement('span', 'calm-segment');
    segment.style.setProperty('--calm-category', category.color);
    track.appendChild(segment);
    var entry = chartElement('li');
    var label = category.label + ' (' + category.key + ')';
    var button = makeButton('', label, function() {
      if (openCategory) openCategory.setAttribute('aria-expanded', 'false');
      openCategory = openCategory === button ? null : button;
      legendDetail.hidden = !openCategory;
      if (openCategory) {
        openCategory.setAttribute('aria-expanded', 'true');
        legendDetail.textContent = label;
      }
    });
    button.className = 'calm-legend-button';
    button.setAttribute('aria-expanded', 'false');
    button.setAttribute('aria-controls', legendDetail.id);
    var emoji = chartElement('span', 'calm-legend-emoji', category.emoji);
    emoji.setAttribute('aria-hidden', 'true');
    emoji.style.setProperty('--calm-category', category.color);
    var spokenLabel = chartElement('span', 'calm-sr-only', label + ': ');
    var value = chartElement('span', 'calm-legend-value');
    button.append(emoji, spokenLabel, value);
    entry.appendChild(button);
    legend.appendChild(entry);
    return { segment: segment, value: value };
  });
  graph.append(track, legend, legendDetail);

  ui.pause = makeButton('', '', toggleRunning);
  ui.remove = makeButton('', '', deleteCounter);
  ui.pause.classList.add('calm-icon');
  ui.remove.classList.add('calm-icon');
  setIcon(ui.remove, 'trash', 'Delete this distribution');
  ui.add = makeButton('Add', 'Start a new affect distribution', addCounter);
  ui.add.classList.add('calm-add');
  var actions = chartElement('div', 'calm-actions');
  actions.append(ui.n, ui.pause, ui.remove, ui.add);
  ui.panel.append(head, graph, actions);

  ui.trigger = chartElement('button', 'calm-trigger');
  ui.trigger.type = 'button';
  ui.trigger.title = 'Post tone chart';
  ui.trigger.setAttribute('aria-label', 'Post tone chart');
  ui.trigger.setAttribute('aria-controls', ui.panel.id);
  var launchIcon = chartElement('span', 'calm-launch-icon', '😠');
  launchIcon.setAttribute('aria-hidden', 'true');
  ui.trigger.appendChild(launchIcon);
  ui.trigger.addEventListener('click', function() {
    ui.expanded = !ui.expanded;
    updateDisclosure();
  });
  ui.box.addEventListener('keydown', function(event) {
    if (event.key !== 'Escape' || !ui.expanded || ui.trigger.hidden || event.target.matches('input, select')) return;
    event.stopPropagation();
    ui.expanded = false;
    updateDisclosure();
    ui.trigger.focus();
  });
  ui.box.append(ui.trigger, ui.panel);
}

function renderChart() {
  if (!countersLoaded) return;
  if (!settings.showChart) {
    if (ui.box) ui.box.style.display = 'none';
    if (ui.spacer) ui.spacer.remove();
    return;
  }
  ensureBox();
  ui.box.style.display = '';
  placeChart();
  var filterLabel = settings.filterHan ? 'Filter on' : 'Filter off';
  if (ui.filterStatus.textContent !== filterLabel) ui.filterStatus.textContent = filterLabel;
  ui.filterStatus.toggleAttribute('data-enabled', settings.filterHan);
  var counter = activeCounter();
  var primary = counter.slot === PRIMARY_SLOT;
  ui.remove.hidden = primary;
  ui.switcher.hidden = counters.length < 2;
  ui.add.hidden = counters.length >= MAX_COUNTERS;
  ui.name.textContent = counter.name;
  ui.name.setAttribute('aria-label', 'Rename ' + counter.name);
  ui.n.textContent = counter.n.toLocaleString() + (counter.n === 1 ? ' post' : ' posts') + (counter.running ? '' : ' · Paused');
  setIcon(ui.pause, counter.running ? 'pause' : 'play', counter.running ? 'Pause counting' : 'Resume counting');

  // Keep the native dropdown open while the counts and labels change.
  var key = counters.map(function(c) { return c.id; }).join('\n');
  if (ui.select.dataset.key !== key) {
    ui.select.dataset.key = key;
    ui.select.replaceChildren();
    counters.forEach(function(c) {
      var option = chartElement('option');
      option.value = c.id;
      ui.select.appendChild(option);
    });
  }
  counters.forEach(function(c, i) {
    var label = c.name + ' (n=' + c.n + ')' + (c.running ? '' : ' · Paused');
    if (ui.select.options[i].textContent !== label) ui.select.options[i].textContent = label;
  });
  ui.select.value = counter.id;

  var total = affectTotal(counter.counts);
  CALM_CATEGORIES.forEach(function(category, i) {
    var share = total ? counter.counts[category.key] / total * 100 : 0;
    var percentage = Math.round(share) + '%';
    var entry = ui.categories[i];
    entry.segment.style.flexBasis = share + '%';
    entry.value.textContent = percentage;
  });
}

// Original paper categories on SentiStrength scores (pos 1..5, neg -1..-5).
// A post can fall in more than one (e.g. HAP and HAN).
function classifyAffect(positive, negative) {
    return {
        HAN: negative <= -3,
        LAN: negative === -2,
        HAP: positive >= 3,
        LAP: positive === 2,
        NEU: positive === 1 && negative === -1,
        positive: positive,
        negative: negative
    };
}

function getSentiment(itemText) {
    if (!itemText || itemText.length === 0) {
        return classifyAffect(1, -1);
    }
    var sentiment = SentiStrength.score(itemText);
    return classifyAffect(sentiment.positive, sentiment.negative);
}
//////////////////////////////////////////////////////////////////////////////

