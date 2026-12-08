// A rolling window shared by capture, storage and the dashboard.
var CALM_HISTORY_DAYS = 7;
var CALM_HISTORY_WINDOW = CALM_HISTORY_DAYS * 24 * 60 * 60 * 1000;
var CALM_HISTORY_REVIEW_HASH = '#calm-filter-review';
var CALM_HISTORY_BATCH = 200;
var CALM_HISTORY_BASES = {
  x: 'https://x.com', bluesky: 'https://bsky.app',
  reddit: 'https://www.reddit.com', threads: 'https://www.threads.com'
};

function calmHistorySite(url) {
  try {
    var host = new URL(url).hostname;
    if (host === 'x.com' || host.endsWith('.x.com') || host === 'twitter.com' || host.endsWith('.twitter.com')) return 'x';
    if (host === 'bsky.app' || host.endsWith('.bsky.app')) return 'bluesky';
    if (host === 'reddit.com' || host === 'www.reddit.com') return 'reddit';
    if (/^(?:www\.)?threads\.(?:com|net)$/.test(host)) return 'threads';
  } catch (error) {
    // An unavailable or malformed URL cannot identify a supported site.
  }
  return null;
}

function calmHistoryPost(input, site, author) {
  var base = CALM_HISTORY_BASES[site];
  if (!input || !base) return null;
  var url;
  try {
    url = new URL(input, base);
  } catch (error) {
    return null;
  }
  if (url.protocol !== 'https:' || calmHistorySite(url.href) !== site) return null;
  if (site === 'reddit') {
    var reddit = url.pathname.match(/^\/(?:r\/[\w-]+\/)?comments\/([a-z0-9]+)(?:\/[^/]+(?:\/([a-z0-9]+))?)?\/?$/i);
    if (!reddit) return null;
    var redditAuthor = typeof author === 'string' && /^[\w-]{1,32}$/.test(author) ? author : '';
    return { id: reddit[2] ? 'reddit:t1_' + reddit[2].toLowerCase() : 'reddit:t3_' + reddit[1].toLowerCase(),
      site: site, account: redditAuthor.toLowerCase(), handle: redditAuthor, url: base + url.pathname };
  }
  if (site === 'threads') {
    var threads = url.pathname.match(/^\/@([\w.]{1,30})\/post\/([\w-]{1,64})\/?$/);
    if (!threads) return null;
    return { id: site + ':' + threads[2], site: site, account: threads[1].toLowerCase(), handle: threads[1],
      url: base + '/@' + threads[1] + '/post/' + threads[2] };
  }
  if (site === 'x') {
    var match = url.pathname.match(/^\/([\w]{1,15})\/status\/(\d+)\/?$/);
    var anonymous = url.pathname.match(/^\/i\/web\/status\/(\d+)\/?$/);
    if (!match && !anonymous) return null;
    var id = match ? match[2] : anonymous[1];
    var handle = match && match[1].toLowerCase() !== 'i' ? match[1] : '';
    return { id: site + ':' + id, site: site, account: handle.toLowerCase(), handle: handle,
      url: base + (handle ? '/' + handle : '/i/web') + '/status/' + id };
  }
  var post = url.pathname.match(/^\/profile\/([\w.:-]{1,253})\/post\/([\w.~:-]{1,512})\/?$/);
  if (!post) return null;
  var account = post[1].startsWith('did:') ? post[1] : post[1].toLowerCase();
  return { id: site + ':' + account + ':' + post[2], site: site, account: account, handle: post[1],
    url: base + '/profile/' + post[1] + '/post/' + post[2] };
}

function calmHistoryProfile(site, handle) {
  if (!handle) return '';
  var prefix = { x: '/', bluesky: '/profile/', reddit: '/user/', threads: '/@' }[site];
  return prefix ? CALM_HISTORY_BASES[site] + prefix + encodeURIComponent(handle) : '';
}
