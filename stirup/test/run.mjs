// The rules, checked against both back ends: api.php (over HTTP) and the demo's stand-in.   node stirup/test/run.mjs
import { spawn, execFileSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import assert from 'node:assert/strict';

const site = new URL('../site/', import.meta.url).pathname;
const dir = mkdtempSync(join(tmpdir(), 'stirup-')), env = { ...process.env, STIRUP_DATA: dir, PHP_CLI_SERVER_WORKERS: '8' }, port = 8219;
const php = spawn('php', ['-S', `127.0.0.1:${port}`, '-t', site], { env, stdio: 'ignore' });
const http = async (token, action, data = {}) => {
  const r = await fetch(`http://127.0.0.1:${port}/api.php`, { method: 'POST', body: JSON.stringify({ ...data, token, action }) });
  const j = await r.json(); if (!r.ok) throw Error(j.error); return j;
};
const fails = (p, re) => assert.rejects(p, re);

const PIC = 'data:image/jpeg;base64,' + execFileSync('php', ['-r', '$i=imagecreatetruecolor(9,9);imagejpeg($i);']).toString('base64');

async function rules(call, boss, words) {
  const S = (t, a, d) => call(t, a, d);
  let s = await S(boss, 'state');
  const enter = async who => (await call('', 'login', { who, password: words(who) })).token;
  const tok = {}; for (const p of s.people) tok[p.name] = await enter(p.name);
  const pid = Object.fromEntries(s.people.map(p => [p.name, p.id]));
  const [Nan, Jo, Sam] = [tok.Nan, tok.Jo, tok.Sam];
  // links and organiser powers stay with the organiser
  const v = await S(Jo, 'state');
  assert(!/token|hash|session|@|password/.test(JSON.stringify(v)) && !('bars' in v));
  for (const a of ['draw', 'undraw', 'person', 'unperson', 'bar', 'settings', 'edit', 'mail']) await fails(S(Jo, a, { name: 'X' }), /Only the administrator/);
  for (const t of ['', '0'.repeat(32), null]) await fails(S(t, 'state'), /log in/);
  await fails(S('', 'login', { who: 'Jo', password: 'wrong' }), /do not match/); await fails(S('', 'login', { who: '', password: '' }), /do not match/);
  // passwords: people change their own, the administrator sets anyone else's
  await fails(S(Jo, 'password', { old: 'nope', new: 'long enough' }), /not right/); await fails(S(Jo, 'password', { old: words('Jo'), new: 'short' }), /8 characters/);
  await S(Jo, 'password', { old: words('Jo'), new: 'plum duff 9' }); await S(Jo, 'state');
  await fails(S('', 'login', { who: 'Jo', password: words('Jo') }), /do not match/); await S('', 'login', { who: 'JO', password: 'plum duff 9' });
  s = await S(boss, 'edit', { id: pid.Jo, name: 'Jo', email: 'jo@example.com', password: 'brandy butter', mail: true }); assert.deepEqual(s.mailed, { ok: ['Jo'] });
  tok.Jo = (await S('', 'login', { who: 'jo@example.com', password: 'brandy butter' })).token;
  await fails(S(boss, 'edit', { id: pid.Nan, name: 'Nan', email: 'JO@example.com' }), /already has that email/);
  s = await S(boss, 'mail', { to: [pid.Jo], subject: 'Stir!', body: 'Soon' }); assert.deepEqual(s.mailed, { ok: ['Jo'] });
  await rulesOfLists(S, boss, tok, pid);
}
async function rulesOfLists(S, boss, tok, pid) {
  let s; const [Nan, Jo, Sam] = [tok.Nan, tok.Jo, tok.Sam];
  const add = async name => { await S(boss, 'person', { name, password: 'pip pip pip' }); const token = (await S('', 'login', { who: name, password: 'pip pip pip' })).token; return { ...(await S(boss, 'state')).people.find(p => p.name === name), token }; };
  await fails(S(boss, 'person', { name: 'nan', password: 'x'.repeat(9) }), /already a nan/);
  // a wish always lands on the wisher's own list, whatever the request says
  s = await S(Jo, 'wish', { title: ' Kite <b> ', owner: pid.Nan, kind: 'nonsense', url: 'javascript:alert(1)' });
  const kite = s.items.find(i => i.title === 'Kite <b>');
  assert.equal(kite.owner, pid.Jo); assert.equal(kite.kind, 'unwrap'); assert.equal(kite.url, '');
  await fails(S(Nan, 'wish', { id: kite.id, title: 'mine now' }), /no longer there/);
  await fails(S(Nan, 'unwish', { id: kite.id }), /no longer there/);
  // taking: seen by others, never by the owner, even after they delete it
  await S(Nan, 'take', { id: kite.id, on: true });
  await fails(S(Sam, 'take', { id: kite.id, on: true }), /Someone else/);
  await fails(S(Jo, 'take', { id: kite.id, on: true }), /no longer there/);
  const see = async t => (await S(t, 'state')).items.find(i => i.id === kite.id);
  assert.equal((await see(Nan)).taken, 'me'); assert.equal((await see(Sam)).taken, 'someone');
  const own = await see(Jo); assert(!('taken' in own) && !('gone' in own) && !('by' in own));
  assert(!('by' in await see(Sam)));
  // comments: hidden from the wisher unless you say otherwise, and only yours to delete
  await S(Nan, 'comment', { id: kite.id, text: 'I saw a red one' }); await S(Sam, 'comment', { id: kite.id, text: 'Which size?', hidden: false }); await S(Jo, 'comment', { id: kite.id, text: 'Big', hidden: true });
  const said = async t => (await S(t, 'state')).comments.filter(c => c.item === kite.id).map(c => c.text);
  assert.deepEqual(await said(Jo), ['Which size?', 'Big']); assert.deepEqual(await said(Sam), ['I saw a red one', 'Which size?', 'Big']);
  const red = (await S(Nan, 'state')).comments.find(c => c.text === 'I saw a red one'); await fails(S(Sam, 'uncomment', { id: red.id }), /no longer there/); await S(Nan, 'uncomment', { id: red.id }); assert.equal((await said(Sam)).length, 2);
  // an edit that sends the picture back unchanged keeps it
  s = await S(Jo, 'wish', { id: kite.id, title: 'Kite <b>', photo: PIC }); const pic = s.items.find(i => i.id === kite.id).image; assert.match(pic, /^(img:|data:)/);
  s = await S(Jo, 'wish', { id: kite.id, title: 'Kite <b>', image: pic }); assert.equal(s.items.find(i => i.id === kite.id).image, pic);
  await S(Jo, 'unwish', { id: kite.id });
  assert.equal(await see(Jo), undefined); assert.equal((await see(Nan)).gone, true);
  await S(Nan, 'take', { id: kite.id, on: false }); assert.equal(await see(Nan), undefined);
  // no stirring on an empty list; emptying it takes the stir back
  const pip = await add('Pip');
  await fails(S(pip.token, 'stir'), /empty list/);
  s = await S(pip.token, 'wish', { title: 'Yo-yo' }); s = await S(pip.token, 'stir');
  const me = x => x.people.find(p => p.id === pip.id);
  assert(me(s).stirred);
  s = await S(pip.token, 'unwish', { id: s.items.find(i => i.title === 'Yo-yo').id }); assert(!me(s).stirred);
  await fails(S(boss, 'draw'), /Not everyone/);
  await fails(S(Jo, 'ask', { q: 'hm?' }), /once the names are drawn/);
  await S(pip.token, 'surprise', { on: true }); await S(pip.token, 'stir');
  for (const t of [...Object.values(tok)]) { if (!(await S(t, 'state')).items.some(i => i.owner === pid[Object.keys(tok).find(k => tok[k] === t)])) await S(t, 'surprise', { on: true }); await S(t, 'stir'); }
  // the draw: a permutation, no fixed points, barred pairs apart, and each person learns only their own
  s = await S(boss, 'state');
  if (!s.bars.length) await S(boss, 'bar', { a: pid.Nan, b: pid.Grandpa });
  const seen = new Set();
  for (let r = 0; r < 25; r++) {
    s = await S(boss, 'draw');
    const key = p => tok[p.name] ?? pip.token, all = await Promise.all(s.people.map(p => S(key(p), 'state'))), to = Object.fromEntries(all.map(x => [x.me, x.drew]));
    assert.equal(new Set(Object.values(to)).size, s.people.length);
    for (const [a, b] of Object.entries(to)) { assert.notEqual(a, b); assert.notEqual([a, b].sort().join(), [pid.Nan, pid.Grandpa].sort().join()); }
    seen.add(JSON.stringify(to));
    if (r < 24) await S(boss, 'undraw');
    else {
      await fails(S(boss, 'draw'), /already drawn/); await fails(S(boss, 'unperson', { id: pip.id }), /already drawn/);
      // questions reach the right person without saying who asked
      const n = all.find(x => x.me === pid.Nan), target = s.people.find(p => p.id === n.drew);
      await S(Nan, 'ask', { q: 'Shoe size?' });
      const got = await S(key(target), 'state'); assert.deepEqual(Object.keys(got.asks[0]).sort(), ['a', 'id', 'mine', 'q']); assert.equal(got.asks[0].mine, false);
      await fails(S(Nan, 'answer', { id: got.asks[0].id, a: 'x' }), /no longer there/);
      await S(key(target), 'answer', { id: got.asks[0].id, a: 'Six' });
      assert.equal((await S(Nan, 'state')).asks.find(a => a.mine).a, 'Six');
      const other = s.people.find(p => p.id !== n.drew && p.name !== 'Nan'); assert.equal((await S(key(other), 'state')).asks.length, 0);
    }
  }
  assert(seen.size > 15, 'draws should differ');
  await S(boss, 'undraw');
  // impossible draws are refused, not fudged
  s = await S(boss, 'state');
  for (const p of s.people) if (p.id !== pid.Nan && !s.bars.some(b => b.includes(p.id) && b.includes(pid.Nan))) await S(boss, 'bar', { a: pid.Nan, b: p.id });
  await fails(S(boss, 'draw'), /No draw is possible/);
  s = await S(boss, 'unperson', { id: pip.id }); assert(!s.people.some(p => p.name === 'Pip'));
}

try {
  for (let i = 0; i < 50; i++) { try { await fetch(`http://127.0.0.1:${port}/api.php`); break; } catch { await new Promise(r => setTimeout(r, 100)); } }
  const boss0 = execFileSync('php', [join(site, 'api.php'), 'create', 'Test', 'Robin', 'robin@example.com', '2027'], { env }).toString().trim(), bossPw = boss0;
  const boss = (await http('', 'login', { who: 'robin', password: bossPw })).token;
  assert.equal((await http(boss, 'state')).date, '2027-11-21');
  for (const name of ['Nan', 'Grandpa', 'Jo', 'Sam', 'Alex']) await http(boss, 'person', { name, password: 'pudding-' + name });
  await rules(http, boss, n => n === 'Robin' ? bossPw : 'pudding-' + n); console.log('api.php: rules hold');
  // simultaneous writers lose nothing
  assert.equal(readdirSync(dir).filter(x => x.endsWith('.jpg')).length, 0, 'unused pictures are cleared away');
  await fails(http(boss, 'wish', { title: 'x', photo: 'data:image/jpeg;base64,' + btoa('<?php') }), /could not be used/);
  const letters = readFileSync(join(dir, 'mail.log'), 'utf8'); assert(letters.includes('brandy butter') && letters.includes('"reply":"robin@example.com"'));
  for (let i = 0; i < 10; i++) await fails(http('', 'login', { who: 'Sam', password: 'guess' }), /do not match/);
  await fails(http('', 'login', { who: 'Sam', password: 'pudding-Sam' }), /Too many/);
  const ver = f => readFileSync(new URL(f, import.meta.url), 'utf8').match(/(?:VERSION = |"version": |version: )['"]([\d.]+)/)[1];
  assert.equal(new Set(['../site/api.php', '../site/index.html', '../extension/manifest.json', './demo.js'].map(ver)).size, 1, 'one version number everywhere');
  const f = join(dir, 'pudding.json');
  await Promise.all(Array.from({ length: 150 }, (_, i) => http(boss, 'wish', { title: 'w' + i })));
  assert.equal(JSON.parse(readFileSync(f)).items && Object.values(JSON.parse(readFileSync(f)).items).filter(i => /^w\d/.test(i.title)).length, 150);
  await import('./demo.js'); await rules((t, a, d) => stirupDemo.call(t, a, d), stirupDemo.start, n => 'pudding-' + n.toLowerCase()); console.log('demo.js: rules hold');
} finally { php.kill(); }
