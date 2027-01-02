// Relay check against a real Redis REST endpoint (Upstash, or the local emulator):
// KV_REST_API_URL=http://localhost:8079 KV_REST_API_TOKEN=test node ci/relay-test.mjs
import assert from 'node:assert/strict';
const { GET, POST } = await import('../api/relay.mjs');
const room = 'T' + Math.random().toString(36).slice(2, 6).toUpperCase();
const call = async (p, q = '', body) => {
  const req = new Request(`https://x/api/relay?p=${p}&r=${room}${q}`, body === undefined ? {} : { method: 'POST', body });
  const res = await (body === undefined ? GET : POST)(req);
  return [res.status, await res.json()];
};
assert.deepEqual(await call('state', '&v=-1'), [200, { v: 0, s: null }]);
const [, { v }] = await call('state', '', JSON.stringify({ phase: 'lobby', n: 'a|b' }));
assert.deepEqual(await call('state', '&v=-1'), [200, { v, s: { phase: 'lobby', n: 'a|b' } }]);
assert.deepEqual(await call('state', '&v=' + v), [200, { v }]);
await call('action', '', '{"t":"join"}'); await call('action', '', '{"t":"x"}');
assert.deepEqual((await call('actions', '&after=1'))[1], { last: 2, items: ['{"t":"x"}'] });
assert.deepEqual((await call('actions', '&after=9'))[1], { last: 2, items: [] });
await call('reset', '', '');
assert.deepEqual((await call('actions', '&after=0'))[1], { last: 0, items: [] });
assert.equal((await call('state', '&v=' + v))[1].s, null);
assert.equal((await call('board'))[1], null);
await call('board', '', '{"p":{}}');
assert.deepEqual((await call('board'))[1], { p: {} });
const bad = await GET(new Request('https://x/api/relay?p=state&r=a!'));
assert.equal(bad.status, 400);
console.log('relay ok');
