// The demo page's stand-in for api.php: the same actions on a made-up family, held in memory.
// test/run.mjs runs the same checks against this and the real api.php, so the two cannot drift apart.
{
const KINDS = ['unwrap', 'eat', 'do', 'made', 'second', 'cause'], CHARMS = ['sixpence', 'thimble', 'ring', 'wishbone', 'anchor', 'horseshoe', 'button'];
const shuffled = a => { a = [...a]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
let n = 0; const id = c => c + (++n).toString(36) + Math.random().toString(36).slice(2, 6);
const no = m => { throw Error(m); };
const str = (v, max) => String(v ?? '').trim().slice(0, max);
const url = u => /^https?:\/\/[^\s<>"]+$/i.test(u) ? u : '';

const seed = {
  Nan: [['Bed socks, the long ones', 'unwrap', '£14', 'Size 5. Any colour but beige.', 1], ['Ginger in syrup', 'eat', '£6', 'The stem ginger in the green jar.'], ['An afternoon sorting the photo tin', 'do', '', 'You write the names on the back, I will remember them.', 1]],
  Grandpa: [['Hand fork with an ash handle', 'second', '£10', 'An old one, sharpened, is better than a new one.', 1], ['Mended bird table', 'made', '', 'The roof came off in the October gale.']],
  Jo: [['Head torch', 'unwrap', '£22', 'Rechargeable. For the dog, mostly.'], ['Good marmalade', 'eat', '£5', 'Thick cut.'], ['A donation to the lifeboats', 'cause', '£10', '']],
  Robin: [['Book of walks with pubs in it', 'unwrap', '£12', 'Our half of the country, please.', 1], ['Cooking lesson: your dal', 'do', '', 'I bring the onions.']],
  Sam: [['Bike lights', 'unwrap', '£25', 'USB ones.'], ['Fingerless gloves', 'made', '', 'Dark green if there is wool.', 1]],
  Alex: [['Surprise from a charity shop', 'second', '£5', 'The odder the better.', 1], ['Chilli chocolate', 'eat', '£4', '']],
};
const p = { title: 'Christmas 2027', date: '2027-11-21', budget: 'about £25', people: {}, items: {}, comments: {}, asks: {}, bars: [], draw: null, charms: {} };
for (const [name, wishes] of Object.entries(seed)) {
  const o = name.toLowerCase();
  p.people[o] = { name, email: o + '@example.com', password: 'pudding-' + o, tokens: ['demo-' + o], seen: Date.now() / 1000 - 86400 * o.length, stirred: name !== 'Robin', surprise: false };
  for (const [title, kind, price, note, love] of wishes) p.items[id('i')] = { title, url: '', image: '', price, note, kind, love: !!love, owner: o, added: Date.now() / 1000 - 86400 * n, by: '', gone: false };
}
const about = (t, by, text, hidden) => p.comments[id('c')] = { item: Object.keys(p.items).find(i => p.items[i].title === t), by, text, at: Date.now() / 1000 - 40000, hidden };
about('Head torch', 'sam', 'The outdoor shop in town has these at half price until New Year.', true); about('Mended bird table', 'nan', 'The old roof is still in the shed.', false);
p.organiser = 'robin'; p.bars = [['grandpa', 'nan']];

const hasWish = me => p.people[me].surprise || Object.values(p.items).some(x => x.owner === me && !x.gone);
const keepStirred = me => { if (!p.draw && !hasWish(me)) p.people[me].stirred = false; };
function draw(ids) {
  const bad = new Set(p.bars.flatMap(([a, b]) => [a + b, b + a]));
  for (let t = 0; t < 5000; t++) { const to = shuffled(ids); if (ids.every((a, i) => a !== to[i] && !bad.has(a + to[i]))) return Object.fromEntries(ids.map((a, i) => [a, to[i]])); }
  return null;
}
function view(me) {
  const boss = p.organiser === me;
  return {
    title: p.title, date: p.date, budget: p.budget, me, organiser: boss, organiserName: p.people[p.organiser].name,
    people: Object.entries(p.people).map(([id, x]) => ({ id, name: x.name, stirred: x.stirred, surprise: x.surprise, ...(boss && { email: x.email, seen: x.seen }) })),
    items: Object.entries(p.items).filter(([, x]) => !(x.owner === me && x.gone)).map(([id, { by, gone, ...x }]) => x.owner === me ? { id, ...x } : { id, ...x, gone, taken: by === '' ? '' : by === me ? 'me' : 'someone' }),
    comments: Object.entries(p.comments).filter(([, x]) => !x.hidden || p.items[x.item].owner !== me).map(([id, x]) => ({ id, ...x })), version: '1.0',
    asks: Object.entries(p.asks).filter(([, x]) => x.to === me || x.from === me).map(([id, x]) => ({ id, q: x.q, a: x.a, mine: x.from === me })),
    drawn: !!p.draw, drew: p.draw?.[me] ?? null, charm: p.charms[me] ?? null, ...(boss && { bars: p.bars }),
  };
}
let mailed = null;
const letter = i => { const x = p.people[i]; x.email || no(`There is no email address for ${x.name}.`); ((mailed ??= {}).ok ??= []).push(x.name); };
const good = v => typeof v === 'string' && v.length >= 8 ? v : no('A password needs at least 8 characters.');
const identity = (d, but) => {
  const name = str(d.name, 40) || no('Who is it?'), email = str(d.email, 200);
  if (email && !/^\S+@\S+\.\S+$/.test(email)) no('That email address does not look right.');
  for (const [i, x] of Object.entries(p.people)) if (i !== but) {
    if (x.name.toLowerCase() === name.toLowerCase()) no(`There is already a ${name}. Two of the same name is how lists get mixed up.`);
    if (email && x.email.toLowerCase() === email.toLowerCase()) no(`${x.name} already has that email address.`);
  }
  return [name, email];
};
function act(me, action, d) {
  const boss = () => p.organiser === me || no('Only the administrator can do that.');
  const undrawn = () => p.draw && no('The names are already drawn. Put them back in the bowl first.');
  const item = own => { const x = p.items[d.id]; if (!x || (x.owner === me) !== own) no('That wish is no longer there.'); return x; };
  const acts = {
    state() {},
    wish() {
      const w = { title: str(d.title, 200), url: url(str(d.url, 2000)), image: url(str(d.image, 2000)), price: str(d.price, 40), note: str(d.note, 1000), kind: KINDS.includes(d.kind) ? d.kind : 'unwrap', love: d.love === true };
      w.title || no('Give the wish a name.');
      if (d.id && d.image === item(true).image) w.image = d.image;
      if (d.photo) w.image = d.photo;
      if (d.id) Object.assign(item(true), w); else p.items[id('i')] = { ...w, owner: me, added: Math.floor(Date.now() / 1000), by: '', gone: false };
    },
    unwish() { const x = item(true); if (x.by) x.gone = true; else delete p.items[d.id]; keepStirred(me); },
    surprise() { p.people[me].surprise = d.on === true; keepStirred(me); },
    stir() { hasWish(me) || no('Make a wish first: nobody can stir with an empty list.'); p.people[me].stirred = true; },
    take() { const x = item(false); if (x.by && x.by !== me) no('Someone else has just taken that one.'); x.by = d.on === true ? me : ''; if (!x.by && x.gone) delete p.items[d.id]; },
    ask() { p.draw || no('You can ask once the names are drawn.'); const q = str(d.q, 500) || no('Write a question first.'); p.asks[id('q')] = { to: p.draw[me], from: me, q, a: '' }; },
    answer() { p.asks[d.id]?.to === me || no('That question is no longer there.'); p.asks[d.id].a = str(d.a, 1000); },
    settings() { boss(); p.title = str(d.title, 80) || p.title; if (/^\d{4}-\d\d-\d\d$/.test(d.date)) p.date = d.date; p.budget = str(d.budget, 40); },
    person() {
      boss(); undrawn(); const [name, email] = identity(d), password = good(d.password), i = id('p');
      p.people[i] = { name, email, password, tokens: [], seen: 0, stirred: false, surprise: false };
      if (d.mail === true) letter(i);
    },
    edit() {
      boss(); const x = p.people[d.id] || no('That person is no longer here.'), [name, email] = identity(d, d.id); Object.assign(x, { name, email });
      if (d.password) { d.id === me && no('Change your own password under Your password.'); x.password = good(d.password); x.tokens = ['demo-' + d.id]; if (d.mail === true) letter(d.id); }
    },
    mail() { boss(); if (!Array.isArray(d.to) || !d.to.length || !str(d.subject, 150) || !str(d.body, 5000)) no('Choose who it is for, and write a subject and a message.'); d.to.forEach(letter); },
    password() { d.old === p.people[me].password || no('Your present password is not right.'); p.people[me].password = good(d.new); },
    comment() {
      const x = p.items[d.id] || no('That wish is no longer there.'), text = str(d.text, 500) || no('Write something first.');
      p.comments[id('c')] = { item: d.id, by: me, text, at: Math.floor(Date.now() / 1000), hidden: x.owner !== me && d.hidden !== false };
    },
    uncomment() { p.comments[d.id]?.by === me || no('That comment is no longer there.'); delete p.comments[d.id];
    },
    unperson() {
      boss(); undrawn(); if (!p.people[d.id] || d.id === me) no('That person cannot be removed.');
      delete p.people[d.id]; p.bars = p.bars.filter(b => !b.includes(d.id));
      for (const [i, x] of Object.entries(p.items)) { if (x.by === d.id) x.by = ''; if (x.owner === d.id || (x.gone && !x.by)) delete p.items[i]; }
    },
    bar() {
      boss(); undrawn(); if (!p.people[d.a] || !p.people[d.b] || d.a === d.b) no('Choose two different people.');
      const pair = [d.a, d.b].sort(), rest = p.bars.filter(b => b.join() !== pair.join());
      p.bars = rest.length < p.bars.length ? rest : [...rest, pair];
    },
    draw() {
      boss(); undrawn(); const ids = Object.keys(p.people);
      if (ids.length < 3) no('You need at least three people for a secret.');
      if (d.anyway !== true && ids.some(i => !p.people[i].stirred)) no('Not everyone has stirred yet.');
      p.draw = draw(ids) || no('No draw is possible with those pairs kept apart. Lift one and try again.');
      let c = []; while (c.length < ids.length) c = [...c, ...shuffled(CHARMS)];
      p.charms = Object.fromEntries(ids.map((x, i) => [x, c[i]]));
    },
    undraw() { boss(); p.draw = null; p.charms = {}; p.asks = {}; },
  };
  (Object.hasOwn(acts, action) ? acts[action] : () => no('Unknown action.'))();
}
globalThis.stirupDemo = {
  start: 'demo-robin',
  people: () => Object.values(p.people).map(x => { x.tokens[0] ??= 'demo-' + id('t'); return { name: x.name, token: x.tokens[0] }; }),
  async call(token, action, data = {}) {
    if (action === 'login') {
      const w = str(data.who, 200).toLowerCase(), x = Object.values(p.people).find(x => w && (x.name.toLowerCase() === w || x.email.toLowerCase() === w));
      if (x?.password !== data.password || !x) no('That name and password do not match. Your administrator can give you a new password.');
      const t = 'demo-' + id('t'); x.tokens.push(t); return { token: t };
    }
    const me = Object.keys(p.people).find(i => p.people[i].tokens.includes(token)) || no('Please log in.');
    mailed = null; act(me, action, data);
    for (const [i, c] of Object.entries(p.comments)) if (!p.items[c.item] || !p.people[c.by]) delete p.comments[i];
    return JSON.parse(JSON.stringify({ ...view(me), ...(mailed && { mailed }) }));
  },
};
}
