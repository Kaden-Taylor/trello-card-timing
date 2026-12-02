/* global TrelloPowerUp, CardTiming, CARD_TIMING_CONFIG */
// Trello wiring for the Card Timing Power-Up. Reads each card's action history through the
// Trello REST API (read-only) and shows two badges: the day it was marked complete, and the
// total time it has spent in the In Progress list.
(function () {
  'use strict';

  var CONFIG = window.CARD_TIMING_CONFIG;
  var Promise = TrelloPowerUp.Promise;
  var TRACKED_NAMES = CONFIG.inProgressListNames.map(function (n) {
    return n.trim().toLowerCase();
  });

  var ACTION_TYPES = [
    'createCard', 'copyCard', 'emailCard', 'convertToCardFromCheckItem',
    'moveCardToBoard', 'moveCardFromBoard', 'moveInboxCardToBoard'
  ];
  var FILTER_NARROW = ACTION_TYPES.concat(['updateCard:idList', 'updateCard:dueComplete']).join(',');
  var FILTER_WIDE = ACTION_TYPES.concat(['updateCard']).join(',');

  // ---- request queue: stays well under Trello's 100 requests / 10 s per token ----
  var queue = [];
  var active = 0;
  var MAX_ACTIVE = 4;
  var SPACING_MS = 150;

  function pump() {
    if (active >= MAX_ACTIVE || !queue.length) return;
    var job = queue.shift();
    active++;
    job.run().then(job.resolve, job.reject).then(function () {
      setTimeout(function () { active--; pump(); }, SPACING_MS);
    });
    pump();
  }

  function enqueue(run) {
    return new Promise(function (resolve, reject) {
      queue.push({ run: run, resolve: resolve, reject: reject });
      pump();
    });
  }

  // ---- action history, cached per card until the card changes ----
  var cache = {}; // cardId -> { stamp, actions } or { stamp, pending }

  function fetchActions(cardId, token, filter) {
    var url = 'https://api.trello.com/1/cards/' + cardId + '/actions' +
      '?filter=' + encodeURIComponent(filter) +
      '&fields=type,date,data&memberCreator=false&member=false&limit=1000' +
      '&key=' + encodeURIComponent(CONFIG.appKey) +
      '&token=' + encodeURIComponent(token);
    return fetch(url).then(function (res) {
      if (res.status === 400 && filter === FILTER_NARROW) {
        return fetchActions(cardId, token, FILTER_WIDE);
      }
      if (!res.ok) throw new Error('Trello API ' + res.status);
      return res.json();
    });
  }

  function getActions(card, token) {
    var hit = cache[card.id];
    if (hit && hit.stamp === card.dateLastActivity) return hit.pending || Promise.resolve(hit.actions);
    var entry = { stamp: card.dateLastActivity };
    entry.pending = enqueue(function () {
      return fetchActions(card.id, token, FILTER_NARROW);
    }).then(function (actions) {
      entry.actions = actions;
      entry.pending = null;
      return actions;
    }, function (err) {
      delete cache[card.id];
      throw err;
    });
    cache[card.id] = entry;
    return entry.pending;
  }

  // ---- ids of the lists currently named "In Progress" ----
  var listCache = { at: 0, ids: [] };

  function trackedListIds(t) {
    if (Date.now() - listCache.at < 30000) return Promise.resolve(listCache.ids);
    return t.lists('id', 'name').then(function (lists) {
      listCache = {
        at: Date.now(),
        ids: lists.filter(function (l) {
          return TRACKED_NAMES.indexOf(l.name.trim().toLowerCase()) !== -1;
        }).map(function (l) { return l.id; })
      };
      return listCache.ids;
    });
  }

  function getStats(t) {
    var api = t.getRestApi();
    return api.isAuthorized().then(function (ok) {
      if (!ok) return null;
      return Promise.all([
        t.card('id', 'idList', 'dueComplete', 'dateLastActivity'),
        api.getToken(),
        trackedListIds(t)
      ]).then(function (r) {
        var card = r[0];
        return getActions(card, r[1]).then(function (actions) {
          return CardTiming.computeStats(actions, {
            trackedIds: r[2],
            trackedNames: TRACKED_NAMES,
            currentListId: card.idList,
            dueComplete: card.dueComplete,
            now: Date.now()
          });
        });
      });
    }).catch(function (err) {
      console.warn('Card Timing:', err);
      return null;
    });
  }

  function badges(t, detail) {
    return getStats(t).then(function (stats) {
      if (!stats) return [];
      var out = [];
      if (stats.completedAt !== null) {
        var done = { text: CardTiming.formatCompleted(stats.completedAt) };
        if (detail) done.title = 'Completed';
        out.push(done);
      }
      if (stats.inProgressMs > 0 || stats.runningSince !== null) {
        if (stats.runningSince !== null) {
          // Still in the list: recompute every minute so the badge keeps counting.
          var fixed = stats.inProgressMs - (Date.now() - stats.runningSince);
          out.push({
            dynamic: function () {
              var live = { text: CardTiming.formatDuration(fixed + Date.now() - stats.runningSince), color: 'blue', refresh: 60 };
              if (detail) live.title = 'In Progress';
              return live;
            }
          });
        } else {
          var spent = { text: CardTiming.formatDuration(stats.inProgressMs) };
          if (detail) spent.title = 'In Progress';
          out.push(spent);
        }
      }
      return out;
    });
  }

  TrelloPowerUp.initialize({
    'card-badges': function (t) { return badges(t, false); },
    'card-detail-badges': function (t) { return badges(t, true); },
    'authorization-status': function (t) {
      return t.getRestApi().isAuthorized().then(function (ok) { return { authorized: ok }; });
    },
    'show-authorization': function (t) {
      return t.popup({ title: 'Authorize Card Timing', url: './authorize.html', height: 150 });
    }
  }, { appKey: CONFIG.appKey, appName: CONFIG.appName });
})();
