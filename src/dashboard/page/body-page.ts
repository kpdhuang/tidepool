export const BODY_PAGE_HTML = `<!doctype html>
<html lang="zh">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>Tidepool 身体（实验）</title>
<style>
  :root { color-scheme: dark; }
  body { margin: 0; font: 15px/1.6 system-ui, sans-serif; background: #0d1117; color: #e6edf3; }
  header { padding: 14px 18px; border-bottom: 1px solid #21262d; display: flex; gap: 10px; align-items: center; }
  header a { color: #8b949e; text-decoration: none; }
  h1 { font-size: 17px; margin: 0; flex: 1; }
  main { max-width: 860px; margin: 0 auto; padding: 18px; display: grid; gap: 16px; }
  .card { background: #161b22; border: 1px solid #30363d; border-radius: 12px; padding: 14px; }
  .row { display: flex; gap: 8px; flex-wrap: wrap; }
  button { background: #21262d; color: #e6edf3; border: 1px solid #30363d; border-radius: 10px; padding: 10px 16px; font-size: 15px; cursor: pointer; }
  button:hover { background: #30363d; }
  button.danger { background: #5c1a1a; border-color: #8a2b2b; }
  input { flex: 1; min-width: 180px; background: #0d1117; color: #e6edf3; border: 1px solid #30363d; border-radius: 10px; padding: 10px 12px; font-size: 15px; }
  dl { display: grid; grid-template-columns: 110px 1fr; gap: 6px 12px; margin: 0; }
  dt { color: #8b949e; }
  dd { margin: 0; }
  #log { font: 12px/1.6 ui-monospace, monospace; color: #9da7b3; max-height: 230px; overflow: auto; white-space: pre-wrap; }
  .muted { color: #8b949e; font-size: 12px; }
</style>
</head>
<body>
<header><a href="/">← 仪表盘</a><h1>身体控制（实验）</h1><span id="backend" class="muted"></span></header>
<main>
  <section class="card">
    <div class="row">
      <button data-move="0.15 0">前进</button>
      <button data-move="-0.15 0">后退</button>
      <button data-move="0 -0.6">左转</button>
      <button data-move="0 0.6">右转</button>
      <button id="stop" class="danger">停</button>
    </div>
    <p class="muted">点一下 = 0.5 秒动作；真正的急停在身体上。</p>
  </section>
  <section class="card">
    <div class="row">
      <input id="say" placeholder="说一句：前进 30 厘米 / 左转 90 度 / 停" />
      <button id="send">发送</button>
    </div>
  </section>
  <section class="card">
    <dl>
      <dt>状态</dt><dd id="mode">—</dd>
      <dt>电量</dt><dd id="battery">—</dd>
      <dt>位置</dt><dd id="pose">—</dd>
      <dt>最近障碍</dt><dd id="obstacle">—</dd>
      <dt>治理</dt><dd id="governor">—</dd>
    </dl>
  </section>
  <section class="card"><canvas id="map" width="640" height="360" style="width:100%;height:auto;border-radius:8px;background:#0d1117"></canvas></section>
  <section class="card"><div id="log">等待连接…</div></section>
</main>
<script>
  const $ = (id) => document.getElementById(id);
  const canvas = $('map');
  const ctx = canvas.getContext('2d');
  const trail = [];
  function draw(telemetry, percept) {
    if (!telemetry) return;
    const w = canvas.width, h = canvas.height;
    ctx.clearRect(0, 0, w, h);
    ctx.strokeStyle = '#1f2937'; ctx.lineWidth = 1;
    for (let x = 0; x <= w; x += 40) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, h); ctx.stroke(); }
    for (let y = 0; y <= h; y += 40) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke(); }
    const scale = 80, pad = 24;
    const px = (m) => pad + m * scale;
    const py = (m) => h - pad - m * scale;
    const pose = telemetry.pose;
    trail.push([pose.x, pose.y]);
    if (trail.length > 400) trail.shift();
    ctx.strokeStyle = '#3b82f6'; ctx.lineWidth = 2; ctx.beginPath();
    trail.forEach(([x, y], i) => { if (i === 0) ctx.moveTo(px(x), py(y)); else ctx.lineTo(px(x), py(y)); });
    ctx.stroke();
    if (percept && percept.obstacles) {
      ctx.fillStyle = '#ef4444';
      for (const o of percept.obstacles) {
        const a = pose.yaw + o.angle;
        const x = pose.x + Math.cos(a) * o.distanceM;
        const y = pose.y + Math.sin(a) * o.distanceM;
        ctx.beginPath(); ctx.arc(px(x), py(y), 4, 0, Math.PI * 2); ctx.fill();
      }
    }
    const cx = px(pose.x), cy = py(pose.y);
    ctx.fillStyle = '#22c55e'; ctx.beginPath(); ctx.arc(cx, cy, 8, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#22c55e'; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(cx, cy);
    ctx.lineTo(cx + Math.cos(pose.yaw) * 22, cy - Math.sin(pose.yaw) * 22); ctx.stroke();
  }
  async function state() {
    try {
      const r = await fetch('/api/body/state', { cache: 'no-store' });
      const d = await r.json();
      if (!d.ok) { $('mode').textContent = d.error || '不可用'; $('backend').textContent = ''; return; }
      $('backend').textContent = d.backend;
      const t = d.telemetry;
      $('mode').textContent = t ? (t.speed === 0 ? 'idle' : 'moving') : 'waiting telemetry';
      $('battery').textContent = t ? t.batteryPct + '%' : '—';
      $('pose').textContent = t ? '(' + t.pose.x.toFixed(2) + ', ' + t.pose.y.toFixed(2) + ') yaw ' + t.pose.yaw.toFixed(2) : '—';
      const o = d.percept && d.percept.obstacles && d.percept.obstacles[0];
      $('obstacle').textContent = o ? o.distanceM + ' m' : '—';
      $('governor').textContent = '本小时 ' + d.governor.lastHour + ' / 今天 ' + d.governor.lastDay;
      draw(t, d.percept);
      $('log').textContent = (d.log || []).slice().reverse().map((e) => {
        const t2 = new Date(e.at).toLocaleTimeString();
        return t2 + '  ' + e.kind + '  ' + e.detail + (e.ok === false ? '  ✗ ' + (e.why || '') : '');
      }).join('\\n') || '暂无事件';
    } catch { $('mode').textContent = '仪表盘连不上'; }
  }
  document.querySelectorAll('[data-move]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const [v, w] = btn.dataset.move.split(' ').map(Number);
      await fetch('/api/body/teleop', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ v, w, durationMs: 500 }) });
      state();
    });
  });
  $('stop').addEventListener('click', async () => {
    await fetch('/api/body/command', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ type: 'stop' }) });
    state();
  });
  $('send').addEventListener('click', async () => {
    const text = $('say').value.trim();
    if (!text) return;
    const r = await fetch('/api/body/intent', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text }) });
    const d = await r.json();
    if (!d.ok) $('log').textContent = '没执行：' + (d.why || d.error || '未知原因') + '\\n' + $('log').textContent;
    $('say').value = '';
    state();
  });
  setInterval(state, 1000);
  state();
</script>
</body>
</html>`;
