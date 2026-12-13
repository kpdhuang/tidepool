/**
 * `/dsh` 包装页：顶栏带「返回仪表盘」，下面用 iframe 装 DSH。
 *
 * 直接在 kiosk 里同窗跳到 DSH 页面会退不回来（WebKit 全屏没有标签栏/地址栏），
 * 而 GTK 浮层压在 WebKit 上不可靠；套一层自己的页面最稳。DSH 与仪表盘同主机
 * （只是端口不同），SameSite=Strict 的登录 cookie 在 iframe 里仍然能带上。
 */
export function dshPage(options: { kiosk: boolean }): string {
  const home = options.kiosk ? '/?kiosk=1' : '/';
  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>DSH · Tidepool</title>
<style>
:root { color-scheme: light; }
* { box-sizing: border-box; }
html, body { height: 100%; margin: 0; }
body { display: flex; flex-direction: column; background: #0d1117;
  font: 14px/1.4 system-ui, -apple-system, "Noto Sans CJK SC", sans-serif; }
header { display: flex; align-items: center; gap: 12px; padding: 8px 12px;
  background: #161b22; color: #e6edf3; border-bottom: 1px solid #30363d; }
header a { color: #58a6ff; text-decoration: none; padding: 4px 10px; border-radius: 6px;
  background: #21262d; }
header a:active { background: #30363d; }
header b { font-weight: 600; }
header .hint { color: #8b949e; margin-left: auto; font-size: 12px; }
iframe { flex: 1; width: 100%; border: 0; background: #fff; }
#error { flex: 1; display: flex; align-items: center; justify-content: center;
  color: #8b949e; padding: 24px; text-align: center; }
#error[hidden], #frm[hidden] { display: none; }
</style>
</head>
<body>
<header>
  <a href="${home}">← 仪表盘</a><b>DSH</b>
  <span class="hint" id="hint">连接中…</span>
</header>
<iframe id="frm" hidden title="DSH"></iframe>
<div id="error" hidden>没找到 DSH 地址（dsh-web 可能没在跑）</div>
<script>
(function () {
  var frm = document.getElementById('frm');
  var hint = document.getElementById('hint');
  var error = document.getElementById('error');
  var local = location.hostname === '127.0.0.1' || location.hostname === 'localhost';
  fetch('/api/dsh/url', { cache: 'no-store' })
    .then(function (r) { return r.json(); })
    .then(function (res) {
      if (!res || !res.ok) throw new Error('not found');
      var url = local ? res.url : res.remoteUrl;
      if (!url) throw new Error('empty');
      location.assign(url);
    })
    .catch(function () {
      hint.textContent = '';
      error.hidden = false;
    });
})();
</script>
</body>
</html>
`;
}
