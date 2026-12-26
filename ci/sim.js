// Headless rules check: plays every strategy game many times with robots in every seat
// (the "human" seats also use robot moves) and asserts each game finishes cleanly.
// Run: node ci/sim.js
const vm = require('vm'), fs = require('fs'), path = require('path');
const www = path.join(__dirname, '../app/src/main/assets/www');
const ctx = {
  console, URLSearchParams, Math, JSON, Date, Object, Array, Number, String, Set, Map, Promise, setTimeout: () => 0, clearTimeout() {},
  location: { search: '?host=1' }, localStorage: { getItem: () => null, setItem() {} },
  document: { addEventListener() {}, querySelector: () => null, body: { classList: { toggle() {} } } },
  fetch: () => new Promise(() => {}), confirm: () => true, window: { scrollTo() {} },
};
vm.createContext(ctx);
ctx.performance = { now: () => 0 };
for (const f of ['data.js', 'strategy.js', 'app.js']) vm.runInContext(fs.readFileSync(path.join(www, f), 'utf8'), ctx, { filename: f });
vm.runInContext(`
  render = () => {}; publish = () => {}; saveBoard = () => {};
  function simulate(type, humans, bots, cat) {
    S = { k: 1, phase: 'lobby', players: [], bots, scores: {}, game: null, board: emptyBoard() };
    for (let i = 0; i < humans; i++) S.players.push({ id: 'h' + i, name: 'H' + i, emoji: '🙂', dev: 'd' + i });
    apply({ t: 'start', game: type, cat, k: S.k });
    if (type === 'hunt' && S.game.w !== ({ medium: 8, hard: 10 }[cat] || 6)) throw new Error('hunt: wrong island size for ' + cat);
    if (S.phase !== 'game') throw new Error(type + ' did not start');
    const seats = gp().length;
    for (let steps = 0; steps < 2000; steps++) {
      if (S.phase === 'results') return { seats, rows: S.result.rows, notes: S.result.notes };
      const g = S.game, m = MODS[g.type], need = needs();
      if (!need.length) { apply({ t: 'next', k: S.k }); continue; }
      const k0 = S.k, before = JSON.stringify(need.map(p => p.id));
      for (const p of need) act(p.id, m.bot(g, Object.assign({}, p, { bot: true })));
      if (S.k === k0 && JSON.stringify(needs().map(p => p.id)) === before) throw new Error(type + ' stalled at stage ' + g.stage);
    }
    throw new Error(type + ' never finished');
  }
`, ctx);
const stats = {};
for (const [type, humans, bots, cat] of [['hunt', 3, 1, 'medium'], ['hunt', 2, 2, 'hard'], ['hunt', 1, 1, 'hard'], ['raid', 4, 0], ['raid', 2, 3], ['lido', 4, 1], ['lido', 1, 1], ['hunt', 4, 1], ['hunt', 2, 0], ['mutiny', 4, 0], ['mutiny', 1, 0], ['mutiny', 4, 3]]) {
  for (let i = 0; i < 200; i++) {
    const r = ctx.simulate(type, humans, bots, cat);
    const s = (stats[type] = stats[type] || { games: 0, seats: new Set(), top: 0, mutWins: 0 });
    s.games++; s.seats.add(r.seats); s.top = Math.max(s.top, r.rows[0][1]);
    if (type === 'mutiny') {
      if (r.seats < 7) throw new Error('mutiny should fill to 7 seats, got ' + r.seats);
      if (r.notes.some(n => n.includes('Mutineer') && n.includes('won'))) s.mutWins++;
    }
    if (r.rows.some(([, sc]) => !Number.isFinite(sc) || sc < 0)) throw new Error(type + ' bad score ' + JSON.stringify(r.rows));
  }
}
// Speed Splash: faster correct answers score more; wrong / timed-out answers score 0.
vm.runInContext(`
  S = { k: 1, phase: 'lobby', players: [], bots: 0, scores: {}, game: null, board: emptyBoard() };
  ['fast', 'slow', 'wrong', 'late'].forEach((n, i) => S.players.push({ id: n, name: n, emoji: '🙂', dev: 'd' + i }));
  apply({ t: 'start', game: 'speed', cat: 'home', k: S.k });
  if (S.game.qs.length !== 10 || S.game.qs.some(q => q.cat !== 'home')) throw new Error('speed: bad question set');
  while (S.phase === 'game') {
    const c = S.game.qs[S.game.i].c;
    act('fast', { a: c, ms: 1500 }); act('slow', { a: c, ms: 15000 }); act('wrong', { a: (c + 1) % 4, ms: 500 });
    act('late', { a: -1, ms: 99999 });
    if (S.game.stage !== 'reveal') throw new Error('speed: did not reveal after all answered');
    apply({ t: 'next', k: S.k });
  }
  const sc = Object.fromEntries(S.result.rows.map(([n, s]) => [n.split(' ')[1], s]));
  if (!(sc.fast === 9600 && sc.slow === 6300 && sc.wrong === 0 && sc.late === 0)) throw new Error('speed scores ' + JSON.stringify(sc));
`, ctx);
console.log('speed ok');
for (const [t, s] of Object.entries(stats)) console.log(t, s.games, 'games ok · seats', [...s.seats].join('/'), '· best score', s.top, t === 'mutiny' ? `· mutineers won ${s.mutWins}` : '');
console.log('ALL SIMULATIONS PASSED');
