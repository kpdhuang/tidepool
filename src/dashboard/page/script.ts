/** 仪表盘前端脚本（原 page.ts 内联 JS）。 */
export const SCRIPT = `(function () {
  var refreshMs = 5000;
  var idleTimer = null;
  var idleMs = 180000;
  try {
    var askedIdle = new URLSearchParams(window.location.search).get('blur');
    if (askedIdle && Number(askedIdle) >= 5) idleMs = Number(askedIdle) * 1000;
  } catch (e) { /* 忽略 */ }
  function resetIdle() {
    if (!KIOSK) return;
    var node = $('privacy');
    if (node) node.classList.remove('show');
    if (idleTimer) clearTimeout(idleTimer);
    idleTimer = setTimeout(function () {
      var overlay = $('privacy');
      if (overlay) overlay.classList.add('show');
    }, idleMs);
  }
  var KIOSK = /(?:^|[?&])kiosk=1(?:&|$)/.test(window.location.search);
  var memoryOpen = false;
  var SIZES = ['m', 'l', 'xl'];
  var LIMIT = KIOSK
    ? { reasons: 6, recent: 6, memory: 3, timers: 6, denied: 3, inbox: 2, health: 5 }
    : { reasons: 8, recent: 20, memory: 5, timers: 50, denied: 5, inbox: 3, health: 8 };

  if (KIOSK) {
    document.body.classList.add('kiosk');
    var saved = 'xl';
    try { saved = window.localStorage.getItem('kiosk-size') || 'xl'; } catch (e) { saved = 'xl'; }
    // 也支持 ?size=m|l|xl 临时指定（kiosk 单元可用 KIOSK_URL 带参数）
    try {
      var asked = new URLSearchParams(window.location.search).get('size');
      if (asked && SIZES.indexOf(asked) >= 0) saved = asked;
    } catch (e) { /* 忽略 */ }
    if (SIZES.indexOf(saved) < 0) saved = 'xl';
    document.body.dataset.size = saved;
    document.getElementById('sizetoggle').textContent = '字号 ' + saved.toUpperCase();
  }

  function setSize(next) {
    if (SIZES.indexOf(next) < 0) next = 'l';
    document.body.dataset.size = next;
    document.getElementById('sizetoggle').textContent = '字号 ' + next.toUpperCase();
    try { window.localStorage.setItem('kiosk-size', next); } catch (e) { /* 隐身模式忽略 */ }
  }

  var ESC = {'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'};
  function esc(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, function (c) { return ESC[c]; });
  }
  function $(id) { return document.getElementById(id); }
  function money(n) {
    var value = Number(n || 0);
    return '¥' + value.toFixed(value < 0.01 ? 4 : 2);
  }
  function num(n) { return Number(n || 0).toLocaleString('zh-CN'); }
  function fmtTime(iso) {
    if (!iso) return '–';
    var d = new Date(iso);
    if (isNaN(d.getTime())) return '–';
    return d.toLocaleString('zh-CN', { hour12: false, month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });
  }
  function stat(k, v, s) {
    var value = String(v);
    var cls = value.length >= 7 ? 'v long' : 'v';
    return '<div class="stat"><div class="k">' + esc(k) + '</div><div class="' + cls + '">' + esc(v) + '</div><div class="s">' + esc(s) + '</div></div>';
  }
  function pill(text, state) {
    return '<span class="pill ' + esc(state || '') + '"><span class="d"></span>' + esc(text) + '</span>';
  }
  var LAST = null;
  var toastTimer = null;
  function showToast(text) {
    var el = $('toast');
    if (!el) return;
    el.textContent = text;
    el.classList.add('show');
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.classList.remove('show'); }, 2400);
  }
  function setTab(name) {
    var panes = document.querySelectorAll('.pane');
    for (var i = 0; i < panes.length; i += 1) {
      panes[i].hidden = panes[i].getAttribute('data-pane') !== name;
    }
    var buttons = document.querySelectorAll('.char-tabs button');
    for (var j = 0; j < buttons.length; j += 1) {
      var on = buttons[j].getAttribute('data-tab') === name;
      if (on) buttons[j].classList.add('on'); else buttons[j].classList.remove('on');
    }
    if (name === 'tasks') loadTasks();
    if (name === 'about') renderAbout();
  }
  function memRows(items, empty) {
    if (!items || items.length === 0) return '<div class="mem-item">' + esc(empty) + '</div>';
    return items.map(function (m) {
      var meta = (m.kind || '?') + ' · ' + Number(m.weight || 0).toFixed(2) + (m.at || m.createdAt ? ' · ' + esc(fmtTime(m.at || m.createdAt)) : '');
      return '<div class="mem-item">' + esc(m.text || '') + '<div class="meta">' + meta + '</div></div>';
    }).join('');
  }
  function loadMemory(query) {
    var list = $('memResults');
    if (list) list.innerHTML = '<div class="mem-item">翻记忆中…</div>';
    fetch('/api/memory?q=' + encodeURIComponent(query || ''), { cache: 'no-store' })
      .then(function (r) { return r.json(); })
      .then(function (d) { if (list) list.innerHTML = memRows(d.items, query ? '没找到相关的记忆' : '记忆是空的'); })
      .catch(function () { if (list) list.innerHTML = '<div class="mem-item">记忆加载失败</div>'; });
  }
  function loadTasks() {
    var list = $('taskList');
    if (list) list.innerHTML = '<div class="mem-item">翻交代…</div>';
    fetch('/api/tasks', { cache: 'no-store' })
      .then(function (r) { return r.json(); })
      .then(function (d) {
        var items = d.items || [];
        if (!list) return;
        if (items.length === 0) {
          list.innerHTML = '<div class="mem-item">还没有交代过事情</div>';
          return;
        }
        list.innerHTML = items.map(function (t) {
          return '<div class="mem-item">' + esc(t.text) +
            '<button class="done-btn" type="button" data-done="' + esc(t.id || '') + '">完成</button>' +
            '<div class="meta">' + esc(fmtTime(t.createdAt)) + '</div></div>';
        }).join('');
      })
      .catch(function () { if (list) list.innerHTML = '<div class="mem-item">交代加载失败</div>'; });
    var inbox = $('inboxList');
    if (inbox) {
      fetch('/api/inbox', { cache: 'no-store' })
        .then(function (r) { return r.json(); })
        .then(function (d) {
          inbox.innerHTML = memRows((d.items || []).map(function (t) {
            return { text: t.text, kind: t.status, at: t.at };
          }), '还没有转给开发的事');
        })
        .catch(function () { inbox.innerHTML = '<div class="mem-item">开发信箱加载失败</div>'; });
    }
  }
  function addTask(text, input) {
    if (!text) return;
    fetch('/api/tasks', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ text: text })
    })
      .then(function (r) { return r.json(); })
      .then(function (d) {
        if (d.ok) { input.value = ''; loadTasks(); }
        else { input.placeholder = '没记上：' + (d.error || '未知错误'); }
      })
      .catch(function () { input.placeholder = '没记上：连不上后端'; });
  }
  function renderAbout() {
    var box = $('aboutBox');
    if (!box || !LAST) return;
    var d = LAST;
    var rows = [
      ['名字', '{name}'],
      ['模型', d.config.model],
      ['视觉', d.config.visionProvider],
      ['记忆', num(d.memory.total) + ' 条 · 权重 ' + Number(d.memory.avgWeight).toFixed(2)],
      ['今日花费', money(d.today.costCny) + ' / ' + money(d.today.budgetCny)],
      ['今日回复', num(d.today.turns)],
      ['白名单群', num(d.config.allowedGroups) + ' 个'],
      ['QQ 连接', num(d.services.qqConnections)],
      ['主机', d.host.hostname + ' · ' + (d.host.uptimeSec / 3600).toFixed(1) + ' h'],
      ['健康', d.health == null ? '—' : (d.health.ok ? '全绿' : '异常')]
    ];
    box.innerHTML = rows.map(function (r) {
      return '<div class="mem-item">' + esc(r[0]) + '<div class="meta">' + esc(r[1]) + '</div></div>';
    }).join('');
  }
  function sendText(text, input) {
    if (!text) return;
    var placeholder = input.getAttribute('placeholder');
    var local = $('chatLocal') && $('chatLocal').checked;
    if (local) {
      showSpeech('正在想…', true, 60000);
      fetch('/api/local-chat', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-requested-with': 'tidepool-local-chat' },
        body: JSON.stringify({ text: text })
      }).then(function (r) { return r.json().then(function (j) { return { ok: r.ok, body: j }; }); })
        .then(function (res) {
          if (res.body && res.body.ok) {
            input.value = '';
            showSpeech('');
            renderLocalChat(true);
          } else {
            showSpeech('试聊失败');
            input.placeholder = '试聊失败：' + ((res.body && res.body.error) || '未知错误');
            setTimeout(function () { input.placeholder = placeholder; }, 3000);
          }
        })
        .catch(function () {
          showSpeech('试聊失败：连不上后端');
          input.placeholder = '试聊失败：连不上后端';
          setTimeout(function () { input.placeholder = placeholder; }, 3000);
        });
      return;
    }
    fetch('/api/chat', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ text: text })
    })
      .then(function (r) { return r.json().then(function (j) { return { ok: r.ok, body: j }; }); })
      .then(function (res) {
        if (res.body && res.body.ok) {
          input.value = '';
          showSpeech('…', true, 120000);
          load();
        } else {
          input.placeholder = '发送失败：' + ((res.body && res.body.error) || '未知错误');
          setTimeout(function () { input.placeholder = placeholder; }, 3000);
        }
      })
      .catch(function () {
        input.placeholder = '发送失败：连不上后端';
        setTimeout(function () { input.placeholder = placeholder; }, 3000);
      });
  }
  var speechTimer = null;
  var fishSeen = {};
  var fishQueue = [];
  var fishPlaying = false;
  var firstQq = true;

  function showSpeech(text, typing, ms) {
    var el = $('speech');
    if (!el) return;
    el.textContent = text;
    el.className = 'speech show' + (typing ? ' typing' : '');
    if (speechTimer) clearTimeout(speechTimer);
    speechTimer = setTimeout(function () { el.classList.remove('show'); }, ms);
  }

  function playFishBubble() {
    if (fishPlaying || fishQueue.length === 0) return;
    fishPlaying = true;
    var text = fishQueue.shift();
    var el = $('speech');
    if (el) {
      el.textContent = text;
      el.className = 'speech show';
    }
    if (speechTimer) clearTimeout(speechTimer);
    speechTimer = setTimeout(function () {
      var node = $('speech');
      if (node) node.classList.remove('show');
      setTimeout(function () { fishPlaying = false; playFishBubble(); }, 350);
    }, 6000);
  }

  var localTypeTimer = null;
  function typeInto(node, text, feed) {
    node.textContent = '';
    var i = 0;
    if (localTypeTimer) clearInterval(localTypeTimer);
    localTypeTimer = setInterval(function () {
      i += 1;
      node.textContent = text.slice(0, i);
      if (feed) feed.scrollTop = feed.scrollHeight;
      if (i >= text.length) { clearInterval(localTypeTimer); localTypeTimer = null; }
    }, 55);
  }
  function renderLocalChat(animateLast) {
    fetch('/api/local-chat/history', { cache: 'no-store' })
      .then(function (r) { return r.json(); })
      .then(function (res) {
        var feed = $('qqfeed');
        if (!feed) return;
        var list = (res && res.items) || [];
        if (list.length === 0) {
          feed.innerHTML = '<div class="hint">本地试聊：还没有记录，说一句试试</div>';
          return;
        }
        feed.innerHTML = list.map(function (m, i) {
          return '<div class="msg ' + (m.from === 'owner' ? 'owner' : 'fish') + '" data-i="' + i + '">' +
            '<span class="who">' + (m.from === 'owner' ? '你（本地）' : '她') + '</span>' +
            '<span class="body">' + esc(m.text) + '</span></div>';
        }).join('');
        feed.scrollTop = feed.scrollHeight;
        if (animateLast === true) {
          var last = list[list.length - 1];
          var body = feed.querySelector('[data-i="' + (list.length - 1) + '"] .body');
          if (body && last && last.from === 'fish') typeInto(body, last.text, feed);
        }
      })
      .catch(function () {});
  }

  function renderQq(qq) {
    var status = $('qqstatus');
    if (qq == null || qq.connected !== true) {
      if (status) status.textContent = '离线';
      $('qqfeed').innerHTML = '<div class="hint">QQ 登录暂停中，可以先勾选上面的「本地试聊」</div>';
      return;
    }
    if (status) status.textContent = '在线';
    var list = (qq.messages || []).slice(-14);
    if (list.length === 0) list = [{ from: 'fish', text: '还没聊过，说句话试试？' }];
    $('qqfeed').innerHTML = list.map(function (m) {
      return '<div class="msg ' + (m.from === 'owner' ? 'owner' : 'fish') + '">' +
        '<span class="who">' + (m.from === 'owner' ? '你' : '她') + '</span>' + esc(m.text) + '</div>';
    }).join('');
    var feed = $('qqfeed');
    feed.scrollTop = feed.scrollHeight;

    var fish = list.filter(function (m) { return m.from === 'fish'; });
    if (firstQq) {
      firstQq = false;
      fish.forEach(function (m) { fishSeen[(m.at || '') + '|' + m.text] = true; });
      if (fish.length > 0) showSpeech(fish[fish.length - 1].text, false, 30000);
      return;
    }
    fish.forEach(function (m) {
      var key = (m.at || '') + '|' + m.text;
      if (!fishSeen[key]) {
        fishSeen[key] = true;
        fishQueue.push(m.text);
      }
    });
    if (fishQueue.length > 6) fishQueue = fishQueue.slice(-6);
    playFishBubble();
  }
  function render(data) {
    var t = data.today;
    LAST = data;
    if ($('chatLocal') && $('chatLocal').checked) renderLocalChat();
    else renderQq(data.qq);
    updateQqBanner(data.qq);
    if ($('quick')) {
      $('quick').innerHTML = '<span>今日 ' + money(t.costCny) + '</span>' +
        '<span>回复 ' + num(t.turns) + '</span>' +
        '<span>记忆 ' + num(data.memory.total) + '</span>' +
        '<span>QQ ' + num(data.services.qqConnections) + '</span>';
    }
    if ($('aboutBox') && !document.querySelector('[data-pane="about"]').hidden) renderAbout();
    $('live').className = 'dot' + (data.services.tidepool === 'active' ? '' : ' off');
    $('updated').textContent = '更新于 ' + new Date(data.generatedAt).toLocaleTimeString('zh-CN', { hour12: false });
    if (KIOSK) {
      var healthOk = data.health == null ? '—' : (data.health.ok ? '全绿' : '异常');
      $('chips').innerHTML = '<span>健康 <b>' + esc(healthOk) + '</b></span>' +
        '<span>B站推送 <b>' + num(data.interests.sentToday) + '/2</b></span>' +
        '<span>定时 <b>' + num(data.timers.length) + '</b></span>' +
        '<span>QQ <b>' + num(data.services.qqConnections) + '</b></span>';
    }
    $('stats').innerHTML = [
      stat('今日花费', money(t.costCny), '预算 ' + money(t.budgetCny) + ' · 已用 ' + t.budgetPct.toFixed(0) + '%'),
      stat('今日回复', num(t.turns), 'prompt ' + num(t.tokens.prompt) + ' / completion ' + num(t.tokens.completion)),
      stat('今日沉默', num(t.ignores), 'ops ' + num(t.ops) + ' · 主动 ' + num(t.proactive)),
      stat('记忆', num(data.memory.total), '平均权重 ' + Number(data.memory.avgWeight).toFixed(2)),
      stat('今日拒绝', num(data.audit.deniedToday), '提案 ' + num(data.proposals) + ' · 信箱 ' + num(data.devInbox.total))
    ].join('');

    var reasons = t.byReason.length === 0 ? '<div class="muted small">今天还没有事件</div>' : t.byReason.slice(0, LIMIT.reasons).map(function (item) {
      var pct = t.turns + t.ignores > 0 ? Math.min(100, (item.count / (t.turns + t.ignores)) * 100) : 0;
      return '<div class="row"><span class="mono">' + esc(item.label || item.reason) + '</span><span class="num">' + item.count + '</span></div>' +
        '<div class="bar"><i style="width:' + pct.toFixed(1) + '%"></i></div>';
    }).join('');
    $('reasons').innerHTML = reasons;

    var max = Math.max.apply(null, data.today.hourly.concat([1]));
    $('chart').innerHTML = data.today.hourly.map(function (count, hour) {
      var h = Math.max(2, Math.round((count / max) * 100));
      return '<div class="b' + (count > 0 ? ' hot' : '') + '" style="height:' + h + '%" title="' + hour + ' 点 · ' + count + ' 次"></div>';
    }).join('');

    var recent = data.today.recent.length === 0 ? '<tr><td colspan="6" class="muted">暂无</td></tr>' : data.today.recent.slice(0, LIMIT.recent).map(function (e) {
      return '<tr><td class="mono muted">' + esc(fmtTime(e.at)) + '</td>' +
        '<td class="' + esc(e.type) + '">' + esc(e.type) + '</td>' +
        '<td class="mono">' + esc(e.chatId || '–') + '</td>' +
        '<td title="' + esc((e.reason || '') + (e.activity ? ' · ' + e.activity : '')) + '">' + esc(e.reasonText || e.reason || '–') + '</td>' +
        '<td>' + esc(e.tier || '–') + '</td>' +
        '<td class="mono">' + money(e.costCny) + '</td></tr>';
    }).join('');
    $('events').innerHTML = recent;

    var kinds = data.memory.byKind.map(function (k) { return '<span class="tag">' + esc(k.kind) + ' ' + k.count + '</span>'; }).join('');
    var memories = data.memory.recent.length === 0 ? '<div class="muted small">暂无</div>' : data.memory.recent.slice(0, LIMIT.memory).map(function (m) {
      return '<div class="row"><span class="small" title="' + esc(m.text) + '">' + esc(m.text || '(空)') + '</span><span class="muted small mono">' + Number(m.weight).toFixed(2) + '</span></div>';
    }).join('');
    if (!memoryOpen) {
      $('memory').innerHTML = '<div class="small muted">共 ' + num(data.memory.total) + ' 条 · 平均权重 ' + Number(data.memory.avgWeight).toFixed(2) + '</div>' +
        '<div style="margin:8px 0 6px">' + kinds + '</div><div class="list">' + memories + '</div>';
    }

    var likes = data.interests.likes.map(function (x) { return '<span class="tag">' + esc(x) + '</span>'; }).join('');
    var dislikes = data.interests.dislikes.map(function (x) { return '<span class="tag" style="color:#ff9b9b">' + esc(x) + '</span>'; }).join('');
    var last = data.interests.lastItem;
    var lastHtml = last == null ? '<div class="muted small">还没主动推过</div>' :
      '<div class="small"><a href="' + esc(last.url) + '" target="_blank" rel="noreferrer">' + esc(last.title) + '</a></div><div class="muted small">' + esc(fmtTime(last.at)) + '</div>';
    $('interest').innerHTML = '<div class="small muted">今日已推 ' + num(data.interests.sentToday) + ' / 2</div>' +
      '<div style="margin:8px 0 4px">' + likes + (dislikes ? ' ' + dislikes : '') + '</div>' + lastHtml;

    var svc = data.services;
    var v = data.vision;
    var svcHtml = [
      pill('tidepool ' + svc.tidepool, svc.tidepool === 'active' ? 'ok' : 'bad'),
      pill('QQ 连接 ' + svc.qqConnections, svc.qqConnections > 0 ? 'ok' : 'bad'),
      pill('dsh-web ' + svc.dshWeb, svc.dshWeb === 'active' ? 'ok' : 'warn'),
      pill('wifi ' + svc.wifi, svc.wifi === 'active' ? 'ok' : 'warn'),
      v == null ? pill('视觉 关闭', 'warn') : pill('视觉 ' + (v.model || '') + (v.ok ? '' : ' 异常'), v.ok ? 'ok' : 'bad')
    ].join('');
    $('services').innerHTML = svcHtml +
      '<div class="row small muted"><span>主机</span><span class="mono">' + esc(data.host.hostname) + '</span></div>' +
      '<div class="row small muted"><span>负载 / 内存</span><span class="mono">' + Number(data.host.load1).toFixed(2) + ' · ' + Number(data.host.memUsedPct).toFixed(0) + '%</span></div>' +
      '<div class="row small muted"><span>uptime</span><span class="mono">' + (data.host.uptimeSec / 3600).toFixed(1) + ' h</span></div>' +
      '<div class="row small muted"><span>模型</span><span class="mono">' + esc(data.config.model) + '</span></div>';

    if (data.health == null) {
      $('health').innerHTML = '<div class="muted small">还没有巡检结果</div>';
    } else {
      var checks = data.health.checks.slice(0, LIMIT.health).map(function (c) {
        return '<div class="row small"><span>' + (c.ok ? '<span style="color:var(--green)">●</span> ' : '<span style="color:var(--red)">●</span> ') + esc(c.name) + '</span><span class="muted mono" title="' + esc(c.detail) + '">' + esc(String(c.detail).slice(0, 46)) + '</span></div>';
      }).join('');
      $('health').innerHTML = '<div class="small" style="margin-bottom:6px">' +
        (data.health.ok ? '<span style="color:var(--green)">全绿</span>' : '<span style="color:var(--red)">有异常</span>') +
        ' <span class="muted">· ' + esc(fmtTime(data.health.at)) + '</span></div>' + checks;
    }

    $('timers').innerHTML = data.timers.length === 0 ? '<tr><td colspan="2" class="muted">无</td></tr>' : data.timers.slice(0, LIMIT.timers).map(function (timer) {
      return '<tr><td class="mono small">' + esc(timer.unit.replace('.timer', '')) + '</td><td class="mono small">' + esc(fmtTime(timer.nextAt)) + '</td></tr>';
    }).join('');

    var denied = data.audit.recentDenied.length === 0 ? '<div class="muted small">今天没有被拒的操作</div>' : data.audit.recentDenied.slice(0, LIMIT.denied).map(function (d) {
      return '<div class="row small"><span class="mono">' + esc(d.tool) + '</span><span class="muted" title="' + esc(d.reason) + '">' + esc(String(d.reason).slice(0, 40)) + '</span></div>';
    }).join('');
    $('audit').innerHTML = '<div class="small muted" style="margin-bottom:6px">今日审计 ' + num(data.audit.totalToday) + ' 条 · 拒绝 ' + num(data.audit.deniedToday) + '</div>' + denied;

    $('inbox').innerHTML = data.devInbox.last.length === 0 ? '<div class="muted small">信箱是空的</div>' : data.devInbox.last.slice(0, LIMIT.inbox).map(function (m) {
      return '<div class="row small"><span title="' + esc(m.text) + '">' + esc(m.text) + '</span><span class="tag">' + esc(m.status) + '</span></div>';
    }).join('');
  }
  var timelineItems = [];
  function renderTimeline(payload) {
    var box = $('timeline');
    if (!box) return;
    timelineItems = (payload && payload.items) || [];
    if (timelineItems.length === 0) {
      box.innerHTML = '<div class="muted small">还没有判断记录</div>';
      return;
    }
    box.innerHTML = timelineItems.map(function (it, i) {
      var cls = 'bubble ' + (it.action === 'reply' ? 'reply' : 'silent') + (it.activity ? ' ' + esc(it.activity) : '');
      var low = typeof it.confidence === 'number' && it.confidence < 0.6;
      var label = (it.action === 'reply' ? it.label : '沉默·' + it.label) + (low ? '·低把握' : '');
      var src = ({ policy: '策略', humanize: '拟人', schedule: '作息', safety: '边界', governor: '风控', command: '指令' })[it.source] || '';
      var badge = src ? '·' + src : '';
      return '<div class="' + cls + '" data-i="' + i + '" title="' + esc((it.why || it.label) + (src ? '（' + src + '）' : '')) + '">' +
        '<span class="t">' + esc(String(it.at).slice(11, 16)) + '</span>' +
        '<span class="l">' + esc(label + badge) + '</span></div>';
    }).join('');
    box.querySelectorAll('.bubble').forEach(function (node) {
      node.addEventListener('click', function () {
        box.querySelectorAll('.bubble.sel').forEach(function (n) { n.classList.remove('sel'); });
        node.classList.add('sel');
        var it = timelineItems[Number(node.getAttribute('data-i'))];
        if (!it) return;
        var when = it.activity === 'peak' ? '峰价 ×1.0' : it.activity === 'offpeak' ? '谷价 ×0.5' : (it.activity === 'quiet' ? '静默' : '');
        var tail = [];
        if (when) tail.push(when);
        if (it.source) tail.push(({ policy: '策略', humanize: '拟人', schedule: '作息', safety: '边界', governor: '风控', command: '指令' })[it.source] || it.source);
        if (typeof it.confidence === 'number') tail.push('把握 ' + Math.round(it.confidence * 100) + '%' + (it.confidence < 0.6 ? '（低把握）' : ''));
        if (it.tier) tail.push(it.tier);
        if (it.costCny > 0) tail.push(money(it.costCny));
        if (it.chatId) tail.push(it.chatId);
        $('timelineDetail').innerHTML = '<b>' + esc(String(it.at).slice(11, 19)) + '</b> · ' +
          (it.action === 'reply' ? '回了' : '没说话') + ' · <b>' + esc(it.label) + '</b>' +
          (it.why ? '（' + esc(it.why) + '）' : '') +
          (tail.length > 0 ? '<br><span class="muted small">' + esc(tail.join(' · ')) + '</span>' : '');
      });
    });
  }

  function renderRisk(risk) {
    var box = $('risk');
    if (!box || !risk) return;
    var ok = !risk.paused;
    var html = '<div class="row"><span class="' + (ok ? 'ok' : 'warn') + '">' + (ok ? '正常' : '暂停') + '</span><span class="muted small">' + esc(risk.pausedReason || '') + '</span></div>' +
      '<div class="row"><span>今日发送</span><span class="num">' + num(risk.sentToday) + ' / ' + num(risk.dailyCap) + '</span></div>' +
      '<div class="row"><span>近 1 小时重连</span><span class="num">' + num(risk.reconnectsLastHour) + '</span></div>' +
      '<div class="row"><span>失败计数</span><span class="num">' + num(risk.failures) + (risk.coolMinutes > 0 ? '（冷却 ' + risk.coolMinutes + ' 分钟）' : '') + '</span></div>';
    box.innerHTML = html;
  }

  // 完整终端：独立页面里嵌 ttyd（真 PTY），本页只负责跳过去。
  function termOpen() {
    window.location.href = '/term';
  }
  var deviceTokenCache = '';
  function renderDevice(res) {
    var status = $('deviceStatus');
    var messages = $('deviceMessages');
    if (!status || !messages) return;
    if (!res || !res.ok) { status.textContent = '读取失败'; return; }
    deviceTokenCache = res.token || '';
    $('deviceToken').value = deviceTokenCache;
    status.textContent = '在线：' + (res.status.online ? '是' : '否') +
      (res.status.pausedReason ? '（' + res.status.pausedReason + '）' : '') +
      ' · 今日发送 ' + res.status.todaySent;
    messages.textContent = (res.messages || []).map(function (m) {
      return (m.from === 'fish' ? '她' : '主人') + '：' + m.text;
    }).join('\\n') || '（还没有消息）';
  }
  function deviceOpen() {
    var modal = $('deviceModal');
    if (!modal) return;
    modal.hidden = false;
    fetch('/api/device/panel', { cache: 'no-store' })
      .then(function (r) { return r.json(); })
      .then(renderDevice)
      .catch(function () { $('deviceStatus').textContent = '读取失败'; });
  }
  function deviceSend() {
    var input = $('deviceText');
    if (!input) return;
    var text = input.value.trim();
    if (!text || !deviceTokenCache) return;
    $('deviceHint').textContent = '发送中…';
    fetch('/api/device/say', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-device-token': deviceTokenCache },
      body: JSON.stringify({ text: text })
    }).then(function (r) { return r.json(); }).then(function (res) {
      $('deviceHint').textContent = res.ok ? '已送达她' : ('失败：' + (res.error || ''));
      input.value = '';
    }).catch(function () { $('deviceHint').textContent = '请求失败'; });
  }
  if ($('deviceBtn')) $('deviceBtn').addEventListener('click', deviceOpen);
  if ($('deviceClose')) $('deviceClose').addEventListener('click', function () { $('deviceModal').hidden = true; });
  if ($('deviceSend')) $('deviceSend').addEventListener('click', deviceSend);

  // DSH 入口：统一走 /dsh 包装页（顶部带「返回仪表盘」）。
  // kiosk 里没有标签栏，直接同窗跳 DSH 会退不回来；包装页也顺便把
  // 手机端的 tailnet 地址选择收在一处。
  function dshOpen() {
    window.location.href = KIOSK ? '/dsh?kiosk=1' : '/dsh';
  }
  if ($('dshBtn')) $('dshBtn').addEventListener('click', dshOpen);
  if ($('termBtn')) $('termBtn').addEventListener('click', termOpen);
  // kiosk 里没有浏览器工具栏：新窗口会把仪表盘挡在后面出不来，改成同窗跳转，
  // 由 kiosk 的「⌂」浮层或页面里的返回链接回到仪表盘。
  if ($('bodyLink')) $('bodyLink').addEventListener('click', function (e) {
    if (!KIOSK) return;
    e.preventDefault();
    window.location.href = '/body';
  });

  function renderOperationalHealth(data) {
    var rows = [
      ['QQ 桥握手', data.qq.bridge.status, data.qq.bridge.at],
      ['QQ 最近接收', data.qq.receive.status, data.qq.receive.at],
      ['模型最近请求', data.model.status, data.model.at],
      ['QQ 最近发送', data.send.status, data.send.at],
      ['本地终端进程', data.terminal.local.process],
      ['本地终端 HTTP', data.terminal.local.page],
      ['本地终端客户端', data.terminal.local.client],
      ['远程终端网关进程', data.terminal.remote.process],
      ['远程终端最近连接', data.terminal.remote.client.status, data.terminal.remote.client.at]
    ];
    data.jobs.forEach(function (job) {
      rows.push([job.name + ' · 调度', job.schedule], [job.name + ' · 上次运行', job.lastRun]);
    });
    var labels = { ok: '正常', error: '失败', paused: '暂停', unknown: '未知' };
    var table = document.createElement('table');
    rows.forEach(function (row) {
      var tr = table.insertRow();
      tr.insertCell().textContent = row[0];
      tr.insertCell().textContent = labels[row[1]] || labels.unknown;
      tr.insertCell().textContent = row[2] ? new Date(row[2]).toLocaleString() : '';
    });
    $('operationalHealth').replaceChildren(table);
  }

  function renderNeedLevel(current) {
    var levels = [['cheap', '省钱'], ['standard', '标准'], ['best', '认真']];
    var wrap = document.createElement('div');
    wrap.className = 'needlevel';
    var label = document.createElement('span');
    label.textContent = '回答档位：';
    wrap.appendChild(label);
    levels.forEach(function (pair) {
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'mini-btn' + (current === pair[0] ? ' active' : '');
      btn.setAttribute('aria-pressed', String(current === pair[0]));
      btn.textContent = pair[1];
      btn.onclick = function () {
        fetch('/api/settings', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ needLevel: pair[0] })
        })
          .then(function (r) { if (!r.ok) throw new Error('http ' + r.status); return r.json(); })
          .then(function () { refreshModelMix(); })
          .catch(function () {});
      };
      wrap.appendChild(btn);
    });
    var hint = document.createElement('span');
    hint.className = 'muted';
    hint.textContent = ' 具体用哪个模型由系统按需求与预算挑';
    wrap.appendChild(hint);
    $('needLevelBar').replaceChildren(wrap);
  }

  function refreshModelMix() {
    fetch('/api/model-mix', { cache: 'no-store' })
      .then(function (r) { if (!r.ok) throw new Error('http ' + r.status); return r.json(); })
      .then(renderModelMix)
      .catch(function () { $('modelMix').textContent = '未知 · 暂无法读取'; });
  }

  function renderModelMix(data) {
    renderNeedLevel(data.needLevel);
    var table = document.createElement('table');
    var head = table.createTHead().insertRow();
    ['模型', '档位', '次数', '花费'].forEach(function (title) {
      head.insertCell().textContent = title;
    });
    data.rows.forEach(function (row) {
      var tr = table.insertRow();
      tr.insertCell().textContent = row.model;
      tr.insertCell().textContent = row.tier;
      tr.insertCell().textContent = String(row.turns);
      tr.insertCell().textContent = '¥' + row.costCny.toFixed(4);
    });
    var foot = table.createTFoot().insertRow();
    foot.insertCell().textContent = '合计';
    foot.insertCell().textContent = '';
    foot.insertCell().textContent = String(data.total.turns);
    foot.insertCell().textContent = '¥' + data.total.costCny.toFixed(4);
    var wrap = document.createElement('div');
    wrap.appendChild(table);
    if (data.quota) {
      var quota = document.createElement('p');
      quota.className = 'muted';
      quota.textContent =
        '强档配额 ' + data.quota.strongCalls + '/' + data.quota.strongLimit +
        ' 次 · ¥' + data.quota.strongCostCny.toFixed(4) + '/¥' + data.quota.strongCostCapCny.toFixed(2);
      wrap.appendChild(quota);
    }
    $('modelMix').replaceChildren(wrap);
  }

  function load() {
    refreshModelMix();
    fetch('/api/operational-health', { cache: 'no-store' })
      .then(function (r) { if (!r.ok) throw new Error(); return r.json(); })
      .then(renderOperationalHealth)
      .catch(function () { $('operationalHealth').textContent = '未知 · 暂无法读取'; });
    fetch('/api/summary', { cache: 'no-store' })
      .then(function (r) { if (!r.ok) throw new Error('http ' + r.status); return r.json(); })
      .then(function (data) { render(data); })
      .catch(function (err) {
        $('updated').textContent = '连接失败：' + err.message;
        $('live').className = 'dot off';
      });
    fetch('/api/risk', { cache: 'no-store' })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(renderRisk)
      .catch(function () {});
    fetch('/api/why?limit=40', { cache: 'no-store' })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(renderTimeline)
      .catch(function () {});
  }
  $('refresh').addEventListener('click', load);
  fetch('/api/asset', { cache: 'no-store' })
    .then(function (r) { return r.json(); })
    .then(function (d) {
      if (d && d.url && $('charimg')) $('charimg').src = d.url;
    })
    .catch(function () { /* 用默认图 */ });
  if ($('uploadBtn') && $('fileInput')) {
    $('uploadBtn').addEventListener('click', function () { $('fileInput').click(); });
    $('fileInput').addEventListener('change', function () {
      var file = $('fileInput').files && $('fileInput').files[0];
      if (!file) return;
      if (file.size > 8 * 1024 * 1024) {
        showToast('图太大了（上限 8MB）');
        return;
      }
      var reader = new FileReader();
      reader.onload = function () {
        fetch('/api/asset', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ data: reader.result })
        })
          .then(function (r) { return r.json(); })
          .then(function (d) {
            if (d && d.ok && d.url) {
              $('charimg').src = d.url;
              showToast('换好了');
            } else {
              showToast('没换成：' + ((d && d.error) || '未知错误'));
            }
          })
          .catch(function () { showToast('上传失败'); });
      };
      reader.readAsDataURL(file);
    });
  }
  var tabs = document.querySelectorAll('.char-tabs button');
  for (var ti = 0; ti < tabs.length; ti += 1) {
    tabs[ti].addEventListener('click', function () { setTab(this.getAttribute('data-tab')); });
  }
  if ($('memToggle') && $('memSearch')) {
    $('memToggle').addEventListener('click', function () {
      var input = $('memSearch');
      input.hidden = !input.hidden;
      if (!input.hidden) input.focus();
      else { input.value = ''; $('memResults').hidden = true; $('qqfeed').hidden = false; }
    });
    $('memSearch').addEventListener('input', function () {
      var query = this.value.trim();
      var results = $('memResults');
      var feed = $('qqfeed');
      if (query.length === 0) {
        results.hidden = true;
        feed.hidden = false;
        return;
      }
      results.hidden = false;
      feed.hidden = true;
      loadMemory(query);
    });
  }
  if ($('taskForm')) $('taskForm').addEventListener('submit', function (e) {
    e.preventDefault();
    addTask($('taskInput').value.trim(), $('taskInput'));
  });
  if ($('taskList')) $('taskList').addEventListener('click', function (e) {
    var btn = e.target.closest ? e.target.closest('[data-done]') : null;
    if (!btn) return;
    var id = btn.getAttribute('data-done');
    fetch('/api/tasks/done', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ id: id })
    }).then(function () { loadTasks(); });
  });
  if ($('cottageForm')) $('cottageForm').addEventListener('submit', function (e) {
    e.preventDefault();
    sendText($('cottageInput').value.trim(), $('cottageInput'));
  });
  if ($('chatForm')) $('chatForm').addEventListener('submit', function (e) {
    e.preventDefault();
    sendText($('chatInput').value.trim(), $('chatInput'));
  });
  if ($('chatLocal')) $('chatLocal').addEventListener('change', function () {
    if (this.checked) renderLocalChat();
    else load();
  });
  if (KIOSK) {
    $('sizetoggle').addEventListener('click', function () {
      var current = document.body.dataset.size || 'l';
      var index = SIZES.indexOf(current);
      setSize(SIZES[(index + 1) % SIZES.length]);
    });
  }
  try {
    var askedTab = new URLSearchParams(window.location.search).get('tab');
    if (askedTab && ['cottage', 'memory', 'tasks', 'about'].indexOf(askedTab) >= 0) setTab(askedTab);
  } catch (e) { /* 忽略 */ }
  if (KIOSK) {
    ['pointerdown', 'touchstart', 'keydown', 'wheel'].forEach(function (name) {
      window.addEventListener(name, resetIdle, { passive: true });
    });
    if ($('privacy')) $('privacy').addEventListener('click', resetIdle);
    resetIdle();
  }
  function setHint(id, text) {
    var node = $(id);
    if (node) node.textContent = text == null ? '' : String(text);
  }
  function setValue(id, value) {
    var node = $(id);
    if (node && value != null) node.value = value;
  }
  function postJson(url, body) {
    return fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body || {})
    }).then(function (res) { return res.json(); });
  }
  function renderWifi(data) {
    setHint('setWifiState', '当前：' + ((data && data.current) || '未连接'));
    var box = $('setWifiList');
    if (!box) return;
    box.innerHTML = (data && data.networks ? data.networks : []).map(function (net) {
      return '<div class="set-row"><span>' + esc(net.ssid) + '</span>' +
        (net.current ? '<span class="hint">已连接</span>' : '<button class="send-btn" data-wifi="' + esc(net.ssid) + '" type="button">连接</button>') +
        '</div>';
    }).join('');
  }
  function renderBt(devices) {
    var box = $('setBtList');
    if (!box) return;
    box.innerHTML = (devices || []).slice(0, 12).map(function (dev) {
      return '<div class="set-row"><span>' + esc(dev.name || dev.mac) + '</span>' +
        '<button class="send-btn" data-bt="' + esc(dev.mac) + '" type="button">连接</button></div>';
    }).join('') || '<span class="hint">没有发现设备</span>';
  }
  var QUIET_CHAT_ALLOWED = false;
  function renderQuietChat() {
    if ($('quietChatBtn')) {
      $('quietChatBtn').textContent = QUIET_CHAT_ALLOWED ? '允许群聊' : '沉默';
    }
    setHint('quietChatHint', QUIET_CHAT_ALLOWED ? '沉默时段群聊已开，点一下关掉' : '沉默时段不接群聊，点一下打开');
  }
  if ($('quietChatBtn')) $('quietChatBtn').addEventListener('click', function () {
    var next = !QUIET_CHAT_ALLOWED;
    $('quietChatBtn').disabled = true;
    postJson('/api/settings', { quietChat: next }).then(function (res) {
      $('quietChatBtn').disabled = false;
      if (!res || !res.ok) { setHint('quietChatHint', '切换失败'); return; }
      QUIET_CHAT_ALLOWED = res.quietChat === true;
      renderQuietChat();
    }).catch(function () {
      $('quietChatBtn').disabled = false;
      setHint('quietChatHint', '切换失败');
    });
  });

  var MODEL_PROVIDER = 'primary';
  var MODEL_LABELS = { primary: '主模型', alt: '备用模型' };
  function renderModel() {
    var alt = MODEL_PROVIDER === 'alt';
    if ($('modelBtn')) $('modelBtn').textContent = alt ? (MODEL_LABELS.alt || '备用模型') : (MODEL_LABELS.primary || '主模型');
    setHint('modelHint', alt ? '正在用备用模型，点一下切回主模型' : '正在用主模型，点一下切到备用模型');
  }
  if ($('modelBtn')) $('modelBtn').addEventListener('click', function () {
    var next = MODEL_PROVIDER === 'alt' ? 'primary' : 'alt';
    $('modelBtn').disabled = true;
    postJson('/api/settings', { modelProvider: next }).then(function (res) {
      $('modelBtn').disabled = false;
      if (!res || !res.ok) { setHint('modelHint', '切换失败'); return; }
      MODEL_PROVIDER = res.modelProvider === 'alt' ? 'alt' : 'primary';
      renderModel();
    }).catch(function () {
      $('modelBtn').disabled = false;
      setHint('modelHint', '切换失败');
    });
  });

  var CURRENT_MEMORY_MODE = 'chat';
  function renderMemoryMode() {
    var safe = CURRENT_MEMORY_MODE === 'safe';
    if ($('memModeBtn')) {
      $('memModeBtn').textContent = safe ? '安全模式' : '聊天模式';
      $('memModeBtn').setAttribute('data-mode', CURRENT_MEMORY_MODE);
    }
    setHint('memModeHint', safe ? '两边完全隔离，点一下切回聊天模式' : '私聊和群里双向互通，点一下切到安全模式');
  }
  if ($('memModeBtn')) $('memModeBtn').addEventListener('click', function () {
    var next = CURRENT_MEMORY_MODE === 'safe' ? 'chat' : 'safe';
    $('memModeBtn').disabled = true;
    postJson('/api/settings', { memoryMode: next }).then(function (res) {
      $('memModeBtn').disabled = false;
      if (!res || !res.ok) { setHint('memModeHint', '切换失败'); return; }
      CURRENT_MEMORY_MODE = res.memoryMode === 'safe' ? 'safe' : 'chat';
      renderMemoryMode();
    }).catch(function () {
      $('memModeBtn').disabled = false;
      setHint('memModeHint', '切换失败');
    });
  });

  function loadSettings() {
    fetch('/api/settings').then(function (r) { return r.json(); }).then(function (data) {
      setValue('setPersonaName', data.personaName || '');
      setValue('setOwners', (data.ownerIds || []).join(','));
      setValue('setAdmins', (data.adminIds || []).join(','));
      setValue('setGroups', (data.allowedGroups || []).join(','));
      setValue('setWs', data.transport ? data.transport.url : '');
      setValue('setModelUrl', data.model ? data.model.baseUrl : '');
      setValue('setModelName', data.model ? data.model.model : '');
      setValue('setVisionUrl', data.vision ? data.vision.baseUrl : '');
      setValue('setVisionModel', data.vision ? data.vision.model : '');
      setValue('setBudget', data.budget != null ? data.budget : '');
      setValue('setPrimary', data.wifi ? data.wifi.primary : '');
      setValue('setSecondary', data.wifi ? data.wifi.secondary : '');
      if (data.volume != null) {
        setValue('setVolume', data.volume);
        setHint('setVolVal', data.volume + '%');
      }
      setHint('setQqState', data.transport && data.transport.hasToken ? '已配置 token' : '没有 token');
      CURRENT_MEMORY_MODE = data.memoryMode === 'safe' ? 'safe' : 'chat';
      renderMemoryMode();
      QUIET_CHAT_ALLOWED = data.quietChat === true;
      renderQuietChat();
      MODEL_LABELS = data.modelLabels || MODEL_LABELS;
      MODEL_PROVIDER = data.modelProvider === 'alt' ? 'alt' : 'primary';
      renderModel();
    }).catch(function () { setHint('setMsg', '设置读取失败'); });
    fetch('/api/wifi').then(function (r) { return r.json(); }).then(renderWifi).catch(function () {});
    fetch('/api/bluetooth').then(function (r) { return r.json(); }).then(function (data) { renderBt(data.devices); }).catch(function () {});
  }
  function openSettings() {
    var modal = $('settingsModal');
    if (!modal) return;
    modal.hidden = false;
    loadSettings();
  }
  if ($('settingsBtn')) $('settingsBtn').addEventListener('click', openSettings);
  if ($('settingsClose')) $('settingsClose').addEventListener('click', function () { $('settingsModal').hidden = true; });
  if ($('settingsModal')) $('settingsModal').addEventListener('click', function (e) {
    if (e.target === this) this.hidden = true;
  });
  if ($('setSave')) $('setSave').addEventListener('click', function () {
    setHint('setMsg', '保存中…');
    var body = {
      personaName: $('setPersonaName') ? $('setPersonaName').value.trim() : '',
      ownerIds: ($('setOwners').value || '').split(','),
      adminIds: ($('setAdmins').value || '').split(','),
      allowedGroups: ($('setGroups').value || '').split(','),
      transport: { url: $('setWs').value.trim(), token: $('setToken').value.trim() },
      model: { baseUrl: $('setModelUrl').value.trim(), model: $('setModelName').value.trim(), apiKey: $('setApiKey').value.trim() },
      vision: { baseUrl: $('setVisionUrl').value.trim(), model: $('setVisionModel').value.trim() },
      budget: Number($('setBudget').value || 0),
      wifi: { primary: $('setPrimary').value.trim(), secondary: $('setSecondary').value.trim() },
      restart: true
    };
    postJson('/api/settings', body).then(function (res) {
      setHint('setMsg', res && res.ok ? '已保存，tidepool 重启中' : '保存失败');
    }).catch(function () { setHint('setMsg', '保存失败'); });
  });
  if ($('setQqTest')) $('setQqTest').addEventListener('click', function () {
    setHint('setQqState', '测试中…');
    postJson('/api/qq/test', { url: $('setWs').value.trim(), token: $('setToken').value.trim() }).then(function (res) {
      setHint('setQqState', res && res.ok ? '连接正常' : ((res && res.detail) || '连接失败'));
    }).catch(function () { setHint('setQqState', '测试失败'); });
  });
  if ($('setQqRestart')) $('setQqRestart').addEventListener('click', function () {
    setHint('setQqState', '重启中…');
    postJson('/api/admin/action', { action: 'restart-tidepool' }).then(function (res) {
      setHint('setQqState', res && res.ok ? '已重启' : '重启失败');
    }).catch(function () { setHint('setQqState', '重启失败'); });
  });
  if ($('setQqLogin')) $('setQqLogin').addEventListener('click', function () {
    fetch('/api/qq/webui').then(function (r) { return r.json(); }).then(function (data) {
      if (data && data.url) {
        window.open(data.url, '_blank');
        setHint('setQqLoginState', '已打开登录页，用手机 QQ 扫码');
      }
    }).catch(function () { setHint('setQqLoginState', '打开失败'); });
  });
  // ---- 二维码：自动跟随 NapCat 换码（约 2 分钟一次）+ 点击放大 ----
  var qrStamp = 0;
  var qrTimer = null;
  var lastQrMeta = null;
  // 只有用户点「刷新二维码」之后才输出二维码，避免页面一开就显示一张过期码
  var qrArmed = false;
  function paintQr(src) {
    var img = $('setQr');
    if (!img) return;
    img.hidden = false;
    img.src = src;
    var kioskImg = $('qrKioskImg');
    if (kioskImg) kioskImg.src = src;
    var modal = $('qrModal');
    if (modal && !modal.hidden) {
      var big = $('qrModalImg');
      if (big) big.src = src;
    }
  }
  function pullQr() {
    if (document.hidden) return;
    fetch('/api/qq/qr.meta', { cache: 'no-store' }).then(function (r) { return r.json(); }).then(function (meta) {
      lastQrMeta = meta;
      if (!meta || meta.ok !== true) {
        if (qrStamp !== -1) {
          qrStamp = -1;
          setHint('setQqLoginState', '还没有二维码：NapCat 没启动或没登录');
        }
        return;
      }
      if (meta.connected === true) {
        qrArmed = false;
        var img0 = $('setQr');
        if (img0) img0.hidden = true;
        setHint('setQqLoginState', 'QQ 已登录，不需要扫码');
        return;
      }
      if (!qrArmed) {
        var img1 = $('setQr');
        if (img1) img1.hidden = true;
        setHint('setQqLoginState', '未登录；点「刷新二维码」开始输出新码');
        return;
      }
      if (meta.stale === true) {
        var img2 = $('setQr');
        if (img2) img2.hidden = true;
        setHint('setQqLoginState', '这张码已过期，点「刷新二维码」重新登录');
        return;
      }
      if (meta.mtime === qrStamp) return;
      qrStamp = meta.mtime;
      paintQr('/api/qq/qr.png?t=' + meta.mtime);
      setHint('setQqLoginState', '二维码已是最新，用手机 QQ 扫（点图可放大）');
    }).catch(function () {});
  }
  function startQrPolling() {
    if (qrTimer !== null) return;
    pullQr();
    qrTimer = setInterval(pullQr, 3000);
  }
  function openQrModal() {
    var img = $('setQr');
    var modal = $('qrModal');
    if (!img || !modal || img.hidden) return;
    var big = $('qrModalImg');
    if (big) big.src = img.src;
    modal.hidden = false;
  }
  function closeQrModal() {
    var modal = $('qrModal');
    if (modal) modal.hidden = true;
  }
  function adminAction(name) {
    return postJson('/api/admin/action', { action: name }).then(function (res) {
      if (res && res.ok === false) throw new Error(res.output || 'admin action failed');
      return res;
    });
  }
  function refreshQr() {
    if (lastQrMeta && lastQrMeta.connected === true) {
      setHint('setQqLoginState', 'QQ 已登录，不需要扫码');
      return;
    }
    if (lastQqState === 'cooling') {
      var mins = Math.max(1, Math.ceil(lastCooldownMs / 60000));
      setHint('setQqLoginState', 'QQ 冷却中，还剩约 ' + mins + ' 分钟；先把号放一放，别连续扫码');
      return;
    }
    qrArmed = true;
    qrStamp = -1;
    setHint('setQqLoginState', '正在重新登录，稍等二维码…');
    startQrPolling();
    adminAction('restart-napcat').then(function () {
      setTimeout(pullQr, 8_000);
    }).catch(function () { setHint('setQqLoginState', '重新登录失败'); });
  }
  if ($('qrKioskClose')) $('qrKioskClose').addEventListener('click', dismissQrKiosk);
  if ($('qrKiosk')) $('qrKiosk').addEventListener('click', function (ev) {
    if (ev.target === this) dismissQrKiosk();   // 点背景也关
  });
  if ($('setQr')) $('setQr').addEventListener('click', openQrModal);
  if ($('qrModal')) $('qrModal').addEventListener('click', closeQrModal);
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape') { closeQrModal(); dismissQrKiosk(); } });
  if ($('setQqQr')) $('setQqQr').addEventListener('click', refreshQr);
  if ($('setQqLogin')) $('setQqLogin').addEventListener('click', refreshQr);
  startQrPolling();
  if ($('memoryExpand')) $('memoryExpand').addEventListener('click', function () {
    if (memoryOpen) {
      memoryOpen = false;
      this.textContent = '展开';
      load();
      return;
    }
    memoryOpen = true;
    this.textContent = '收起';
    fetch('/api/memory').then(function (r) { return r.json(); }).then(function (data) {
      var items = data.items || [];
      $('memory').innerHTML = '<div class="small muted">总记忆 ' + items.length + ' 条' +
        (data.groupsCount ? ' · 另有 ' + data.groupsCount + ' 条群记忆（只在对应群可见）' : '') + '</div>' +
        '<div class="list" style="max-height:46vh">' + memRows(items) + '</div>';
    });
  });
  if ($('setBtScan')) $('setBtScan').addEventListener('click', function () {
    setHint('setBtState', '扫描中（8 秒）…');
    postJson('/api/bluetooth', { action: 'scan' }).then(function (res) {
      setHint('setBtState', '扫描完成');
      renderBt(res && res.devices);
    }).catch(function () { setHint('setBtState', '扫描失败'); });
  });
  if ($('setBtList')) $('setBtList').addEventListener('click', function (e) {
    var btn = e.target.closest ? e.target.closest('[data-bt]') : null;
    if (!btn) return;
    setHint('setBtState', '连接中…');
    postJson('/api/bluetooth', { action: 'connect', mac: btn.getAttribute('data-bt') }).then(function () {
      setHint('setBtState', '已发送连接');
    }).catch(function () { setHint('setBtState', '连接失败'); });
  });
  if ($('setWifiList')) $('setWifiList').addEventListener('click', function (e) {
    var btn = e.target.closest ? e.target.closest('[data-wifi]') : null;
    if (!btn) return;
    setHint('setWifiState', '切换到 ' + btn.getAttribute('data-wifi') + '…');
    postJson('/api/admin/action', { action: 'wifi-switch', ssid: btn.getAttribute('data-wifi') }).then(function (res) {
      fetch('/api/wifi').then(function (r) { return r.json(); }).then(renderWifi);
    }).catch(function () { setHint('setWifiState', '切换失败'); });
  });
  if ($('setVolume')) {
    $('setVolume').addEventListener('input', function () { setHint('setVolVal', this.value + '%'); });
    $('setVolume').addEventListener('change', function () {
      postJson('/api/volume', { volume: Number(this.value) }).catch(function () {});
    });
  }
  var qqDownSince = 0;
  var loginNeeded = false;
  var lastQqState = null;
  var lastCooldownMs = 0;
  var qrKioskMode = 'off';
  var qrKioskDismissed = false;
  function dismissQrKiosk() {
    qrKioskDismissed = true;
    var box = $('qrKiosk');
    if (box) box.hidden = true;
  }
  // 屏幕看板：掉登录时铺大图，风控时只给提示（这时扫码没用）
  function showQrKiosk(mode, title) {
    var box = $('qrKiosk');
    if (!box) return;
    if (mode === 'off') {
      qrKioskMode = 'off'; qrKioskDismissed = false; box.hidden = true; return;
    }
    if (mode !== qrKioskMode) { qrKioskMode = mode; qrKioskDismissed = false; }
    if (qrKioskDismissed) return;
    var show = true;
    box.hidden = !show;
    var heading = $('qrKioskTitle');
    if (heading && title) heading.textContent = title;
    if (!show) return;
    var small = $('setQr');
    var big = $('qrKioskImg');
    if (small && big && !small.hidden) big.src = small.src;
    if (mode === 'login') pullQr();
  }
  function updateQqBanner(qq) {
    var banner = $('qqBanner');
    if (!banner) return;
    if (loginNeeded) { banner.hidden = false; return; }
    if (qq && qq.connected !== false) {
      qqDownSince = 0;
      banner.hidden = true;
      return;
    }
    if (!qqDownSince) qqDownSince = Date.now();
    if (Date.now() - qqDownSince > 20000) banner.hidden = false;
  }
  function pollLoginNeeded() {
    fetch('/api/qq/status').then(function (r) { return r.json(); }).then(function (data) {
      loginNeeded = !!(data && data.loginNeeded);
      lastQqState = (data && data.state) || null;
      lastCooldownMs = (data && data.cooldownRemainingMs) || 0;
      var banner = $('qqBanner');
      if (!banner) return;
      if (lastQqState === 'cooling' && lastCooldownMs > 0) {
        var mins = Math.max(1, Math.ceil(lastCooldownMs / 60000));
        banner.textContent = 'QQ 冷却中 · 约剩 ' + mins + ' 分钟 · 先别扫码';
        banner.hidden = false;
        showQrKiosk('off');
        var tipCool = $('qrKioskTip');
        if (tipCool) tipCool.textContent = '刚被踢下线，先冷却再登录，降低二次风控概率';
      } else if (data && data.risk) {
        banner.textContent = 'QQ 账号被风控 · 需手机 QQ 验证后恢复';
        banner.hidden = false;
        showQrKiosk('risk', 'QQ 账号被风控');
        var tip = $('qrKioskTip');
        if (tip) tip.textContent = '先去手机 QQ 完成安全验证，再回来扫码';
      } else if (loginNeeded) {
        banner.textContent = 'QQ 掉登录了 · 点这里扫码';
        banner.hidden = false;
        showQrKiosk('login', 'QQ 掉登录了，扫这个');
        var tip2 = $('qrKioskTip');
        if (tip2) tip2.textContent = '用手机 QQ 扫；二维码会自己更新';
      } else if (qqDownSince === 0) {
        banner.hidden = true;
        showQrKiosk('off');
      }
    }).catch(function () {});
  }
  if ($('qqBanner')) $('qqBanner').addEventListener('click', function () {
    openSettings();
    refreshQr();
  });
  setInterval(pollLoginNeeded, 10000);
  pollLoginNeeded();
  if ($('settingsModal')) $('settingsModal').hidden = true;
  load();
  setInterval(load, refreshMs);
})();
`;
