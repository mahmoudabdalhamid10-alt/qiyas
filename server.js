// Qiyas - minimal server so the same repo deploys on Render as well as Vercel.
// Holds the Clothsy key server-side; the browser never sees it.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';

const PORT = process.env.PORT || 10000;
const ROOT = process.cwd();

const server = http.createServer((req, res) => {
  if (req.url === '/api/health') {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({
      ok: true,
      service: 'qiyas',
      hasKey: Boolean(process.env.CLOTHSY_API_KEY),
      env: process.env.QIYAS_ENV || 'unset',
      time: new Date().toISOString()
    }));
    return;
  }
  const file = req.url === '/' ? '/index.html' : req.url.split('?')[0];
  const full = path.join(ROOT, path.normalize(file).replace(/^(\.\.[/\\])+/, ''));
  fs.readFile(full, (err, data) => {
    if (err) { res.writeHead(404); res.end('not found'); return; }
    const ext = path.extname(full);
    const type = ext === '.html' ? 'text/html; charset=utf-8' : ext === '.css' ? 'text/css' : ext === '.js' ? 'text/javascript' : 'application/octet-stream';
    res.writeHead(200, { 'content-type': type });
    res.end(data);
  });
});

server.listen(PORT, () => console.log('qiyas listening on ' + PORT));
