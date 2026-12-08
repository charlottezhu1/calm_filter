// Shared by the page (content.js) and the export popup (settings.js).
// Order is the display order, negative on the left.
var CALM_CATEGORIES = [
  { key: 'HAN', label: 'Intense negative', emoji: '😠', color: '#bf556a' },
  { key: 'LAN', label: 'Mild negative', emoji: '🙁', color: '#bd8241' },
  { key: 'NEU', label: 'Neutral', emoji: '😐', color: '#8c9aae' },
  { key: 'LAP', label: 'Mild positive', emoji: '🙂', color: '#537fba' },
  { key: 'HAP', label: 'Intense positive', emoji: '😄', color: '#7668c9' }
];

// Each site keeps its own distributions. The same keys are used by the site adapters.
var CALM_SITES = [
  { key: 'x', label: 'X' },
  { key: 'bluesky', label: 'Bluesky' },
  { key: 'reddit', label: 'Reddit' },
  { key: 'threads', label: 'Threads' }
];

var CALM_DEFAULT_DISTRIBUTION_NAME = 'Affect distribution';
var CALM_LEGACY_DISTRIBUTION_NAMES = ['Affect Distribution 1', 'My Browsing Affect Distribution'];
var CALM_VIEWPORT_COUNTERS_PREFIX = 'viewportCounters:';
var CALM_LEGACY_COUNTERS_PREFIX = 'counters:';

// Percentages are of the category counts, which can add up to more than the number
// of posts because one post can be in two categories (e.g. HAP and HAN).
function affectTotal(counts) {
  return CALM_CATEGORIES.reduce(function(total, cat) { return total + counts[cat.key]; }, 0);
}

function affectPercent(counts, key) {
  var total = affectTotal(counts);
  return total ? Math.round(counts[key] / total * 100) : 0;
}

// Exported bar with a fixed-width legend, including categories with no posts.
function drawAffectBars(ctx, x, y, width, counts, textColor) {
  var total = affectTotal(counts);
  if (!total) {
    ctx.fillStyle = '#eef0f4';
    ctx.fillRect(x, y, width, 10);
  }

  var start = x;
  CALM_CATEGORIES.forEach(function(cat) {
    var barWidth = total ? width * counts[cat.key] / total : 0;
    ctx.fillStyle = cat.color;
    ctx.fillRect(start, y, barWidth, 10);
    start += barWidth;
  });
  ctx.textAlign = 'center';
  CALM_CATEGORIES.forEach(function(cat, i) {
    var labelX = x + (i + .5) * width / CALM_CATEGORIES.length;
    ctx.fillStyle = cat.color;
    ctx.fillRect(labelX - 12, y + 18, 9, 6);
    ctx.fillStyle = textColor;
    ctx.font = '13px system-ui, "Apple Color Emoji", "Segoe UI Emoji", sans-serif';
    ctx.fillText(cat.emoji, labelX + 6, y + 26);
    ctx.font = '600 11px system-ui, sans-serif';
    ctx.fillText(affectPercent(counts, cat.key) + '%', labelX, y + 42);
    ctx.font = '8px system-ui, sans-serif';
    ctx.fillText(cat.label, labelX, y + 55, width / CALM_CATEGORIES.length - 2);
  });
  ctx.textAlign = 'start';
}
