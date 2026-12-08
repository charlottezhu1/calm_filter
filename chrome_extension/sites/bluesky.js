// Bluesky's desktop search and its neighboring cards already share a fixed right rail.
var CalmFilterSite = {
  key: 'bluesky',
  postSelector: '[data-testid^="feedItem-by-"]',
  textSelector: '[data-testid="postText"]',

  getId: function (item) {
    return item.getAttribute('href') || item.querySelector('a[href*="/post/"]')?.getAttribute('href');
  },

  postRow: function (item) {
    return item.closest('[data-list-row]') || item;
  },

  threadLinks: function (item, text) {
    // PostFeedItem draws a 2px connector above the avatar for children and below it for parents.
    var body = text;
    while (body && body.parentElement !== item) body = body.parentElement;
    var header = body?.previousElementSibling;
    var avatarColumn = body?.firstElementChild;
    function isConnector(line) {
      if (!line?.matches('div:empty')) return false;
      var style = getComputedStyle(line);
      return style.width === '2px' && style.flexGrow === '1';
    }
    return {
      above: isConnector(header?.firstElementChild?.firstElementChild),
      below: avatarColumn?.children.length > 1 && isConnector(avatarColumn.lastElementChild)
    };
  },

  chartPlacement: function () {
    var fields = document.querySelectorAll('input[role="search"], input[type="search"], input[placeholder="Search"]');
    for (var search of fields) {
      var anchor = search;
      for (var column = search.parentElement; column; column = column.parentElement) {
        if (getComputedStyle(column).position === 'fixed') {
          if (column.getBoundingClientRect().left >= window.innerWidth / 2) {
            return { anchor: anchor, search: anchor, fixed: false };
          }
          break;
        }
        anchor = column;
      }
    }
    return null;
  }
};
