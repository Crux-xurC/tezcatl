// lib/activity/activity-map-svg.js -- activity_map's picture (D-activity): an SVG a person made, shown so that
// nothing in it runs or loads, and effects applied to its objects by id. Three guards, each of which alone
// stopped a hostile SVG in the checks before this was made (2026-12-10):
//   1. sanitize: parsed with DOMParser (which runs nothing) and stripped of <script>, <foreignObject>,
//      embedded documents, SMIL (<animate>, <set> ...: they can set an href), on* attributes, links and
//      sources that are not "#..." and url(...) to anything but "#..." (attributes and <style>)
//   2. a sandboxed iframe without allow-scripts (allow-same-origin only, so this page reaches its document)
//   3. a CSP in it: default-src 'none'; style-src 'unsafe-inline'; img-src data:
// Effects are CSS classes and variables set from here; the picture's own animations are taken out (2).
(function (root) {
  'use strict';
  var T = (root.Tezcatl = root.Tezcatl || {});

  var DROP = ['script', 'foreignobject', 'iframe', 'object', 'embed', 'audio', 'video', 'animate', 'set',
    'animatemotion', 'animatetransform', 'animatecolor', 'discard', 'handler', 'listener'];
  var CSP = "default-src 'none'; style-src 'unsafe-inline'; img-src data:";
  var CSS = [
    'html,body{margin:0;height:100%;background:transparent;overflow:hidden}',
    'svg{display:block;width:100%;height:100%}',
    '.am-pulse{animation:am-pulse var(--am-period,1000ms) ease-in-out infinite}',
    '@keyframes am-pulse{50%{opacity:.3}}',
    '.am-blink{animation:am-blink var(--am-period,500ms) steps(1) infinite}',
    '@keyframes am-blink{50%{visibility:hidden}}',
    '.am-glow{filter:drop-shadow(0 0 4px var(--am-color,#0cf)) drop-shadow(0 0 8px var(--am-color,#0cf))}',
    '.am-travel{offset-path:var(--am-path);offset-rotate:0deg;animation:am-travel var(--am-period,2000ms) linear infinite}',
    '@keyframes am-travel{from{offset-distance:0%}to{offset-distance:100%}}',
    '@media (prefers-reduced-motion:reduce){.am-pulse,.am-blink,.am-travel{animation:none}}',
  ].join('\n');

  function local(v) { return String(v).trim().charAt(0) === '#'; }
  var OUTSIDE_URL = /url\s*\(\s*['"]?(?!#)/i;

  // SVG text -> {svg: text, removed: [what]} | {error}
  function sanitize(text) {
    var removed = [];
    var doc = new DOMParser().parseFromString(String(text), 'image/svg+xml');
    var err = doc.getElementsByTagName('parsererror')[0];
    if (err) return { error: 'not an SVG: ' + (err.textContent || '').slice(0, 160) };
    var top = doc.documentElement;
    if (!top || top.localName !== 'svg') return { error: 'the root is not <svg>' };
    (function walk(el) {
      Array.prototype.slice.call(el.children).forEach(function (c) {
        if (DROP.indexOf(c.localName.toLowerCase()) >= 0) { removed.push('<' + c.localName + '>'); c.remove(); return; }
        walk(c);
      });
      Array.prototype.slice.call(el.attributes).forEach(function (a) {
        var n = a.name.toLowerCase();
        if (n.indexOf('on') === 0) { removed.push(el.localName + '@' + a.name); el.removeAttributeNode(a); return; }
        if ((n === 'href' || n === 'xlink:href' || n === 'src') && !local(a.value)) { removed.push(el.localName + '@' + a.name); el.removeAttributeNode(a); return; }
        if (OUTSIDE_URL.test(a.value)) { removed.push(el.localName + '@' + a.name + ' (url)'); el.removeAttributeNode(a); }
      });
      if (el.localName === 'style' && (/@import/i.test(el.textContent) || OUTSIDE_URL.test(el.textContent))) {
        removed.push('<style> with outside urls'); el.textContent = '';
      }
    })(top);
    return { svg: new XMLSerializer().serializeToString(top), removed: removed };
  }

  // container, SVG text -> Promise<{removed, has(id), apply(effect) -> null | error, resetAll(), frame}> | {error}
  function mount(container, text) {
    var s = sanitize(text);
    if (s.error) return Promise.resolve(s);
    var f = document.createElement('iframe');
    f.setAttribute('sandbox', 'allow-same-origin');
    f.setAttribute('title', 'activity map');
    f.style.cssText = 'border:0;width:100%;height:100%;display:block';
    f.srcdoc = '<!doctype html><meta http-equiv="Content-Security-Policy" content="' + CSP + '"><style>' + CSS + '</style>' + s.svg;
    container.textContent = '';
    container.appendChild(f);
    return new Promise(function (res) {
      f.addEventListener('load', function () {
        var doc = f.contentDocument;
        var initial = new Map();     // element -> its attributes and text before the first effect
        var timers = new Map();      // element -> the timer ending a for_ms effect
        function get(id) { var el = doc.getElementById(id); return el && el.namespaceURI === 'http://www.w3.org/2000/svg' ? el : null; }
        function save(el) {
          if (!initial.has(el)) initial.set(el, { attrs: Array.prototype.map.call(el.attributes, function (a) { return [a.name, a.value]; }), text: el.children.length ? null : el.textContent });
        }
        function reset(el) {
          var s0 = initial.get(el);
          if (timers.has(el)) { clearTimeout(timers.get(el)); timers.delete(el); }
          if (!s0) return;
          Array.prototype.slice.call(el.attributes).forEach(function (a) { el.removeAttribute(a.name); });
          s0.attrs.forEach(function (kv) { el.setAttribute(kv[0], kv[1]); });
          if (s0.text != null) el.textContent = s0.text;
          initial.delete(el);
        }
        function apply(e) {
          var el = get(e.target);
          if (!el) return 'no object ' + e.target + ' in the picture';
          if (e.type === 'reset') { reset(el); return null; }
          save(el);
          var set = function (k, v) { el.style.setProperty(k, v); };
          switch (e.type) {
            case 'color': el.setAttribute('fill', e.value); break;
            case 'glow': set('--am-color', e.color || '#0cf'); el.classList.add('am-glow'); break;
            case 'pulse': set('--am-period', (e.period_ms || 1000) + 'ms'); if (e.color) el.setAttribute('fill', e.color); el.classList.add('am-pulse'); break;
            case 'blink': set('--am-period', (e.period_ms || 500) + 'ms'); if (e.color) el.setAttribute('fill', e.color); el.classList.add('am-blink'); break;
            case 'show': el.setAttribute('visibility', 'visible'); el.style.removeProperty('display'); break;
            case 'hide': el.setAttribute('visibility', 'hidden'); break;
            case 'text': el.textContent = String(e.value); break;
            case 'rotate': {
              var b = el.getBBox();
              el.setAttribute('transform', 'rotate(' + (Number(e.deg) || 0) + ' ' + (b.x + b.width / 2) + ' ' + (b.y + b.height / 2) + ')');
              break;
            }
            case 'travel': {
              var p = get(e.path);
              var d = p && p.getAttribute('d');
              if (!d) return 'no path ' + e.path + ' in the picture';
              set('--am-path', 'path("' + d.replace(/"/g, '') + '")');
              set('--am-period', (e.period_ms || 2000) + 'ms');
              el.classList.add('am-travel');
              break;
            }
            default: return 'no effect ' + e.type;
          }
          if (typeof e.for_ms === 'number') {
            if (timers.has(el)) clearTimeout(timers.get(el));
            timers.set(el, setTimeout(function () { timers.delete(el); reset(el); }, e.for_ms));
          }
          return null;
        }
        res({
          removed: s.removed, frame: f,
          has: function (id) { return !!get(id); },
          apply: apply,
          resetAll: function () { Array.from(initial.keys()).forEach(reset); },
          get: get,
        });
      }, { once: true });
    });
  }

  T.activityMapSvg = { sanitize: sanitize, mount: mount };
})(typeof self !== 'undefined' ? self : this);
