const DEFAULT_SWITCHES = { filterHan: true, showColors: false, showChart: true };
const SWITCHES = Object.keys(DEFAULT_SWITCHES);
const COUNTER_PREFIXES = [CALM_VIEWPORT_COUNTERS_PREFIX, CALM_LEGACY_COUNTERS_PREFIX];
const COUNTER_KEYS = COUNTER_PREFIXES.flatMap(function(prefix) {
  return CALM_SITES.map(function(site) { return prefix + site.key; });
});

const popupTheme = matchMedia('(prefers-color-scheme: dark)');
function setPopupTheme() {
  document.body.dataset.theme = popupTheme.matches ? 'dark' : 'light';
}
popupTheme.addEventListener('change', setPopupTheme);
setPopupTheme();

chrome.storage.local.get(DEFAULT_SWITCHES, function(saved) {
  SWITCHES.forEach(function(id) {
    document.getElementById(id).checked = saved[id];
  });
});

SWITCHES.forEach(function(id) {
  document.getElementById(id).addEventListener('change', function(e) {
    chrome.storage.local.set({ [id]: e.target.checked });
  });
});

// ---- Export: reads the counters the page saved, so it works from any tab ----
var exportable = [];   // distributions as {id, site, name, startedOn, n, counts}
var counterRows = new Map();

function fileSafe(name) {
  return name.replace(/[\\/:*?"<>|]/g, '_').replace(/^\.+/, '').trim().slice(0, 100) || 'affect distribution';
}

function setStatus(text) {
  document.getElementById('status').textContent = text;
}

function selectedCounters() {
  var boxes = document.querySelectorAll('#counterList input:checked');
  return Array.prototype.map.call(boxes, function(box) { return exportable[box.value]; });
}

function updateButtons() {
  var none = selectedCounters().length === 0;
  ['downloadPng', 'downloadJson', 'copyJson'].forEach(function(id) {
    document.getElementById(id).disabled = none;
  });
}

function summary(c) {
  var out = { site: c.site, name: c.name, started_on: c.startedOn, n: c.n };
  out.count_scope = c.legacy ? 'rendered' : 'viewport';
  CALM_CATEGORIES.forEach(function(cat) {
    out[cat.key] = { count: c.counts[cat.key], pct: affectPercent(c.counts, cat.key) };
  });
  return out;
}

function save(blob, filename) {
  var url = URL.createObjectURL(blob);
  var link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  setTimeout(function() { URL.revokeObjectURL(url); }, 1000);
}

function pngFor(c, done) {
  // 2x for sharpness, always white with dark text so it reads the same in any theme
  var canvas = document.createElement('canvas');
  canvas.width = 600;
  canvas.height = 220;
  var ctx = canvas.getContext('2d');
  ctx.scale(2, 2);
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, 300, 110);
  ctx.fillStyle = '#242a35';
  ctx.font = '650 14px system-ui, sans-serif';
  ctx.fillText(c.name, 14, 19, 272);
  ctx.fillStyle = '#566071';
  ctx.font = '10px system-ui, sans-serif';
  ctx.fillText(c.siteLabel + ' · ' + c.n.toLocaleString() + (c.n === 1 ? ' post' : ' posts') +
    (c.legacy ? ' · Earlier count' : ''), 14, 34);
  drawAffectBars(ctx, 14, 44, 272, c.counts, '#242a35');
  canvas.toBlob(done, 'image/png');
}

document.getElementById('downloadPng').addEventListener('click', function() {
  var used = {};
  selectedCounters().forEach(function(c) {
    var base = fileSafe(c.name);
    var file = base;
    for (var k = 2; used[file]; k++) file = base + ' (' + k + ')';   // two counters with one name
    used[file] = true;
    pngFor(c, function(blob) { save(blob, file + '.png'); });
  });
  setStatus('Saved ' + Object.keys(used).length + ' PNG(s)');
});

document.getElementById('downloadJson').addEventListener('click', function() {
  var json = JSON.stringify(selectedCounters().map(summary), null, 2);
  save(new Blob([json], { type: 'application/json' }), 'affect-distribution.json');
  setStatus('Saved JSON');
});

document.getElementById('copyJson').addEventListener('click', function() {
  var json = JSON.stringify(selectedCounters().map(summary), null, 2);
  navigator.clipboard.writeText(json).then(
    function() { setStatus('Copied'); },
    function() { setStatus('Copy failed'); });
});

function readCounters() {
  chrome.storage.local.get(COUNTER_KEYS, function(saved) {
    exportable = COUNTER_PREFIXES.flatMap(function(prefix) {
      var legacy = prefix === CALM_LEGACY_COUNTERS_PREFIX;
      return CALM_SITES.flatMap(function(site) {
        var key = prefix + site.key;
        var list = saved[key];
        return (Array.isArray(list) ? list : []).filter(function(c) {
          return c && typeof c.name === 'string' && c.counts && (!legacy || Number(c.n) > 0);
        }).map(function(c, index) {
          var counts = {};
          CALM_CATEGORIES.forEach(function(cat) { counts[cat.key] = Number(c.counts[cat.key]) || 0; });
          var legacyPrimary = (c.slot === 1 || !c.slot) && CALM_LEGACY_DISTRIBUTION_NAMES.includes(c.name);
          return { id: key + ':' + (c.id || index), site: site.key, siteLabel: site.label, legacy: legacy,
            name: legacyPrimary ? CALM_DEFAULT_DISTRIBUTION_NAME : c.name,
            startedOn: typeof c.startedOn === 'string' ? c.startedOn : '', n: Number(c.n) || 0, counts: counts };
        });
      });
    });
    renderCounterList();
  });
}

function makeCounterRow(checked) {
  var label = document.createElement('label');
  var box = document.createElement('input');
  box.type = 'checkbox';
  box.checked = checked;
  box.addEventListener('change', updateButtons);
  var name = document.createElement('span');
  var n = document.createElement('span');
  n.className = 'n';
  label.append(box, name, n);
  return { label: label, box: box, name: name, n: n };
}

function renderCounterList() {
  var list = document.getElementById('counterList');
  var ids = new Set(exportable.map(function(c) { return c.id; }));
  counterRows.forEach(function(row, id) {
    if (ids.has(id)) return;
    row.label.remove();
    counterRows.delete(id);
  });
  exportable.forEach(function(c, i) {
    var row = counterRows.get(c.id);
    if (!row) {
      row = makeCounterRow(!c.legacy);
      counterRows.set(c.id, row);
    }
    row.box.value = i;
    row.name.textContent = c.name;
    row.n.textContent = c.siteLabel + ' · n=' + c.n.toLocaleString() + (c.legacy ? ' · Earlier count' : '');
    if (list.children[i] !== row.label) list.insertBefore(row.label, list.children[i] || null);
  });
  document.getElementById('emptyCounters').hidden = exportable.length > 0;
  updateButtons();
}

chrome.storage.onChanged.addListener(function(changes, area) {
  if (area !== 'local') return;
  SWITCHES.forEach(function(id) {
    if (changes[id]) document.getElementById(id).checked = changes[id].newValue ?? DEFAULT_SWITCHES[id];
  });
  if (COUNTER_KEYS.some(function(key) { return changes[key]; })) readCounters();
});
readCounters();
