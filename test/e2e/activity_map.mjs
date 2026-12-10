// test/e2e/activity_map.mjs -- activity_map (D-activity): `activity_map <path>` in a frame adds the panel for an
// activity.json under the stack's FS root; its SVG (with hostile parts: a script, handlers, javascript: links,
// outside loads) is shown with them taken out -- nothing runs, nothing is loaded; witness's events (a witness
// this scenario starts, through the skin's activity_bus) move the picture by the rules: a step running pulses
// its node and writes its label, its end turns it green for a while and back; the notes say the object the
// rules name that the picture lacks, the rule never matched and the addresses no rule matched; r reads the
// files again; a restart of witness puts the picture back to what runs now.
//
// witness: $WITNESS_BIN, else built from ../witness (nix build), else github:Crux-xurC/witness.
import { openPage, PAGES, check, done } from './cdp.mjs';
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { spawn, execFileSync } from 'node:child_process';
import net from 'node:net';

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const E2E = process.env.E2E_DIR || path.join(process.env.TMPDIR || '/tmp', 'tezcatl-e2e');
const PORT = Number(process.env.WITNESS_PORT || 4501);
const OUTSIDE = Number(process.env.OUTSIDE_PORT || 4598);
const dir = path.join(E2E, 'witness-map');
const maps = path.join(E2E, 'fsroot', 'maps');
fs.rmSync(dir, { recursive: true, force: true });
fs.mkdirSync(dir, { recursive: true });
fs.mkdirSync(maps, { recursive: true });

// a stand-in for "outside": counts what reaches it
const hits = [];
const outside = http.createServer((q, r) => { hits.push(q.url); r.end('<svg xmlns="http://www.w3.org/2000/svg"/>'); }).listen(OUTSIDE, '127.0.0.1');

function witnessBin() {
  if (process.env.WITNESS_BIN) return process.env.WITNESS_BIN;
  const here = path.dirname(new URL(import.meta.url).pathname);
  const local = path.resolve(here, '../../../witness');
  const ref = fs.existsSync(path.join(local, 'flake.nix')) ? 'path:' + local : 'github:Crux-xurC/witness';
  const out = path.join(E2E, 'witness-result');
  execFileSync('nix', ['build', ref, '-o', out], { stdio: 'inherit' });
  return path.join(out, 'bin', 'witness');
}
const BIN = witnessBin();

const app = [
  `printf '{"witness":1,"kind":"running","step":"eval","run":"e1"}\\n'`,
  `echo "hello"`,
  `while [ ! -f go ]; do sleep 0.2; done`,
  `printf '{"witness":1,"kind":"completed","step":"eval","run":"e1"}\\n'`,
  `echo "after"`,
  `exec sleep 600`,
].join('\n');
fs.writeFileSync(path.join(dir, 'applications.json'), JSON.stringify({
  port: PORT, journal: 'journal', applications: [{ name: 'app', command: ['sh', '-c', app], adapter: 'ndjson' }], works: ['work_lean.json'],
}));
// a work (witness's docs/work.md): its statuses come as flow events when witness tui sets them; here they are
// set over witness's socket as witness tui does
fs.writeFileSync(path.join(dir, 'work_lean.json'), JSON.stringify({
  version: 1, name: 'lean', targets: { a: {} }, flow: { steps: [{ step: 1, target: 'a', msg: 'start' }] },
}));
function rpc(method, params) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`ws://127.0.0.1:${PORT}/`);
    ws.onopen = () => ws.send(JSON.stringify({ jsonrpc: '2.0', id: 'e2e', method, params }));
    ws.onmessage = (m) => { const r = JSON.parse(m.data); if (r.id === 'e2e') { ws.close(); resolve(r); } };
    ws.onerror = (e) => reject(new Error('witness: ' + (e.message || 'socket error')));
  });
}

const O = `http://127.0.0.1:${OUTSIDE}`;
fs.writeFileSync(path.join(maps, 'flow.svg'), `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 400 200" onload="parent.window.__hit='svg-onload'">
  <script>parent.window.__hit = 'script'</script>
  <style>@import url("${O}/css-import"); #eval { stroke: url("${O}/css-url"); }</style>
  <rect id="eval" x="20" y="20" width="120" height="60" fill="#555" onclick="parent.window.__hit='onclick'"/>
  <text id="label" x="20" y="110" fill="#ccc">idle</text>
  <circle id="dot" cx="20" cy="160" r="6" fill="#0cf"/>
  <rect id="step1" x="160" y="20" width="60" height="40" fill="#444"/>
  <path id="route" d="M20 160 L380 160" stroke="#333" fill="none"/>
  <a href="javascript:parent.window.__hit='js-link'"><rect id="link" x="300" y="20" width="40" height="40"/></a>
  <foreignObject x="0" y="0" width="10" height="10"><iframe xmlns="http://www.w3.org/1999/xhtml" src="${O}/fo-iframe"></iframe></foreignObject>
  <image href="${O}/image" x="0" y="0" width="5" height="5"/>
  <a><set attributeName="href" to="javascript:parent.window.__hit='set'"/><rect x="0" y="190" width="5" height="5"/></a>
</svg>`);
const rules = (green) => ({
  version: 1, image: 'flow.svg',
  rules: [
    { when: 'running:app/eval', effects: [{ target: 'eval', type: 'pulse', color: '#1cc8ff', period_ms: 800 }, { target: 'label', type: 'text', value: 'calculating' }, { target: 'dot', type: 'travel', path: 'route', period_ms: 1500 }] },
    { when: 'completed:app/eval', effects: [{ target: 'eval', type: 'reset' }, { target: 'label', type: 'reset' }, { target: 'dot', type: 'reset' }, { target: 'eval', type: 'color', value: green, for_ms: 1500 }] },
    { when: 'error:app/*', effects: [{ target: 'ghost', type: 'blink' }] },
    { when: 'running:other/*', effects: [{ target: 'eval', type: 'hide' }] },
    { when: 'flow:lean/1/doing', effects: [{ target: 'step1', type: 'pulse', color: '#1cc8ff' }] },
    { when: 'flow:lean/1/done', effects: [{ target: 'step1', type: 'reset' }, { target: 'step1', type: 'color', value: '#22c55e' }] },
  ],
});
fs.writeFileSync(path.join(maps, 'activity.json'), JSON.stringify(rules('#22c55e')));

const portOpen = (p) => new Promise((res) => { const s = net.connect(p, '127.0.0.1'); s.on('connect', () => { s.destroy(); res(true); }); s.on('error', () => res(false)); });
let witness = null;
async function startWitness() {
  witness = spawn(BIN, ['start', '--config', path.join(dir, 'applications.json')], { cwd: dir, stdio: ['ignore', 'ignore', fs.openSync(path.join(dir, 'witness.log'), 'a')] });
  for (let i = 0; i < 100 && !(await portOpen(PORT)); i++) await wait(100);
}
async function stopWitness() {
  if (!witness) return;
  const w = witness; witness = null;
  const gone = new Promise((r) => w.on('exit', r));
  w.kill('SIGTERM');
  await gone;
}
process.on('exit', () => { if (witness) witness.kill('SIGTERM'); });
await startWitness();

const p = await openPage(PAGES + 'panels/skins/frame.html');
await p.waitFor(`/ready|empty\\./.test(document.getElementById('recv').textContent)`, 15000);
const line = async (text) => {
  await p.eval(`document.getElementById('line').focus(); true`);
  await p.send('Input.insertText', { text });
  await p.key('Enter', 'Enter', '\r');
  await wait(600);
};
const F = (role) => `[...document.querySelectorAll('iframe')].find(f => { try { return f.contentWindow.Tezcatl.bus.self.role === ${JSON.stringify(role)}; } catch (_) { return false; } })`;
const MAP = `${F('activity_map')}.contentWindow.activityMap`;
const PIC = (q) => `${MAP}.doc().querySelector(${JSON.stringify(q)})`;

await line('skin add activity_bus');
await p.waitFor(`!!${F('activity_bus')}`, 10000);
check(!!await p.waitFor(`${F('activity_bus')}.contentWindow.activityBus.conn() === 'open'`, 15000), 'the bus is connected to witness');

console.log('activity_map <path>');
await line('activity_map maps/activity.json');
check(!!await p.waitFor(`!!${F('activity_map')}`, 10000), 'the line added an activity_map panel');
check(!!await p.waitFor(`${MAP}.doc() && !!${PIC('#eval')}`, 10000), 'it read activity.json and shows the picture it names');
const removed = await p.eval(`${MAP}.removed().join(', ')`);
check(/<script>/.test(removed) && /svg@onload/.test(removed) && /a@href/.test(removed) && /<foreignObject>/.test(removed) && /image@href/.test(removed) && /<set>/.test(removed) && /<style> with outside urls/.test(removed),
  'the hostile parts were taken out: ' + removed);
check(await p.eval(`${F('activity_map')}.getAttribute('sandbox') === null && ${MAP}.doc().defaultView.frameElement.getAttribute('sandbox') === 'allow-same-origin'`), 'the picture is in a sandbox without scripts');

console.log('witness moves it');
check(!!await p.waitFor(`${PIC('#eval')}.classList.contains('am-pulse')`, 8000), 'running:app/eval -> the node pulses');
check(await p.eval(`${PIC('#eval')}.getAttribute('fill')`) === '#1cc8ff', 'in the rule\'s colour');
check(await p.eval(`${PIC('#label')}.textContent`) === 'calculating', 'and its label says so');
check(await p.eval(`${PIC('#dot')}.classList.contains('am-travel')`), 'and the dot travels the route');
const errs = await p.eval(`JSON.stringify(${MAP}.errors())`).then(JSON.parse);
check(errs.some((e) => /no object "ghost"/.test(e)), 'the notes: an object the rules name that the picture lacks -- ' + errs.join(' | '));
check((await p.eval(`JSON.stringify(${MAP}.never())`)).includes('running:other/*'), 'the notes: a rule never matched');

fs.writeFileSync(path.join(dir, 'go'), '');
check(!!await p.waitFor(`${PIC('#eval')}.getAttribute('fill') === '#22c55e' && !${PIC('#eval')}.classList.contains('am-pulse')`, 5000), 'completed:app/eval -> back, then green');
check(await p.eval(`${PIC('#label')}.textContent`) === 'idle', 'the label back to what the picture had');
check(!!await p.waitFor(`${PIC('#eval')}.getAttribute('fill') === '#555'`, 4000), 'for_ms: the green ends by itself');
check(!!await p.waitFor(`${MAP}.unmatched().includes('terminal:app/stdout')`, 5000), 'the notes: an address no rule matched (terminal:app/stdout)');
await p.eval(`${F('activity_map')}.contentDocument.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'n', bubbles: true })); true`);
check(/no object "ghost"[\s\S]*rules that never matched[\s\S]*addresses no rule matched/.test(await p.eval(`${F('activity_map')}.contentDocument.getElementById('notes').textContent`)), 'n shows the notes');

console.log('r reads again');
fs.writeFileSync(path.join(maps, 'activity.json'), JSON.stringify(rules('#ff00ff')));
await p.eval(`${F('activity_map')}.contentDocument.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'r', bubbles: true })); true`);
check(!!await p.waitFor(`${MAP}.doc() && !!${PIC('#eval')}`, 5000), 'r: the files read again');

console.log('a step of a work (flow events, witness tui)');
await line('skin add activity_log');
await p.waitFor(`!!${F('activity_log')}`, 10000);
const LOG = `${F('activity_log')}.contentWindow.activityLog`;
const opened = await rpc('work/open', { name: 'lean' });
check(opened.result && opened.result.opened === true, 'witness opens a listed work by name: ' + JSON.stringify(opened));
await rpc('flow/status', { work: 'lean', step: 1, status: 'doing' });
check(!!await p.waitFor(`${PIC('#step1')}.classList.contains('am-pulse')`, 5000), 'flow:lean/1/doing -> its step pulses');
await rpc('flow/status', { work: 'lean', step: 1, status: 'done' });
check(!!await p.waitFor(`${PIC('#step1')}.getAttribute('fill') === '#22c55e' && !${PIC('#step1')}.classList.contains('am-pulse')`, 5000), 'flow:lean/1/done -> green');
check(!!await p.waitFor(`${LOG}.views().includes('flows')`, 5000), 'activity_log: a view of the steps once there are any');
await p.eval(`${LOG}.turn(1); true`);
check(await p.eval(`${LOG}.view()`) === 'flows' && await p.eval(`JSON.stringify(${LOG}.cells())`).then((c) => /"work":"lean","step":"1","status":"done","target":"a"/.test(c)), 'its row: lean 1 done a');

console.log('witness restarts');
fs.rmSync(path.join(dir, 'go'));
await stopWitness();
await startWitness();
check(!!await p.waitFor(`${PIC('#eval')} && ${PIC('#eval')}.classList.contains('am-pulse')`, 20000), 'a new snapshot: the picture shows what runs now');
check(await p.eval(`${PIC('#step1')}.getAttribute('fill')`) === '#22c55e', 'and the steps\' last statuses (witness keeps them across a restart)');

await wait(800);
check(await p.eval(`${F('activity_map')}.contentWindow.__hit === undefined && window.__hit === undefined`), 'nothing of the picture ran');
check(hits.length === 0, 'nothing was loaded from outside: ' + (hits.join(' ') || 'none'));

console.log('mistakes are said');
await line('activity_map maps/none.json');
check(!!await p.waitFor(`${MAP}.errors().some(e => /cannot read maps\\/none\\.json/.test(e))`, 5000), 'a missing activity.json is said: ' + await p.eval(`JSON.stringify(${MAP}.errors())`));

await stopWitness();
outside.close();
await p.close();
done();
