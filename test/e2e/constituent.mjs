// test/e2e/constituent.mjs -- the settings files' table (D-constituent) in a frame: `cons` adds the constituent
// panel (tezcatl's shipped rows, from the relay); `cons add` a file of the stack's XDG config; `cons look` asks the
// intent constituent.look through an input panel; `cons open` refuses a row not editable and the relay refuses its
// write; `cons view` opens it read only; `cons edit … edit true` allows it; `cons open` of a shipped default makes a
// copy of one's own at its place. Everything under $E2E_DIR (the stack gives the relay XDG directories of its own).
import { openPage, PAGES, check, done } from './cdp.mjs';
import fs from 'node:fs';
import path from 'node:path';

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const E2E = process.env.E2E_DIR || path.join(process.env.TMPDIR || '/tmp', 'tezcatl-e2e');
const RELAY = 'http://127.0.0.1:' + (process.env.RELAY_PORT || '4101');
const xdg = path.join(E2E, 'xdg-config');
const mine = path.join(E2E, 'config', 'constituent.json');
fs.rmSync(path.join(xdg, 'tool'), { recursive: true, force: true });
fs.rmSync(path.join(xdg, 'tezcatl'), { recursive: true, force: true });
fs.rmSync(mine, { force: true });
fs.mkdirSync(path.join(xdg, 'tool'), { recursive: true });
fs.writeFileSync(path.join(xdg, 'tool', 'rc'), 'set x\n');

const p = await openPage(PAGES + 'panels/skins/frame.html');
await p.waitFor(`/ready|empty\\./.test(document.getElementById('recv').textContent)`, 15000);
const line = async (text, ms = 900) => {
  await p.eval(`document.getElementById('line').focus(); true`);
  await p.send('Input.insertText', { text });
  await p.key('Enter', 'Enter', '\r');
  await wait(ms);
};
const recv = () => p.eval(`document.getElementById('recv').textContent`);
const last = async (re) => { const t = await recv(); return re.test(t.slice(-600)); };
const F = (role) => `[...document.querySelectorAll('iframe')].find(f => { try { return f.contentWindow.Tezcatl.bus.self.role === ${JSON.stringify(role)}; } catch (_) { return false; } })`;
const relay = (route, opts) => p.eval(`fetch(${JSON.stringify(RELAY + route)}, ${JSON.stringify(opts || {})}).then(async r => r.status + ' ' + await r.text())`);

// the intents run in an input panel
await line('skin add 1 input', 1500);

await line('cons', 2500);
check(await last(/constituent panel added/), 'cons adds the constituent panel');
const ids = () => p.eval(`(() => { const f = [...document.querySelectorAll('iframe')].find(f => /kind=constituent/.test(f.src)); return f ? f.contentDocument.body.textContent : ''; })()`);
check(/tezcatl\.config/.test(await ids()) && /tezcatl\.local_env/.test(await ids()), 'the table shows tezcatl\'s shipped rows');

await line('cons add $XDG_CONFIG_HOME/tool/rc', 1500);
check(await last(/cons add ── tool\.rc/), 'cons add makes the row tool.rc');
check(/tool\.rc/.test(await ids()), 'the panel is read again: tool.rc in it');
check(JSON.parse(fs.readFileSync(mine, 'utf8')).rows.some((r) => r.id === 'tool.rc' && r.edit === false), 'the row is in the person\'s table, not editable');

await line('cons look tool.rc 9', 1500);
check(await last(/cons look ── tool\.rc edit: false/), 'cons look asks the intent: edit false');
await line('cons look tool.rc xdg', 1500);
check(await last(/\$XDG_CONFIG_HOME\/tool\/rc/), 'cons look xdg: the path from the XDG directory');

await line('cons open tool.rc', 1500);
check(await last(/not editable/), 'cons open refuses a row not editable');
check(/^403 /.test(await relay('/fs/write?path=' + encodeURIComponent('~cons/tool.rc/rc'), { method: 'PUT', body: 'no\n' })), 'the relay refuses its write (403)');
check(fs.readFileSync(path.join(xdg, 'tool', 'rc'), 'utf8') === 'set x\n', 'the file is as it was');

await line('cons view tool.rc', 3000);
check(await last(/cons view ── tool\.rc .*read only/), 'cons view opens it read only');
const viewer = `[...document.querySelectorAll('iframe')].find(f => /path=%7Econs%2Ftool\\.rc|path=~cons\\/tool\\.rc/.test(f.src))`;
check(await p.eval(`(() => { const f = ${viewer}; return !!f && /set x/.test(f.contentDocument.body.textContent); })()`), 'the code_editor shows the file');
check(await p.eval(`(() => { const f = ${viewer}; const ro = f && f.contentDocument.getElementById('ro'); return !!ro && !ro.hidden; })()`), 'that code_editor is read only');

await line('cons edit tool.rc edit true', 1500);
check(await last(/cons edit ── tool\.rc edit = true/), 'cons edit tool.rc edit true');
check(/^200 /.test(await relay('/fs/write?path=' + encodeURIComponent('~cons/tool.rc/rc'), { method: 'PUT', body: 'set y\n' })), 'now the relay writes it');
check(fs.readFileSync(path.join(xdg, 'tool', 'rc'), 'utf8') === 'set y\n', 'written at its place');
await line('cons open tool.rc', 2500);
check(await last(/cons open ── tool\.rc|to the code_editor that has it/), 'cons open opens it');

// a shipped default: a copy of one's own at its place, then opened
check(!fs.existsSync(path.join(xdg, 'tezcatl', 'config.json')), 'no config.json of one\'s own yet');
await line('cons open tezcatl.config', 3000);
check(await last(/cons open ── tezcatl\.config/), 'cons open tezcatl.config');
check(fs.existsSync(path.join(xdg, 'tezcatl', 'config.json')), 'the shipped config.json copied to its place');

// cons edit with no value: the cell's text in a code_vi_minimum, :m sends it back to the frame
const st = () => p.eval(`JSON.stringify(window.frameSkin.state())`).then(JSON.parse);
const placeOf = async (panel) => { const s = await st(); for (let c = 0; c < s.columns.length; c++) for (let r = 0; r < s.columns[c].length; r++) if (s.columns[c][r][0] === panel) return String(c + 1) + String(r + 1); return null; };
const fdoc = (pl) => `window.frameSkin.frameAt(${JSON.stringify(pl)}).contentDocument`;
await line('cons edit tool.rc desc', 1500);
check(await p.waitFor(`JSON.stringify(window.frameSkin.state()).includes('code_vi_minimum')`, 10000), 'cons edit with no value: a code_vi_minimum added');
const mp = await placeOf('code_vi_minimum');
await p.waitFor(`${fdoc(mp)} && ${fdoc(mp)}.querySelector('.cm-content')`, 10000);
const mview = `(() => { const c = ${fdoc(mp)}.querySelector('.cm-content'); return (c.cmView && c.cmView.view) || (c.cmTile && c.cmTile.view); })()`;
await wait(500);
check(await p.eval(`${mview}.state.doc.toString() === ''`), '...holding the cell\'s text (empty)');
await p.eval(`(() => { const v = ${mview}; v.dispatch({ changes: { from: 0, to: v.state.doc.length, insert: 'my tool, edited here' } }); v.focus(); return true; })()`);
await p.key('Escape', 'Escape');
for (const ch of ':m') { await p.send('Input.dispatchKeyEvent', { type: 'keyDown', key: ch, text: ch }); await p.send('Input.dispatchKeyEvent', { type: 'keyUp', key: ch }); }
await p.key('Enter', 'Enter', '\r');
await wait(1500);
check(JSON.parse(fs.readFileSync(mine, 'utf8')).rows.some((r) => r.id === 'tool.rc' && r.desc === 'my tool, edited here'), ':m: the cell changed in the person\'s table');
check(await last(/cons edit ── tool\.rc desc = my tool, edited here/), '...and said');

await line('cons look nope 1', 1500);
check(await last(/! cons look ── .*no constituent/), 'an unknown id is said');
await line('cons frob', 800);
check(await last(/! cons \//) && !(await last(/not a command/)), 'a bad cons line is answered once, not handed to skin');

done();
