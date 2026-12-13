/** 仪表盘样式（原 page.ts 内联 CSS）。 */
export const STYLES = `:root{
  --bg:#070a10; --card:#0e131c; --line:rgba(255,255,255,.085); --text:#e8eef7; --muted:#8c98ab;
  --green:#5fd38d; --blue:#5aa9ff; --amber:#f2b84b; --red:#ff6b6b; --purple:#b58cff; --accent:#7fd6ff;
  --surface:rgba(255,255,255,.035); --surface2:rgba(10,16,28,.55); --hairline:rgba(255,255,255,.08);
}
*{box-sizing:border-box}
body{margin:0;color:var(--text);min-height:100vh;
  background:
    radial-gradient(1100px 620px at 82% 6%, rgba(74,126,214,.20) 0%, rgba(74,126,214,0) 58%),
    radial-gradient(900px 680px at 8% 104%, rgba(56,148,158,.14) 0%, rgba(56,148,158,0) 62%),
    linear-gradient(180deg,#070a10 0%,#080c14 60%,#060910 100%);
  font:14px/1.55 -apple-system,"Segoe UI",Roboto,"PingFang SC","Noto Sans CJK SC","Microsoft YaHei",sans-serif;
  -webkit-font-smoothing:antialiased}
header{display:flex;justify-content:space-between;align-items:center;padding:16px 24px;border-bottom:1px solid var(--hairline);gap:12px;flex-wrap:wrap;background:linear-gradient(180deg,rgba(10,16,28,.55),rgba(10,16,28,0))}
.brand{font-size:18px;font-weight:650;letter-spacing:.5px;display:flex;align-items:center;gap:10px}
.brand small{font-size:12px;color:var(--muted);font-weight:400;letter-spacing:0}
.dot{width:9px;height:9px;border-radius:50%;background:var(--green);box-shadow:0 0 10px var(--green);flex:0 0 auto}
.dot.off{background:var(--red);box-shadow:0 0 10px var(--red)}
.meta{color:var(--muted);font-size:12px;display:flex;align-items:center;gap:12px;flex-wrap:wrap}
.chips{display:flex;align-items:center;gap:12px}
.chips span{white-space:nowrap}
.chips b{color:var(--text);font-weight:600}
button{background:#1b2230;color:var(--text);border:1px solid var(--line);border-radius:8px;padding:5px 12px;cursor:pointer;font-size:12px}
button:hover{border-color:#3a465c}
.kiosk-only{display:none}
main{padding:18px 24px 40px;display:grid;grid-template-columns:minmax(0,1fr) 360px;gap:14px;max-width:1500px;margin:0 auto;align-items:start}
.dash{display:flex;flex-direction:column;gap:14px;min-width:0}
.companion{display:flex;flex-direction:column;background:transparent;border:0;overflow:hidden;height:calc(100vh - 140px);max-height:calc(100vh - 140px);position:sticky;top:14px}
.companion::before{content:'';position:absolute;left:-2px;top:10%;bottom:10%;width:1px;
  background:linear-gradient(180deg,transparent,rgba(127,214,255,.28) 35%,rgba(127,214,255,.28) 65%,transparent)}
.c-head{display:flex;align-items:center;gap:12px;padding:14px 16px;border-bottom:1px solid var(--line)}
.avatar{width:44px;height:44px;border-radius:50%;background:linear-gradient(135deg,#2b6cff,#5fd38d);display:flex;align-items:center;justify-content:center;font-size:22px;flex:0 0 auto}
.c-name{font-weight:650;line-height:1.2}
.c-status{color:var(--muted);font-size:12px;margin-top:2px}
.c-feed{flex:1 1 auto;min-height:0;overflow:auto;padding:12px;display:flex;flex-direction:column;gap:8px;justify-content:flex-end}
.msg{max-width:88%;padding:9px 13px;border-radius:14px;font-size:13px;line-height:1.5;word-break:break-word;white-space:pre-wrap}
.msg.owner{align-self:flex-end;background:rgba(127,214,255,.12);border:1px solid rgba(127,214,255,.24)}
.msg.fish{align-self:flex-start;background:var(--surface);border:1px solid var(--hairline)}
.msg .who{display:block;font-size:10px;color:var(--muted);margin-bottom:2px}
.c-input{margin:10px 12px 12px;border:1px solid var(--line);border-radius:999px;padding:9px 14px;color:var(--muted);font-size:13px;background:#10141c}
.char-view{position:relative;display:flex;flex-direction:column;height:100%;min-height:0;overflow:hidden;background:transparent}
.char-view::before{content:'';position:absolute;inset:0;pointer-events:none;
  background:radial-gradient(58% 44% at 50% 34%,rgba(127,214,255,.16) 0%,rgba(127,214,255,0) 70%)}
.char-view.hide{display:none}
.char-top{display:flex;align-items:center;gap:10px;padding:14px;z-index:2}
.icon-btn{width:2.2em;height:2.2em;border-radius:50%;background:rgba(10,16,28,.35);border:1px solid var(--hairline);
  color:#fff;font-size:.45em;display:flex;align-items:center;justify-content:center;cursor:pointer;padding:0;line-height:1}
.name-pill{margin:0 auto;background:rgba(10,16,28,.35);border:1px solid var(--hairline);border-radius:999px;
  padding:.22em 1em;font-size:.5em;color:#fff;display:flex;align-items:center;gap:.45em;white-space:nowrap;backdrop-filter:blur(6px)}
.name-pill b{font-weight:650}
.name-pill .status{opacity:.75}
.char-actions{display:flex;gap:10px}
.char-stage{flex:1 1 auto;min-height:0;display:flex;align-items:flex-end;justify-content:center;padding:0 4%}
.char-img{max-height:100%;max-width:100%;object-fit:contain;filter:drop-shadow(0 18px 28px rgba(0,0,0,.35));animation:floaty 6s ease-in-out infinite}
@keyframes floaty{0%,100%{transform:translateY(0)}50%{transform:translateY(-6px)}}
.pane[data-pane="cottage"]{position:relative;display:block;overflow:hidden}
.art-wrap{position:absolute;inset:0;pointer-events:none}
.art-wrap .char-img{position:absolute;inset:0;width:100%;height:100%;object-fit:contain;padding:8% 6% 26%}
.art-fade{position:absolute;left:0;right:0;bottom:0;height:52%;background:linear-gradient(180deg,rgba(8,14,26,0) 0%,rgba(8,14,26,.5) 55%,rgba(8,14,26,.88) 100%)}
.glass{position:absolute;left:4px;right:4px;bottom:4px;border-radius:14px;padding:10px 12px;
  background:var(--surface2);border:1px solid var(--hairline);backdrop-filter:blur(10px)}
.glass .quick{margin:0 0 8px}
.glass .send-row{margin:0}
.char-input{margin:0 14px 10px;border-radius:999px;background:rgba(8,14,26,.55);border:1px solid rgba(255,255,255,.14);
  padding:.5em .9em;color:rgba(255,255,255,.6);font-size:.45em;display:flex;justify-content:space-between;align-items:center}
.speech{position:absolute;left:50%;top:3%;transform:translateX(-50%) translateY(-6px);max-width:84%;
  padding:.55em .85em;border-radius:16px;background:rgba(12,20,34,.82);border:1px solid rgba(127,214,255,.35);
  color:#f2f8ff;font-size:.62em;line-height:1.5;text-align:left;white-space:pre-wrap;word-break:break-word;
  box-shadow:0 10px 30px rgba(0,0,0,.35),0 0 0 1px rgba(255,255,255,.03) inset;backdrop-filter:blur(8px);
  opacity:0;pointer-events:none;transition:opacity .25s ease,transform .25s ease;z-index:6}
.speech::after{content:'';position:absolute;left:50%;bottom:-8px;transform:translateX(-50%);
  border-left:8px solid transparent;border-right:8px solid transparent;border-top:9px solid rgba(12,20,34,.82)}
.speech.show{opacity:1;transform:translateX(-50%) translateY(0)}
.speech.typing{color:rgba(255,255,255,.7);font-style:italic}
.pill-dot{width:.32em;height:.32em;border-radius:50%;background:#5fd38d;box-shadow:0 0 6px #5fd38d;display:inline-block}
.mem-bar{display:flex;align-items:center;gap:8px;padding:0 14px 6px}
.mem-bar input{flex:1;min-width:0;border-radius:999px;border:1px solid rgba(255,255,255,.16);
  background:rgba(8,14,26,.55);color:#fff;padding:.5em .9em;font:inherit;font-size:.45em;outline:none}
.mem-bar input::placeholder{color:rgba(255,255,255,.45)}
.mem-status{font-size:.4em;color:rgba(255,255,255,.55);white-space:nowrap}
.toast{position:absolute;left:50%;bottom:1.6em;transform:translateX(-50%);background:rgba(8,14,26,.92);
  border:1px solid rgba(255,255,255,.18);color:#fff;font-size:.42em;padding:.4em .9em;border-radius:999px;
  opacity:0;pointer-events:none;transition:opacity .2s;z-index:9;white-space:nowrap}
.toast.show{opacity:1}
.char-tabs{display:flex;gap:4px;padding:0 14px;border-bottom:1px solid var(--hairline)}
.char-tabs button{flex:1;font:inherit;font-size:.42em;color:rgba(255,255,255,.55);line-height:1.2;cursor:pointer;
  background:none;border:0;border-bottom:2px solid transparent;padding:.5em 0}
.char-tabs button.on{color:var(--accent);border-bottom-color:var(--accent);font-weight:600}
.comp-body{flex:1 1 auto;min-height:0;display:flex;flex-direction:column}
.pane{flex:1 1 auto;min-height:0;display:flex;flex-direction:column;gap:8px;overflow:hidden}
.pane[hidden]{display:none}
.pane-title{color:rgba(255,255,255,.7);font-size:.42em;padding:4px 14px}
.send-row,.search-row{display:flex;gap:8px;margin:0 14px 8px}
.search-row{margin-top:6px}
.send-row input,.search-row input{flex:1;min-width:0;border-radius:999px;border:1px solid rgba(255,255,255,.16);
  background:rgba(8,14,26,.55);color:#fff;padding:.5em .9em;font:inherit;font-size:.45em;outline:none}
.send-row input::placeholder,.search-row input::placeholder{color:rgba(255,255,255,.45)}
.send-btn{border-radius:999px;border:1px solid rgba(255,255,255,.2);background:rgba(255,255,255,.14);color:#fff;
  font:inherit;font-size:.42em;padding:.5em 1em;cursor:pointer;white-space:nowrap}
.send-btn:active{background:rgba(255,255,255,.24)}
.quick{display:flex;gap:8px;margin:0 14px 10px;flex-wrap:wrap}
.quick span{font-size:.38em;color:rgba(255,255,255,.82);background:rgba(8,14,26,.5);border:1px solid rgba(255,255,255,.12);
  border-radius:999px;padding:.3em .7em;white-space:nowrap}
.feed-list{flex:1 1 auto;min-height:0;overflow:auto;padding:2px 14px 10px;display:flex;flex-direction:column;gap:6px}
.mem-item{background:rgba(8,14,26,.45);border:1px solid rgba(255,255,255,.1);border-radius:12px;padding:.5em .7em;font-size:.4em;color:#e8eef8;line-height:1.45}
.mem-item .meta{color:rgba(255,255,255,.5);font-size:.8em;margin-top:2px}
.chat-send{margin-top:8px}
.done-btn{float:right;border-radius:999px;border:1px solid rgba(255,255,255,.2);background:rgba(95,211,141,.16);
  color:#bff5d3;font:inherit;font-size:.95em;padding:0 .6em;margin-left:.6em;cursor:pointer}
.inbox-list{flex:0 1 auto;max-height:32%}
.chat-view{display:none;flex-direction:column;height:100%;min-height:0}
.chat-view.show{display:flex}
@media (max-width:1100px){main{grid-template-columns:minmax(0,1fr)}.companion{position:static;max-height:none;min-height:320px}}
.cards{display:grid;grid-template-columns:repeat(auto-fit,minmax(190px,1fr));gap:12px}
.stat{background:var(--surface);border:1px solid var(--hairline);border-radius:14px;padding:14px 16px;box-shadow:inset 0 1px 0 rgba(255,255,255,.04)}
.stat .k{color:var(--muted);font-size:12px}
.stat .v{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:26px;font-weight:700;margin-top:2px;font-variant-numeric:tabular-nums;line-height:1.2}
.stat .s{color:var(--muted);font-size:12px;margin-top:2px;font-variant-numeric:tabular-nums}
.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(340px,1fr));gap:12px;align-items:start}
.card{background:var(--surface);border:1px solid var(--hairline);border-radius:14px;padding:14px 16px;min-width:0;box-shadow:inset 0 1px 0 rgba(255,255,255,.035)}
.card h2{font-size:13px;font-weight:600;color:#c9d3e3;margin:0 0 10px;letter-spacing:.3px}
.card.wide{grid-column:1/-1}
.row{display:flex;justify-content:space-between;align-items:center;gap:10px;padding:3px 0;border-bottom:1px dashed #1d2431}
.row:last-child{border-bottom:0}
.muted{color:var(--muted)}
.small{font-size:12px}
.num{font-variant-numeric:tabular-nums}
table{width:100%;border-collapse:collapse;font-size:12.5px}
th{color:var(--muted);font-weight:500;text-align:left;padding:4px 6px;border-bottom:1px solid var(--line);white-space:nowrap}
td{padding:5px 6px;border-bottom:1px solid #1a202b;vertical-align:top}
tr:last-child td{border-bottom:0}
td.mono,.mono{font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-variant-numeric:tabular-nums}
.pill{display:inline-flex;align-items:center;gap:6px;padding:2px 9px;border-radius:999px;font-size:12px;border:1px solid var(--line);background:#10141c;margin:0 6px 6px 0}
.pill .d{width:7px;height:7px;border-radius:50%;background:var(--muted)}
.pill.ok .d{background:var(--green)} .pill.bad .d{background:var(--red)} .pill.warn .d{background:var(--amber)}
.tag{display:inline-block;padding:1px 7px;border-radius:6px;font-size:11px;background:#1a2230;color:#a9b7cc;margin:0 4px 3px 0}
.bar{height:8px;border-radius:5px;background:#1c2431;overflow:hidden;margin-top:5px}
.bar i{display:block;height:100%;background:linear-gradient(90deg,#3f8cff,#5fd38d);border-radius:5px}
.chart{display:flex;align-items:flex-end;gap:3px;height:120px;padding-top:6px}
.chart .b{flex:1;background:#22304a;border-radius:3px 3px 0 0;min-height:2px;position:relative}
.chart .b.hot{background:#3f8cff}
.chart-x{display:flex;justify-content:space-between;color:var(--muted);font-size:10px;margin-top:6px}
.list{max-height:260px;overflow:auto}
a{color:var(--blue);text-decoration:none}
a:hover{text-decoration:underline}
.turn{color:var(--green)} .ignore{color:var(--muted)} .ops{color:var(--blue)} .proactive{color:var(--purple)}
footer{color:#5d6779;font-size:11px;text-align:center;padding:6px 0 24px}
.privacy{position:fixed;inset:0;z-index:80;display:flex;align-items:center;justify-content:center;
  background:rgba(5,8,14,.55);backdrop-filter:blur(18px);opacity:0;pointer-events:none;transition:opacity .5s ease}
.privacy.show{opacity:1;pointer-events:auto}
.privacy-card{text-align:center;color:#dfe9f7;font-size:14px;line-height:1.8}
.privacy-icon{font-size:44px;filter:drop-shadow(0 0 18px rgba(127,214,255,.35))}
.privacy-card small{color:rgba(255,255,255,.45);font-size:11px}

/* ---- kiosk：整屏铺满 + 可调字号 ---- */
body.kiosk{height:100vh;overflow:hidden;display:flex;flex-direction:column;font-size:var(--fsk);
  --fsk:31px; --fsk-small:18px; --fsk-h2:20px; --fsk-stat:64px; --fsk-table:18px}
body.kiosk[data-size="m"]{--fsk:25px;--fsk-small:15px;--fsk-h2:17px;--fsk-stat:52px;--fsk-table:15px}
body.kiosk[data-size="l"]{--fsk:31px;--fsk-small:18px;--fsk-h2:20px;--fsk-stat:64px;--fsk-table:18px}
body.kiosk[data-size="xl"]{--fsk:37px;--fsk-small:21px;--fsk-h2:23px;--fsk-stat:78px;--fsk-table:21px}
body.kiosk header{flex:0 0 auto;padding:14px 22px;gap:14px}
body.kiosk .brand{font-size:1.05em}
body.kiosk .brand small{font-size:.5em}
body.kiosk .meta{font-size:.5em;gap:16px}
body.kiosk button{font-size:.55em;padding:6px 14px}
body.kiosk .kiosk-only{display:inline-block}
/* kiosk 走软件渲染（WEBKIT_DISABLE_DMABUF_RENDERER=1）：drop-shadow 滤镜 + 无限动画
   会每帧重算阴影，把 WebKitWebProcess 顶到 100% CPU 并把画面冻住。kiosk 下关掉。 */
body.kiosk .char-img{animation:none;filter:none}
body.kiosk main{flex:1 1 auto;min-height:0;max-width:none;display:grid;
  grid-template-columns:minmax(0,1fr) minmax(520px,0.52fr);
  grid-template-rows:minmax(0,1fr);gap:12px;padding:12px 22px;align-items:stretch}
body.kiosk .dash{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));
  grid-template-rows:auto minmax(420px,1.15fr) minmax(360px,1fr);gap:10px;min-height:0;height:100%;overflow-y:auto;overflow-x:hidden;scrollbar-width:thin}
body.kiosk .a-memory #memory,body.kiosk .a-events .list{min-height:0;overflow-y:auto;scrollbar-width:thin;padding-right:4px}
body.kiosk .companion{max-height:none;min-height:0;height:100%;position:static;border-radius:16px}
body.kiosk .c-head{padding:12px 16px}
body.kiosk .char-view{height:100%}
body.kiosk .avatar{width:1.5em;height:1.5em;font-size:.85em}
body.kiosk .c-name{font-size:.85em}
body.kiosk .c-status{font-size:.45em}
body.kiosk .c-feed{padding:10px 12px;gap:8px}
body.kiosk .msg{font-size:.52em;max-width:92%;padding:.28em .6em;border-radius:.45em}
body.kiosk .c-input{font-size:.45em;padding:.35em .8em;margin:8px 12px 12px}
body.kiosk .cards{grid-column:1/-1;display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:12px}
body.kiosk .stat .v.long{font-size:calc(var(--fsk-stat)*.5)}
body.kiosk .grid{display:contents}
body.kiosk .card{display:flex;flex-direction:column;min-height:0;overflow:hidden;padding:14px 18px}
body.kiosk .card h2{font-size:var(--fsk-h2);margin-bottom:8px}
body.kiosk .a-reasons{grid-column:1/3;grid-row:2}
body.kiosk .a-chart{grid-column:3/5;grid-row:2}
body.kiosk .a-events{grid-column:1/3;grid-row:3}
body.kiosk .a-memory{grid-column:3/4;grid-row:3}
body.kiosk .a-services{grid-column:4/5;grid-row:3}
body.kiosk .a-ophealth{grid-column:1/-1;grid-row:4}
body.kiosk .a-mix{grid-column:1/-1;grid-row:5}
/* 大屏底部一条「决策心跳」：只留气泡，点开细节留给浏览器 */
body.kiosk .a-timeline{display:none}
body.kiosk .a-timeline h2{display:none}
body.kiosk .a-timeline .timeline{overflow:hidden;padding:4px 0}
body.kiosk .a-timeline .timeline-detail{display:none}
body.kiosk .a-timeline .bubble{font-size:.38em;min-width:3.6em;padding:.18em .42em;line-height:1.25}
body.kiosk .a-interest,body.kiosk .a-health,body.kiosk .a-risk,body.kiosk .opsrow,body.kiosk footer{display:none}

/* 网页终端 */
.term-out{max-height:48vh;min-height:120px;overflow:auto;white-space:pre-wrap;word-break:break-all;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:12px;line-height:1.5;background:#0a0e13;color:#c9d4e3;padding:10px;border-radius:8px;margin-top:8px}

/* 决策时间轴：一排气泡，点开看当时的判断 */
.timeline{display:flex;gap:6px;overflow-x:auto;padding:6px 0 2px;scrollbar-width:thin}
.bubble{flex:0 0 auto;min-width:58px;padding:6px 8px;border-radius:10px;border:1px solid var(--hairline);background:var(--surface);cursor:pointer;font-size:11px;line-height:1.3;color:var(--text)}
.bubble:hover{border-color:var(--accent)}
.bubble.silent{opacity:.55}
.bubble.reply{border-color:rgba(127,214,255,.35)}
.bubble.peak{background:rgba(242,184,75,.10);border-color:rgba(242,184,75,.35)}
.bubble.offpeak{background:rgba(95,211,141,.10);border-color:rgba(95,211,141,.30)}
.bubble.quiet{background:rgba(139,149,167,.10);border-color:rgba(139,149,167,.30)}
.bubble.sel{outline:2px solid var(--accent);outline-offset:1px}
.bubble .t{display:block;font-variant-numeric:tabular-nums;color:var(--muted);font-size:10px}
.bubble .l{display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:96px}
.timeline-detail{margin-top:8px;font-size:12px;line-height:1.7;border-top:1px dashed var(--hairline);padding-top:8px}
body.kiosk .stat{padding:12px 16px}
body.kiosk .stat .k,body.kiosk .stat .s{font-size:var(--fsk-small)}
body.kiosk .stat .v{font-size:var(--fsk-stat)}
body.kiosk table{font-size:var(--fsk-table)}
body.kiosk .small,body.kiosk .muted{font-size:var(--fsk-small)}
body.kiosk .tag,body.kiosk .pill{font-size:var(--fsk-small)}
body.kiosk .chart{flex:1 1 auto;height:auto;min-height:80px}
body.kiosk .chart-x{font-size:.45em}
body.kiosk .list{flex:1 1 auto;min-height:0;overflow:auto;max-height:none}
body.kiosk #reasons,body.kiosk #services{flex:1 1 auto;min-height:0;overflow:auto}
body.kiosk .row{padding:6px 0}

@media (max-width:640px){main{padding:12px}header{padding:12px}}.settings-modal{position:fixed;inset:0;z-index:90;background:rgba(4,8,14,.62);backdrop-filter:blur(10px);display:flex;align-items:center;justify-content:center;padding:4vh 4vw}
.settings-modal[hidden]{display:none}
.settings-card{width:min(720px,94vw);max-height:88vh;overflow:auto;background:linear-gradient(180deg,rgba(16,24,38,.98),rgba(10,16,26,.98));border:1px solid rgba(127,214,255,.28);border-radius:18px;box-shadow:0 30px 80px rgba(0,0,0,.5)}
.settings-head{display:flex;align-items:center;justify-content:space-between;padding:14px 18px;border-bottom:1px solid rgba(255,255,255,.08)}
.settings-head b{font-size:1.05em;letter-spacing:.08em}
.settings-body{padding:8px 18px 18px;display:flex;flex-direction:column;gap:14px}
.settings-body section{display:flex;flex-direction:column;gap:8px;padding-top:10px;border-top:1px solid rgba(255,255,255,.06)}
.settings-body h3{font-size:.85em;letter-spacing:.12em;color:rgba(255,255,255,.55);margin:0}
.settings-body label{display:flex;flex-direction:column;gap:4px;font-size:.78em;color:rgba(255,255,255,.6)}
.settings-body input[type=text],.settings-body input:not([type]){background:rgba(0,0,0,.35);border:1px solid rgba(255,255,255,.14);border-radius:10px;padding:8px 10px;color:#eaf4ff;font:inherit;font-size:.9em;outline:none}
.settings-body input:focus{border-color:rgba(127,214,255,.5)}
.settings-body input[type=range]{width:100%;accent-color:#7fd6ff}
.set-row{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.hint{color:rgba(255,255,255,.5);font-size:.76em;line-height:1.6}
.qq-banner{position:fixed;left:50%;top:10px;transform:translateX(-50%);z-index:75;background:rgba(180,40,40,.92);color:#fff;border:0;border-radius:999px;padding:8px 18px;font:inherit;font-size:14px;cursor:pointer;box-shadow:0 8px 24px rgba(0,0,0,.35)}
.qq-banner[hidden]{display:none}
.qr-img{width:180px;height:180px;image-rendering:pixelated;border-radius:12px;background:#fff;padding:6px;align-self:center;cursor:zoom-in}
.qr-modal{position:fixed;inset:0;z-index:2000;background:rgba(0,0,0,.85);display:flex;align-items:center;justify-content:center;cursor:zoom-out}
.qr-modal[hidden]{display:none}
.qr-modal img{width:min(78vw,78vh);height:auto;background:#fff;padding:16px;border-radius:16px;image-rendering:pixelated}
.mini-btn{margin-left:8px;font-size:.6em;padding:2px 8px;border-radius:8px;border:1px solid rgba(127,214,255,.3);background:rgba(127,214,255,.08);color:#9fdcff;cursor:pointer;font-family:inherit}
/* 屏幕看板：掉登录时直接铺一张大二维码，不用进设置 */
.qr-kiosk{position:fixed;inset:0;z-index:3000;background:rgba(8,10,14,.94);display:flex;align-items:center;justify-content:center}
.qr-kiosk[hidden]{display:none}
.qr-kiosk-inner{display:flex;flex-direction:column;align-items:center;gap:16px;text-align:center;padding:24px}
.qr-kiosk-inner h2{margin:0;font-size:1.2em;color:#f2f5fa}
.qr-kiosk img{width:min(56vh,56vw);height:auto;background:#fff;padding:16px;border-radius:18px;image-rendering:pixelated}
.qr-kiosk-tip{color:#9aa4b2;font-size:.6em}
.qr-kiosk-close{position:absolute;top:20px;right:24px;font-size:.55em;padding:8px 18px;border-radius:12px;border:1px solid rgba(255,255,255,.25);background:rgba(255,255,255,.08);color:#e8eef7;cursor:pointer;font-family:inherit}
.qr-kiosk-close:hover{background:rgba(255,255,255,.16)}
`;
