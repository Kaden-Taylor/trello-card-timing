// Pure timing logic for the Card Timing Power-Up. No Trello or browser calls here, so it
// runs unchanged in the browser (as window.CardTiming) and in Node (for test.js).
(function (root) {
  'use strict';

  var DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

  // Action types that place a card in a list without an idList change.
  var PLACED = {
    createCard: true,
    copyCard: true,
    emailCard: true,
    convertToCardFromCheckItem: true,
    moveCardToBoard: true,
    moveInboxCardToBoard: true
  };

  function isTracked(list, trackedIds, trackedNames) {
    if (!list) return false;
    if (list.id && trackedIds.indexOf(list.id) !== -1) return true;
    return !!list.name && trackedNames.indexOf(String(list.name).trim().toLowerCase()) !== -1;
  }

  // actions: Trello card actions (any order), each with type, date and data.
  // opts.trackedIds: ids of the lists that count as "In Progress" right now.
  // opts.trackedNames: lower-case list names that count, for lists since renamed or archived.
  // opts.currentListId: the list the card is in now.
  // opts.dueComplete: whether the card is marked complete now.
  // opts.now: current time in ms.
  // Returns { completedAt: ms|null, inProgressMs: number, runningSince: ms|null }.
  function computeStats(actions, opts) {
    var trackedIds = opts.trackedIds || [];
    var trackedNames = opts.trackedNames || [];
    var sorted = actions.slice().sort(function (a, b) {
      return new Date(a.date) - new Date(b.date);
    });

    var total = 0;
    var openSince = null;
    var completedAt = null;

    sorted.forEach(function (a) {
      var when = new Date(a.date).getTime();
      var d = a.data || {};

      if (PLACED[a.type]) {
        if (openSince === null && isTracked(d.list, trackedIds, trackedNames)) openSince = when;
      } else if (a.type === 'moveCardFromBoard') {
        if (openSince !== null) { total += when - openSince; openSince = null; }
      } else if (a.type === 'updateCard') {
        if (d.listAfter) {
          var into = isTracked(d.listAfter, trackedIds, trackedNames);
          if (openSince !== null && !into) { total += when - openSince; openSince = null; }
          else if (openSince === null && into) openSince = when;
        }
        if (d.old && Object.prototype.hasOwnProperty.call(d.old, 'dueComplete')) {
          completedAt = d.card && d.card.dueComplete ? when : null;
        }
      }
    });

    var runningSince = null;
    if (openSince !== null) {
      // Count an open stay up to now only if the card really is still in a tracked list.
      if (trackedIds.indexOf(opts.currentListId) !== -1) {
        total += opts.now - openSince;
        runningSince = openSince;
      }
    }

    return {
      completedAt: opts.dueComplete ? completedAt : null,
      inProgressMs: Math.max(0, total),
      runningSince: runningSince
    };
  }

  // "Wed 12/2" in the viewer's local time zone.
  function formatCompleted(ms) {
    var d = new Date(ms);
    return DAYS[d.getDay()] + ' ' + (d.getMonth() + 1) + '/' + d.getDate();
  }

  // "45m", "3h 20m", "2d 4h".
  function formatDuration(ms) {
    var mins = Math.floor(ms / 60000);
    if (mins < 1) return '<1m';
    if (mins < 60) return mins + 'm';
    var hours = Math.floor(mins / 60);
    if (hours < 24) return hours + 'h ' + (mins % 60) + 'm';
    return Math.floor(hours / 24) + 'd ' + (hours % 24) + 'h';
  }

  var api = {
    computeStats: computeStats,
    formatCompleted: formatCompleted,
    formatDuration: formatDuration
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.CardTiming = api;
})(typeof window !== 'undefined' ? window : this);
