/* global importScripts */
if (typeof importScripts === 'function') importScripts('history-model.js');

var calmHistoryDB;
var nextHistoryPrune = 0;

function historyDatabase() {
  if (!calmHistoryDB) {
    calmHistoryDB = new Promise(function(resolve, reject) {
      var request = indexedDB.open('calm-filter-history', 1);
      request.onupgradeneeded = function() {
        var store = request.result.createObjectStore('posts', { keyPath: 'id' });
        store.createIndex('recent', 'recentAt');
        store.createIndex('filtered', 'filteredAt');
      };
      request.onsuccess = function() { resolve(request.result); };
      request.onerror = function() { reject(request.error); };
    }).catch(function(error) {
      calmHistoryDB = null;
      throw error;
    });
  }
  return calmHistoryDB;
}

function historyTransaction(transaction) {
  return new Promise(function(resolve, reject) {
    transaction.oncomplete = resolve;
    transaction.onabort = function() { reject(transaction.error); };
  });
}

async function pruneCalmHistory(now) {
  if (now < nextHistoryPrune) return;
  nextHistoryPrune = now + 60 * 60 * 1000;
  try {
    var db = await historyDatabase();
    var transaction = db.transaction('posts', 'readwrite');
    var store = transaction.objectStore('posts');
    var cutoff = now - CALM_HISTORY_WINDOW;
    var expired = IDBKeyRange.upperBound(cutoff, true);
    var cursor = store.index('recent').openKeyCursor(expired);
    cursor.onsuccess = function() {
      if (!cursor.result) return;
      store.delete(cursor.result.primaryKey);
      cursor.result.continue();
    };
    var expiredExcerpts = store.index('filtered').openCursor(expired);
    expiredExcerpts.onsuccess = function() {
      var item = expiredExcerpts.result;
      if (!item) return;
      if (item.value.recentAt >= cutoff) {
        item.update(Object.assign({}, item.value, { filteredAt: null, reason: null, excerpt: '' }));
      }
      item.continue();
    };
    await historyTransaction(transaction);
  } catch (error) {
    nextHistoryPrune = 0;
    throw error;
  }
}

async function recordCalmHistory(site, batch) {
  var now = Date.now();
  var cutoff = now - CALM_HISTORY_WINDOW;
  var db = await historyDatabase();
  var transaction = db.transaction('posts', 'readwrite');
  var store = transaction.objectStore('posts');
  var unique = new Map();
  var changed = false;
  batch.slice(0, CALM_HISTORY_BATCH).forEach(function(entry) {
    var post = typeof entry?.url === 'string' && calmHistoryPost(entry.url, site, entry.handle);
    if (!post) return;
    var current = unique.get(post.id);
    if (!current || (entry.filtered === true && current.entry.reason !== 'tone')) {
      unique.set(post.id, { post: post, entry: entry });
    }
  });
  unique.forEach(function(item) {
    var post = item.post;
    var entry = item.entry;
    var request = store.get(post.id);
    request.onsuccess = function() {
      var old = request.result;
      var reason = entry.filtered === true ? (entry.reason === 'reply' ? 'reply' : 'tone') : null;
      var existingFilter = old?.filteredAt >= cutoff;
      var existingScore = old?.seenAt >= cutoff && old.scored !== false;
      var scored = existingScore || entry.scored !== false;
      var changedFilter = reason && (!existingFilter || (old.reason === 'reply' && reason === 'tone'));
      if (old?.seenAt >= cutoff && !changedFilter && (!scored || existingScore) && (old.account || !post.account)) return;
      var saved = old?.account && !post.account ? old : post;
      var seenAt = existingScore ? old.seenAt : now;
      var filteredAt = changedFilter ? now : existingFilter ? old.filteredAt : null;
      var filterReason = changedFilter ? reason : existingFilter ? (old.reason || 'tone') : null;
      var excerpt = changedFilter ? String(entry.excerpt || '').slice(0, 600) : existingFilter ? old.excerpt : '';
      store.put(Object.assign({}, saved, { seenAt: seenAt, filteredAt: filteredAt,
        reason: filterReason, scored: scored, excerpt: excerpt, recentAt: Math.max(seenAt, filteredAt || 0) }));
      changed = true;
    };
  });
  await historyTransaction(transaction);
  if (changed) notifyCalmHistoryChanged();
  await pruneCalmHistory(now);
}

async function readCalmHistory() {
  var now = Date.now();
  await pruneCalmHistory(now);
  var db = await historyDatabase();
  var records = await new Promise(function(resolve, reject) {
    var store = db.transaction('posts', 'readonly').objectStore('posts');
    var request = store.index('recent').getAll(IDBKeyRange.lowerBound(now - CALM_HISTORY_WINDOW));
    request.onsuccess = function() { resolve(request.result); };
    request.onerror = function() { reject(request.error); };
  });
  return { cutoff: now - CALM_HISTORY_WINDOW, records: records };
}

async function clearCalmHistory() {
  var db = await historyDatabase();
  var transaction = db.transaction('posts', 'readwrite');
  transaction.objectStore('posts').clear();
  await historyTransaction(transaction);
  notifyCalmHistoryChanged();
}

function notifyCalmHistoryChanged() {
  chrome.runtime.sendMessage({ type: 'calm-history-changed' }, function() { void chrome.runtime.lastError; });
}

function openCalmHistoryTab() {
  return new Promise(function(resolve, reject) {
    chrome.tabs.create({ url: chrome.runtime.getURL('history.html') }, function() {
      if (chrome.runtime.lastError) reject(new Error(chrome.runtime.lastError.message));
      else resolve();
    });
  });
}

chrome.runtime.onStartup.addListener(function() { pruneCalmHistory(Date.now()).catch(console.error); });
chrome.runtime.onMessage.addListener(function(message, sender, respond) {
  var site = calmHistorySite(sender.url);
  var dashboard = sender.url === chrome.runtime.getURL('history.html');
  var operation;
  if (message?.type === 'calm-history-record' && site && Array.isArray(message.posts)) {
    operation = recordCalmHistory(site, message.posts);
  } else if (message?.type === 'calm-history-open' && site) {
    operation = openCalmHistoryTab();
  } else if (message?.type === 'calm-history-read' && dashboard) {
    operation = readCalmHistory();
  } else if (message?.type === 'calm-history-clear' && dashboard) {
    operation = clearCalmHistory();
  } else {
    return false;
  }
  operation.then(function(data) {
    respond({ ok: true, data: data });
  }, function(error) {
    console.error('Could not update Calm Filter history', error);
    respond({ ok: false });
  });
  return true;
});
