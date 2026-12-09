// test/e2e/frame_xterm_focus.mjs -- a pty panel (xterm) takes the keyboard when the frame's focus moves to
// it, without a click. The keyboard goes to xterm's own hidden textarea, which only term.focus() reaches;
// focusing the container does not. So moving the frame's focus onto the xterm (a line of the dock's
// navigation: focus a place, then Enter on the empty input line enters it) must leave the terminal ready to
// type -- it used to stay deaf until clicked.
import { openPage, PAGES, check, done } from './cdp.mjs';
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const p = await openPage(PAGES + 'panels/skins/frame.html');
await p.waitFor(`/ready|empty\\./.test(document.getElementById('recv').textContent)`, 15000);
await p.eval(`sessionStorage.clear(); true`);

async function line(text) {
  await p.eval(`document.getElementById('line').focus(); true`);
  await p.send('Input.insertText', { text });
  await p.key('Enter', 'Enter', '\r');
  await wait(300);
  return p.eval(`(() => { const r = document.getElementById('recv'); return [...r.children].slice(-1).map((d) => d.textContent).join('\\n'); })()`);
}
const xtermFrame = `[...document.querySelectorAll('iframe')].find(f => (f.src||'').includes('xterm.html'))`;
const active = `(() => { const d = ${xtermFrame} && ${xtermFrame}.contentDocument; const a = d && d.activeElement; return a ? (a.className || a.tagName) : 'none'; })()`;
const screen = `(() => { const d = ${xtermFrame}.contentDocument; const r = d.querySelector('.xterm-rows') || d.querySelector('.xterm-screen'); return r ? r.innerText : ''; })()`;

console.log('skin add xterm, then move the focus away and back (no click)');
await line('skin add xterm');
check(await p.eval(`!!(${xtermFrame})`), 'skin add xterm places the pty panel');
// it connects to a PTY (a shell); wait until the terminal has drawn something
check(!!(await p.waitFor(`${xtermFrame}.contentDocument.querySelector('.xterm') && /\\S/.test(${screen})`, 30000)), 'the terminal connects and draws');

// leave the panel: put the keyboard on the dock's input line
await p.eval(`document.getElementById('line').focus(); true`);
await wait(200);
// come back to it as the dock does: Enter on the empty input line enters the focused panel
await p.eval(`document.getElementById('line').focus(); true`);
await p.key('Enter', 'Enter', '\r');
await wait(500);
check(/xterm-helper-textarea/.test(await p.eval(active)), 'entering the xterm focuses its hidden textarea (the keyboard target): ' + await p.eval(active));

// and typing reaches the PTY without a click: the shell echoes it
await p.send('Input.insertText', { text: 'echo zzqq77' });
await p.key('Enter', 'Enter', '\r');
check(!!(await p.waitFor(`/zzqq77/.test(${screen})`, 8000)), 'a typed line reaches the shell (echoed in the terminal), no click');

const errs = p.logs.filter((l) => /exception|console.error/.test(l));
check(errs.length === 0, 'no JS exceptions' + (errs.length ? ': ' + errs.join(' | ') : ''));
await p.close();
done();
