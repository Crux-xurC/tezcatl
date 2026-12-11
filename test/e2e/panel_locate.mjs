// test/e2e/panel_locate.mjs -- a work's terminals in one line of the frame, one shown (D-panel-locate):
// `witness locate` writes the list of a small work (three steps, two targets), `panel locate open` adds an
// xterm a target running `witness pane` (each attaches to its own tmux session on a tmux server of this
// scenario), `panel locate pickup <n>` makes step n's terminal the one shown and the other small, `panel
// locate` lists the steps. The tmux server is killed at the end.
//
// witness: $WITNESS_BIN, else built from ../witness (nix build), else github:Crux-xurC/witness.
import { openPage, PAGES, check, done } from './cdp.mjs';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const E2E = process.env.E2E_DIR || path.join(process.env.TMPDIR || '/tmp', 'tezcatl-e2e');
const FS = path.join(E2E, 'fsroot');
const dir = path.join(FS, 'locate');
const SOCK = 'tezcatl-e2e-locate';
fs.rmSync(dir, { recursive: true, force: true });
fs.mkdirSync(dir, { recursive: true });
const tmux = (...a) => { try { return execFileSync('tmux', ['-L', SOCK, ...a], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }); } catch (_) { return ''; } };
tmux('kill-server');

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

// the work and a configuration naming it (no witness runs: the panes say so and work all the same)
const work = path.join(dir, 'work.json');
fs.writeFileSync(work, JSON.stringify({
  version: 1, name: 'loc',
  targets: {
    a: { command: ['sh', '-c', 'echo A-READY-77; exec sleep 600'] },
    b: { command: ['sh', '-c', 'echo B-READY-88; exec sleep 600'] },
  },
  flow: { steps: [{ step: 1, target: 'a', msg: 'start a' }, { step: 2, target: 'b', msg: 'check b' }, { step: 3, target: 'a', msg: 'finish' }] },
}));
const cfg = path.join(dir, 'applications.json');
fs.writeFileSync(cfg, JSON.stringify({ port: 4597, journal: path.join(dir, 'journal'), works: [work] }));
const env = Object.assign({}, process.env, { XDG_STATE_HOME: path.join(E2E, 'config-state'), XDG_CONFIG_HOME: path.join(dir, 'cfg') });
const listed = JSON.parse(execFileSync(BIN, ['locate', 'loc', '--config', cfg, '--socket', SOCK], { encoding: 'utf8', env }));
// the stack's relay has no witness on its PATH: the command names the one built here
for (const t of Object.values(listed.targets)) t.cmd[0] = BIN;
fs.writeFileSync(path.join(dir, 'list.json'), JSON.stringify(listed));
check(listed.steps.length === 3 && Object.keys(listed.targets).join() === 'a,b', 'witness locate lists 3 steps and the targets a, b');

const p = await openPage(PAGES + 'panels/skins/frame.html');
await p.waitFor(`/ready|empty\\./.test(document.getElementById('recv').textContent)`, 15000);
await p.eval(`sessionStorage.clear(); true`);

async function line(text, ms = 400) {
  await p.eval(`document.getElementById('line').focus(); true`);
  await p.send('Input.insertText', { text });
  await p.key('Enter', 'Enter', '\r');
  await wait(ms);
  return p.eval(`(() => { const r = document.getElementById('recv'); return [...r.children].slice(-1).map((d) => d.textContent).join('\\n'); })()`);
}
const xterms = `[...document.querySelectorAll('iframe')].filter(f => (f.src||'').includes('xterm.html'))`;
const screenOf = (i) => `(() => { const f = ${xterms}[${i}]; const d = f && f.contentDocument; const r = d && (d.querySelector('.xterm-rows') || d.querySelector('.xterm-screen')); return r ? r.innerText : ''; })()`;
const heights = `${xterms}.map(f => Math.round(f.getBoundingClientRect().height))`;

console.log('panel locate open: an xterm a target, each running witness pane');
let said = await line('panel locate open locate/list.json', 1500);
check(/loc: 3 step\(s\), 2 terminal\(s\) ── added in line 1: a b/.test(said), 'open says what it added: ' + said);
check((await p.eval(`${xterms}.length`)) === 2, 'two xterms');
const srcs = await p.eval(`${xterms}.map(f => new URL(f.src).searchParams.get('cmd'))`);
check(srcs[0] === `${BIN} pane loc a --config ${cfg} --socket ${SOCK}`, 'the first runs witness pane loc a: ' + srcs[0]);
check(!!(await p.waitFor(`/A-READY-77/.test(${screenOf(0)})`, 30000)), "a's terminal shows a's output (attached to witness-loc+a)");
check(!!(await p.waitFor(`/B-READY-88/.test(${screenOf(1)})`, 30000)), "b's terminal shows b's output");
check(/witness-loc\+a/.test(tmux('list-sessions')) && /witness-loc\+b/.test(tmux('list-sessions')), 'one tmux session a target');

console.log('panel locate pickup');
said = await line('panel locate pickup 2', 800);
check(/^step 2 ── b: check b \(at 1 2\)/.test(said), 'pickup 2 says the step: ' + said);
let h = await p.eval(heights);
check(h[0] < 40 && h[1] > 200, 'a is small, b shown: ' + h.join(' / '));
said = await line('panel locate pickup 3', 800);
h = await p.eval(heights);
check(/step 3 ── a: finish/.test(said) && h[0] > 200 && h[1] < 40, 'pickup 3 (a again): a shown, b small: ' + h.join(' / '));
said = await line('panel locate pickup 7');
check(/no step 7 in the list \(1, 2, 3\)/.test(said), 'a step not in the list is refused: ' + said);

console.log('open again, the list');
said = await line('panel locate open locate/list.json', 800);
check(/all open already/.test(said) && (await p.eval(`${xterms}.length`)) === 2, 'open again adds nothing');
await line('panel locate');
const lines = await p.eval(`[...document.getElementById('recv').children].slice(-4).map(d => d.textContent)`);
check(/^1 a ── start a ── at 1 1(?! \(small)/.test(lines[1]) && /^2 b ── check b ── at 1 2 \(small\)/.test(lines[2]), 'panel locate lists the steps: ' + lines.join(' | '));

const errs = p.logs.filter((l) => /exception|console.error/.test(l));
check(errs.length === 0, 'no JS exceptions' + (errs.length ? ': ' + errs.join(' | ') : ''));
await p.close();
tmux('kill-server');
done();
