// Qiyas — Arabic-first virtual try-on and fit widget for small clothing sellers.
// One Node process serves the static front end and the API. The Clothsy key stays server-side.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import sharp from 'sharp';

const PORT = process.env.PORT || 10000;
const ROOT = process.cwd();
const DATA = path.join(ROOT, 'data');
const CLOTHSY_BASE = 'https://api.clothsyai.fabricvton.com/api/v1';
const PUBLIC_BASE = process.env.QIYAS_PUBLIC_BASE || 'https://qiyas-exjc.onrender.com';

fs.mkdirSync(DATA, { recursive: true });

// ---------- sample-only mode ----------
// Until a reviewed consent flow ships, the public demo only accepts the built-in
// Clothsy sample photos. A stranger's own photo is refused before it is sent anywhere.
const SAMPLE_ONLY = process.env.SAMPLE_ONLY !== 'false';
const sha256 = (buf) => crypto.createHash('sha256').update(buf).digest('hex');
const SAMPLE_HASHES = new Set();
for (const f of ['sample-good.png', 'sample-bad.png']) {
  try { SAMPLE_HASHES.add(sha256(fs.readFileSync(path.join(ROOT, 'public', 'assets', f)))); } catch {}
}
const isSample = (buf) => SAMPLE_HASHES.has(sha256(buf));

// ---------- tiny JSON store ----------
function readJson(file, fallback) {
  try { return JSON.parse(fs.readFileSync(path.join(DATA, file), 'utf8')); }
  catch { return fallback; }
}
function writeJson(file, value) {
  fs.writeFileSync(path.join(DATA, file), JSON.stringify(value, null, 2));
}
function bump(stat, n = 1) {
  const s = readJson('stats.json', {});
  s[stat] = (s[stat] || 0) + n;
  writeJson('stats.json', s);
}

// ---------- http helpers ----------
function sendJson(res, code, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(code, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  res.end(body);
}
function readBody(req, limit = 6 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (c) => {
      size += c.length;
      if (size > limit) { reject(new Error('TOO_LARGE')); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}
function serveFile(res, relPath) {
  const full = path.join(ROOT, path.normalize(relPath).replace(/^(\.\.[/\\])+/, ''));
  fs.readFile(full, (err, data) => {
    if (err) { res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' }); res.end('not found'); return; }
    const ext = path.extname(full).toLowerCase();
    const types = {
      '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8',
      '.js': 'text/javascript; charset=utf-8', '.json': 'application/json; charset=utf-8',
      '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp',
      '.svg': 'image/svg+xml', '.ico': 'image/x-icon'
    };
    res.writeHead(200, { 'content-type': types[ext] || 'application/octet-stream' });
    res.end(data);
  });
}

// ---------- photo gate ----------
// Real measurements on the actual pixels. What it cannot check, it does not claim to check.
async function gatePhoto(buf) {
  const reasons = [];
  let meta;
  try {
    meta = await sharp(buf).metadata();
  } catch {
    return { ok: false, score: 0, reasons: ['الملف مش صورة مقروءة'], metrics: {} };
  }
  const format = meta.format;
  if (!['jpeg', 'png', 'webp'].includes(format)) reasons.push('الصيغة لازم تكون JPG أو PNG');
  if (buf.length > 4 * 1024 * 1024) reasons.push('الصورة أكبر من 4 ميجا، صغّرها وحاول تاني');

  const w = meta.width || 0, h = meta.height || 0;
  if (w < 400 || h < 600) reasons.push('الصورة صغيرة أوي، محتاجين صورة أوضح وأطول');
  const ratio = h / (w || 1);
  if (ratio < 1.2) reasons.push('الصورة مش طولية — وقف بعيد شوية عشان يبان الجسم كله');

  // grayscale stats on a small copy: brightness and focus
  const { data } = await sharp(buf).rotate().resize(128, 128, { fit: 'inside' }).grayscale().raw().toBuffer({ resolveWithObject: true });
  const n = data.length;
  let sum = 0;
  for (let i = 0; i < n; i++) sum += data[i];
  const mean = sum / n;
  if (mean < 45) reasons.push('الصورة غامقة — صوّر في نور أحسن');
  if (mean > 225) reasons.push('الصورة فاتحة أوي — في نور قوي على الوش');

  // focus: mean absolute gradient over the small copy
  let gsum = 0, gcount = 0;
  for (let y = 1; y < 128; y++) {
    for (let x = 1; x < 128; x++) {
      const i = y * 128 + x;
      if (i >= n) continue;
      gsum += Math.abs(data[i] - data[i - 1]) + Math.abs(data[i] - data[i - 128]);
      gcount += 2;
    }
  }
  const sharpness = gcount ? gsum / gcount : 0;
  if (sharpness < 6) reasons.push('الصورة مش واضحة (مهزوزة أو مش متظبطة)');

  let score = 100;
  score -= Math.min(40, reasons.length * 15);
  if (ratio < 1.6) score -= 10;
  if (mean < 70 || mean > 200) score -= 10;
  score = Math.max(0, Math.min(100, score));

  return {
    ok: reasons.length === 0,
    score,
    reasons,
    metrics: { format, width: w, height: h, aspect: Number(ratio.toFixed(2)), brightness: Math.round(mean), sharpness: Number(sharpness.toFixed(1)), bytes: buf.length }
  };
}


// The key can arrive as an environment variable or as a Render secret file.
// A secret file wins when it holds a real key, because Render's env editor does not
// always keep a pasted value, and a file is the more reliable place for it.
function clothsyKey() {
  try {
    const f = fs.readFileSync('/etc/secrets/clothsy_key', 'utf8').trim();
    if (f.startsWith('clothsy_live_')) return { key: f, source: 'secret-file' };
  } catch { /* no secret file */ }
  const env = (process.env.CLOTHSY_API_KEY || '').trim();
  return { key: env, source: env.startsWith('clothsy_live_') ? 'env' : 'env-placeholder' };
}

// ---------- Clothsy client ----------
function multipartImage(buf, filename, contentType) {
  const boundary = '----qiyas' + crypto.randomBytes(8).toString('hex');
  const head = Buffer.from(
    `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${filename}"\r\n` +
    `Content-Type: ${contentType}\r\n\r\n`
  );
  const tail = Buffer.from(`\r\n--${boundary}--\r\n`);
  return { body: Buffer.concat([head, buf, tail]), boundary };
}

function multipartField(buf, field, filename, contentType) {
  const boundary = '----qiyas' + crypto.randomBytes(8).toString('hex');
  const head = Buffer.from(
    `--${boundary}\r\nContent-Disposition: form-data; name="${field}"; filename="${filename}"\r\n` +
    `Content-Type: ${contentType}\r\n\r\n`
  );
  const tail = Buffer.from(`\r\n--${boundary}--\r\n`);
  return { body: Buffer.concat([head, buf, tail]), boundary };
}

async function clothsyUpload(buf) {
  const { key } = clothsyKey();
  if (!key) throw new Error('NO_KEY');
  // Clothsy accepts JPEG or PNG. Normalise whatever the shopper sent.
  const png = await sharp(buf).rotate().resize({ width: 1400, withoutEnlargement: true }).png().toBuffer();
  const { body, boundary } = multipartImage(png, 'shopper.png', 'image/png');
  const r = await fetch(`${CLOTHSY_BASE}/images`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${key}`, 'content-type': `multipart/form-data; boundary=${boundary}` },
    body
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error('UPLOAD_' + r.status + ':' + (j.code || j.error || 'unknown'));
  return j.id;
}

async function clothsyTryon({ personImageId, garmentImageUrl, title }) {
  const { key } = clothsyKey();
  if (!key) throw new Error('NO_KEY');
  const payload = { personImageId, garmentImageUrl, title: String(title || '').slice(0, 120), consent: true };
  const headers = {
    Authorization: `Bearer ${key}`,
    'content-type': 'application/json',
    'Idempotency-Key': crypto.randomUUID()
  };
  // Clothsy answers 500/502/503 when its engine is busy; the docs say retry the same
  // Idempotency-Key with backoff, and a start that never ran costs no credit.
  const body = JSON.stringify(payload);
  const waits = [0, 1000, 2000, 4000];
  let r = null;
  let j = {};
  for (let i = 0; i < waits.length; i++) {
    if (waits[i]) await new Promise((res) => setTimeout(res, waits[i]));
    try {
      r = await fetch(`${CLOTHSY_BASE}/tryons/sync`, { method: 'POST', headers, body });
    } catch (e) {
      if (i === waits.length - 1) throw e;
      continue;
    }
    j = await r.json().catch(() => ({}));
    if (![429, 500, 502, 503].includes(r.status)) break;
  }
  if (r.status === 200 && j.status === 'success' && j.resultUrl) return j;
  if (r.status === 202 && j.id) {
    // not finished inside the sync window: poll
    for (let i = 0; i < 25; i++) {
      await new Promise((res) => setTimeout(res, 2500));
      const p = await fetch(`${CLOTHSY_BASE}/tryons/${j.id}`, { headers: { Authorization: `Bearer ${key}` } });
      const pj = await p.json().catch(() => ({}));
      if (pj.status === 'success' && pj.resultUrl) return pj;
      if (pj.status === 'failed') throw new Error('TRYON_FAILED');
    }
    throw new Error('TRYON_TIMEOUT');
  }
  throw new Error('TRYON_' + r.status + ':' + (j.code || j.error || 'unknown'));
}

// ---------- Leffa, through the NILE WEAR worker ----------
// The worker proxies the public Leffa space on Hugging Face and carries the token; we only send images.
const LEFFA_BASE = process.env.NW_TRYON_BASE || 'https://nile-wear-tryon.mahmoudabdalhamid10.workers.dev';

async function leffaUpload(buf, filename) {
  const png = await sharp(buf).rotate().resize({ width: 1200, withoutEnlargement: true }).png().toBuffer();
  const { body, boundary } = multipartField(png, 'files', filename, 'image/png');
  const r = await fetch(`${LEFFA_BASE}/gradio_api/upload?upload_id=${crypto.randomBytes(6).toString('hex')}`, {
    method: 'POST',
    headers: { 'content-type': `multipart/form-data; boundary=${boundary}` },
    body
  });
  const j = await r.json().catch(() => null);
  if (!r.ok || !Array.isArray(j) || !j[0]) throw new Error('LEFFA_UPLOAD_' + r.status);
  return j[0];
}

async function leffaTryon({ personBuf, garmentBuf, garmentType }) {
  const personPath = await leffaUpload(personBuf, 'shopper.png');
  const garmentPath = await leffaUpload(garmentBuf, 'garment.png');
  const file = (p) => ({ path: p, url: null, size: null, orig_name: null, mime_type: 'image/png', is_stream: false, meta: { _type: 'gradio.FileData' } });
  const r = await fetch(`${LEFFA_BASE}/gradio_api/call/leffa_predict_vt`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ data: [file(personPath), file(garmentPath), false, 30, 2.5, 42, 'viton_hd', garmentType, false] })
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.event_id) throw new Error('LEFFA_START_' + r.status);
  const s = await fetch(`${LEFFA_BASE}/gradio_api/call/leffa_predict_vt/${j.event_id}`);
  const text = await s.text();
  const parts = text.split('event: complete');
  if (parts.length < 2) {
    const rest = text.split('event: error')[1] || text;
    if (/quota|gpu|limit|exceed/i.test(rest)) throw new Error('LEFFA_QUOTA');
    throw new Error('LEFFA_FAILED');
  }
  const line = parts[1].split('\n').find((l) => l.startsWith('data: '));
  if (!line) throw new Error('LEFFA_FAILED');
  let arr;
  try { arr = JSON.parse(line.slice(6)); } catch { throw new Error('LEFFA_FAILED'); }
  const out = Array.isArray(arr) ? arr[0] : null;
  if (!out || !out.url) throw new Error('LEFFA_FAILED');
  return out.url;
}

// ---------- fit engine ----------
// Deterministic and explainable: compare the shopper's measurements to the seller's own chart.
function recommendSize(chart, m) {
  if (!Array.isArray(chart) || !chart.length) return null;
  const fields = ['chest', 'waist', 'hips'].filter((f) => typeof m[f] === 'number');
  const scored = chart.map((row) => {
    let diff = 0, used = 0;
    for (const f of fields) {
      if (typeof row[f] === 'number') { diff += Math.abs(row[f] - m[f]); used++; }
    }
    if (m.height && row.height && Math.abs(row.height - m.height) > 20) diff += 6;
    const avg = used ? diff / used : 999;
    return { size: row.size, avg };
  }).sort((a, b) => a.avg - b.avg);

  const best = scored[0];
  const second = scored[1];
  const margin = second ? second.avg - best.avg : 9;
  const confidence = margin >= 4 ? 'high' : margin >= 2 ? 'medium' : 'low';
  const sizeWord = confidence === 'high' ? 'الغالب' : confidence === 'medium' ? 'الأقرب' : 'محتاج تجربة';
  return {
    size: best.size,
    confidence,
    margin: Number(margin.toFixed(1)),
    text: `مقاسك ${sizeWord}: ${best.size}. ${confidence === 'high' ? 'القياسات قريبة من المقاس ده.' : confidence === 'medium' ? 'القياسات قريبة، وفيه مقاس تاني قريب.' : 'القياسات بين مقاسين، والأفضل تجربي أو تسألي البايعة.'}`
  };
}

// ---------- result pages ----------
function saveResult(payload) {
  const results = readJson('results.json', {});
  const token = crypto.randomBytes(8).toString('hex');
  results[token] = { ...payload, ts: Date.now() };
  // keep the file small: newest 200 results
  const keys = Object.keys(results).sort((a, b) => results[b].ts - results[a].ts);
  for (const k of keys.slice(200)) delete results[k];
  writeJson('results.json', results);
  return token;
}

// ---------- routes ----------
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  const p = url.pathname;

  try {
    if (p === '/api/health') {
      return sendJson(res, 200, {
        ok: true, service: 'qiyas',
        hasKey: clothsyKey().source !== 'env-placeholder' && Boolean(clothsyKey().key),
        keySource: clothsyKey().source,
        env: process.env.QIYAS_ENV || 'unset',
        time: new Date().toISOString()
      });
    }

    if (p === '/api/catalogue') {
      return sendJson(res, 200, readJson('catalogue.json', { shop: {}, items: [] }));
    }

    if (p === '/api/gate' && req.method === 'POST') {
      const body = await readBody(req);
      let img;
      try { img = Buffer.from(JSON.parse(body.toString()).imageBase64 || '', 'base64'); }
      catch { return sendJson(res, 400, { error: 'BAD_BODY' }); }
      if (!img.length) return sendJson(res, 400, { error: 'NO_IMAGE' });
      if (SAMPLE_ONLY && !isSample(img)) {
        return sendJson(res, 403, { error: 'SAMPLE_ONLY', message: 'النسخة التجريبية بتقبل صور العيّنة بس.' });
      }
      const g = await gatePhoto(img);
      if (!g.ok) bump('gate_rejected');
      return sendJson(res, 200, g);
    }

    if (p === '/api/tryon' && req.method === 'POST') {
      const body = await readBody(req);
      let parsed;
      try { parsed = JSON.parse(body.toString()); } catch { return sendJson(res, 400, { error: 'BAD_BODY' }); }
      const { imageBase64, garmentId, title, consent, measurements } = parsed || {};
      if (!consent) return sendJson(res, 400, { error: 'CONSENT_REQUIRED' });
      const cat = readJson('catalogue.json', { items: [] });
      const item = (cat.items || []).find((x) => x.id === garmentId);
      if (!item) return sendJson(res, 404, { error: 'UNKNOWN_GARMENT' });
      const img = Buffer.from(imageBase64 || '', 'base64');
      if (!img.length) return sendJson(res, 400, { error: 'NO_IMAGE' });
      if (SAMPLE_ONLY && !isSample(img)) {
        return sendJson(res, 403, { error: 'SAMPLE_ONLY', message: 'النسخة التجريبية بتقبل صور العيّنة بس.' });
      }

      const g = await gatePhoto(img);
      if (!g.ok) { bump('gate_rejected'); return sendJson(res, 422, { error: 'GATE_REJECTED', gate: g }); }

      const garmentBuf = Buffer.from(await (await fetch(`${PUBLIC_BASE}/garments/${item.image}`)).arrayBuffer());

      // Leffa first. One attempt only: every render spends the shop owner's daily GPU quota.
      let resultUrl = null;
      let via = 'leffa';
      try {
        resultUrl = await leffaTryon({ personBuf: img, garmentBuf, garmentType: item.type || 'upper_body' });
      } catch (e) {
        const first = String(e && e.message || e);
        console.error('qiyas leffa: ' + first);
        if (first === 'LEFFA_QUOTA') throw e;
        via = 'clothsy';
        const personImageId = await clothsyUpload(img);
        const out = await clothsyTryon({
          personImageId,
          garmentImageUrl: `${PUBLIC_BASE}/garments/${item.image}`,
          title: item.title || item.name
        });
        resultUrl = out.resultUrl;
      }
      bump(via === 'leffa' ? 'tryon_success' : 'tryon_success_clothsy');
      const fit = measurements ? recommendSize(item.sizes, measurements) : null;
      const token = saveResult({ resultUrl, fit, item: { id: item.id, name: item.name, price: item.price } });
      return sendJson(res, 200, { cached: false, via, gate: g, token, resultUrl, fit, item: { id: item.id, name: item.name, price: item.price } });
    }

    if (p === '/api/fit' && req.method === 'POST') {
      const body = await readBody(req);
      let parsed;
      try { parsed = JSON.parse(body.toString()); } catch { return sendJson(res, 400, { error: 'BAD_BODY' }); }
      const cat = readJson('catalogue.json', { items: [] });
      const item = (cat.items || []).find((x) => x.id === parsed.garmentId);
      if (!item) return sendJson(res, 404, { error: 'UNKNOWN_GARMENT' });
      const fit = recommendSize(item.sizes, parsed.measurements || {});
      return sendJson(res, 200, { fit, chart: item.sizes, unit: item.unit || 'cm' });
    }

    if (p === '/api/stats') {
      return sendJson(res, 200, readJson('stats.json', {}));
    }

    if (p.startsWith('/r/')) {
      const token = p.slice(3);
      const results = readJson('results.json', {});
      const r = results[token];
      if (!r) { res.writeHead(404, { 'content-type': 'text/html; charset=utf-8' }); return res.end('<h1>الرابط مش موجود</h1>'); }
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      return res.end(`<!doctype html><html lang="ar" dir="rtl"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>${r.item.name} — قياس</title>
<style>body{font-family:system-ui;background:#0e0f13;color:#f4f4f5;margin:0;padding:24px;text-align:center}img{max-width:100%;border-radius:16px}</style>
<h2>${r.item.name}</h2><img src="${r.resultUrl}" alt="نتيجة القياس">
<p style="opacity:.7;font-size:14px">صورة مولّدة بالذكاء الاصطناعي — مش صورة حقيقية للقطعة عليك.</p>
${r.fit ? `<p>${r.fit.text}</p>` : ''}
<p><a style="color:#8ab4ff" href="/">جرّبي قطعة تانية</a></p></html>`);
    }

    if (p === '/' || p === '/index.html') return serveFile(res, 'public/index.html');
    if (p === '/gate-demo' || p === '/gate-demo.html') return serveFile(res, 'public/gate-demo.html');
    if (p === '/seller' || p === '/seller.html') return serveFile(res, 'public/seller.html');
    if (p.startsWith('/garments/') || p.startsWith('/assets/')) return serveFile(res, 'public' + p);
    return serveFile(res, 'public' + p);
  } catch (err) {
    const msg = String(err && err.message || err);
    if (msg === 'TOO_LARGE') return sendJson(res, 413, { error: 'TOO_LARGE' });
    console.error('qiyas: ' + msg);
    if (msg === 'LEFFA_QUOTA') {
      return sendJson(res, 503, { error: 'خدمة القياس وصلت حدها النهارده. جرّبي تاني بكرة.' });
    }
    if (msg === 'NO_KEY' || msg.indexOf('TRYON_') === 0 || msg.indexOf('UPLOAD_') === 0 || msg.indexOf('LEFFA_') === 0) {
      return sendJson(res, 503, { error: 'الخدمة مشغولة دلوقتي، جرّبي تاني بعد شوية' });
    }
    return sendJson(res, 500, { error: 'SERVER_ERROR', detail: msg });
  }
});

server.listen(PORT, () => console.log('qiyas listening on ' + PORT));
