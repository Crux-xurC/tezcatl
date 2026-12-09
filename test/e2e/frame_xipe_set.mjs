// test/e2e/frame_xipe_set.mjs -- the synthesis xipe_set (syntheses/xipe_set.json; D-xipe-bus) in the frame,
// against the copy of the real Xipe Totec (root "."). `skin add xipe_set` places four panels: the hidden
// xipe_bus (holds the one /xipe connection), xipe_output (transcript), xipe_input (the way in, the main) and
// dict_xipe (the dictionary). It checks that xipe_bus does what the dialogue window's skin page used to do:
// connect, relay a line in -> the transcript, and wire the dictionary (yank -> p stores -> completion;
// Enter in the dict inserts into the input) -- the skin-dict wiring moved into the bus.
//
// Headless stand-in: a real Ctrl+C is replaced by the `copy` event it fires (CDP key events do not).
import { openPage, attachTo, PAGES, check, done } from './cdp.mjs';
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const p = await openPage(PAGES + 'panels/skins/frame.html');
await p.waitFor(`/ready|empty\\./.test(document.getElementById('recv').textContent)`, 15000);

const inner = (k) => `window.frameSkin.innerAt('11', ${k})`;             // 0 bus, 1 output, 2 input, 3 dict
const view = (k) => `(() => { const c = ${inner(k)}.contentDocument.querySelector('.cm-content'); return (c.cmView && c.cmView.view) || (c.cmTile && c.cmTile.view); })()`;
const outText = `(${inner(1)}.contentDocument.querySelector('.cm-content')||{innerText:''}).innerText`;
const dictList = `${inner(3)}.contentDocument.getElementById('list').innerText`;
const focusIn = () => p.eval(`${inner(2)}.contentWindow.focus(); ${inner(2)}.contentDocument.querySelector('.cm-content').focus(); true`);
const clearIn = () => p.eval(`(() => { const v = ${view(2)}; v.dispatch({ changes: { from: 0, to: v.state.doc.length, insert: '' } }); return true; })()`);
const sendLine = async (t) => { await focusIn(); await p.send('Input.insertText', { text: t }); await p.key('Enter', 'Enter', '\r', 2); };
async function line(text) {
  await p.eval(`document.getElementById('line').focus(); true`);
  await p.send('Input.insertText', { text });
  await p.key('Enter', 'Enter', '\r');
  await wait(300);
  return p.eval(`(() => { const r = document.getElementById('recv'); return [...r.children].slice(-1).map((d) => d.textContent).join('\\n'); })()`);
}

console.log('skin add xipe_set (the real copy, root ".")');
await p.eval(`sessionStorage.clear(); true`);
check(/the synthesis xipe_set_1 at 1 1/.test(await line('skin add xipe_set')), 'skin add xipe_set: the synthesis xipe_set_1 at 1 1');
check(await p.eval(`${inner(0)}.src.includes('xipe_bus.html') && ${inner(1)}.src.includes('code_xipe_out.html') && ${inner(2)}.src.includes('code_xipe_in.html') && ${inner(3)}.src.includes('config=dict') && ${inner(3)}.src.includes('list=xipe')`),
  'its four panels: xipe_bus, xipe_output, xipe_input, dict_xipe');
check(await p.eval(`document.activeElement === ${inner(2)}`), 'skin add entered its main (xipe_input)');
check(await p.eval(`${inner(0)}.src.includes('backend=xipe') && ${inner(0)}.src.includes('root=.')`), 'xipe_bus carries backend=xipe and root=. from the synthesis query');

console.log('the bus connects and relays');
check(!!(await p.waitFor(`/connected: project/.test(${outText})`, 60000)), 'xipe_bus connects (attach -> initialize), the transcript says so');
await sendLine('help');
await p.waitFor(`/> help\\n[^\\n]/.test(${outText})`, 15000);
const help = await p.eval(outText);
check(/> help/.test(help), 'a line typed in xipe_input is echoed in xipe_output ("> help")');
check(/row\/add: make a calc row/.test(help), "the real copy's reply is shown as-is");

console.log('the dictionary, wired by the bus (skin-dict moved there)');
await p.eval(`(() => { const v = ${view(1)}; const d = v.state.doc; let a = -1, b = -1;
  for (let i = 1; i <= d.lines; i++) { const t = d.line(i).text; if (t.startsWith('help:')) a = d.line(i).from; if (t.startsWith('scan/run:')) b = d.line(i).to; }
  v.dispatch({ selection: { anchor: a, head: b } }); v.contentDOM.dispatchEvent(new Event('copy', { bubbles: true })); return true; })()`);
await wait(500);
await p.eval(`${inner(3)}.contentWindow.focus(); ${inner(3)}.contentDocument.getElementById('filter').focus(); true`);
await p.key('p', 'KeyP', 'p');
check(!!(await p.waitFor(`/row\\/add/.test(${dictList})`, 8000)), 'p in dict_xipe stores the yanked help lines (the bus passed dict.entries on)');

await wait(800);
await focusIn();
await p.send('Input.insertText', { text: 'row/' });
const pop = await p.waitFor(`${inner(2)}.contentDocument.querySelector('.cm-tooltip-autocomplete')?.innerText`, 5000);
check(!!pop && /row\/add/.test(pop) && /row\/list/.test(pop), 'typing "row/" in xipe_input offers row/add and row/list (dict.words reached the input)');
await p.key('Enter', 'Enter', '\r');
await wait(300);
check((await p.eval(`${view(2)}.state.doc.toString()`)) === 'row/add', 'Enter accepts the candidate');
await clearIn();

await p.eval(`${inner(3)}.contentWindow.focus(); ${inner(3)}.contentDocument.getElementById('filter').focus(); true`);
await p.key('ArrowDown');
await p.key('Enter', 'Enter', '\r');
await wait(500);
check(/\S/.test(await p.eval(`${view(2)}.state.doc.toString()`)), 'Enter on a dict_xipe entry inserts it into xipe_input (the bus relayed dict.pick -> insert)');

const errs = p.logs.filter((l) => /exception|console.error/.test(l));
check(errs.length === 0, 'no JS exceptions' + (errs.length ? ': ' + errs.join(' | ') : ''));

// the xipe window itself (what the launcher's "xipe" now opens): frame.html?synthesis=xipe_set, opened as a
// window from the frame (window.open + attachTo, as frame_synthesis.mjs opens the matrix_set window)
console.log('frame.html?synthesis=xipe_set (the xipe window)');
await p.send('Runtime.evaluate', { expression: `window.open(${JSON.stringify(PAGES + 'panels/skins/frame.html?synthesis=xipe_set')}); true`, userGesture: true });
const w = await attachTo('frame.html?synthesis=xipe_set');
check(!!(await w.waitFor(`(() => { const j = window.frameSkin && window.frameSkin.state(); return j && j.columns.flat().length === 1 && j.columns[0][0][0] === 'xipe_set'; })()`, 15000)), 'the window opens holding the synthesis xipe_set');
const wOut = `(() => { const f = [...document.querySelectorAll('iframe')].find(f => (f.src||'').includes('code_xipe_out.html')); const c = f && f.contentDocument && f.contentDocument.querySelector('.cm-content'); return c ? c.innerText : ''; })()`;
check(!!(await w.waitFor(`/connected: project/.test(${wOut})`, 60000)), 'its xipe_bus connects');
const werrs = w.logs.filter((l) => /exception|console.error/.test(l));
check(werrs.length === 0, 'no JS exceptions in the window' + (werrs.length ? ': ' + werrs.join(' | ') : ''));
await w.close();
await p.close();
done();
