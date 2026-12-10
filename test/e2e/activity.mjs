// test/e2e/activity.mjs -- witness in Tezcatl (D-activity): a witness this scenario starts (the stack's
// relay knows it as /witness) runs a small application and mirrors a file; a frame's activity_bus connects
// through the relay and passes the events on, and activity_log shows the runs, the terminal output and the
// mirror -- one opened later gets what the bus keeps, rows of the mirror are added at the bottom, p pauses,
// an escape sequence is text, a step's end takes it out of the runs. When witness restarts, the bus connects
// again and a new snapshot replaces what the log had (the runs the old witness left open are ended).
//
// witness: $WITNESS_BIN, else built from ../witness (nix build), else github:Crux-xurC/witness.
import { openPage, PAGES, check, done } from './cdp.mjs';
import fs from 'node:fs';
import path from 'node:path';
import { spawn, execFileSync } from 'node:child_process';
import net from 'node:net';

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const E2E = process.env.E2E_DIR || path.join(process.env.TMPDIR || '/tmp', 'tezcatl-e2e');
const PORT = Number(process.env.WITNESS_PORT || 4501);
const dir = path.join(E2E, 'witness');
fs.rmSync(dir, { recursive: true, force: true });
fs.mkdirSync(dir, { recursive: true });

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

const table = path.join(dir, 't.jsonl');
const row = (o) => fs.appendFileSync(table, JSON.stringify(o) + '\n');
row({ id: 1, name: 'first' });
row({ id: 2, name: 'second' });

const app = [
  `printf '{"witness":1,"kind":"running","step":"eval","run":"e1"}\\n'`,
  `echo "hello from app"`,
  `echo "warn" >&2`,
  `printf 'esc \\033[31mred\\n'`,
  `while [ ! -f go ]; do sleep 0.2; done`,
  `printf '{"witness":1,"kind":"completed","step":"eval","run":"e1"}\\n'`,
  `echo "after go"`,
  `exec sleep 600`,
].join('\n');
fs.writeFileSync(path.join(dir, 'applications.json'), JSON.stringify({
  port: PORT, journal: 'journal',
  applications: [{ name: 'app', command: ['sh', '-c', app], adapter: 'ndjson' }],
  mirrors: [{ name: 't', source: 'app', path: 't.jsonl', interval_ms: 200 }],
}));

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
check(await portOpen(PORT), 'witness listens on :' + PORT);

const p = await openPage(PAGES + 'panels/skins/frame.html');
await p.waitFor(`/ready|empty\\./.test(document.getElementById('recv').textContent)`, 15000);
const line = async (text) => {
  await p.eval(`document.getElementById('line').focus(); true`);
  await p.send('Input.insertText', { text });
  await p.key('Enter', 'Enter', '\r');
  await wait(600);
};
const F = (role) => `[...document.querySelectorAll('iframe')].find(f => { try { return f.contentWindow.Tezcatl.bus.self.role === ${JSON.stringify(role)}; } catch (_) { return false; } })`;

console.log('activity_bus');
await line('skin add activity_bus');
await p.waitFor(`!!${F('activity_bus')}`, 10000);
const BUS = `${F('activity_bus')}.contentWindow.activityBus`;
check(!!await p.waitFor(`${BUS}.conn() === 'open'`, 15000), 'the bus is connected to witness through the relay: ' + await p.eval(`${BUS}.conn()`));
check(!!await p.waitFor(`${BUS}.view().runs.some(r => r.address === 'running:app/eval')`, 10000), "the bus has the application's step running");
check(await p.eval(`${BUS}.view().runs.some(r => r.address === 'running:app/process')`), 'and its process');

console.log('activity_log');
await line('skin add activity_log');
await p.waitFor(`!!${F('activity_log')}`, 10000);
const LOG = `${F('activity_log')}.contentWindow.activityLog`;
const DOC = `${F('activity_log')}.contentDocument`;
check(!!await p.waitFor(`${LOG}.views().includes('matrix:app/t')`, 10000), 'a log opened later gets what the bus keeps: ' + await p.eval(`JSON.stringify(${LOG}.views())`));
const cells = () => p.eval(`JSON.stringify(${LOG}.cells())`).then(JSON.parse);
let c = await cells();
check(c.some((x) => x.address === 'running:app/eval' && x.state === 'running'), 'the runs view: the step running');

await p.eval(`${LOG}.turn(1)`);
check(await p.eval(`${LOG}.view()`) === 'terminal', 't: the terminal view');
c = await cells();
check(c.some((x) => x.stream === 'stdout' && x.line === 'hello from app') && c.some((x) => x.stream === 'stderr' && x.line === 'warn'), 'its stdout and stderr lines');
check(c.some((x) => x.line === 'esc \\x1b[31mred'), 'an escape sequence is shown as text (\\x1b)');
check(!c.some((x) => /"witness":1/.test(x.line)), "the application's step events are not terminal lines");

await p.eval(`${LOG}.turn(1)`);
check(await p.eval(`${LOG}.view()`) === 'matrix:app/t', 't again: the mirror');
c = await cells();
check(c.length === 2 && c[0]['k:name'] === 'first' && c[1]['k:id'] === '2', 'the mirror rows, by their keys: ' + JSON.stringify(c));
const head = await p.eval(`${DOC}.getElementById('where').textContent`);
check(head.includes(table) && / read \d{2}-\d{2} /.test(head), 'the head says the file and when witness read it: ' + head);

row({ id: 3, name: '<img src=x onerror=alert(1)>' });
check(!!await p.waitFor(`${LOG}.cells().length === 3`, 5000), 'a row appended to the file is added at the bottom');
check(await p.eval(`${DOC}.querySelectorAll('table.mx-grid img, table.mx-grid script').length`) === 0, 'nothing of a row becomes HTML');

await p.eval(`(() => { const d = ${DOC}.getElementById('grid-wrap'); d.focus(); d.dispatchEvent(new KeyboardEvent('keydown', { key: 'p', bubbles: true })); return true; })()`);
row({ id: 4, name: 'while paused' });
await wait(1500);
const st = await p.eval(`${DOC}.getElementById('state').textContent`);
check(await p.eval(`${LOG}.cells().length`) === 3 && /1 waiting/.test(st), 'p pauses: the new row waits, counted -- ' + st);
await p.eval(`(() => { const d = ${DOC}.getElementById('grid-wrap'); d.dispatchEvent(new KeyboardEvent('keydown', { key: 'p', bubbles: true })); return true; })()`);
check(!!await p.waitFor(`${LOG}.cells().length === 4`, 3000), 'p again: what waited is added');

console.log('a step ends');
fs.writeFileSync(path.join(dir, 'go'), '');
await p.eval(`${LOG}.turn(1)`);
check(await p.eval(`${LOG}.view()`) === 'runs', 't from the last view comes back to the runs');
check(!!await p.waitFor(`!${LOG}.cells().some(x => x.address === 'running:app/eval')`, 5000), 'the step ended: no longer among the runs');

console.log('witness restarts');
const before = await p.eval(`${BUS}.count()`);
await stopWitness();
fs.rmSync(path.join(dir, 'go'));
await startWitness();
check(!!await p.waitFor(`${BUS}.conn() === 'open' && ${BUS}.view().runs.some(r => r.address === 'running:app/eval')`, 20000), 'the bus connected again and has the new run');
const ids = await p.eval(`JSON.stringify(${BUS}.view().runs.map(r => r.run_id))`).then(JSON.parse);
check(ids.length === 2, 'only the new runs are open (the old witness\'s were ended): ' + ids.join(' '));
check(!!await p.waitFor(`${LOG}.cells().filter(x => x.state === 'running').length === 2`, 5000), 'the log has the new snapshot\'s runs');
// the new app waits for go: what it does then comes after the bus reconnected (its first events may have
// come before, and are only in the snapshot)
fs.writeFileSync(path.join(dir, 'go'), '');
check(!!await p.waitFor(`${BUS}.count() > ${before}`, 5000), 'events go on');
const journal = fs.readdirSync(path.join(dir, 'journal')).map((f) => fs.readFileSync(path.join(dir, 'journal', f), 'utf8')).join('');
check(/"reason":"witness restarted"/.test(journal), "witness's journal ended the old runs (witness restarted)");

await stopWitness();
await p.close();
done();
