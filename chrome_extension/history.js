const ARCHIVE_PAGE_SIZE = 25;
const ACCOUNT_PAGE_SIZE = 10;
const MIN_SAMPLE = 5;
const MIN_FILTERED = 3;
const MIN_RATE = .4;
const SITE_LABELS = Object.fromEntries(CALM_SITES.map(site => [site.key, site.label]));
const historyPage = {
  records: [], cutoff: 0, account: null,
  archiveLimit: ARCHIVE_PAGE_SIZE, accountLimit: ACCOUNT_PAGE_SIZE, request: 0
};
let historyRefreshTimer;
const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });
const systemTheme = matchMedia('(prefers-color-scheme: dark)');

function element(id) { return document.getElementById(id); }

function makeHistoryElement(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  return node;
}

function historyLink(label, url, className) {
  const link = makeHistoryElement('a', className, label);
  link.href = url;
  link.target = '_blank';
  link.rel = 'noopener noreferrer';
  return link;
}

function updateHistoryTheme() {
  document.body.dataset.theme = systemTheme.matches ? 'dark' : 'light';
}

function historyData(type) {
  return new Promise(function(resolve) {
    try {
      chrome.runtime.sendMessage({ type: type }, function(response) {
        if (chrome.runtime.lastError || !response?.ok) resolve(null);
        else resolve(response);
      });
    } catch (error) {
      resolve(null);
    }
  });
}

async function loadHistory() {
  const request = ++historyPage.request;
  const response = await historyData('calm-history-read');
  if (request !== historyPage.request) return;
  if (!response) {
    element('historyStatus').textContent = 'History could not be loaded. Try refreshing.';
    return;
  }
  historyPage.records = response.data.records;
  historyPage.cutoff = response.data.cutoff;
  element('historyStatus').textContent = '';
  element('historyDashboard').hidden = false;
  renderHistory();
}

function accountKey(post) { return post.site + ':' + post.account; }

function accountLabel(post) {
  if (!post.handle) return 'Unknown account';
  if (post.site === 'reddit') return 'u/' + post.handle;
  return post.handle.startsWith('did:') ? post.handle : '@' + post.handle;
}

function historySummary() {
  const platform = element('historyPlatform').value;
  const accounts = new Map();
  const archive = [];
  let scored = 0;
  historyPage.records.forEach(function(post) {
    if (platform !== 'all' && post.site !== platform) return;
    const filtered = post.filteredAt >= historyPage.cutoff && post.filteredAt !== null;
    if (filtered) archive.push(post);
    const toneFiltered = filtered && post.reason !== 'reply';
    if (!toneFiltered && (post.scored === false || post.seenAt < historyPage.cutoff)) return;
    scored++;
    if (!post.account) return;
    const key = accountKey(post);
    if (!accounts.has(key)) accounts.set(key, { key: key, site: post.site, handle: post.handle, scored: 0, filtered: 0 });
    const account = accounts.get(key);
    account.scored++;
    if (toneFiltered) account.filtered++;
  });
  const ranked = Array.from(accounts.values()).filter(function(account) { return account.filtered > 0; });
  ranked.forEach(function(account) { account.rate = account.filtered / account.scored; });
  const rankByRate = element('accountOrder').value === 'rate';
  ranked.sort(function(a, b) {
    if (rankByRate) {
      const sample = Number(b.scored >= MIN_SAMPLE) - Number(a.scored >= MIN_SAMPLE);
      return sample || b.rate - a.rate || b.filtered - a.filtered || a.key.localeCompare(b.key);
    }
    return b.filtered - a.filtered || b.rate - a.rate || a.key.localeCompare(b.key);
  });
  archive.sort(function(a, b) { return b.filteredAt - a.filteredAt; });
  return { scored: scored, accounts: ranked, archive: archive };
}

function renderAccounts(accounts) {
  const rows = accounts.slice(0, historyPage.accountLimit).map(function(account) {
    const row = makeHistoryElement('tr');
    const name = makeHistoryElement('td', 'history-account');
    name.append(historyLink(accountLabel(account), calmHistoryProfile(account.site, account.handle)));
    const suggested = account.scored >= MIN_SAMPLE && account.filtered >= MIN_FILTERED && account.rate >= MIN_RATE;
    const qualifier = suggested ? ' · Review suggested' : account.scored < MIN_SAMPLE ? ' · Small sample' : '';
    name.append(makeHistoryElement('div', 'history-account-meta', SITE_LABELS[account.site] + qualifier));
    const volume = makeHistoryElement('td', 'history-volume');
    volume.textContent = account.filtered.toLocaleString() + ' / ' + account.scored.toLocaleString();
    const rate = Math.round(account.rate * 100);
    volume.append(makeHistoryElement('div', 'history-rate', rate + '% filtered'));
    const bar = makeHistoryElement('div', 'history-rate-bar');
    bar.setAttribute('aria-hidden', 'true');
    const fill = makeHistoryElement('span');
    fill.style.width = rate + '%';
    bar.append(fill);
    volume.append(bar);
    const action = makeHistoryElement('td', 'history-account-action');
    const review = makeHistoryElement('button', 'calm-button', 'Review');
    review.type = 'button';
    review.setAttribute('aria-label', 'Review filtered posts by ' + accountLabel(account));
    review.addEventListener('click', function() {
      historyPage.account = account.key;
      historyPage.archiveLimit = ARCHIVE_PAGE_SIZE;
      renderArchive(historySummary().archive);
      element('archiveHeading').focus();
    });
    action.append(review);
    row.append(name, volume, action);
    return row;
  });
  element('accountRows').replaceChildren(...rows);
  element('accountsTable').hidden = !accounts.length;
  element('accountsEmpty').hidden = accounts.length > 0;
  element('moreAccounts').hidden = accounts.length <= historyPage.accountLimit;
}

function renderArchive(archive) {
  const visible = historyPage.account ? archive.filter(function(post) { return accountKey(post) === historyPage.account; }) : archive;
  const account = element('archiveAccount');
  account.hidden = !historyPage.account;
  account.textContent = historyPage.account && visible.length ? accountLabel(visible[0]) + ' · ' + SITE_LABELS[visible[0].site] : '';
  element('allAccounts').hidden = !historyPage.account;
  element('archivePosts').replaceChildren(...visible.slice(0, historyPage.archiveLimit).map(function(post) {
    const entry = makeHistoryElement('li');
    const meta = makeHistoryElement('div', 'history-post-meta');
    const reason = post.reason === 'reply' ? ' · Hidden with parent' : '';
    const title = makeHistoryElement('strong', '', accountLabel(post) + ' · ' + SITE_LABELS[post.site] + reason);
    const time = makeHistoryElement('time', '', dateFormat.format(post.filteredAt));
    time.dateTime = new Date(post.filteredAt).toISOString();
    meta.append(title, time);
    entry.append(meta);
    if (post.excerpt) entry.append(makeHistoryElement('p', '', post.excerpt));
    entry.append(historyLink('Open original post', post.url + CALM_HISTORY_REVIEW_HASH, 'history-open'));
    return entry;
  }));
  element('archiveEmpty').hidden = visible.length > 0;
  element('morePosts').hidden = visible.length <= historyPage.archiveLimit;
}

function renderHistory() {
  const summary = historySummary();
  if (historyPage.account && !summary.accounts.some(function(account) { return account.key === historyPage.account; })) {
    historyPage.account = null;
  }
  element('historyFiltered').textContent = summary.archive.length.toLocaleString();
  element('historyScored').textContent = summary.scored.toLocaleString();
  element('historyAccountCount').textContent = summary.accounts.length.toLocaleString();
  element('clearHistory').disabled = !historyPage.records.length;
  renderAccounts(summary.accounts);
  renderArchive(summary.archive);
}

systemTheme.addEventListener('change', updateHistoryTheme);
updateHistoryTheme();
CALM_SITES.forEach(function(site) {
  element('historyPlatform').add(new Option(site.label, site.key));
});
element('historyWindow').textContent = 'Last ' + CALM_HISTORY_DAYS + ' days';
element('refreshHistory').addEventListener('click', loadHistory);
element('historyPlatform').addEventListener('change', function() {
  historyPage.account = null;
  historyPage.archiveLimit = ARCHIVE_PAGE_SIZE;
  historyPage.accountLimit = ACCOUNT_PAGE_SIZE;
  renderHistory();
});
element('accountOrder').addEventListener('change', function() {
  historyPage.accountLimit = ACCOUNT_PAGE_SIZE;
  renderAccounts(historySummary().accounts);
});
element('allAccounts').addEventListener('click', function() {
  historyPage.account = null;
  historyPage.archiveLimit = ARCHIVE_PAGE_SIZE;
  renderArchive(historySummary().archive);
  element('archiveHeading').focus();
});
element('moreAccounts').addEventListener('click', function() {
  historyPage.accountLimit += ACCOUNT_PAGE_SIZE;
  renderAccounts(historySummary().accounts);
});
element('morePosts').addEventListener('click', function() {
  historyPage.archiveLimit += ARCHIVE_PAGE_SIZE;
  renderArchive(historySummary().archive);
});
element('clearHistory').addEventListener('click', async function() {
  if (!confirm('Clear the saved filtered posts and account statistics on this browser?')) return;
  const response = await historyData('calm-history-clear');
  if (response) {
    historyPage.account = null;
    await loadHistory();
  } else {
    element('historyStatus').textContent = 'History could not be cleared. Try again.';
  }
});
document.addEventListener('visibilitychange', function() { if (!document.hidden) loadHistory(); });
chrome.runtime.onMessage.addListener(function(message) {
  if (message?.type !== 'calm-history-changed' || document.hidden) return;
  clearTimeout(historyRefreshTimer);
  historyRefreshTimer = setTimeout(loadHistory, 200);
});
loadHistory();
