// lib/view/constituent-intent.js -- the backend of the intent constituent.look (command/intents/browser.json;
// D-constituent): one cell of the settings files' table, asked of the relay. It answers
// {id, column, value} (browser.answers: the input panel sends it back in intent.ran).
// Run in the input panel (it runs the intents).
(function (root) {
  'use strict';
  const T = (root.Tezcatl = root.Tezcatl || {});

  function relayBase() {
    return T.config.load().then(function (cfg) {
      const u = cfg && cfg.connections && cfg.connections[0] && cfg.connections[0].url;
      if (!u) throw new Error('config.json has no relay URL');
      const x = new URL(u);
      return (x.protocol === 'wss:' ? 'https:' : 'http:') + '//' + x.host;
    });
  }

  // args {id, column} -> Promise<{id, column, value}>
  function look(args, base) {
    const C = T.constituent;
    const col = C.column(args && args.column);
    if (!args || !args.id) return Promise.reject(new Error('constituent.look needs id='));
    if (!col) return Promise.reject(new Error('no column "' + (args.column || '') + '" (' + C.COLUMNS.join(' ') + ', or 1..9)'));
    return (base ? Promise.resolve(base) : relayBase()).then(function (b) { return C.row(b, args.id); }).then(function (row) {
      return { id: row.id, column: col, value: row[col] == null ? '' : row[col] };
    });
  }

  if (T.resolver && typeof T.resolver.registerLocal === 'function') {
    T.resolver.registerLocal('constituent', function (args) { return look(args); });
  }

  T.constituentIntent = { look: look };
  if (typeof module === 'object' && module.exports) module.exports = T.constituentIntent;
})(typeof self !== 'undefined' ? self : (typeof global !== 'undefined' ? global : this));
