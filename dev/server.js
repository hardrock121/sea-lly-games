// Dev-only mirror of GameServer.java for testing the web app in a desktop browser: node dev/server.js
const http = require('http'), fs = require('fs'), path = require('path');
const www = path.join(__dirname, '../app/src/main/assets/www'), port = +process.env.PORT || 8080;
let state = 'null', version = 0, actions = [], board = 'null';
const types = { '.html': 'text/html', '.js': 'application/javascript', '.css': 'text/css' };
http.createServer((req, res) => {
  let body = '';
  req.on('data', c => body += c);
  req.on('end', () => {
    const u = new URL(req.url, 'http://x'), post = req.method === 'POST', json = s => { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(s); };
    switch (u.pathname) {
      case '/api/state':
        if (post) { state = body; return json(`{"v":${++version}}`); }
        return json(+u.searchParams.get('v') === version ? `{"v":${version}}` : `{"v":${version},"s":${state}}`);
      case '/api/action': actions.push(body); return json('{"ok":true}');
      case '/api/actions': return json(JSON.stringify({ last: actions.length, items: actions.slice(+u.searchParams.get('after') || 0) }));
      case '/api/reset': actions = []; state = 'null'; version++; return json('{"ok":true}');
      case '/api/board': if (post) { board = body; return json('{"ok":true}'); } return json(board);
      case '/api/info': return json(`{"port":${port},"ips":[{"n":"wlan0","ip":"127.0.0.1"}]}`);
    }
    const f = path.join(www, u.pathname === '/' ? 'index.html' : path.normalize(u.pathname));
    if (!f.startsWith(www) || !fs.existsSync(f)) { res.writeHead(404); return res.end('not found'); }
    res.writeHead(200, { 'Content-Type': types[path.extname(f)] || 'application/octet-stream' });
    res.end(fs.readFileSync(f));
  });
}).listen(port, () => console.log('dev server on http://localhost:' + port));
