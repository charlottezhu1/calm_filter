// Reddit's feed cards and comments expose canonical permalinks in the light DOM.
var CalmFilterSite = {
  key: 'reddit',
  postSelector: 'shreddit-post[permalink], shreddit-comment[permalink]',
  textSelector: 'shreddit-post > [slot="title"], shreddit-comment [slot="comment"]',

  getId: function (item) {
    return item.getAttribute('permalink');
  },

  getAuthor: function (item) {
    return item.getAttribute('author');
  },

  textElement: function (item) {
    if (item.matches('shreddit-post')) {
      return item.querySelector(':scope > [slot="title"], :scope > [slot="text-body"]');
    }
    var text = item.querySelector('[slot="comment"]');
    return text?.closest('shreddit-comment') === item ? text : null;
  },

  postText: function (item, element) {
    if (item.matches('shreddit-comment')) return element?.innerText;
    var title = item.querySelector(':scope > [slot="title"]')?.innerText || item.getAttribute('post-title');
    var body = item.querySelector(':scope > [slot="text-body"]')?.innerText;
    return [title, body].filter(Boolean).join('\n');
  },

  markerTarget: function (element) {
    // In Reddit's Markdown wrapper, an inline node before a block gets its own line.
    return element.querySelector('p, h1, h2, h3, h4, h5, h6, pre, li:not(:has(p, ul, ol)), td:not(:has(p))') || element;
  },

  postRow: function (item) { return item; },

  viewportTarget: function (item, text) {
    // A comment's outer element can include a whole tree of replies.
    return item.matches('shreddit-comment') ? text : item;
  },

  replyTo: function (item, thread) {
    if (!item.matches('shreddit-comment')) return null;
    // Reply slots belong to their parent's thing ID even when Reddit renders them in a separate row.
    var slot = item.getAttribute('slot')?.match(/^children-(t1_[a-z0-9]+)(?:-|$)/i);
    var parent = slot?.[1] || item.parentElement?.closest('shreddit-comment')?.getAttribute('thingid');
    var root = item.closest('shreddit-comment-tree')?.getAttribute('post-id');
    return { parent: parent ? 'reddit:' + parent.toLowerCase() : null,
      root: root && /^t3_[a-z0-9]+$/i.test(root) ? 'reddit:' + root.toLowerCase() : thread?.id };
  },

  chartPlacement: function () {
    var rail = document.querySelector('#right-sidebar-contents');
    return rail ? { column: rail, search: rail, prepend: true } : null;
  }
};
