// lib/activity/activity-map.js -- the pure part of activity_map (D-activity): the frame's `activity_map <path>`
// line, the activity.json it names (a picture and rules), patterns matched against witness's addresses, and
// what has to be said so a person can make the rules and the picture agree.
//
// activity.json:
//   { "version": 1,
//     "image": "<an SVG, relative to this file>",
//     "rules": [ { "when": "<pattern>", "effects": [ { "target": "<id in the SVG>", "type": "<effect>", ... } ] } ] }
// A pattern is an address with `*` for any run of characters (also `/`); nothing else is special. Every rule
// whose pattern matches is applied, in the order written. An effect may end by itself after `for_ms`.
(function (root, factory) {
  const mod = factory();
  if (typeof module === 'object' && module.exports) module.exports = mod;
  else (root.Tezcatl = root.Tezcatl || {}).activityMap = mod;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const USAGE = 'activity_map <path> (an activity.json under the FS root or ~work/)';
  const EFFECTS = ['color', 'glow', 'pulse', 'blink', 'show', 'hide', 'text', 'rotate', 'travel', 'reset'];
  const COLOR = /^(#[0-9a-fA-F]{3,8}|[a-zA-Z]{3,20}|(rgb|hsl)a?\([0-9.,%\s]+\))$/;
  const ID = /^[A-Za-z_][A-Za-z0-9_.:-]{0,127}$/;

  // a line -> null (not this line) | {path} | {error}
  function parse(line) {
    const m = /^\s*activity_map(?:\s+(.*))?$/.exec(String(line || ''));
    if (!m) return null;
    const path = (m[1] || '').trim();
    if (!path) return { error: 'no path (' + USAGE + ')' };
    if (/^[a-z][a-z0-9+.-]*:/i.test(path) || path.indexOf('//') === 0) return { error: 'a path, not a URL: ' + path };
    return { path: path };
  }

  // the picture's path: relative to activity.json's directory ("." and ".." folded; the relay keeps it inside)
  function sibling(jsonPath, rel) {
    if (typeof rel !== 'string' || !rel.trim()) return null;
    if (/^[a-z][a-z0-9+.-]*:/i.test(rel) || rel.charAt(0) === '/') return null;
    const out = rel === '~work' || rel.indexOf('~work/') === 0 ? [] : String(jsonPath).split('/').slice(0, -1);
    for (const seg of rel.split('/')) {
      if (!seg || seg === '.') continue;
      if (seg === '..') { if (out.length && out[out.length - 1] !== '..') out.pop(); else out.push('..'); continue; }
      out.push(seg);
    }
    return out.join('/') || null;
  }

  // `*` -> any run of characters; every other character as itself
  function patternRe(p) {
    return new RegExp('^' + String(p).split('*').map(function (s) { return s.replace(/[.+?^${}()|[\]\\]/g, '\\$&'); }).join('[\\s\\S]*') + '$');
  }

  function effectError(e) {
    if (!e || typeof e !== 'object' || Array.isArray(e)) return 'an effect must be an object';
    if (EFFECTS.indexOf(e.type) < 0) return 'no effect "' + e.type + '" (' + EFFECTS.join(', ') + ')';
    if (typeof e.target !== 'string' || !ID.test(e.target)) return 'target must be an id of the picture: ' + JSON.stringify(e.target);
    if ((e.type === 'color') && !(typeof e.value === 'string' && COLOR.test(e.value))) return 'color needs value, a colour: ' + JSON.stringify(e.value);
    for (const k of ['color']) if (e[k] != null && !(typeof e[k] === 'string' && COLOR.test(e[k]))) return k + ' must be a colour: ' + JSON.stringify(e[k]);
    if (e.type === 'text' && e.value == null) return 'text needs value';
    if (e.type === 'travel' && !(typeof e.path === 'string' && ID.test(e.path))) return 'travel needs path, the id of a path of the picture';
    for (const k of ['period_ms', 'for_ms', 'deg']) if (e[k] != null && !(typeof e[k] === 'number' && isFinite(e[k]))) return k + ' must be a number';
    if (e.for_ms != null && e.for_ms < 0) return 'for_ms must not be negative';
    return null;
  }

  // the parsed activity.json -> {image, rules: [{n, when, re, effects}], problems: [text]} | {error}
  // A rule with a problem is left out and said; the others still work.
  function compile(doc, jsonPath) {
    if (!doc || typeof doc !== 'object' || Array.isArray(doc)) return { error: 'activity.json is not an object' };
    if (doc.version !== 1) return { error: 'activity.json: "version" must be 1' };
    const image = sibling(jsonPath, doc.image);
    if (!image) return { error: 'activity.json: "image" must be a path to an SVG, relative to activity.json' };
    if (!Array.isArray(doc.rules)) return { error: 'activity.json: "rules" must be an array' };
    const rules = [];
    const problems = [];
    doc.rules.forEach(function (r, i) {
      const n = i + 1;
      if (!r || typeof r.when !== 'string' || !r.when) { problems.push('rule ' + n + ': "when" must be a pattern'); return; }
      if (!Array.isArray(r.effects) || !r.effects.length) { problems.push('rule ' + n + ' (' + r.when + '): "effects" must be a non-empty array'); return; }
      const bad = r.effects.map(effectError).filter(Boolean);
      if (bad.length) { problems.push('rule ' + n + ' (' + r.when + '): ' + bad[0]); return; }
      rules.push({ n: n, when: r.when, re: patternRe(r.when), effects: r.effects });
    });
    return { image: image, rules: rules, problems: problems };
  }

  // the rules an address matches, in order
  function matching(rules, address) {
    return typeof address === 'string' ? rules.filter(function (r) { return r.re.test(address); }) : [];
  }

  // what a person needs to make the rules and the picture agree: targets missing from the picture (errors),
  // rules that never matched and addresses that no rule matched (notes)
  function ledger(rules, maxAddresses) {
    const max = maxAddresses || 50;
    const matched = {};
    const unmatched = [];
    return {
      seen: function (address, hits) {
        if (hits.length) hits.forEach(function (r) { matched[r.n] = true; });
        else if (unmatched.indexOf(address) < 0) { unmatched.push(address); if (unmatched.length > max) unmatched.shift(); }
      },
      never: function () { return rules.filter(function (r) { return !matched[r.n]; }).map(function (r) { return 'rule ' + r.n + ' (' + r.when + ')'; }); },
      unmatched: function () { return unmatched.slice(); },
    };
  }

  // targets (and travel paths) the rules name that the picture lacks; has(id) -> bool
  function missing(rules, has) {
    const out = [];
    rules.forEach(function (r) {
      r.effects.forEach(function (e) {
        [e.target].concat(e.type === 'travel' ? [e.path] : []).forEach(function (id) {
          if (!has(id) && out.indexOf(id) < 0) out.push(id);
        });
      });
    });
    return out;
  }

  return { USAGE: USAGE, EFFECTS: EFFECTS, parse: parse, sibling: sibling, patternRe: patternRe, compile: compile, matching: matching, ledger: ledger, missing: missing };
});
