/** 仪表盘正文骨架（原 page.ts 内联 HTML）。 */
export const MARKUP = `<header>
  <div class="brand"><span class="dot" id="live"></span> Tidepool 仪表盘 <small>127.0.0.1 · 只读</small></div>
  <div class="meta">
    <span class="chips" id="chips"></span>
    <span id="updated">载入中…</span>
    <button id="sizetoggle" class="kiosk-only" type="button">字号</button>
    <button id="refresh" type="button">刷新</button>
  </div>
</header>
<button class="qq-banner" id="qqBanner" type="button" hidden>QQ 掉登录了 · 点这里扫码</button>
<div class="qr-kiosk" id="qrKiosk" hidden>
  <button class="qr-kiosk-close" id="qrKioskClose" type="button">✕ 关闭</button>
  <div class="qr-kiosk-inner">
    <h2 id="qrKioskTitle">QQ 掉登录了</h2>
    <img id="qrKioskImg" alt="QQ 登录二维码">
    <div class="qr-kiosk-tip" id="qrKioskTip">用手机 QQ 扫；二维码会自己更新</div>
  </div>
</div>
<main>
  <div class="dash">
  <section class="cards" id="stats"></section>
  <section class="grid">
    <div class="card a-reasons"><h2>今日 · 回复与沉默</h2><div id="reasons"></div></div>
    <div class="card a-chart"><h2>近 24 小时 · 每小时回复</h2><div class="chart" id="chart"></div><div class="chart-x"><span>0</span><span>6</span><span>12</span><span>18</span><span>23</span></div></div>
  </section>
  <section class="grid">
    <div class="card wide a-timeline"><h2>决策时间轴 <small class="muted">点一个气泡，看她当时的判断</small></h2>
      <div class="timeline" id="timeline"></div>
      <div class="timeline-detail" id="timelineDetail"><span class="muted small">还没加载</span></div>
    </div>
  </section>
  <section class="grid">
    <div class="card wide a-events"><h2>最近事件</h2><div class="list"><table><thead><tr><th>时间</th><th>类型</th><th>会话</th><th>原因</th><th>档位</th><th>成本</th></tr></thead><tbody id="events"></tbody></table></div></div>
  </section>
  <section class="grid">
    <div class="card a-memory"><h2>记忆 <button class="mini-btn" id="memoryExpand" type="button">展开</button></h2><div id="memory"></div></div>
    <div class="card a-interest"><h2>B 站 · 主动推送</h2><div id="interest"></div></div>
    <div class="card a-services"><h2>服务</h2><div id="services"></div></div>
    <div class="card a-risk"><h2>风控状态</h2><div id="risk"></div></div>
    <div class="card a-health"><h2>健康巡检</h2><div id="health"></div></div>
    <div class="card wide"><h2>运行健康</h2><div id="operationalHealth" class="list">载入中…</div></div>
    <div class="card wide"><h2>需求与花费</h2><div id="needLevelBar" class="list">载入中…</div><div id="modelMix" class="list"></div></div>
  </section>
  <section class="grid opsrow">
    <div class="card span2"><h2>定时任务</h2><div class="list"><table><thead><tr><th>单元</th><th>下次</th></tr></thead><tbody id="timers"></tbody></table></div></div>
    <div class="card"><h2>审计 · 今日拒绝</h2><div id="audit"></div></div>
    <div class="card"><h2>开发信箱</h2><div id="inbox"></div></div>
  </section>
  </div>
  <aside class="companion">
    <div class="char-view" id="charview">
      <div class="char-top">
        <div class="name-pill"><b>她</b><span class="pill-dot"></span></div>
        <div class="char-actions">
          <button class="icon-btn" id="uploadBtn" type="button" aria-label="换图" title="换图">🖼</button>
          <button class="icon-btn" id="deviceBtn" type="button" aria-label="设备" title="设备接口">📟</button>
          <button class="icon-btn" id="dshBtn" type="button" aria-label="DSH" title="打开 DSH">D</button>
          <button class="icon-btn" id="termBtn" type="button" aria-label="终端" title="终端（完整）">▸_</button>
          <a class="icon-btn" id="bodyLink" href="/body" target="_blank" rel="noopener" aria-label="身体" title="身体控制（实验）">🦿</a>
          <button class="icon-btn" id="settingsBtn" type="button" aria-label="设置" title="设置">⚙</button>
        </div>
      </div>
      <div class="toast" id="toast"></div>
      <nav class="char-tabs" id="tabs">
        <button type="button" data-tab="cottage" class="on">小屋</button>
        <button type="button" data-tab="memory">聊天</button>
        <button type="button" data-tab="tasks">交代</button>
        <button type="button" data-tab="about">她</button>
      </nav>
      <div class="comp-body">
        <section class="pane" data-pane="cottage">
          <div class="art-wrap">
            <img class="char-img" id="charimg" src="/assets/fishy.webp" alt="她">
            <div class="art-fade"></div>
          </div>
          <div class="speech" id="speech"></div>
          <div class="glass">
            <div class="quick" id="quick"></div>
            <form class="send-row" id="cottageForm">
              <input id="cottageInput" maxlength="200" autocomplete="off" placeholder="说句话，会发到 QQ">
              <button type="submit" class="send-btn">发送</button>
            </form>
          </div>
        </section>
        <section class="pane" data-pane="memory" hidden>
          <div class="mem-bar">
            <button class="icon-btn" id="memToggle" type="button" title="搜记忆">🔍</button>
            <input id="memSearch" autocomplete="off" placeholder="搜记忆…（留空看聊天）" hidden>
            <span class="mem-status" id="qqstatus">连接中…</span>
          </div>
          <div class="feed-list" id="memResults" hidden></div>
          <div class="c-feed" id="qqfeed"></div>
          <label class="hint" style="display:flex;gap:6px;align-items:center;margin-bottom:4px"><input type="checkbox" id="chatLocal"> 本地试聊（不经过 QQ）</label>
          <form class="send-row chat-send" id="chatForm">
            <input id="chatInput" maxlength="300" autocomplete="off" placeholder="和她说点什么（发到 QQ）">
            <button type="submit" class="send-btn">发送</button>
          </form>
        </section>
        <section class="pane" data-pane="tasks" hidden>
          <div class="pane-title">你交代的事</div>
          <form class="search-row" id="taskForm">
            <input id="taskInput" maxlength="140" autocomplete="off" placeholder="交代一件事，比如：提醒我交电费">
            <button type="submit" class="send-btn">记下</button>
          </form>
          <div class="feed-list" id="taskList"></div>
          <div class="pane-title">转给开发的</div>
          <div class="feed-list inbox-list" id="inboxList"></div>
        </section>
        <section class="pane" data-pane="about" hidden>
          <div class="pane-title">她</div>
          <div class="feed-list" id="aboutBox"></div>
        </section>
      </div>

    </div>
    <input type="file" id="fileInput" accept="image/png,image/jpeg,image/webp,image/gif" hidden>
  </aside>
</main>
<footer>只读面板 · 监听 127.0.0.1 · 每 5 秒刷新 · 数据来自 tidepool/data</footer>
<div class="settings-modal" id="settingsModal" hidden>
  <div class="settings-card">
    <div class="settings-head"><b>设置</b><button class="icon-btn" id="settingsClose" type="button" aria-label="关闭">✕</button></div>
    <div class="settings-body">
      <section><h3>身份</h3>
        <label>她的名字<input id="setPersonaName" autocomplete="off" placeholder="部署时填，可随时改"></label>
        <label>主人 QQ<input id="setOwners" autocomplete="off" placeholder="例如 1000000001"></label>
        <label>管理员 QQ<input id="setAdmins" autocomplete="off" placeholder="逗号分隔，可空"></label>
        <label>群白名单<input id="setGroups" autocomplete="off" placeholder="逗号分隔群号"></label>
      </section>
      <section><h3>沉默时段</h3>
        <div class="set-row"><button class="send-btn" id="quietChatBtn" type="button">沉默</button><span class="hint" id="quietChatHint"></span></div>
        <div class="hint">每天 23:30–07:30 默认不在线：群聊一律不接。打开后这段时间群聊照常处理（被 @ 必回），私聊仍然沉默。</div>
      </section>
      <section><h3>模型</h3>
        <div class="set-row"><button class="send-btn" id="modelBtn" type="button">主模型</button><span class="hint" id="modelHint"></span></div>
        <div class="hint">一键切换主模型 / 备用模型；切换后下一条消息生效，不用重启。</div>
      </section>
      <section><h3>记忆模式</h3>
        <div class="set-row"><button class="send-btn" id="memModeBtn" type="button">聊天模式</button><span class="hint" id="memModeHint"></span></div>
        <div class="hint">聊天模式：私聊和群聊双向互通（近期上下文 + 记忆，群· / 私· 前缀标注来源）；安全模式：两边完全隔离。</div>
      </section>
      <section><h3>QQ 桥</h3>
        <label>WebSocket<input id="setWs" autocomplete="off" placeholder="ws://127.0.0.1:3001"></label>
        <label>Token<input id="setToken" autocomplete="off" placeholder="留空则不修改"></label>
        <div class="set-row"><button class="send-btn" id="setQqTest" type="button">测试</button><button class="send-btn" id="setQqRestart" type="button">重连</button><span class="hint" id="setQqState"></span></div>
      </section>
      <section><h3>模型</h3>
        <label>Base URL<input id="setModelUrl" autocomplete="off" placeholder="https://api.deepseek.com"></label>
        <label>模型名<input id="setModelName" autocomplete="off" placeholder="deepseek-chat"></label>
        <label>API Key<input id="setApiKey" autocomplete="off" placeholder="留空则不修改"></label>
        <label>每日预算（元）<input id="setBudget" autocomplete="off" placeholder="1"></label>
      </section>
      <section><h3>视觉</h3>
        <label>Base URL<input id="setVisionUrl" autocomplete="off" placeholder="http://127.0.0.1:11435"></label>
        <label>模型<input id="setVisionModel" autocomplete="off" placeholder="microsoft/Florence-2-base"></label>
      </section>
      <section><h3>QQ 登录</h3>
        <div class="set-row"><button class="send-btn" id="setQqLogin" type="button">打开 NapCat 登录页</button><button class="send-btn" id="setQqQr" type="button">刷新二维码</button><span class="hint" id="setQqLoginState">掉登录时在这里扫码</span></div>
        <img class="qr-img" id="setQr" alt="QQ 登录二维码" hidden>
        <div class="qr-modal" id="qrModal" hidden><img id="qrModalImg" alt="QQ 登录二维码（放大）"></div>
      </section>
      <section><h3>WiFi</h3>
        <div class="hint" id="setWifiState">读取中…</div>
        <label>优先<input id="setPrimary" autocomplete="off" placeholder="家里WiFi"></label>
        <label>备用<input id="setSecondary" autocomplete="off" placeholder="备用热点"></label>
        <div class="hint" id="setWifiList"></div>
      </section>
      <section><h3>蓝牙</h3>
        <div class="set-row"><button class="send-btn" id="setBtScan" type="button">扫描</button><span class="hint" id="setBtState"></span></div>
        <div class="hint" id="setBtList"></div>
      </section>
      <section><h3>音量</h3>
        <input type="range" id="setVolume" min="0" max="100" step="1">
        <span class="hint" id="setVolVal"></span>
      </section>
      <div class="set-row"><button class="send-btn" id="setSave" type="button">保存</button><span class="hint" id="setMsg"></span></div>
    </div>
  </div>
</div>
<div class="settings-modal" id="deviceModal" hidden>
  <div class="settings-card">
    <div class="settings-head"><b>设备接口（ESP32）</b><button class="icon-btn" id="deviceClose" type="button">✕</button></div>
    <div class="settings-body">
      <div class="hint" id="deviceStatus"></div>
      <pre class="term-out" id="deviceMessages"></pre>
      <label>以主人身份发一句<input id="deviceText" autocomplete="off" placeholder="在吗"></label>
      <div class="set-row"><button class="send-btn" id="deviceSend" type="button">发送</button><span class="hint" id="deviceHint"></span></div>
      <label>设备 token（贴进固件）<input id="deviceToken" readonly></label>
    </div>
  </div>
</div>
<div class="privacy" id="privacy">
  <div class="privacy-card"><div class="privacy-icon">🐳</div><div>休息中</div><small>点一下继续</small></div>
</div>
`;
