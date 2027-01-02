'use strict';
// Sea-lly Games. The host page (?host=1, inside the Android app) owns the game state and runs all rules.
// Other phones poll /api/state and post actions to /api/action; the Java server only relays + stores the board.
const $ = s => document.querySelector(s);
const IS_HOST = new URLSearchParams(location.search).has('host');
const rid = () => Math.random().toString(36).slice(2, 10);
const ls = {
  get(k, d) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} },
};
// Online (https, hosted on Vercel): every call carries a room code so many families can play at once.
// The Android app's local server is plain http and ignores it.
const ONLINE = location.protocol === 'https:';
const ROOM = (new URLSearchParams(location.search).get('r') || (IS_HOST ? ls.get('room') || (() => {
  const r = Array.from({ length: 5 }, () => 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'[Math.random() * 31 | 0]).join(''); ls.set('room', r); return r;
})() : '')).toUpperCase();
const api = (p, o) => fetch('/api/' + p + (p.includes('?') ? '&' : '?') + 'r=' + ROOM, { cache: 'no-store', ...o });
const DEV = IS_HOST ? 'host' : (ls.get('dev') || (() => { const d = rid(); ls.set('dev', d); return d; })());
const sleep = ms => new Promise(r => setTimeout(r, ms));
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const shuffle = a => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.random() * (i + 1) | 0; [a[i], a[j]] = [a[j], a[i]]; } return a; };
const norm = s => String(s).toLowerCase().replace(/[^a-z0-9 ]/g, '').trim().replace(/^(a|an|the) /, '').replace(/s?\s+|s$/g, '');
const isTruth = (p, t) => [p.a, ...p.alts].some(x => norm(x) === norm(t));

const GAMES = {
  trivia: { name: 'Brain Splash Trivia', icon: '🧠', blurb: '8 questions · pick a category' },
  speed: { name: 'Speed Splash', icon: '⚡', blurb: 'Race to the right answer · faster = more points' },
  bluff: { name: 'Big Fat Fibs', icon: '🤥', blurb: 'Write fake answers, sniff out the truth' },
  tap: { name: 'Octo-Tap', icon: '🐙', blurb: '5 rounds of lightning reflexes' },
};
const ROUNDS = { trivia: 8, speed: 10, bluff: 4, tap: 5 };
const SPEED_MS = 20000; // answer window per question in Speed Splash
// Kahoot-style: a correct answer is worth 1000 at 0 s, sliding to 500 at the buzzer.
const speedPts = ms => Math.round((1000 - 500 * Math.min(ms, SPEED_MS) / SPEED_MS) / 10) * 10;
for (const [k, m] of Object.entries(MODS)) GAMES[k] = { name: m.name, icon: m.icon, blurb: m.blurb, strategy: true };
const EMOJIS = ['🦄', '🐙', '🦈', '🐢', '🦩', '🍍', '🥥', '🌴', '🦀', '🐬', '🏴‍☠️', '🍕', '🤖', '🦖', '🐸', '🌮'];
const TAPS = {
  green: 'Tap the moment the screen turns <b class="gr">GREEN</b>!',
  octo: 'Sea creatures will pop up. Tap ONLY for the <b>🐙</b>!',
  word: 'Words will flash. Tap ONLY when it says <b>TAP</b>!',
};

let S = null, ver = -1, server = true;
const L = { sub: null, passOk: '', sent: {}, tapping: false, emo: null, ipIdx: 0, ips: [], port: 8080, online: true, joining: 0, cur: null };

// ---------------- engine (runs on host only) ----------------
const emptyBoard = () => ({ p: {}, h: [], used: [] });
const bump = () => { S.k++; };
// Seated players for the current game: humans who were there at the start, plus any robots.
const gp = () => { const g = S && S.game; return g && g.seats ? S.players.filter(p => g.seats.includes(p.id)).concat(g.bots || []) : S.players; };
const pname = id => { const p = gp().find(p => p.id === id); return p ? p.emoji + ' ' + p.name : '👻'; };
const addScore = (pid, n) => { S.scores[pid] = (S.scores[pid] || 0) + n; };

function needs() {
  if (!S || S.phase !== 'game') return [];
  const g = S.game;
  if (MODS[g.type]) return MODS[g.type].needs(g);
  const done = ({ 'trivia:ask': g.ans, 'speed:ask': g.ans, 'bluff:write': g.fakes, 'bluff:pick': g.picks, 'tap:play': g.res })[g.type + ':' + g.stage];
  return done ? gp().filter(p => !(p.id in done)) : [];
}

function apply(a) {
  const pl = S.players;
  if (a.t === 'join') {
    const name = String(a.name || '').trim().slice(0, 14), emoji = String(a.emoji || '🙂').slice(0, 8);
    if (!name || !a.pid) return;
    const same = pl.find(p => p.id === a.pid || p.name.toLowerCase() === name.toLowerCase());
    if (same) Object.assign(same, { name, emoji, dev: a.dev }); // same name = same person rejoining from another phone
    else pl.push({ id: a.pid, name, emoji, dev: a.dev });
    return;
  }
  if (a.t === 'leave') { S.players = pl.filter(p => p.id !== a.pid); if (S.phase === 'game' && !needs().length) advance(true); return; }
  if (a.t === 'bots') { S.bots = Math.max(0, Math.min(3, a.v | 0)); return; }
  if (a.t === 'resetBoard') { // new trip/season: archive the champions, then start a fresh leaderboard
    const B = S.board, top = Object.values(B.p).sort((x, y) => y.pts - x.pts || y.wins - x.wins).slice(0, 3).map(r => [r.emoji + ' ' + r.name, r.pts]);
    S.board = Object.assign(emptyBoard(), { used: B.used, past: (top.length ? [{ t: Date.now(), name: String(a.name || '').trim().slice(0, 30) || 'Past season', top }] : []).concat(B.past || []).slice(0, 30) });
    saveBoard(); return;
  }
  if (a.k !== S.k) return; // stale button press from an earlier screen
  if (a.t === 'start' && S.phase === 'lobby' && GAMES[a.game]) return start(a.game, a.cat);
  if (a.t === 'act' && S.phase === 'game') return act(a.pid, a.v);
  if (a.t === 'force' && S.phase === 'game') return advance(true);
  if (a.t === 'next') return next();
  if (a.t === 'lobby') { S.phase = 'lobby'; S.game = null; bump(); }
}

function start(type, cat) {
  if (!S.players.length) return;
  const used = new Set(S.board.used);
  const fresh = (pool, n) => {
    let f = pool.filter(x => !used.has(x.id));
    if (f.length < n) { const ids = new Set(pool.map(x => x.id)); S.board.used = S.board.used.filter(u => !ids.has(u)); f = pool; }
    f = shuffle(f).slice(0, n);
    S.board.used.push(...f.map(x => x.id));
    return f;
  };
  const g = { type, i: 0, n: ROUNDS[type] };
  const m = MODS[type];
  if (m) {
    const humans = S.players.length, nb = m.fill ? Math.min(8, Math.max(humans + (S.bots || 0), m.fill)) - humans : m.bots ? S.bots || 0 : 0;
    Object.assign(g, { seats: S.players.map(p => p.id), bots: makeBots(Math.max(0, nb)), cat: cat || '' });
    S.game = g; S.scores = {}; S.phase = 'game';
    m.start(g); bump(); return;
  }
  if (type === 'trivia' || type === 'speed') {
    if (!TRIVIA[cat] && cat !== 'mix') cat = 'mix';
    const cats = cat === 'mix' ? Object.keys(TRIVIA) : [cat];
    const pool = cats.flatMap(c => TRIVIA[c].qs.map((r, j) => ({ id: c + j, c, r })));
    g.qs = fresh(pool, g.n).map(({ id, c, r }) => {
      const order = shuffle([0, 1, 2, 3]);
      return { id, cat: c, q: r[0], a: order.map(o => r[1 + o]), c: order.indexOf(0), f: r[5] || '' };
    });
    Object.assign(g, { cat, stage: 'ask', ans: {} });
  } else if (type === 'bluff') {
    g.ps = fresh(BLUFF.map((r, j) => ({ id: 'b' + j, r })), g.n).map(({ r }) => ({ q: r[0], a: r[1], alts: r.slice(2) }));
    Object.assign(g, { stage: 'write', fakes: {}, opts: null, picks: {} });
  } else {
    g.rs = shuffle(['green', 'octo', 'word', 'green', 'octo']);
    Object.assign(g, { stage: 'play', res: {}, pts: null });
  }
  S.game = g; S.scores = {}; S.phase = 'game'; bump();
}

function act(pid, v) {
  const g = S.game;
  if (!gp().some(p => p.id === pid)) return;
  if (MODS[g.type]) {
    const r = MODS[g.type].act(g, pid, v);
    if (!r) return;
    if (r === 'bump') bump();
    if (!needs().length) advance(false);
    return;
  }
  const st = g.type + ':' + g.stage;
  if (st === 'trivia:ask' && !(pid in g.ans)) g.ans[pid] = v | 0;
  else if (st === 'speed:ask' && !(pid in g.ans) && v) g.ans[pid] = { a: v.a | 0, ms: Math.max(0, Math.min(SPEED_MS, Math.round(Number(v.ms) || SPEED_MS))) };
  else if (st === 'bluff:write' && !(pid in g.fakes)) {
    const t = String(v || '').trim().slice(0, 60);
    if (!t || isTruth(g.ps[g.i], t)) return;
    g.fakes[pid] = t;
  } else if (st === 'bluff:pick' && !(pid in g.picks)) {
    const o = g.opts[v];
    if (!o || o.by.includes(pid)) return;
    g.picks[pid] = v | 0;
  } else if (st === 'tap:play' && !(pid in g.res)) {
    const n = Number(v);
    g.res[pid] = n < 0 ? -1 : Math.min(3000, Number.isFinite(n) ? Math.round(n) : 3000);
  } else return;
  if (!needs().length) advance(false);
}

function advance(force) {
  const g = S.game, add = addScore;
  if (MODS[g.type]) { if (MODS[g.type].advance(g, force)) bump(); return; }
  const st = g.type + ':' + g.stage;
  if (st === 'trivia:ask') {
    const q = g.qs[g.i];
    for (const pid in g.ans) if (g.ans[pid] === q.c) add(pid, 100);
    g.stage = 'reveal';
  } else if (st === 'speed:ask') {
    const q = g.qs[g.i];
    g.pts = {};
    for (const [pid, x] of Object.entries(g.ans)) if (x.a === q.c) { g.pts[pid] = speedPts(x.ms); add(pid, g.pts[pid]); }
    g.stage = 'reveal';
  } else if (st === 'bluff:write') {
    const m = new Map();
    for (const [pid, t] of Object.entries(g.fakes)) { const k = norm(t); if (m.has(k)) m.get(k).by.push(pid); else m.set(k, { t, by: [pid] }); }
    g.opts = shuffle([...m.values(), { t: g.ps[g.i].a, by: [], truth: true }]);
    g.stage = 'pick'; g.picks = {};
  } else if (st === 'bluff:pick') {
    for (const [pid, v] of Object.entries(g.picks)) { const o = g.opts[v]; if (o.truth) add(pid, 100); else o.by.forEach(b => add(b, 50)); }
    g.stage = 'reveal';
  } else if (st === 'tap:play') {
    const PTS = [100, 60, 30];
    g.pts = {};
    Object.entries(g.res).filter(([, ms]) => ms >= 0 && ms < 3000).sort((a, b) => a[1] - b[1])
      .forEach(([pid], i) => { g.pts[pid] = PTS[i] ?? 10; add(pid, g.pts[pid]); });
    g.stage = 'reveal';
  } else return;
  bump();
}

function next() {
  if (S.phase === 'results') { S.phase = 'lobby'; S.game = null; bump(); return; }
  const g = S.game;
  if (S.phase === 'game' && MODS[g.type]) {
    if (needs().length) return;
    if (MODS[g.type].next(g) === 'end') return endGame();
    return bump();
  }
  if (S.phase !== 'game' || g.stage !== 'reveal') return;
  if (++g.i >= Math.min(g.n, (g.qs || g.ps || g.rs).length)) return endGame();
  if (g.type === 'trivia' || g.type === 'speed') Object.assign(g, { stage: 'ask', ans: {}, pts: null });
  if (g.type === 'bluff') Object.assign(g, { stage: 'write', fakes: {}, opts: null, picks: {} });
  if (g.type === 'tap') Object.assign(g, { stage: 'play', res: {}, pts: null });
  bump();
}

function endGame() {
  const g = S.game, B = S.board;
  const notes = MODS[g.type] && MODS[g.type].final ? MODS[g.type].final(g) : [];
  const rows = gp().map(p => ({ p, s: S.scores[p.id] || 0 })).sort((a, b) => b.s - a.s);
  const top = rows.length ? rows[0].s : 0, team = MODS[g.type] && MODS[g.type].winners ? MODS[g.type].winners(g) : null;
  const winners = team ? rows.filter(r => team.includes(r.p.id)) : rows.filter(r => r.s === top && top > 0);
  for (const r of rows) {
    if (r.p.bot) continue; // robots play, but stay off the family leaderboard
    const key = r.p.name.toLowerCase();
    const e = B.p[key] || (B.p[key] = { pts: 0, wins: 0, games: 0 });
    Object.assign(e, { name: r.p.name, emoji: r.p.emoji });
    e.pts += r.s; e.games++; if (winners.includes(r)) e.wins++;
  }
  B.h.unshift({ t: Date.now(), g: g.type, cat: g.cat || '', w: winners.map(r => r.p.emoji + ' ' + r.p.name), s: rows.map(r => [r.p.emoji + ' ' + r.p.name, r.s]) });
  B.h = B.h.slice(0, 60);
  S.result = { type: g.type, cat: g.cat || '', rows: rows.map(r => [r.p.emoji + ' ' + r.p.name, r.s]), w: winners.map(r => r.p.emoji + ' ' + r.p.name), notes, team: !!team };
  S.phase = 'results'; S.game = null; bump();
  saveBoard();
}

// ---------------- networking ----------------
function saveBoard() {
  ls.set('board', S.board);
  if (server) api('board', { method: 'POST', body: JSON.stringify(S.board) }).catch(() => {});
}
let pubBusy = false, pubDirty = false;
// Robots move on the host after a short pause so people can follow along.
let botTimer = null;
function scheduleBots() {
  if (botTimer || !S || S.phase !== 'game' || !needs().some(p => p.bot)) return;
  botTimer = setTimeout(() => {
    botTimer = null;
    if (S.phase !== 'game' || !MODS[S.game.type]) return;
    for (const b of needs().filter(p => p.bot)) {
      if (!needs().some(p => p.id === b.id)) continue;
      const before = S.k + JSON.stringify(needs().map(p => p.id));
      act(b.id, MODS[S.game.type].bot(S.game, b));
      if (before === S.k + JSON.stringify(needs().map(p => p.id))) console.warn('bot move rejected', b.id); // avoid silent stalls
    }
    publish();
  }, 900 + Math.random() * 700);
}
async function publish() {
  ls.set('hostState', S);
  render();
  scheduleBots();
  if (!server) return;
  pubDirty = true;
  if (pubBusy) return;
  pubBusy = true; // one POST at a time so an older state never overwrites a newer one
  while (pubDirty) {
    pubDirty = false;
    try { await api('state', { method: 'POST', body: JSON.stringify(S) }); } catch { pubDirty = true; await sleep(500); }
  }
  pubBusy = false;
}
async function postAction(body, tries = 6) {
  try { const r = await api('action', { method: 'POST', body }); if (!r.ok) throw 0; }
  catch { if (tries > 1) { await sleep(600); return postAction(body, tries - 1); } }
}
function send(a) {
  a.dev = DEV;
  if (a.k === undefined && S) a.k = S.k;
  if (IS_HOST) { apply(a); publish(); } else postAction(JSON.stringify(a));
}
async function loadInfo() {
  try { const j = await (await api('info')).json(); L.ips = j.ips || []; L.port = j.port; return true; } catch { return false; }
}
async function hostBoot() {
  server = await loadInfo();
  let board = null;
  if (server) try { board = await (await api('board')).json(); } catch {}
  board = board || ls.get('board', null) || emptyBoard();
  board.used = board.used || [];
  const prev = ls.get('hostState', null);
  S = { k: ((prev && prev.k) || 0) + 1, phase: 'lobby', players: (prev && prev.players) || [], bots: (prev && prev.bots) || 0, scores: {}, game: null, board };
  if (server) await api('reset', { method: 'POST' }).catch(() => {});
  publish();
  if (!server) return;
  let after = 0, tick = 0;
  for (;;) {
    try {
      const j = await (await api('actions?after=' + after)).json();
      for (const raw of j.items) { try { apply(JSON.parse(raw)); } catch (e) { console.warn('bad action', e); } }
      after = j.last;
      if (j.items.length) publish();
    } catch {}
    if (++tick % 12 === 0 && S.phase === 'lobby' && await loadInfo()) render(); // hotspot may be switched on later
    await sleep(ONLINE ? 500 : 250); // online polls cost Redis commands
  }
}
async function clientBoot() {
  render();
  if (ONLINE && !ROOM) return; // the view asks for a room code
  for (;;) {
    try {
      const j = await (await api('state?v=' + ver)).json();
      if ('s' in j) { S = j.s; ver = j.v; }
      L.online = true;
    } catch { L.online = false; }
    render();
    await sleep(ONLINE ? 800 : 500);
  }
}

// ---------------- views ----------------
// Each view returns an array of HTML blocks; render() only replaces blocks that changed,
// so a text box someone is typing in survives other players' updates.
const btn = (doo, v, label, cls = '') => `<button class="btn ${cls}" data-do="${doo}" data-v="${esc(v)}">${label}</button>`;
const who = p => `<span class="who">${esc(p.emoji)} ${esc(p.name)}</span>`;

function topbar() {
  let info = '';
  if (S && S.phase === 'game') { const g = S.game; info = `<span class="prog">${MODS[g.type] ? MODS[g.type].prog(g) : `${GAMES[g.type].icon} ${g.i + 1}/${g.n}`}</span>`; }
  return `<div class="top"><span class="logo">🌊${info ? '' : ' Sea-lly Games'}</span>${info}
    ${S && S.phase === 'game' ? btn('quit', '', '✖', 'icon') : ''}${btn('sub', 'board', '🏆', 'icon')}</div>`;
}

function view() {
  if (!S && ONLINE) return [topbar(), ROOM ? `<div class="card center"><div class="huge bob">🛳️</div><h2>Waiting for room ${esc(ROOM)}…</h2>
    <p>Ask the host for the room code if this doesn't connect.</p>${btn('room', '', 'Change room code', 'ghost small')}</div>`
    : `<div class="card"><h3>Enter the room code</h3><p>It's on the host's screen.</p>
    <input id="rm" maxlength="8" placeholder="ABCDE" autocomplete="off" autocapitalize="characters" enterkeyhint="go">${btn('room', '', 'Join room 🚀', 'go')}</div>`,
    `<div class="card slim center"><a class="btn ghost small" href="/?host=1">🛳️ Host a new game on this phone</a></div>`];
  if (!S) return [topbar(), `<div class="card center"><div class="huge bob">🛳️</div><h2>Looking for the host phone…</h2>
    <p>Make sure this phone is on the <b>same Wi‑Fi</b> as the host phone: your home Wi‑Fi, or the host's Hotspot.</p></div>`];
  if (L.sub === 'board') return boardView();
  if (L.sub === 'role') return roleView();
  if (S.phase === 'lobby') return lobbyView();
  if (S.phase === 'results') return resultsView();
  const mine = gp().filter(p => p.dev === DEV);
  const need = needs().filter(p => p.dev === DEV && !(Date.now() - (L.sent[S.k + ':' + p.id] || 0) < 8000));
  if (need.length) {
    const p = need[0], g = S.game;
    L.cur = p.id;
    if (mine.length > 1 && g.type !== 'tap' && L.passOk !== S.k + ':' + p.id) return passView(p);
    return inputView(p);
  }
  return publicView();
}

function qrSvg(text) {
  if (qrSvg.t !== text) { const q = qrcode(0, 'M'); q.addData(text); q.make(); qrSvg.t = text; qrSvg.s = q.createSvgTag({ cellSize: 6, margin: 2, scalable: true }); }
  return qrSvg.s;
}
function joinPanel() {
  if (!server) return `<div class="card"><h3>📵 Offline mode</h3><p>Pass & play on this phone only.</p></div>`;
  if (L.hideJoin) return `<div class="card slim">${btn('togglejoin', '', '📲 Show join QR code', 'ghost small')}</div>`;
  if (ONLINE) {
    const url = `${location.origin}/?r=${ROOM}`;
    return `<div class="card join"><h3>📲 Join from any phone</h3>
    <ol class="steps"><li>Any phone with internet (Wi‑Fi or cellular)</li><li>Scan with the Camera app, or go to <b>${esc(location.host)}</b> and type the code</li></ol>
    <div class="qr">${qrSvg(url)}</div><div class="url">Room code: ${esc(ROOM)}</div>
    <div class="row">${btn('togglejoin', '', 'Hide', 'ghost small')}</div></div>`;
  }
  if (!L.ips.length) return `<div class="card join"><h3>📲 Join from other phones</h3>
    <p>No Wi‑Fi found yet. Connect this phone to <b>Wi‑Fi</b> (at home) or turn on its <b>Hotspot</b> (on the go), then tap ↻.</p>${btn('refreship', '', '↻ Check again', 'ghost small')}</div>`;
  const ip = L.ips[L.ipIdx % L.ips.length], url = `http://${ip.ip}:${L.port}`;
  return `<div class="card join"><h3>📲 Join from other phones</h3>
    <ol class="steps"><li>Get on the <b>same Wi‑Fi</b> as this phone (home Wi‑Fi, or its Hotspot)</li><li>Scan with the Camera app</li></ol>
    <div class="qr">${qrSvg(url)}</div><div class="url">${url}</div>
    <div class="row">${L.ips.length > 1 ? btn('ip', '', `Not working? Try address ${L.ipIdx % L.ips.length + 2 > L.ips.length ? 1 : L.ipIdx % L.ips.length + 2} of ${L.ips.length}`, 'ghost small') : ''}
    ${btn('refreship', '', '↻', 'ghost small')}${btn('togglejoin', '', 'Hide', 'ghost small')}</div></div>`;
}

function lobbyView() {
  const mine = S.players.filter(p => p.dev === DEV);
  const out = [topbar()];
  if (IS_HOST) out.push(joinPanel());
  const joining = L.joining && Date.now() - L.joining < 5000 && !S.players.some(p => p.dev === DEV && p.name.toLowerCase() === L.joinName);
  if (joining) out.push(`<div class="card center"><div class="huge spin">🌀</div><h3>Joining…</h3></div>`);
  else if (!mine.length || L.sub === 'add') {
    out.push(`<div class="card"><h3>${mine.length ? 'Add another player on this phone' : (IS_HOST ? 'Add a player on this phone' : 'Who are you?')}</h3>
      <input id="nm" maxlength="14" placeholder="Your name" autocomplete="off" autocapitalize="words" enterkeyhint="go"></div>`);
    out.push(`<div class="card"><h3>Pick your mascot</h3><div class="emojis">${EMOJIS.map(e => `<button class="emo ${e === L.emo ? 'sel' : ''}" data-do="emo" data-v="${e}">${e}</button>`).join('')}</div>
      ${btn('join', '', "Let's go! 🚀", 'go')}${mine.length ? btn('sub', 'add', 'Cancel', 'ghost small') : ''}</div>`);
  }
  if (S.players.length) {
    out.push(`<div class="card"><h3>On deck (${S.players.length})</h3><div class="chips">${S.players.map(p =>
      `<span class="chip">${esc(p.emoji)} ${esc(p.name)}${IS_HOST || p.dev === DEV ? `<button class="x" data-do="kick" data-v="${p.id}">✕</button>` : ''}</span>`).join('')}</div>
      ${mine.length && L.sub !== 'add' ? btn('sub', 'add', '➕ Another player on this phone', 'ghost small') : ''}
      ${IS_HOST && S.players.length === 1 ? '<p class="tiny">Only one phone? Add everyone here and pass it around!</p>' : ''}</div>`);
  }
  if (mine.length) {
    if (L.sub === 'trivia' || L.sub === 'speed') {
      out.push(`<div class="card"><h3>${GAMES[L.sub].icon} ${GAMES[L.sub].name}: pick a category</h3><div class="cats">${Object.entries(TRIVIA).map(([k, c]) =>
        btn('cat', k, `<span>${c.icon}</span>${c.name}`, 'cat')).join('')}${btn('cat', 'mix', '<span>🌀</span>Mix it up!', 'cat')}</div>${btn('sub', L.sub, 'Back', 'ghost small')}</div>`);
    } else if (L.sub === 'hunt') {
      out.push(`<div class="card"><h3>🗺️ Treasure Hunt: pick an island</h3><div class="cats">${Object.entries(HUNT_LVL).map(([k, v]) =>
        btn('cat', k, `<span>${v.icon}</span>${v.name}<small>${v.w}×${v.w} · ${v.t} treasures each</small>`, 'cat')).join('')}</div>${btn('sub', 'hunt', 'Back', 'ghost small')}</div>`);
    } else {
      const list = strat => `<div class="games">${Object.entries(GAMES).map(([k, g], i) => !g.strategy === !strat ?
        `<button class="game g${i}" data-do="start" data-v="${k}"><span class="gi">${g.icon}</span><b>${g.name}</b><small>${g.blurb}</small></button>` : '').join('')}</div>`;
      out.push(`<h3 class="sec">⚡ Quick games · 3–5 min</h3>${list(false)}`);
      out.push(`<h3 class="sec">♟️ Strategy games · 8–10 min</h3><div class="card botbox"><div><b>🤖 Robot crewmates</b><small>Fill extra seats in strategy games. Midnight Mutiny always fills up to 7.</small></div>
        <div class="stepper">${btn('bots', (S.bots || 0) - 1, '−', 'ghost')}<b>${S.bots || 0}</b>${btn('bots', (S.bots || 0) + 1, '+', 'ghost')}</div></div>${list(true)}`);
    }
  }
  return out;
}

function passView(p) {
  return [topbar(), `<div class="card center pass"><div class="huge bob">${esc(p.emoji)}</div>
    <h2>Pass the phone to<br><b>${esc(p.name)}</b>!</h2><p>Everyone else: no peeking 🙈</p>
    ${btn('pass', p.id, `I'm ${esc(p.name)} — go!`, 'go big')}</div>`];
}

const blank = q => esc(q).replace('___', '<span class="blank">_____</span>');
const fill = (q, a) => esc(q).replace('___', `<span class="filled">${esc(a)}</span>`);

function inputView(p) {
  if (MODS[S.game.type]) return MODS[S.game.type].input(S.game, p);
  const g = S.game, st = g.type + ':' + g.stage;
  if (st === 'trivia:ask') {
    const q = g.qs[g.i];
    return [topbar(), `<div class="card q"><div class="meta">${who(p)} · ${TRIVIA[q.cat].icon} ${TRIVIA[q.cat].name}</div><h2>${esc(q.q)}</h2></div>`,
      `<div class="answers">${q.a.map((a, i) => `<button class="ans c${i}" data-do="ans" data-v="${i}">${esc(a)}</button>`).join('')}</div>`];
  }
  if (st === 'speed:ask') {
    // Timed on this phone (like Octo-Tap), from the moment this player sees the question, so Wi-Fi lag doesn't count.
    const q = g.qs[g.i], key = S.k + ':' + p.id;
    if (L.qk !== key) {
      L.qk = key; L.qt = performance.now();
      setTimeout(() => { if (L.qk === key && !L.sent[key] && S.k + ':' + p.id === key) sendAct(p.id, { a: -1, ms: SPEED_MS }); }, SPEED_MS + 300);
    }
    return [topbar(), `<div class="card q"><div class="meta">${who(p)} · ${TRIVIA[q.cat].icon} ${TRIVIA[q.cat].name}</div><h2>${esc(q.q)}</h2>
      <div class="timer"><i style="animation-duration:${SPEED_MS}ms"></i></div></div>`,
      `<div class="answers">${q.a.map((a, i) => `<button class="ans c${i}" data-do="sans" data-v="${i}">${esc(a)}</button>`).join('')}</div>`];
  }
  if (st === 'bluff:write') {
    return [topbar(), `<div class="card q"><div class="meta">${who(p)} · write a FAKE answer</div><h2>${blank(g.ps[g.i].q)}</h2></div>`,
      `<div class="card"><input id="fib" maxlength="60" placeholder="Something believable…" autocomplete="off" enterkeyhint="send">
       <div id="err" class="err"></div>${btn('fib', '', 'Submit my fib 🤥', 'go')}</div>`];
  }
  if (st === 'bluff:pick') {
    return [topbar(), `<div class="card q"><div class="meta">${who(p)} · which one is TRUE?</div><h2>${blank(g.ps[g.i].q)}</h2></div>`,
      `<div class="opts">${g.opts.map((o, i) => o.by.includes(p.id)
        ? `<button class="opt mine" disabled>${esc(o.t)} <small>(your fib)</small></button>`
        : `<button class="opt" data-do="pick" data-v="${i}">${esc(o.t)}</button>`).join('')}</div>`];
  }
  if (st === 'tap:play') {
    return [topbar(), `<div class="card center"><div class="meta">Round ${g.i + 1} of ${g.n}</div><h2>${TAPS[g.rs[g.i]]}</h2>
      <p class="tiny">Tap too early = 💥 zero points.</p></div>`,
      `<div class="card center">${btn('tapgo', g.rs[g.i], `${esc(p.emoji)} ${esc(p.name)}, I'm ready!`, 'go big')}</div>`];
  }
  return publicView();
}

function scoresCard(title = 'Scores this game') {
  const rows = gp().map(p => [p, S.scores[p.id] || 0]).sort((a, b) => b[1] - a[1]);
  const max = Math.max(1, ...rows.map(r => r[1]));
  return `<div class="card"><h3>${title}</h3>${rows.map(([p, s], i) => `<div class="srow"><span class="rk">${['🥇', '🥈', '🥉'][i] || '　'}</span>
    <span class="nm">${esc(p.emoji)} ${esc(p.name)}</span><span class="bar"><i style="width:${Math.round(100 * s / max)}%"></i></span><b>${s}</b></div>`).join('')}</div>`;
}
function nextBtn() {
  const g = S.game, last = g.i + 1 >= g.n;
  return `<div class="card slim">${btn('next', '', last ? 'Final results 🏆' : 'Next ➡️', 'go big')}</div>`;
}

function waitCard() {
  return `<div class="card center"><h3>⏳ Waiting for…</h3><div class="chips">${needs().map(p => `<span class="chip pulse">${esc(p.emoji)} ${esc(p.name)}${p.bot ? ' 💭' : ''}</span>`).join('')}</div>
    ${btn('force', '', 'Skip the slowpokes ⏩', 'ghost small')}</div>`;
}
function publicView() {
  if (MODS[S.game.type]) return MODS[S.game.type].pub(S.game);
  const g = S.game, st = g.type + ':' + g.stage;
  if (st === 'trivia:ask' || st === 'speed:ask') { const q = g.qs[g.i]; return [topbar(), `<div class="card q"><div class="meta">${TRIVIA[q.cat].icon} ${TRIVIA[q.cat].name}</div><h2>${esc(q.q)}</h2></div>`, waitCard()]; }
  if (st === 'bluff:write') return [topbar(), `<div class="card q"><div class="meta">Everyone is cooking up fibs… 🍳</div><h2>${blank(g.ps[g.i].q)}</h2></div>`, waitCard()];
  if (st === 'bluff:pick') return [topbar(), `<div class="card q"><div class="meta">Hunting for the truth… 🔍</div><h2>${blank(g.ps[g.i].q)}</h2></div>`, waitCard()];
  if (st === 'tap:play') return [topbar(), `<div class="card center"><div class="huge bob">🐙</div><h2>Round ${g.i + 1}: tapping in progress…</h2></div>`, waitCard()];
  // reveals
  if (g.type === 'trivia') {
    const q = g.qs[g.i];
    return [topbar(), `<div class="card q"><h2>${esc(q.q)}</h2><div class="truth">✅ ${esc(q.a[q.c])}</div>${q.f ? `<p class="fact">🤓 ${esc(q.f)}</p>` : ''}</div>`,
      `<div class="card">${gp().map(p => { const a = g.ans[p.id];
        return `<div class="rrow ${a === q.c ? 'ok' : 'no'}">${who(p)}<span>${a === undefined ? '💤 no answer' : a === q.c ? '✅ +100' : '❌ ' + esc(q.a[a])}</span></div>`; }).join('')}</div>`,
      scoresCard(), nextBtn()];
  }
  if (g.type === 'speed') {
    const q = g.qs[g.i], sec = ms => (ms / 1000).toFixed(1) + 's';
    const rows = gp().map(p => [p, g.ans[p.id]]).sort((x, y) => (g.pts[y[0].id] || 0) - (g.pts[x[0].id] || 0));
    return [topbar(), `<div class="card q"><h2>${esc(q.q)}</h2><div class="truth">✅ ${esc(q.a[q.c])}</div>${q.f ? `<p class="fact">🤓 ${esc(q.f)}</p>` : ''}</div>`,
      `<div class="card">${rows.map(([p, x]) => `<div class="rrow ${g.pts[p.id] ? 'ok' : 'no'}">${who(p)}<span>${!x ? '💤 no answer' : x.a < 0 ? '⏰ out of time'
        : x.a === q.c ? `⚡ ${sec(x.ms)} +${g.pts[p.id]}` : '❌ ' + esc(q.a[x.a])}</span></div>`).join('')}</div>`,
      scoresCard(), nextBtn()];
  }
  if (g.type === 'bluff') {
    const pr = g.ps[g.i];
    const pickers = i => Object.entries(g.picks).filter(([, v]) => v === i).map(([pid]) => pname(pid));
    return [topbar(), `<div class="card q"><h2>${fill(pr.q, pr.a)}</h2></div>`,
      `<div class="card">${g.opts.map((o, i) => { const f = pickers(i);
        return `<div class="bopt ${o.truth ? 'ok' : ''}"><div class="bt">${esc(o.t)}</div><div class="bw">${o.truth ? '✅ THE TRUTH' : '🤥 fib by ' + esc(o.by.map(pname).join(' & '))}</div>
        <div class="bf">${f.length ? (o.truth ? '🎯 Found it: ' : '🎣 Fooled: ') + esc(f.join(', ')) + (o.truth ? ' (+100)' : ` (+${50 * f.length} to the fibber)`) : (o.truth ? '😱 Nobody found it!' : '🦗 Fooled nobody')}</div></div>`; }).join('')}</div>`,
      scoresCard(), nextBtn()];
  }
  const rows = gp().map(p => [p, g.res[p.id]]).sort((a, b) => (a[1] < 0 || a[1] == null ? 1e9 : a[1]) - (b[1] < 0 || b[1] == null ? 1e9 : b[1]));
  return [topbar(), `<div class="card"><h3>⚡ Round ${g.i + 1} results</h3>${rows.map(([p, ms]) => `<div class="rrow ${g.pts[p.id] ? 'ok' : 'no'}">${who(p)}<span>${
    ms == null ? '💤' : ms < 0 ? '💥 too early' : ms >= 3000 ? '😴 too slow' : ms + ' ms'} ${g.pts[p.id] ? '+' + g.pts[p.id] : ''}</span></div>`).join('')}</div>`,
    scoresCard(), nextBtn()];
}

function weekCard(limit) {
  const rows = Object.values(S.board.p).sort((a, b) => b.pts - a.pts || b.wins - a.wins).slice(0, limit || 99);
  if (!rows.length) return `<div class="card center"><h3>🏆 Leaderboard</h3><p>No games yet. Go win something!</p></div>`;
  return `<div class="card"><h3>🏆 Leaderboard</h3><table class="lb"><tr><th></th><th>Player</th><th>Pts</th><th>Wins</th><th>Games</th></tr>
    ${rows.map((r, i) => `<tr><td>${['🥇', '🥈', '🥉'][i] || i + 1}</td><td>${esc(r.emoji)} ${esc(r.name)}</td><td><b>${r.pts}</b></td><td>${r.wins}</td><td>${r.games}</td></tr>`).join('')}</table></div>`;
}
function boardView() {
  const fmt = t => new Date(t).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  const past = S.board.past || [];
  const hist = S.board.h.slice(0, 15);
  return [topbar(), weekCard(), hist.length ? `<div class="card"><h3>📜 Recent games</h3>${hist.map(h => `<div class="hist"><small>${fmt(h.t)}</small>
    ${GAMES[h.g].icon} ${GAMES[h.g].name}${h.cat && TRIVIA[h.cat] ? ' · ' + TRIVIA[h.cat].name : h.g === 'hunt' && HUNT_LVL[h.cat] ? ' · ' + HUNT_LVL[h.cat].name : ''}<br>🏆 ${esc(h.w.join(' & ') || 'nobody')}</div>`).join('')}</div>` : '',
    past.length ? `<div class="card"><h3>🏛️ Hall of Fame</h3>${past.map(x => `<div class="hist"><small>${new Date(x.t).toLocaleDateString([], { month: 'short', year: 'numeric' })}</small>
      <b>${esc(x.name)}</b><br>${x.top.map(([n, pts], i) => `${['🥇', '🥈', '🥉'][i]} ${esc(n)} (${pts})`).join(' · ')}</div>`).join('')}</div>` : '',
    `<div class="card slim">${btn('sub', 'board', '⬅️ Back', 'go')}${IS_HOST ? btn('resetBoard', '', '🧳 New trip / new season', 'ghost small') : ''}</div>`];
}

function resultsView() {
  const R = S.result, w = R.w;
  const confetti = Array.from({ length: 28 }, (_, i) => `<i style="left:${(i * 37) % 100}%;animation-delay:${(i * 0.23) % 2.5}s;animation-duration:${2.5 + (i % 5) * 0.4}s">${['🎉', '⭐', '🌴', '🐙', '🍍', '🎊'][i % 6]}</i>`).join('');
  return [topbar(), `<div class="card center win"><div class="confetti">${confetti}</div><div class="meta">${GAMES[R.type].icon} ${GAMES[R.type].name}</div>
    <div class="huge bob">🏆</div><h2>${w.length ? esc(w.join(' & ')) + (R.team ? ' win!' : w.length > 1 ? ' tie!' : ' wins!') : 'Everybody got zero. Impressive.'}</h2></div>`,
    `<div class="card">${R.rows.map(([nm, s], i) => `<div class="srow"><span class="rk">${['🥇', '🥈', '🥉'][i] || '　'}</span><span class="nm">${esc(nm)}</span><b>${s}</b></div>`).join('')}</div>`,
    R.notes && R.notes.length ? `<div class="card"><h3>🎁 End-of-game bonuses</h3>${R.notes.map(n => `<div class="hist">${esc(n)}</div>`).join('')}</div>` : '',
    weekCard(5), `<div class="card slim">${btn('next', '', 'Back to games 🎮', 'go big')}</div>`];
}

// ---------------- render + input ----------------
const app = () => $('#app');
function render() {
  if (L.tapping) return;
  document.body.classList.toggle('offline', !L.online);
  const blocks = view().filter(Boolean), root = app(), kids = root.children;
  blocks.forEach((h, i) => {
    const el = kids[i];
    if (el && el._h === h) return;
    const n = document.createElement('div');
    n.innerHTML = h; n._h = h;
    if (el) root.replaceChild(n, el); else root.appendChild(n);
  });
  while (root.children.length > blocks.length) root.lastChild.remove();
}

function sendAct(pid, v) { L.sent[S.k + ':' + pid] = Date.now(); send({ t: 'act', pid, v }); render(); }

const H = {
  sub: v => { L.sub = L.sub === v ? null : v; render(); const pk = L.sub && $('.cats'); if (pk) pk.scrollIntoView({ block: 'center' }); else window.scrollTo(0, 0); },
  emo: v => { L.emo = v; render(); },
  togglejoin: () => { L.hideJoin = !L.hideJoin; render(); },
  ip: () => { L.ipIdx++; render(); },
  room: () => {
    const i = $('#rm'), r = i ? i.value.trim().toUpperCase() : '';
    if (i && !r) { i.focus(); return; }
    location.search = r ? '?r=' + encodeURIComponent(r) : '';
  },
  refreship: async () => { await loadInfo(); render(); },
  join: () => {
    const i = $('#nm'), name = i.value.trim();
    if (!name) { i.focus(); i.placeholder = 'Type a name first! 👆'; return; }
    L.joinName = name.toLowerCase(); L.joining = Date.now();
    send({ t: 'join', pid: rid(), name, emoji: L.emo || EMOJIS[Math.random() * EMOJIS.length | 0] });
    i.value = ''; L.emo = null; L.sub = null; render();
    setTimeout(render, 5100);
  },
  kick: v => { const p = S.players.find(p => p.id === v); if (p && confirm(`Remove ${p.name}?`)) send({ t: 'leave', pid: v }); },
  start: v => { if (v === 'trivia' || v === 'speed' || v === 'hunt') return H.sub(v); send({ t: 'start', game: v }); },
  cat: v => { const game = L.sub; L.sub = null; send({ t: 'start', game, cat: v }); },
  pass: v => { L.passOk = S.k + ':' + v; render(); window.scrollTo(0, 0); },
  ans: v => sendAct(L.cur, +v),
  sans: v => { if (L.qk === S.k + ':' + L.cur) sendAct(L.cur, { a: +v, ms: performance.now() - L.qt }); },
  pick: v => sendAct(L.cur, +v),
  fib: () => {
    const i = $('#fib'), t = i.value.trim(), err = $('#err');
    if (!t) { err.textContent = 'Write something first! ✍️'; return; }
    if (isTruth(S.game.ps[S.game.i], t)) { err.textContent = '😱 Whoa, that IS the real answer! Write a different fib.'; i.value = ''; return; }
    i.value = ''; sendAct(L.cur, t);
  },
  tapgo: v => runTap(v, L.cur),
  next: () => send({ t: 'next' }),
  force: () => { if (confirm('Skip players who haven\'t answered yet?')) send({ t: 'force' }); },
  quit: () => { if (confirm('Quit this game? Scores won\'t count.')) send({ t: 'lobby' }); },
  bots: v => send({ t: 'bots', v: +v }),
  resetBoard: () => {
    const name = prompt('Start a fresh leaderboard? The top 3 move to the Hall of Fame.\n\nName the season that just ended (like "Cruise 2026"):');
    if (name !== null) send({ t: 'resetBoard', name });
  },
};
Object.assign(H, MH);
document.addEventListener('click', e => {
  const b = e.target.closest('[data-do]');
  if (b && !b.disabled && H[b.dataset.do]) { e.preventDefault(); H[b.dataset.do](b.dataset.v); }
});
document.addEventListener('keydown', e => {
  if (e.key !== 'Enter') return;
  if (e.target.id === 'nm') H.join();
  if (e.target.id === 'rm') H.room();
  if (e.target.id === 'fib') H.fib();
});

// Reaction mini-game runs fully on this phone, so Wi-Fi lag never matters.
function runTap(kind, pid) {
  L.tapping = true;
  const ov = document.createElement('div');
  document.body.appendChild(ov);
  const show = (html, cls) => { ov.className = 'tapov ' + cls; ov.innerHTML = html; };
  let target = 0, done = false;
  const timers = [], later = (f, ms) => timers.push(setTimeout(f, ms));
  const finish = ms => {
    if (done) return;
    done = true; timers.forEach(clearTimeout);
    show(ms < 0 ? '<div class="tbig">💥</div><div>TOO EARLY!</div>' : ms >= 3000 ? '<div class="tbig">😴</div><div>Too slow!</div>'
      : `<div class="tbig">${ms}<small>ms</small></div><div>${ms < 280 ? '⚡ LIGHTNING!' : ms < 400 ? '🔥 Speedy!' : ms < 600 ? '👍 Not bad!' : '🐢 Turtle mode'}</div>`, 'res');
    setTimeout(() => { ov.remove(); L.tapping = false; sendAct(pid, ms); }, 1500);
  };
  ov.addEventListener('pointerdown', e => { e.preventDefault(); if (!done) finish(target ? Math.round(performance.now() - target) : -1); });
  const go = html => { show(html, 'go'); target = performance.now(); later(() => finish(3000), 3000); };
  show('<div class="tbig">✋</div><div>Wait for it…</div>', 'wait');
  if (kind === 'green') later(() => go('<div class="tbig">TAP!</div>'), 1500 + Math.random() * 3000);
  else {
    const decoys = kind === 'octo' ? ['🦈', '🐡', '🦀', '🐠', '🐢', '🦑', '🐳', '🦞'] : ['TAB', 'TOP', 'TIP', 'TAPE', 'PAT', 'TAG', 'NAP', 'ZAP', 'TAX'];
    let t = 900;
    for (let n = 2 + Math.random() * 4 | 0; n > 0; n--) {
      const d = decoys[Math.random() * decoys.length | 0];
      later(() => show(`<div class="tbig">${d}</div>`, 'decoy c' + (n % 4)), t);
      t += 650 + Math.random() * 500;
    }
    later(() => go(`<div class="tbig">${kind === 'octo' ? '🐙' : 'TAP'}</div>`), t);
  }
}

if (IS_HOST) hostBoot(); else clientBoot();
