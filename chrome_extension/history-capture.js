var historyTracked = new Map();
var historyPending = new Map();
var historyPostURLs = new Map();

function calmFeedPost(url, author) {
  if (!historyPostURLs.has(url) || (author && !historyPostURLs.get(url)?.account)) {
    historyPostURLs.set(url, calmHistoryPost(url, Site.key, author));
  }
  return historyPostURLs.get(url);
}

function calmIsReviewingPost(post) {
  if (!post || location.hash !== CALM_HISTORY_REVIEW_HASH) return false;
  return calmHistoryPost(location.href, Site.key)?.id === post.id;
}

function queueCalmHistory(post, reason, text, scored) {
  if (!post || (!reason && !scored)) return;
  var now = Date.now();
  var previous = historyTracked.get(post.id);
  var recent = previous && now - previous.seenAt < CALM_HISTORY_WINDOW;
  var alreadyFiltered = recent && now - previous.filteredAt < CALM_HISTORY_WINDOW &&
    (reason !== 'tone' || previous.reason === 'tone');
  if (recent && (!post.account || post.account === previous.account) &&
      (!scored || previous.scored) && (!reason || alreadyFiltered)) return;

  var pending = historyPending.get(post.id)?.post;
  var batchReason = reason || pending?.reason || null;
  var tracking = { seenAt: now, filteredAt: reason ? now : previous?.filteredAt || 0,
    reason: reason || previous?.reason, scored: scored || (recent && previous.scored), account: post.account };
  historyTracked.set(post.id, tracking);
  historyPending.set(post.id, { tracking: tracking, post: {
    url: post.url,
    handle: post.handle,
    filtered: Boolean(batchReason),
    reason: batchReason,
    scored: Boolean(tracking.scored),
    excerpt: batchReason && text ? text.trim().replace(/\s+/g, ' ').slice(0, 600) : pending?.excerpt || ''
  } });
}

// Feed scans batch observations. A failed write can be retried on the next scan.
function flushCalmHistory() {
  if (!historyPending.size || !chrome.runtime.id) return;
  var pending = Array.from(historyPending.entries());
  historyPending.clear();
  for (var offset = 0; offset < pending.length; offset += CALM_HISTORY_BATCH) {
    sendCalmHistoryBatch(pending.slice(offset, offset + CALM_HISTORY_BATCH));
  }
}

function sendCalmHistoryBatch(batch) {
  function release() {
    batch.forEach(function(entry) {
      if (historyTracked.get(entry[0]) === entry[1].tracking) historyTracked.delete(entry[0]);
    });
  }
  try {
    chrome.runtime.sendMessage({ type: 'calm-history-record', posts: batch.map(function(entry) { return entry[1].post; }) },
      function(result) { if (chrome.runtime.lastError || !result?.ok) release(); });
  } catch (error) {
    release();
  }
}

function openCalmHistory() {
  try {
    chrome.runtime.sendMessage({ type: 'calm-history-open' }, function() { void chrome.runtime.lastError; });
  } catch (error) {
    // An old content script can outlive an extension reload.
  }
}
