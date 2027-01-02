// Online mirror of GameServer.java for Vercel: same /api/* routes, but every call carries ?r=ROOM
// and state lives in Upstash Redis (serverless functions keep no memory between requests).
const URL_ = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
const TOKEN = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
const DAY = 86400, MAX_BODY = 1_000_000;

// Each route is one Lua script so it costs one Redis command per request.
const SET_STATE = `local v=redis.call('INCR',KEYS[1]) redis.call('EXPIRE',KEYS[1],${DAY})
redis.call('SET',KEYS[2],v..'|'..ARGV[1],'EX',${DAY}) return v`;
const PUSH = `redis.call('RPUSH',KEYS[1],ARGV[1]) redis.call('EXPIRE',KEYS[1],${DAY}) return 1`;
const RANGE = `local n=redis.call('LLEN',KEYS[1]) local a=tonumber(ARGV[1]) if a>n then a=n end
return {n, redis.call('LRANGE',KEYS[1],a,-1)}`;

async function redis(...cmd) {
  const r = await fetch(URL_, { method: 'POST', headers: { Authorization: `Bearer ${TOKEN}`, 'Content-Type': 'application/json' }, body: JSON.stringify(cmd) });
  const j = await r.json();
  if (j.error) throw new Error(j.error);
  return j.result;
}
const json = (s, status = 200) => new Response(s, { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });

async function handle(req) {
  if (!URL_ || !TOKEN) return json('{"error":"Redis not configured"}', 500);
  const q = new URL(req.url).searchParams, post = req.method === 'POST', room = (q.get('r') || '').toUpperCase();
  const body = post ? await req.text() : '';
  if (body.length > MAX_BODY) return json('{"error":"too big"}', 413);
  const p = q.get('p');
  if (p === 'info') return json('{"online":true,"port":443,"ips":[]}');
  if (!/^[A-Z0-9]{4,8}$/.test(room)) return json('{"error":"bad room"}', 400);
  const k = x => `sg:${x}:${room}`;
  switch (p) {
    case 'state': {
      if (post) return json(`{"v":${await redis('EVAL', SET_STATE, 2, k('v'), k('s'), body)}}`);
      const raw = await redis('GET', k('s'));
      if (!raw) return json('{"v":0,"s":null}');
      const bar = raw.indexOf('|'), v = raw.slice(0, bar);
      return json(q.get('v') === v ? `{"v":${v}}` : `{"v":${v},"s":${raw.slice(bar + 1)}}`);
    }
    case 'action':
      await redis('EVAL', PUSH, 1, k('a'), body);
      return json('{"ok":true}');
    case 'actions': {
      const [last, items] = await redis('EVAL', RANGE, 1, k('a'), Math.max(0, +q.get('after') || 0));
      return json(JSON.stringify({ last, items }));
    }
    case 'reset':
      await redis('DEL', k('a'));
      await redis('EVAL', SET_STATE, 2, k('v'), k('s'), 'null');
      return json('{"ok":true}');
    case 'board':
      if (post) { await redis('SET', k('b'), body, 'EX', 120 * DAY); return json('{"ok":true}'); }
      return json((await redis('GET', k('b'))) || 'null');
  }
  return json('{"error":"not found"}', 404);
}

export const GET = handle, POST = handle;
