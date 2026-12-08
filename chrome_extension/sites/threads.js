var threadsCard = '[data-pressable-container="true"]';

var CalmFilterSite = {
  key: 'threads',
  postSelector: threadsCard + ':has(a[href*="/post/"] time)',
  textSelector: threadsCard + ' span[dir="auto"]',

  getId: function (item) {
    if (item.parentElement?.closest(threadsCard)) return null;
    var time = Array.from(item.querySelectorAll('a[href*="/post/"] time')).find(function(node) {
      return node.closest(threadsCard) === item;
    });
    return time?.closest('a')?.getAttribute('href');
  },

  textElement: function (item) {
    // The post's copy is one or more preformatted text blocks. The header, time and metrics use separate blocks.
    for (var span of item.querySelectorAll('span[dir="auto"]')) {
      if (span.closest(threadsCard) !== item || span.closest('a, button, [role="button"]')) continue;
      var paragraph = span.parentElement;
      var body = paragraph?.parentElement;
      if (body && body !== item && getComputedStyle(paragraph).whiteSpace === 'pre-wrap' &&
          getComputedStyle(body).whiteSpace === 'pre-wrap') return body;
    }
    return null;
  },

  postRow: function (item) { return item; },

  replyTo: function (item, thread) {
    if (!thread) return null;
    var page = item.closest('[data-pagelet^="threads_post_page_"]')?.getAttribute('data-pagelet');
    // The focused post is in page 1 and its ancestors in page 0. Later pages contain replies.
    return /^threads_post_page_(?:\{n\}|[2-9]|[1-9]\d+)$/.test(page || '') ? { root: thread.id } : null;
  },

  // Threads can show multiple independent columns. Keep one launcher outside their scroll areas.
  chartPlacement: function () { return null; }
};
