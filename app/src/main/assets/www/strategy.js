'use strict';
// Strategy games (8–10 min). Each one plugs into the engine in app.js through these hooks:
//   start(g) · needs(g) → players who still owe a move · act(g, pid, v) → true | 'bump' when accepted
//   advance(g, force) → resolve the stage · next(g) → 'end' when the game is over · bot(g, p) → a move
//   input(g, p) / pub(g) → arrays of HTML blocks · prog(g) → topbar label · final(g) → bonus notes
// Bots are plain rules (no network, no AI service) and run on the host phone.
const MODS = {}, MH = {};
const rnd = (a, b) => a + Math.random() * (b - a);
const pick = a => a[Math.random() * a.length | 0];
const wpick = (arr, f) => {
  const w = arr.map(f), t = w.reduce((a, b) => a + b, 0);
  let r = Math.random() * t;
  for (let i = 0; i < arr.length; i++) if ((r -= w[i]) <= 0) return arr[i];
  return arr[arr.length - 1];
};
const top1 = list => { // most common value, ties broken randomly; null when empty
  const c = {}; list.forEach(x => { c[x] = (c[x] || 0) + 1; });
  const max = Math.max(0, ...Object.values(c));
  return max ? pick(Object.keys(c).filter(k => c[k] === max)) : null;
};
const BOT_NAMES = [['🤖', 'Robo-Rick'], ['🦜', 'Polly-Bot'], ['🧭', 'Captain Byte'], ['👾', 'Glitch'], ['🛟', 'Floaty'], ['🦾', 'Bolt'], ['📟', 'Beepers']];
const makeBots = n => shuffle(BOT_NAMES).slice(0, n).map(([emoji, name], i) => ({ id: 'bot' + i, name, emoji, bot: true, dev: 'bot' }));
const nb = label => `<div class="card slim">${btn('next', '', label, 'go big')}</div>`;
const rules = t => `<details class="card rules"><summary>📜 How to play</summary>${t}</details>`;
const pemoji = id => (gp().find(p => p.id === id) || { emoji: '👻' }).emoji;
const keyed = (name, pid, init) => { const k = S.k + ':' + pid; if (L[name + 'K'] !== k) { L[name + 'K'] = k; L[name] = init; } return L[name]; };
function statTable(cols) {
  const rows = gp().slice().sort((a, b) => (S.scores[b.id] || 0) - (S.scores[a.id] || 0));
  return `<div class="card"><table class="lb"><tr><th>Player</th>${cols.map(c => `<th>${c[0]}</th>`).join('')}<th>Pts</th></tr>
    ${rows.map(p => `<tr><td>${esc(p.emoji)} ${esc(p.name)}</td>${cols.map(c => `<td>${c[1](p)}</td>`).join('')}<td><b>${S.scores[p.id] || 0}</b></td></tr>`).join('')}</table></div>`;
}

// ---------------- 🏴‍☠️ Port Raiders: sealed-bid auction ----------------
const CARGO = { fruit: ['🍍', 'Fruit'], gems: ['💎', 'Gems'], maps: ['🗺️', 'Maps'], shells: ['🐚', 'Shells'] };
const PORTS = ['San Juan', 'Aruba', 'Curaçao', 'St. Thomas', 'Nassau', 'Cozumel', 'Grand Cayman', 'Barbados', 'Antigua', 'St. Maarten', 'Bonaire', 'Jamaica', 'Tortola', 'Key West',
  'St. Lucia', 'Grenada', 'Bermuda', 'Belize', 'Roatán', 'Costa Maya', 'St. Kitts', 'Dominica', 'Martinique', 'Puerto Plata', 'Turks & Caicos', 'Bimini'];
const RAID_RULES = rules(`<p>Everyone starts with <b>100 coins</b> for the whole 20-port voyage. Each port has a treasure.</p>
  <p>Secretly bid. <b>Highest bid wins</b> the treasure and pays their bid; everyone else keeps their coins.</p>
  <p><b>Tie, or everyone bids 0?</b> The pirates squabble, the treasure sinks, and its points get added to the next port.</p>
  <p>End bonuses: every <b>3 of one cargo +100</b> · <b>all 4 cargo types +150</b> · every leftover coin <b>+2</b>.</p>`);
MODS.raid = {
  name: 'Port Raiders', icon: '🏴‍☠️', blurb: 'Secret coin bids for treasure · 20 ports', bots: true,
  start(g) {
    const types = Object.keys(CARGO), vals = shuffle([30, 30, 40, 40, 40, 50, 50, 50, 60, 60, 60, 70, 70, 70, 80, 80, 90, 90, 100, 120]);
    g.deck = shuffle(PORTS).slice(0, 20).map((port, i) => ({ port, type: types[i % 4], val: vals[i] }));
    Object.assign(g, { n: 20, stage: 'bid', bids: {}, carry: 0, coins: {}, loot: {}, win: null });
    gp().forEach(p => { g.coins[p.id] = 100; g.loot[p.id] = []; });
  },
  needs: g => g.stage === 'bid' ? gp().filter(p => !(p.id in g.bids)) : [],
  act(g, pid, v) {
    const n = Math.floor(Number(v));
    if (g.stage !== 'bid' || pid in g.bids || !(n >= 0 && n <= g.coins[pid])) return false;
    g.bids[pid] = n; return true;
  },
  advance(g) {
    if (g.stage !== 'bid') return false;
    const card = g.deck[g.i], max = Math.max(0, ...Object.values(g.bids)), top = Object.keys(g.bids).filter(id => g.bids[id] === max);
    g.pot = card.val + g.carry; g.win = null;
    if (max > 0 && top.length === 1) {
      const id = top[0];
      g.coins[id] -= max; g.loot[id].push(card.type); addScore(id, g.pot); g.win = id; g.carry = 0;
    } else g.carry = g.pot;
    g.stage = 'reveal'; return true;
  },
  next(g) { if (++g.i >= g.n) return 'end'; g.stage = 'bid'; g.bids = {}; },
  final(g) {
    return gp().map(p => {
      const cnt = {}; g.loot[p.id].forEach(t => { cnt[t] = (cnt[t] || 0) + 1; });
      const sets = Object.values(cnt).reduce((s, c) => s + Math.floor(c / 3), 0), rainbow = Object.keys(cnt).length === 4, coin = g.coins[p.id] * 2;
      addScore(p.id, sets * 100 + (rainbow ? 150 : 0) + coin);
      return `${p.emoji} ${p.name}: ${sets ? `${sets}× triple cargo +${sets * 100} · ` : ''}${rainbow ? '🌈 all 4 cargo +150 · ' : ''}${g.coins[p.id]} coins left +${coin}`;
    });
  },
  bot(g, p) {
    const card = g.deck[g.i], coins = g.coins[p.id], left = g.n - g.i, mine = g.loot[p.id];
    const same = mine.filter(t => t === card.type).length, kinds = new Set(mine);
    let worth = card.val + g.carry;
    if (same % 3 === 2) worth += 80; else if (same % 3 === 1) worth += 25;
    if (!kinds.has(card.type)) worth += kinds.size === 3 ? 100 : 15;
    // Spend at roughly an even pace, scaled by how juicy this port is; leftover coins are only worth 2 each.
    let bid = Math.round(coins / left * (worth / 60) * rnd(0.6, 1.4));
    if (left === 1) bid = Math.round(worth / 2 * rnd(0.5, 1));
    return Math.max(0, Math.min(coins, bid));
  },
  prog: g => `🏴‍☠️ ${g.i + 1}/${g.n}`,
  card(g, pot) {
    const c = g.deck[g.i];
    return `<div class="card center port"><div class="meta">Port ${g.i + 1} of ${g.n}</div><h2>⚓ ${esc(c.port)}</h2>
      <div class="treasure">${CARGO[c.type][0]} ${CARGO[c.type][1]} · <b>${pot}</b> pts</div>
      ${pot > c.val ? `<div class="carry">includes +${pot - c.val} sunk treasure!</div>` : ''}</div>`;
  },
  table: g => statTable([['🪙', p => g.coins[p.id]], ['Cargo', p => g.loot[p.id].map(t => CARGO[t][0]).join('') || '—']]),
  input(g, p) {
    const coins = g.coins[p.id], bid = keyed('bid', p.id, 0), M = MODS.raid;
    return [topbar(), M.card(g, g.deck[g.i].val + g.carry),
      `<div class="card center"><div class="meta">${who(p)} · you have <b>${coins}</b> coins</div><div class="bid">🪙 ${bid}</div>
       <div class="row">${['-5', '-1', '+1', '+5'].map(d => btn('bidadj', d, d, 'ghost')).join('')}</div>
       <div class="row">${btn('bidset', 0, 'Zero', 'ghost small')}${btn('bidset', Math.floor(coins / 2), 'Half', 'ghost small')}${btn('bidset', coins, 'ALL IN', 'ghost small')}</div>
       ${btn('bidgo', '', 'Lock in my bid 🔒', 'go big')}</div>`, M.table(g), RAID_RULES];
  },
  pub(g) {
    const M = MODS.raid;
    if (g.stage === 'bid') return [topbar(), M.card(g, g.deck[g.i].val + g.carry), waitCard(), M.table(g), RAID_RULES];
    const bids = Object.entries(g.bids).sort((a, b) => b[1] - a[1]), last = g.i + 1 >= g.n;
    const msg = g.win ? `👑 ${esc(pname(g.win))} raids ${esc(g.deck[g.i].port)} for ${g.bids[g.win]} coins! <b>+${g.pot}</b>`
      : Math.max(0, ...Object.values(g.bids)) ? '🤼 Tie! The pirates squabbled and the treasure sank…' : '🦗 Nobody bid. The treasure sank…';
    return [topbar(), M.card(g, g.pot), `<div class="card"><h3>${msg}</h3>${!g.win && !last ? `<p>Its ${g.pot} points roll over to the next port! 🌊</p>` : ''}
      ${bids.map(([id, b]) => `<div class="rrow ${id === g.win ? 'ok' : ''}">${esc(pname(id))}<span>🪙 ${b}</span></div>`).join('')}</div>`,
      M.table(g), nb(last ? 'Final results 🏆' : 'Next port ➡️')];
  },
};
Object.assign(MH, {
  bidadj: v => { L.bid = Math.max(0, Math.min(S.game.coins[L.cur], L.bid + Number(v))); render(); },
  bidset: v => { L.bid = Math.min(Number(v), S.game.coins[L.cur]); render(); },
  bidgo: () => sendAct(L.cur, L.bid),
});

// ---------------- 🏖️ Lido Deck Rush: pick a spot, avoid the crowd ----------------
const SPOTS = [['🏊', 'Pool'], ['🌭', 'Grill'], ['🛝', 'Waterslide'], ['🎵', 'Stage'], ['☀️', 'Loungers']];
const LIDO_RULES = rules(`<p>Each round, everyone secretly picks one of 5 deck spots.</p>
  <p><b>Alone</b> on a spot = all its points. <b>Shared</b> = points are split.</p>
  <p>🏴‍☠️ <b>Pirate card</b> (4 each): raid a spot. If <b>2 or more</b> people camped there, the pirate steals <b>all</b> the points and they get zero. If not, the raid flops and the pirate gets nothing.</p>
  <p>Rounds 5, 10, 15 and 20 are 🎉 <b>party rounds</b>: double points!</p>`);
MODS.lido = {
  name: 'Lido Deck Rush', icon: '🏖️', blurb: 'Grab a deck spot, dodge the crowd · 20 rounds', bots: true,
  start(g) { Object.assign(g, { n: 20, pir: {} }); gp().forEach(p => { g.pir[p.id] = 4; }); MODS.lido.deal(g); },
  deal(g) {
    g.mult = g.i % 5 === 4 ? 2 : 1; // rounds 5, 10, 15, 20
    Object.assign(g, { vals: shuffle([20, 30, 40, 60, 80]).map(v => v * g.mult), stage: 'pick', picks: {}, gain: null, spot: null });
  },
  needs: g => g.stage === 'pick' ? gp().filter(p => !(p.id in g.picks)) : [],
  act(g, pid, v) {
    if (g.stage !== 'pick' || pid in g.picks || !v) return false;
    const s = v.s | 0, pirate = !!v.pirate;
    if (s < 0 || s > 4 || (pirate && !(g.pir[pid] > 0))) return false;
    if (pirate) g.pir[pid]--;
    g.picks[pid] = { s, pirate }; return true;
  },
  advance(g) {
    if (g.stage !== 'pick') return false;
    g.gain = {};
    g.spot = SPOTS.map((_, s) => {
      const at = Object.keys(g.picks).filter(id => g.picks[id].s === s);
      const camp = at.filter(id => !g.picks[id].pirate), raid = at.filter(id => g.picks[id].pirate), val = g.vals[s];
      let out;
      if (raid.length && camp.length >= 2) {
        const each = Math.round(val / raid.length / 5) * 5;
        raid.forEach(id => { g.gain[id] = each; }); camp.forEach(id => { g.gain[id] = 0; }); out = 'raid';
      } else {
        const each = camp.length ? Math.round(val / camp.length / 5) * 5 : 0;
        camp.forEach(id => { g.gain[id] = each; }); raid.forEach(id => { g.gain[id] = 0; });
        out = raid.length ? 'flop' : camp.length > 1 ? 'split' : camp.length ? 'solo' : 'empty';
      }
      return { camp, raid, out };
    });
    for (const id in g.gain) addScore(id, g.gain[id]);
    g.stage = 'reveal'; return true;
  },
  next(g) { if (++g.i >= g.n) return 'end'; MODS.lido.deal(g); },
  bot(g, p) {
    // Assume rivals favor high-value spots; camp where value per expected visitor is best, or raid a likely crowd.
    const others = gp().length - 1, sum = g.vals.reduce((a, b) => a + b, 0), left = g.n - g.i;
    let best = { sc: -1, s: 0, pirate: false };
    g.vals.forEach((val, s) => {
      const q = val / sum, camp = val / (1 + others * q) * rnd(0.6, 1.4);
      if (camp > best.sc) best = { sc: camp, s, pirate: false };
      if (g.pir[p.id] > 0 && others >= 2) {
        const crowd = 1 - Math.pow(1 - q, others) - others * q * Math.pow(1 - q, others - 1);
        const ev = crowd * val * rnd(0.7, 1.5) * (g.pir[p.id] >= left ? 2 : 1);
        if (ev > best.sc && Math.random() < 0.55) best = { sc: ev, s, pirate: true };
      }
    });
    return { s: best.s, pirate: best.pirate };
  },
  prog: g => `🏖️ ${g.i + 1}/${g.n}`,
  head: g => g.mult > 1 ? '<div class="party">🎉 PARTY ROUND · DOUBLE POINTS 🎉</div>' : '',
  table: g => statTable([['🏴‍☠️', p => '🏴‍☠️'.repeat(g.pir[p.id]) || '—']]),
  input(g, p) {
    const pir = keyed('pirate', p.id, false), M = MODS.lido;
    return [topbar(), `<div class="card center">${M.head(g)}<div class="meta">${who(p)} · Round ${g.i + 1} of ${g.n}</div><h2>Where are you hanging out?</h2></div>`,
      g.pir[p.id] > 0 ? `<div class="card slim">${btn('pirtog', '', pir ? '🏴‍☠️ PIRATE MODE ON: tap a spot to raid it' : `🏴‍☠️ Use a pirate card (${g.pir[p.id]} left)`, pir ? 'go' : 'ghost')}</div>` : '',
      `<div class="spots">${SPOTS.map(([ic, nm], s) => `<button class="spot ${pir ? 'raid' : ''}" data-do="spot" data-v="${s}"><span>${ic}</span><b>${nm}</b><i>${g.vals[s]}</i></button>`).join('')}</div>`,
      M.table(g), LIDO_RULES];
  },
  pub(g) {
    const M = MODS.lido;
    if (g.stage === 'pick') return [topbar(), `<div class="card center">${M.head(g)}<h2>Everyone is picking a spot… ☀️</h2>
      <div class="spots mini">${SPOTS.map(([ic, nm], s) => `<div class="spot"><span>${ic}</span><b>${nm}</b><i>${g.vals[s]}</i></div>`).join('')}</div></div>`, waitCard(), M.table(g), LIDO_RULES];
    const OUT = { raid: '🏴‍☠️ RAIDED!', flop: '🙃 Raid flopped', split: '🤝 Split', solo: '😎 All alone', empty: '🦗 Empty' };
    return [topbar(), `<div class="card">${M.head(g)}${g.spot.map((x, s) => `<div class="bopt ${x.out === 'raid' ? 'ok' : ''}"><div class="bt">${SPOTS[s][0]} ${SPOTS[s][1]} · ${g.vals[s]} <small>${OUT[x.out]}</small></div>
      <div class="bf">${[...x.camp.map(id => `${esc(pname(id))} +${g.gain[id]}`), ...x.raid.map(id => `🏴‍☠️ ${esc(pname(id))} +${g.gain[id]}`)].join(' · ') || '—'}</div></div>`).join('')}</div>`,
      M.table(g), nb(g.i + 1 >= g.n ? 'Final results 🏆' : 'Next round ➡️')];
  },
};
Object.assign(MH, {
  pirtog: () => { L.pirate = !L.pirate; render(); },
  spot: v => sendAct(L.cur, { s: Number(v), pirate: !!L.pirate }),
});

// ---------------- 🗺️ Treasure Hunt: hide, then dig with clues ----------------
const COLS = 'ABCDEFGHIJ';
// Bigger islands = harder: more squares to search, a few more treasures and digs to keep it fair.
const HUNT_LVL = {
  easy: { name: 'Easy', icon: '🏝️', w: 6, t: 3, digs: 24, min: 5 },
  medium: { name: 'Medium', icon: '🌴', w: 8, t: 4, digs: 32, min: 7 },
  hard: { name: 'Hard', icon: '🌋', w: 10, t: 5, digs: 44, min: 9 },
};
const cname = (c, w) => COLS[c % w] + (Math.floor(c / w) + 1);
const nbrs = (c, w) => {
  const r = Math.floor(c / w), k = c % w, out = [];
  for (let dr = -1; dr <= 1; dr++) for (let dk = -1; dk <= 1; dk++) {
    const rr = r + dr, kk = k + dk;
    if ((dr || dk) && rr >= 0 && rr < w && kk >= 0 && kk < w) out.push(rr * w + kk);
  }
  return out;
};
const huntRules = g => rules(`<p>Everyone secretly buries <b>${g.t} treasures</b> on a ${g.w}×${g.w} island.</p>
  <p>Then take turns digging one square. Find someone else's treasure: <b>+100</b>.</p>
  <p>Miss, and the square shows a <b>clue number</b>: how many still-buried treasures (anyone's, yours included) are in the 8 squares around it.</p>
  <p>When the digs run out, every treasure of yours nobody found is worth <b>+50</b>.</p>`);
MODS.hunt = {
  name: 'Treasure Hunt', icon: '🗺️', blurb: 'Bury treasure, dig with clues · Easy, Medium or Hard', bots: true,
  start(g) {
    const ok = Object.keys(HUNT_LVL).includes(g.cat), L0 = HUNT_LVL[ok ? g.cat : 'easy'], ids = gp().map(p => p.id), per = Math.max(L0.min, Math.ceil(L0.digs / ids.length));
    Object.assign(g, { cat: ok ? g.cat : 'easy', w: L0.w, t: L0.t, stage: 'hide', hide: {}, dug: {}, found: {}, order: shuffle(ids), last: null, per, n: per * ids.length });
  },
  turn(g) { const ids = gp().map(p => p.id), ord = g.order.filter(id => ids.includes(id)); return ord.length ? ord[g.i % ord.length] : null; },
  unfound: g => Object.keys(g.hide).flatMap(o => g.hide[o].filter(c => !g.found[o + ':' + c]).map(c => [o, c])),
  needs(g) {
    if (g.stage === 'hide') return gp().filter(p => !(p.id in g.hide));
    if (g.stage === 'dig') { const t = MODS.hunt.turn(g); return gp().filter(p => p.id === t); }
    return [];
  },
  act(g, pid, v) {
    const M = MODS.hunt;
    if (g.stage === 'hide') {
      if (pid in g.hide || !Array.isArray(v)) return false;
      const c = [...new Set(v.map(x => x | 0))].filter(x => x >= 0 && x < g.w * g.w);
      if (c.length !== g.t) return false;
      g.hide[pid] = c; return true;
    }
    if (g.stage !== 'dig' || M.turn(g) !== pid) return false;
    const c = v | 0;
    if (c < 0 || c >= g.w * g.w || g.dug[c] || (g.hide[pid] || []).includes(c)) return false;
    const found = Object.keys(g.hide).filter(o => o !== pid && g.hide[o].includes(c) && !g.found[o + ':' + c]);
    found.forEach(o => { g.found[o + ':' + c] = pid; addScore(pid, 100); });
    const ns = nbrs(c, g.w), clue = M.unfound(g).filter(([, x]) => ns.includes(x)).length;
    g.dug[c] = { by: pid, clue, found, n: g.i };
    g.last = { pid, c, found, clue };
    if (++g.i >= g.n || !M.unfound(g).length) g.stage = 'reveal';
    return 'bump'; // new turn = new screen key, so the next digger gets a fresh pass prompt
  },
  advance(g, force) {
    if (g.stage === 'hide') { gp().forEach(p => { if (!(p.id in g.hide)) g.hide[p.id] = MODS.hunt.bot(g, p); }); g.stage = 'dig'; return true; }
    if (g.stage === 'dig' && force) { g.last = { skip: MODS.hunt.turn(g) }; if (++g.i >= g.n) g.stage = 'reveal'; return true; }
    return false;
  },
  next: g => g.stage === 'reveal' ? 'end' : undefined,
  final(g) {
    return gp().map(p => {
      const left = (g.hide[p.id] || []).filter(c => !g.found[p.id + ':' + c]).length;
      addScore(p.id, left * 50);
      return `${p.emoji} ${p.name}: ${left} treasure${left === 1 ? '' : 's'} never found +${left * 50}`;
    });
  },
  bot(g, p) {
    if (g.stage === 'hide') {
      const cells = [];
      for (let tries = 0; cells.length < g.t; tries++) {
        const c = Math.random() * g.w * g.w | 0;
        if (!cells.includes(c) && (tries > 50 || !cells.some(x => nbrs(x, g.w).includes(c)))) cells.push(c);
      }
      return cells;
    }
    // Use only public clues plus our own hiding spots: remaining = clue − treasures found nearby since − our own still-buried ones.
    const mine = g.hide[p.id] || [], cand = [...Array(g.w * g.w).keys()].filter(c => !g.dug[c] && !mine.includes(c));
    let best = cand[0], bs = -1e9;
    for (const c of cand) {
      let s = 0.25 + rnd(0, 0.3);
      for (const d of nbrs(c, g.w)) {
        const D = g.dug[d];
        if (!D || D.found.length) continue;
        const later = nbrs(d, g.w).reduce((n, x) => n + (g.dug[x] && g.dug[x].n > D.n ? g.dug[x].found.length : 0), 0);
        const own = nbrs(d, g.w).filter(x => mine.includes(x) && !g.dug[x]).length;
        const k = D.clue - later - own, open = nbrs(d, g.w).filter(x => !g.dug[x] && !mine.includes(x)).length;
        s += k <= 0 ? -5 : k / Math.max(1, open);
      }
      if (s > bs) { bs = s; best = c; }
    }
    return best;
  },
  prog: g => g.stage === 'hide' ? `${HUNT_LVL[g.cat].icon} hiding` : `⛏️ ${Math.min(g.i + 1, g.n)}/${g.n}`,
  grid(g, { me = null, sel = [], doo = null, all = false } = {}) {
    const mine = me ? g.hide[me] || [] : [];
    const w = g.w;
    let h = `<div class="grid w${w}" style="grid-template-columns:22px repeat(${w},1fr)"><span></span>` + [...COLS.slice(0, w)].map(c => `<span class="gl">${c}</span>`).join('');
    for (let r = 0; r < w; r++) {
      h += `<span class="gl">${r + 1}</span>`;
      for (let k = 0; k < w; k++) {
        const c = r * w + k, d = g.dug[c];
        let cls = 'cell', txt = '';
        if (d) { cls += d.found.length ? ' dug hit' : ' dug n' + Math.min(d.clue, 4); txt = d.found.length ? '💰' : String(d.clue); }
        if (all) {
          const owners = Object.keys(g.hide).filter(o => g.hide[o].includes(c));
          if (owners.length) { cls += ' tre'; txt = owners.map(o => g.found[o + ':' + c] ? '💰' : pemoji(o)).join(''); }
        } else if (mine.includes(c)) { cls += ' mine'; txt = g.found[me + ':' + c] ? '☠️' : '💎'; }
        if (sel.includes(c)) { cls += ' sel'; txt = '💎'; }
        const can = doo && !d && !(doo === 'dig' && mine.includes(c));
        h += can ? `<button class="${cls}" data-do="${doo}" data-v="${c}">${txt}</button>` : `<span class="${cls}">${esc(txt)}</span>`;
      }
    }
    return h + '</div>';
  },
  lastLine(g) {
    const l = g.last;
    if (!l) return '';
    if (l.skip) return `<div class="news">⏩ ${esc(pname(l.skip))} skipped a turn.</div>`;
    return `<div class="news">${esc(pname(l.pid))} dug <b>${cname(l.c, g.w)}</b>: ${l.found.length
      ? `💰 found ${esc(l.found.map(pname).join(' & '))}'s treasure! <b>+${100 * l.found.length}</b>` : `nothing… clue <b>${l.clue}</b>`}</div>`;
  },
  table(g) {
    return statTable([['💎 hidden', p => (g.hide[p.id] ? g.hide[p.id].filter(c => !g.found[p.id + ':' + c]).length : '?')],
      ['Digs left', p => g.per - Object.values(g.dug).filter(d => d.by === p.id).length]]);
  },
  input(g, p) {
    const M = MODS.hunt;
    if (g.stage === 'hide') {
      const sel = keyed('hideSel', p.id, []);
      return [topbar(), `<div class="card"><div class="meta">${who(p)} · secret! · ${HUNT_LVL[g.cat].icon} ${HUNT_LVL[g.cat].name}</div><h2>Bury ${g.t} treasures 💎</h2><p class="tiny">Tap ${g.t} squares. Spread out or cluster up, your call.</p></div>`,
        `<div class="card">${M.grid(g, { sel, doo: 'hidecell' })}${btn('hidego', '', `Bury them! (${sel.length}/${g.t})`, sel.length === g.t ? 'go big' : 'ghost big')}</div>`, huntRules(g)];
    }
    return [topbar(), `<div class="card"><div class="meta">${who(p)} · your treasures are 💎</div><h2>Your turn to dig! ⛏️</h2>${M.lastLine(g)}</div>`,
      `<div class="card">${M.grid(g, { me: p.id, doo: 'dig' })}</div>`, M.table(g), huntRules(g)];
  },
  pub(g) {
    const M = MODS.hunt;
    if (g.stage === 'hide') return [topbar(), `<div class="card center"><div class="huge bob">🏝️</div><h2>Everyone is burying treasure… 🤫</h2></div>`, waitCard(), huntRules(g)];
    if (g.stage === 'dig') return [topbar(), `<div class="card"><h2>⛏️ ${esc(pname(M.turn(g)))} is digging…</h2>${M.lastLine(g)}</div>`,
      `<div class="card">${M.grid(g)}</div>`, M.table(g), `<div class="card slim">${btn('force', '', 'Skip this turn ⏩', 'ghost small')}</div>`, huntRules(g)];
    return [topbar(), `<div class="card center"><h2>🏝️ All treasure revealed!</h2>${M.lastLine(g)}<p class="tiny">Emoji = never found (+50 to its owner) · 💰 = dug up</p></div>`,
      `<div class="card">${M.grid(g, { all: true })}</div>`, M.table(g), nb('Final results 🏆')];
  },
};
Object.assign(MH, {
  hidecell: v => { const c = Number(v), s = L.hideSel, i = s.indexOf(c); if (i >= 0) s.splice(i, 1); else if (s.length < S.game.t) s.push(c); render(); },
  hidego: () => { if (L.hideSel.length === S.game.t) sendAct(L.cur, L.hideSel.slice()); },
  dig: v => sendAct(L.cur, Number(v)),
});

// ---------------- 🌙 Midnight Mutiny: social deduction ----------------
const ROLE = {
  mut: { icon: '🏴‍☠️', name: 'Mutineer', team: 'mut', desc: 'Each night, secretly pick someone to toss overboard. By day, act innocent! Mutineers win when they equal the rest of the crew.' },
  look: { icon: '🔭', name: 'Lookout', team: 'crew', desc: 'Each night, spy on one person to learn if they are a mutineer. Share it… or keep it secret?' },
  doc: { icon: '🩺', name: 'Ship’s Doctor', team: 'crew', desc: 'Each night, protect one person (even yourself) from being tossed. Not the same person two nights in a row.' },
  pass: { icon: '🧳', name: 'Passenger', team: 'crew', desc: 'No powers, just vibes. Each night you name a suspect (it feeds the ship gossip). By day, vote the mutineers into the brig!' },
};
const SUS = ['I saw {X} tiptoeing past the lifeboats at 2am. Suspicious! 🧐', '{X} had WAY too many desserts at the midnight buffet. Who has that energy? 🍰',
  'Why was {X} carrying a rope and a map? Just asking. 🪢', '{X} said "arr" in their sleep. I\'m just saying. 🏴‍☠️',
  '{X} keeps checking which way the ship is going… 🧭', 'Nobody needs sunglasses at night, {X}. 🕶️'];
const IDLE = ['I was at karaoke all night. I saw nothing! 🎤', 'Zzz… sorry, the waves put me to sleep. 😴', 'I\'m just here for the soft-serve. 🍦', 'Can we vote already? The pizza place closes soon. 🍕'];
const MUT_RULES = rules(`<p>Secret roles: 🏴‍☠️ Mutineers (1–2), 🔭 Lookout, 🩺 Ship's Doctor, 🧳 Passengers. Robot crewmates fill empty seats.</p>
  <p><b>Night:</b> everyone takes a secret turn. Mutineers pick someone to toss overboard (they float away happily on a pool noodle 🛟), the Lookout spies, the Doctor protects, passengers name a suspect.</p>
  <p><b>Day:</b> hear the news, the 🧁 frosting-footprint clue (two names, exactly one is a mutineer) and the robots' gossip, <b>argue out loud</b>, then vote someone into the brig.</p>
  <p>Crew wins when every mutineer is in the brig. Mutineers win when they equal the crew. Winning team <b>+200</b>, still aboard at the end <b>+50</b>.</p>`);
MODS.mutiny = {
  name: 'Midnight Mutiny', icon: '🌙', blurb: 'Find the secret mutineers · robots fill seats', fill: 7,
  start(g) {
    const ids = shuffle(gp().map(p => p.id)), nm = ids.length >= 7 ? 2 : 1;
    g.role = {};
    ids.forEach((id, i) => { g.role[id] = i < nm ? 'mut' : i === nm ? 'look' : i === nm + 1 ? 'doc' : 'pass'; });
    Object.assign(g, { alive: Object.fromEntries(ids.map(id => [id, true])), out: {}, night: 1, stage: 'roles', ack: {}, na: {}, votes: {},
      notes: {}, saved: {}, chat: [], acc: {}, claim: {}, clues: [], news: null, verdict: null, winner: null });
  },
  live: g => gp().filter(p => g.alive[p.id]),
  needs(g) {
    const M = MODS.mutiny;
    if (g.stage === 'roles') return gp().filter(p => !g.ack[p.id]);
    if (g.stage === 'night') return M.live(g).filter(p => !(p.id in g.na));
    if (g.stage === 'vote') return M.live(g).filter(p => !(p.id in g.votes));
    return [];
  },
  valid(g, pid, t) {
    const r = g.role[pid];
    if (t === null) return r !== 'mut';
    if (!g.alive[t]) return false;
    if (r === 'mut') return g.role[t] !== 'mut';
    if (r === 'doc') return g.saved[pid] !== t;
    return t !== pid;
  },
  act(g, pid, v) {
    if (g.stage === 'roles') { if (g.ack[pid]) return false; g.ack[pid] = 1; return true; }
    if (!g.alive[pid]) return false;
    if (g.stage === 'night') { if (pid in g.na || !MODS.mutiny.valid(g, pid, v)) return false; g.na[pid] = v; return true; }
    if (g.stage === 'vote') { if (pid in g.votes || !(v === 'skip' || (g.alive[v] && v !== pid))) return false; g.votes[pid] = v; return true; }
    return false;
  },
  win(g) {
    const live = MODS.mutiny.live(g), m = live.filter(p => g.role[p.id] === 'mut').length;
    return !m ? 'crew' : m >= live.length - m ? 'mut' : null;
  },
  advance(g) {
    const M = MODS.mutiny, live = M.live(g), has = (p, r) => g.role[p.id] === r && p.id in g.na;
    if (g.stage === 'roles') { g.stage = 'night'; g.na = {}; return true; }
    if (g.stage === 'night') {
      const muts = live.filter(p => has(p, 'mut')), human = muts.filter(p => !p.bot);
      const target = top1((human.length ? human : muts).map(p => g.na[p.id])); // robot mutineers follow a human partner
      const saved = !!target && live.some(p => has(p, 'doc') && g.na[p.id] === target);
      live.filter(p => g.role[p.id] === 'doc').forEach(p => { g.saved[p.id] = p.id in g.na ? g.na[p.id] : null; });
      live.filter(p => has(p, 'look') && g.na[p.id]).forEach(p => {
        (g.notes[p.id] = g.notes[p.id] || []).push({ t: g.na[p.id], mut: g.role[g.na[p.id]] === 'mut', night: g.night });
      });
      const sus = live.filter(p => has(p, 'pass') && g.na[p.id]).map(p => g.na[p.id]), c = {};
      sus.forEach(t => { c[t] = (c[t] || 0) + 1; });
      const e = Object.entries(c).sort((a, b) => b[1] - a[1]);
      const gossip = e.length && e[0][1] >= 2 && (e.length < 2 || e[1][1] < e[0][1]) ? e[0][0] : null;
      if (target && !saved) { g.alive[target] = false; g.out[target] = 'overboard'; }
      // Morning clue: frosting footprints point at two people, exactly one of them a mutineer.
      const lm = M.live(g).filter(p => g.role[p.id] === 'mut'), lc = M.live(g).filter(p => g.role[p.id] !== 'mut');
      const clue = lm.length && lc.length ? shuffle([pick(lm).id, pick(lc).id]) : null;
      g.news = { target, saved, gossip, clue };
      if (clue) g.clues.push(clue);
      M.chatter(g);
      g.winner = M.win(g); g.stage = g.winner ? 'over' : 'day'; return true;
    }
    if (g.stage === 'vote') {
      const c = {};
      Object.values(g.votes).forEach(v => { c[v] = (c[v] || 0) + 1; });
      const e = Object.entries(c).sort((a, b) => b[1] - a[1]);
      const out = e.length && e[0][0] !== 'skip' && (e.length < 2 || e[1][1] < e[0][1]) ? e[0][0] : null;
      if (out) { g.alive[out] = false; g.out[out] = 'brig'; }
      g.verdict = { out, votes: { ...g.votes } };
      g.winner = M.win(g); g.stage = g.winner ? 'over' : 'verdict'; return true;
    }
    return false;
  },
  next(g) {
    if (g.stage === 'day') { g.stage = 'vote'; g.votes = {}; return; }
    if (g.stage === 'verdict') { g.night++; g.stage = 'night'; g.na = {}; return; }
    if (g.stage === 'over') return 'end';
  },
  final(g) {
    return gp().map(p => {
      const R = ROLE[g.role[p.id]], won = (R.team === 'mut') === (g.winner === 'mut');
      addScore(p.id, (won ? 200 : 0) + (g.alive[p.id] ? 50 : 0));
      return `${p.emoji} ${p.name}: ${R.icon} ${R.name}${won ? ' · won +200' : ''}${g.alive[p.id] ? ' · still aboard +50' : ''}`;
    });
  },
  winners: g => gp().filter(p => (ROLE[g.role[p.id]].team === 'mut') === (g.winner === 'mut')).map(p => p.id), // team game: whole winning side wins
  chatter(g) { // robots "talk" at breakfast; their accusations steer robot votes
    const live = MODS.mutiny.live(g);
    g.chat = []; g.acc = {};
    const say = (p, t, who, w = 1) => { g.chat.push([p.emoji + ' ' + p.name, t]); if (who) g.acc[who] = (g.acc[who] || 0) + w; };
    const gs = g.news.gossip && g.alive[g.news.gossip] ? g.news.gossip : null;
    if (gs) g.acc[gs] = 1;
    (g.news.clue || []).forEach(id => { g.acc[id] = (g.acc[id] || 0) + 1.5; });
    for (const b of shuffle(live.filter(p => p.bot))) {
      const r = g.role[b.id], others = live.filter(p => p.id !== b.id), notes = g.notes[b.id] || [];
      if (!others.length) continue;
      if (r === 'look') {
        const hit = notes.find(n => n.mut && g.alive[n.t]);
        if (hit) { g.claim[b.id] = 1; say(b, `I'm the Lookout! 🔭 My spyglass caught ${pname(hit.t)} sneaking out of the captain's cabin. MUTINEER!`, hit.t, 3); continue; }
        const ok = notes.filter(n => !n.mut && g.alive[n.t]).pop();
        if (ok && Math.random() < 0.6) { say(b, `I have a really good feeling about ${pname(ok.t)}. Trust me on this one. 😇`); continue; }
      }
      if (r === 'mut') {
        const t = pick(others.filter(p => g.role[p.id] !== 'mut'));
        if (t) say(b, pick(SUS).replace('{X}', pname(t.id)), t.id);
        continue;
      }
      if (gs && gs !== b.id && Math.random() < 0.5) { say(b, `Everyone keeps whispering about ${pname(gs)}… I'm with them. 👀`, gs); continue; }
      if (Math.random() < 0.35) { say(b, pick(IDLE)); continue; }
      const t = pick(others);
      say(b, pick(SUS).replace('{X}', pname(t.id)), t.id);
    }
  },
  // Public-info suspicion a robot can reason with: footprint clues, revealed roles of anyone out, Lookout claims, today's chatter.
  suspicion(g, viewer, x) {
    const known = id => !g.alive[id] ? g.role[id] : (g.notes[viewer] || []).some(n => n.t === id && !n.mut) ? 'crew' : null;
    let s = (g.acc[x] || 0) + rnd(0, 0.8);
    for (const [a, b] of g.clues) {
      if (a !== x && b !== x) continue;
      const other = known(a === x ? b : a);
      s += !other ? 2 : other === 'mut' ? -6 : 10; // partner proven innocent → x must be the mutineer
    }
    if ((g.notes[viewer] || []).some(n => n.t === x)) s += (g.notes[viewer].find(n => n.t === x).mut ? 50 : -50);
    return s;
  },
  bot(g, p) {
    const M = MODS.mutiny, live = M.live(g), r = g.role[p.id], acc = x => g.acc[x.id] || 0;
    const best = list => list.reduce((b, x) => { const sc = M.suspicion(g, p.id, x.id); return sc > b.sc ? { sc, x } : b; }, { sc: -1e9, x: list[0] }).x;
    if (g.stage === 'roles') return 1;
    if (g.stage === 'night') {
      const c = live.filter(x => M.valid(g, p.id, x.id));
      if (!c.length) return null;
      if (r === 'mut') return wpick(c, x => 1 + (g.claim[x.id] ? 6 : 0) + (x.bot ? 0 : 0.5)).id;
      if (r === 'doc') return M.valid(g, p.id, p.id) && Math.random() < 0.4 ? p.id : wpick(c, x => 1 + (g.claim[x.id] ? 4 : 0)).id;
      if (r === 'look') { const seen = (g.notes[p.id] || []).map(n => n.t), fresh = c.filter(x => !seen.includes(x.id)); return pick(fresh.length ? fresh : c).id; }
      return best(c).id;
    }
    if (g.stage === 'vote') {
      const others = live.filter(x => x.id !== p.id), notes = g.notes[p.id] || [];
      if (r === 'look') { const hit = notes.find(n => n.mut && g.alive[n.t]); if (hit) return hit.t; }
      if (r === 'mut') return best(others.filter(x => g.role[x.id] !== 'mut')).id; // blend in: pile onto the most-suspected crewmate
      if (Math.random() < 0.08) return 'skip';
      return best(others).id;
    }
    return null;
  },
  prog: g => `🌙 Night ${g.night}`,
  roleCard(g, pid) {
    const r = g.role[pid], R = ROLE[r], notes = g.notes[pid] || [];
    const mates = gp().filter(p => p.id !== pid && g.role[p.id] === 'mut').map(p => p.emoji + ' ' + p.name);
    return `<div class="card center role ${R.team}"><div class="huge">${R.icon}</div><h2>${esc(pname(pid))}: you are the ${R.name}!</h2><p>${R.desc}</p>
      ${r === 'mut' ? `<p><b>Fellow mutineers:</b> ${esc(mates.join(', ') || 'just you!')}</p>` : ''}
      ${notes.length ? `<div class="notes">${notes.map(n => `<div>Night ${n.night}: ${esc(pname(n.t))} is ${n.mut ? '🏴‍☠️ a MUTINEER' : '✅ innocent'}</div>`).join('')}</div>` : ''}
      ${g.alive[pid] ? '' : `<p>You're out (${g.out[pid] === 'brig' ? '🔒 in the brig' : '🛟 overboard'}). Keep watching!</p>`}</div>`;
  },
  aboard(g) {
    const out = gp().filter(p => !g.alive[p.id]);
    return `<div class="card"><h3>🛳️ Still aboard</h3><div class="chips">${MODS.mutiny.live(g).map(p => `<span class="chip">${esc(p.emoji)} ${esc(p.name)}</span>`).join('')}</div>
      ${out.length ? `<h3 style="margin-top:12px">Gone</h3>${out.map(p => `<div class="rrow">${esc(p.emoji)} ${esc(p.name)}<span>${g.out[p.id] === 'brig' ? '🔒 brig' : '🛟 overboard'} · ${ROLE[g.role[p.id]].icon} ${ROLE[g.role[p.id]].name}</span></div>`).join('')}` : ''}</div>`;
  },
  peekBtn: () => S.players.some(p => p.dev === DEV) ? `<div class="card slim">${btn('sub', 'role', '🤫 Peek at my secret role', 'ghost small')}</div>` : '',
  input(g, p) {
    const M = MODS.mutiny, r = g.role[p.id], R = ROLE[r];
    if (g.stage === 'roles') return [topbar(), M.roleCard(g, p.id), `<div class="card slim">${btn('ack', '', 'Got it 🤫', 'go big')}</div>`];
    const opts = (list, extra = '') => `<div class="opts">${list.map(x => btn('ntarget', x.id, `${esc(x.emoji)} ${esc(x.name)}`, 'opt')).join('')}${extra}</div>`;
    if (g.stage === 'night') {
      const c = M.live(g).filter(x => M.valid(g, p.id, x.id));
      const ask = { mut: '🏴‍☠️ Who gets tossed overboard tonight?', look: '🔭 Who do you spy on?', doc: '🩺 Who do you protect tonight?', pass: '😴 Who do you suspect? (feeds the gossip)' }[r];
      return [topbar(), `<div class="card"><div class="meta">${who(p)} · ${R.icon} ${R.name} · Night ${g.night}</div><h2>${ask}</h2>
        ${r === 'mut' ? `<p class="tiny">Fellow mutineers: ${esc(gp().filter(x => x.id !== p.id && g.role[x.id] === 'mut').map(x => x.emoji + ' ' + x.name).join(', ') || 'none')}</p>` : ''}
        ${(g.notes[p.id] || []).map(n => `<p class="tiny">Night ${n.night}: ${esc(pname(n.t))} is ${n.mut ? '🏴‍☠️ a MUTINEER' : '✅ innocent'}</p>`).join('')}</div>`, opts(c)];
    }
    return [topbar(), `<div class="card"><div class="meta">${who(p)} · ${R.icon} ${R.name}</div><h2>🗳️ Who goes to the brig?</h2></div>`,
      opts(M.live(g).filter(x => x.id !== p.id), btn('vote', 'skip', '🤷 Skip (no one)', 'ghost'))];
  },
  pub(g) {
    const M = MODS.mutiny;
    if (g.stage === 'roles') return [topbar(), `<div class="card center"><div class="huge bob">🌙</div><h2>Everyone, secretly check your role! 🤫</h2></div>`, waitCard(), MUT_RULES];
    if (g.stage === 'night') return [topbar(), `<div class="card center night"><div class="huge bob">🌙</div><h2>Night ${g.night}… the ship is asleep. Shhh! 🤫</h2></div>`, waitCard(), M.aboard(g), M.peekBtn()];
    if (g.stage === 'vote') return [topbar(), `<div class="card center"><h2>🗳️ Voting…</h2></div>`, waitCard(), M.aboard(g), M.peekBtn()];
    if (g.stage === 'over') {
      return [topbar(), `<div class="card center win"><div class="huge bob">${g.winner === 'mut' ? '🏴‍☠️' : '⚓'}</div>
        <h2>${g.winner === 'mut' ? 'The mutineers took the ship!' : 'The crew caught every mutineer!'}</h2>${M.newsLine(g)}</div>`,
        `<div class="card"><h3>Who was who</h3>${gp().map(p => `<div class="rrow">${esc(p.emoji)} ${esc(p.name)}<span>${ROLE[g.role[p.id]].icon} ${ROLE[g.role[p.id]].name}${g.alive[p.id] ? '' : g.out[p.id] === 'brig' ? ' 🔒' : ' 🛟'}</span></div>`).join('')}</div>`,
        nb('Final results 🏆')];
    }
    if (g.stage === 'day') {
      return [topbar(), `<div class="card center day"><div class="huge">☀️</div><h2>Good morning, Night ${g.night} is over!</h2>${M.newsLine(g)}</div>`,
        g.chat.length ? `<div class="card"><h3>🤖 Breakfast chatter</h3>${g.chat.map(([n, t]) => `<div class="chat"><b>${esc(n)}:</b> ${esc(t)}</div>`).join('')}</div>` : '',
        M.aboard(g), `<div class="card center"><h3>🗣️ Argue it out loud!</h3><p>Who's acting fishy? When you're ready, start the vote.</p></div>`, nb('Start the vote 🗳️'), M.peekBtn()];
    }
    const v = g.verdict, votes = Object.entries(v.votes);
    return [topbar(), `<div class="card center"><div class="huge">${v.out ? '🔒' : '🤷'}</div><h2>${v.out
      ? `${esc(pname(v.out))} goes to the brig… they were ${g.role[v.out] === 'mut' ? 'a 🏴‍☠️ MUTINEER!' : `the ${ROLE[g.role[v.out]].icon} ${ROLE[g.role[v.out]].name}. Oops!`}`
      : 'No majority. Nobody goes to the brig.'}</h2></div>`,
      `<div class="card"><h3>Votes</h3>${votes.map(([a, b]) => `<div class="rrow">${esc(pname(a))}<span>→ ${b === 'skip' ? '🤷 skip' : esc(pname(b))}</span></div>`).join('')}</div>`,
      M.aboard(g), nb('Next night 🌙'), M.peekBtn()];
  },
  newsLine(g) {
    const n = g.news;
    if (!n) return '';
    let s = !n.target ? '<p>A quiet night. Nobody went overboard. 🌊</p>'
      : n.saved ? `<p>The mutineers tried to toss ${esc(pname(n.target))} overboard, but the 🩺 Doctor saved them!</p>`
        : `<p>🛟 ${esc(pname(n.target))} was tossed overboard! (They're floating happily on a pool noodle.) They were the ${ROLE[g.role[n.target]].icon} ${ROLE[g.role[n.target]].name}.</p>`;
    if (n.clue && g.stage !== 'over') s += `<p class="clue">🧁 Frosting footprints from the midnight buffet lead to <b>${esc(pname(n.clue[0]))}</b> and <b>${esc(pname(n.clue[1]))}</b>. Exactly one of them is a mutineer!</p>`;
    if (n.gossip && g.alive[n.gossip]) s += `<p class="tiny">🗞️ Ship gossip: lots of passengers suspect ${esc(pname(n.gossip))}…</p>`;
    return s;
  },
};
function roleView() {
  const g = S.game;
  if (!g || g.type !== 'mutiny') { L.sub = null; return view(); }
  const mine = S.players.filter(p => p.dev === DEV && g.role[p.id]);
  return [topbar(), L.peek && mine.some(p => p.id === L.peek) ? MODS.mutiny.roleCard(g, L.peek) : `<div class="card center"><h2>🤫 Whose role?</h2><p>Make sure nobody else is looking!</p></div>`,
    `<div class="card slim">${mine.map(p => btn('peek', p.id, `${L.peek === p.id ? '🙈 Hide' : '👀 Show'} ${esc(p.emoji)} ${esc(p.name)}`, 'ghost')).join('')}${btn('unpeek', '', '⬅️ Back to the game', 'go')}</div>`];
}
Object.assign(MH, {
  ack: () => sendAct(L.cur, 1),
  ntarget: v => sendAct(L.cur, v),
  vote: v => sendAct(L.cur, v),
  unpeek: () => { L.peek = null; L.sub = null; render(); },
  peek: v => { L.peek = L.peek === v ? null : v; render(); },
});
