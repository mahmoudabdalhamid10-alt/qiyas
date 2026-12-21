const state = { file: null, catalogue: null, selected: null, lastResult: null };

const $ = (id) => document.getElementById(id);

function fileToBase64(file) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).split(',')[1] || '');
    r.onerror = reject;
    r.readAsDataURL(file);
  });
}

function measurements() {
  const m = {};
  for (const k of ['height', 'chest', 'waist', 'hips']) {
    const v = Number($(k).value);
    if (v > 0) m[k] = v;
  }
  return m;
}

function renderGate(g) {
  const out = $('gateOut');
  if (!g) { out.innerHTML = ''; return; }
  const cls = g.ok ? 'ok' : 'bad';
  const list = (g.reasons || []).map((r) => `<li>${r}</li>`).join('');
  out.innerHTML = `<div class="gate ${cls}">
    <strong>${g.ok ? 'الصورة مناسبة' : 'الصورة مش مناسبة'}</strong>
    <span class="score">${g.score}/100</span>
    ${list ? `<ul>${list}</ul>` : ''}
    <div class="metrics">${g.metrics.width}×${g.metrics.height} · إضاءة ${g.metrics.brightness} · حدة ${g.metrics.sharpness}</div>
  </div>`;
}

async function loadCatalogue() {
  const r = await fetch('/api/catalogue');
  const data = await r.json();
  state.catalogue = data;
  if (data.shop && data.shop.name) $('shopName').textContent = data.shop.name;
  const grid = $('catalogue');
  grid.innerHTML = '';
  for (const item of data.items || []) {
    const card = document.createElement('button');
    card.className = 'card';
    card.innerHTML = `<img src="/garments/${item.image}" alt="${item.name}">
      <div class="cardBody"><strong>${item.name}</strong>
      <span>${item.price} ${item.currency}</span></div>`;
    card.onclick = () => pick(item, card);
    grid.appendChild(card);
  }
}

async function pick(item, card) {
  state.selected = item;
  for (const el of document.querySelectorAll('.card')) el.classList.remove('selected');
  card.classList.add('selected');
  if (!state.file) { $('photoPanel').scrollIntoView({ behavior: 'smooth' }); return; }
  await runTryon();
}

async function checkPhoto() {
  if (!state.file) { alert('اختاري صورة الأول'); return null; }
  const imageBase64 = await fileToBase64(state.file);
  const r = await fetch('/api/gate', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ imageBase64 })
  });
  const g = await r.json();
  renderGate(g);
  return g;
}

async function runTryon() {
  if (!state.file) { alert('اختاري صورة الأول'); return; }
  if (!$('consent').checked) { alert('لازم توافقي على تحويل الصورة'); return; }
  if (!state.selected) return;
  const imageBase64 = await fileToBase64(state.file);
  const btn = $('checkBtn');
  btn.disabled = true;
  const out = $('gateOut');
  out.innerHTML = '<div class="gate">بنجهّز الصورة... أول مرة ممكن تاخد لحد دقيقة (الخدمة بتصحى).</div>';
  try {
    const r = await fetch('/api/tryon', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        imageBase64, garmentId: state.selected.id, consent: true, measurements: measurements()
      })
    });
    const data = await r.json();
    if (data.gate) renderGate(data.gate);
    if (!r.ok) {
      if (data.error === 'GATE_REJECTED') return;
      out.innerHTML = `<div class="gate bad"><strong>حصلت مشكلة</strong><div class="metrics">${data.error || r.status}${data.detail ? ' · ' + data.detail : ''}</div></div>`;
      return;
    }
    state.lastResult = data;
    $('resultSection').classList.remove('hidden');
    $('resultImg').src = data.resultUrl;
    $('fitText').textContent = data.fit ? data.fit.text : 'مفيش مقاسات، فمفيش توصية مقاس.';
    $('resultSection').scrollIntoView({ behavior: 'smooth' });
  } catch (e) {
    out.innerHTML = `<div class="gate bad"><strong>الشبكة قطعت</strong><div class="metrics">${e.message}</div></div>`;
  } finally {
    btn.disabled = false;
  }
}

$('sampleBtn').addEventListener('click', async () => {
  const r = await fetch('/assets/sample-good.png');
  const blob = await r.blob();
  state.file = new File([blob], 'sample-good.png', { type: 'image/png' });
  $('gateOut').innerHTML = '<div class="gate">الصورة التجريبية جاهزة — دوسي "افحصي الصورة".</div>';
});
$('fitOnlyBtn').addEventListener('click', async () => {
  const out = $('fitOnlyOut');
  const item = state.selected || (state.catalogue && state.catalogue.items && state.catalogue.items[0]);
  if (!item) { out.textContent = 'اختاري قطعة الأول'; return; }
  const m = measurements();
  if (!Object.keys(m).length) { out.innerHTML = '<div class="gate">اكتبي مقاساتك فوق الأول (الطول والصدر والوسط والأرداف).</div>'; return; }
  out.innerHTML = '<div class="gate">بنحسب...</div>';
  const r = await fetch('/api/fit', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ garmentId: item.id, measurements: m })
  });
  const d = await r.json();
  if (!r.ok || !d.fit) { out.innerHTML = `<div class="gate bad">${d.error || r.status}</div>`; return; }
  out.innerHTML = `<div class="gate ok"><strong>${item.name}: مقاس ${d.fit.size}</strong><span class="score">ثقة ${d.fit.confidence === 'high' ? 'عالية' : d.fit.confidence === 'medium' ? 'متوسطة' : 'منخفضة'}</span><div class="metrics">${d.fit.text}</div></div>`;
});
$('checkBtn').addEventListener('click', checkPhoto);
$('shareBtn').addEventListener('click', async () => {
  if (!state.lastResult) return;
  const text = `${location.origin}/r/${state.lastResult.token || ''}`;
  try { await navigator.clipboard.writeText(text); $('shareOut').textContent = 'اتنسخ: ' + text; }
  catch { $('shareOut').textContent = text; }
});

loadCatalogue();
