// Unprompt v0.7.15：设置里填关键词生成约束，变成主面板新维度胶囊（可多个、可删）。
// 单一悬浮窗（贴边形态已删，设置是窗内子视图，顶部返回/关闭）。
// 入口：工具栏图标、右键图片选维度、右键页面截图/当前画面、面板截图反推按钮、
// 图片上右键双击：打开面板载入图片停在选维度，不自动分析。
// 无转盘、无拖拽触发——普通拖图完全让给 Eagle 等插件，拖进面板只是添加图片。
// Shadow DOM 隔离，凭据不进 content script（设置向导经 background panelOp 执行）。
(() => {
  // 版本替换：扩展更新后旧标签页里残留的旧版界面被新版注入时整表替换，
  // 不再因守卫 return 而新旧界面并存；同版本重复注入才跳过。
  const VERSION = "0.7.15";
  const prev = window.__dim14;
  if (prev?.version === VERSION) return;
  const restore = prev?.state?.() || null;
  prev?.teardown?.();
  const instance = Math.random().toString(36).slice(2);

  const CATS = [
    ["full","全图复现"],["style","风格"],["color","色彩"],["lighting","光线"],
    ["perspective","透视机位"],["composition","构图版式"],["material","材质质感"],
    ["typography","文字排版"],["person","人物造型"],["product","产品结构"],
    ["scene","场景氛围"],["fingerprint","画风指纹"],["negative","负面约束"],["custom","自定义"]
  ];
  let CFG = { panelPos: null, dblRightClick: true, resultH: 66 };

  const host = document.createElement("div");
  host.style.cssText = "all:initial;position:fixed;inset:0;width:0;height:0;z-index:2147483646;pointer-events:none";
  const shadow = host.attachShadow({ mode: "closed" });
  const CSS = `
  *{box-sizing:border-box;font-family:system-ui,-apple-system,"PingFang SC","Microsoft YaHei",sans-serif}
  [hidden]{display:none!important}
  .panel{--ink:#17181a;--ink-2:#5c5f66;--muted:#9a9da3;--surface:#fff;--surface-2:#f4f4f5;
    --surface-3:#e7e7ea;--line:#e4e4e7;--accent:#c93e14;--accent-ink:#a93410;
    --accent-soft:#fdf0ea;--accent-soft-2:#fbe3d8;--err:#c62f2f;--err-soft:#fdecec;
    position:fixed;pointer-events:auto;background:var(--surface);color:var(--ink);
    display:flex;flex-direction:column;font-size:13px;
    animation:panel-in .18s ease-out}
  @keyframes panel-in{from{opacity:0;transform:translateY(4px)}}
  @media (prefers-color-scheme:dark){
    .panel{--ink:#f4f4f5;--ink-2:#a1a1aa;--muted:#7c7c85;--surface:#1c1c1f;--surface-2:#26262a;
      --surface-3:#333338;--line:#333338;--accent:#e4572e;--accent-ink:#c93e14;
      --accent-soft:#33201a;--accent-soft-2:#3f271e;--err:#e06565;--err-soft:#362020}}
  .panel{width:384px;max-width:calc(100vw - 16px);max-height:calc(100vh - 16px);
    border:none;border-radius:16px;
    box-shadow:0 20px 48px -16px rgba(23,24,26,.30),0 4px 12px rgba(23,24,26,.10)}
  .panel .head{cursor:grab;touch-action:none}
  .panel .head:active{cursor:grabbing}
  .backbtn{display:inline-flex;align-items:center;gap:2px;border:none;background:none;
    color:var(--ink-2);font-size:13px;font-weight:600;padding:4px 6px 4px 0;
    cursor:pointer;font-family:inherit;border-radius:7px;flex:none}
  .backbtn:hover{color:var(--ink)}
  .backbtn svg{width:16px;height:16px}
  .body{overflow:auto;overscroll-behavior:contain;padding:10px 14px 10px;
    display:flex;flex-direction:column;gap:8px}

.head{display:flex;align-items:center;gap:6px;padding:7px 14px 3px;flex:none}
.mark{width:20px;height:20px;border-radius:6px;background:var(--ink);color:var(--surface);
  display:grid;place-items:center;font-size:12px;font-weight:800;letter-spacing:-.02em;flex:none}
.name{font-size:13.5px;font-weight:650;letter-spacing:-.01em;margin-right:auto}
.alert{border:none;background:var(--err-soft);color:var(--err);font-size:11.5px;font-weight:600;
  padding:3px 9px;border-radius:999px;cursor:pointer;display:none;font-family:inherit}
.alert.show{display:block}
.conn{font-size:11px;color:var(--muted);white-space:nowrap;display:none}
.conn.show{display:block}
.conn.bad{color:var(--err)}
.iconbtn{width:34px;height:34px;border:none;background:var(--surface-2);
  border-radius:9px;color:var(--ink-2);display:grid;place-items:center;cursor:pointer;padding:0;
  font-size:19px;font-weight:600;line-height:1;font-family:inherit;flex:none;
  transition:background .14s,color .14s}
.iconbtn:hover{background:var(--surface-3);color:var(--ink)}
.iconbtn svg{width:19px;height:19px}
button{transition:transform .1s}
button:active{transform:scale(.98)}
button:focus-visible,input:focus-visible,select:focus-visible,textarea:focus-visible{
  outline:2px solid var(--accent);outline-offset:1px}
.main{display:flex;flex-direction:column;gap:7px}
.main.hide{display:none}
.source{background:var(--surface-2);border-radius:10px;overflow:hidden;flex:none}
.drop{height:140px;cursor:pointer;display:flex;align-items:center;gap:10px;padding:6px 10px}
.drop.over{box-shadow:inset 0 0 0 1.5px var(--accent)}
/* 图片框140px（自定义移入设置省出的高度）：缩略图弹性拉满整行、128px高，换图靠右 */
.drop img{flex:1 1 auto;min-width:0;height:128px;border-radius:8px;object-fit:cover;
  object-position:center;display:none;box-shadow:0 1px 4px rgba(0,0,0,.18)}
.drop.has img{display:block}
.drop .empty{flex:1;display:flex;align-items:center;justify-content:center;gap:7px;
  color:var(--ink-2);font-size:13px;font-weight:500}
.drop .empty svg{width:15px;height:15px;color:var(--muted)}
.drop.has .empty{display:none}
.drop .swap{display:none;border:none;background:var(--surface);
  color:var(--ink);border-radius:8px;padding:0 16px;font-size:13px;font-weight:600;
  min-height:34px;cursor:pointer;font-family:inherit;flex:none}
.drop .swap:hover{background:var(--surface-3)}
.drop.has .swap{display:block}
.shotrow{display:grid;grid-template-columns:1fr;background:var(--accent-soft)}
.shotrow button{border:none;background:none;color:var(--accent-ink);min-height:34px;
  font-size:13px;font-weight:650;cursor:pointer;font-family:inherit;
  display:flex;align-items:center;justify-content:center;gap:7px}
.shotrow button:hover{background:var(--accent-soft-2)}
.shotrow svg{width:15px;height:15px}
.seclabel{font-size:11px;font-weight:600;color:var(--muted);letter-spacing:.08em;
  margin:0 2px -2px}
.chips{display:flex;flex-wrap:wrap;gap:4px}
/* 内置胶囊弹性加宽：每行两端对齐占满左右，行尾不留大空白 */
.chips .chip{flex:1 1 auto}
/* 自定义维度独立成行：固定宽、整行居中，多则换行仍居中，不接在内置右侧拉长 */
.customchips{display:flex;flex-wrap:wrap;justify-content:center;gap:4px}
.customchips:empty{display:none}
.customchips .chip{flex:0 0 76px;width:76px;padding:0 6px;overflow:hidden;text-overflow:ellipsis}
.chip{border:none;background:var(--surface-2);color:var(--ink-2);
  border-radius:999px;min-height:27px;padding:0 10px;font-size:12.5px;text-align:center;
  cursor:pointer;font-family:inherit;white-space:nowrap}
.chip:hover{background:var(--surface-3);color:var(--ink)}
.chip.on{background:var(--ink);color:var(--surface);font-weight:600}
.btn-primary{background:var(--ink);color:var(--surface);border:none;border-radius:10px;
  min-height:40px;padding:0 18px;font-size:13.5px;font-weight:650;cursor:pointer;font-family:inherit}
.btn-primary:hover{opacity:.88}
.btn-primary:disabled{opacity:.35;cursor:default}
.btn-ghost{background:var(--surface-2);color:var(--ink);border:none;
  border-radius:10px;min-height:36px;padding:0 14px;font-size:13px;cursor:pointer;font-family:inherit}
.btn-ghost:hover{background:var(--surface-3)}
.err{display:none;color:var(--err);font-size:12.5px;line-height:1.6}
.err.show{display:block}
.result{background:var(--surface-2);border-radius:10px;padding:8px 12px;height:var(--result-h,66px);
  overflow-y:auto;overscroll-behavior:contain;scrollbar-width:thin;
  font-size:13px;line-height:1.65;white-space:pre-wrap;word-break:break-word;display:none}
.result.show{display:block}

.resultwrap{display:none}
.resultwrap:has(.result.show){display:block}
/* 提示词框下方拖动把手：拉高结果框（66–320px），克制小横条 */
.resulthandle{height:14px;margin-top:2px;display:flex;align-items:center;
  justify-content:center;cursor:ns-resize;touch-action:none;border-radius:7px;
  user-select:none;-webkit-user-select:none}
.resulthandle i{width:38px;height:4px;border-radius:999px;background:var(--surface-3);
  transition:background .14s}
.resulthandle:hover i,.resulthandle.dragging i{background:var(--muted)}
.go{width:100%}
.main.has-result .go{background:var(--surface-2);color:var(--ink-2);
  border:none;min-height:36px;font-size:13px;font-weight:550}
.main.has-result .go:hover{background:var(--surface-3);color:var(--ink);opacity:1}
.copy{display:none;width:100%;min-height:48px;border:none;border-radius:10px;
  background:var(--accent);color:#fff;font-size:15px;font-weight:700;letter-spacing:.02em;
  cursor:pointer;font-family:inherit;flex:none}
.copy:hover{background:var(--accent-ink)}
.copy.show{display:block}
.copy.copied{background:var(--ink)}
.runrow{display:none;align-items:center;gap:8px}
.runrow.show{display:flex}
.runstatus{flex:1;color:var(--ink-2);font-size:12.5px;line-height:1.5}
.cancel{border:none;background:var(--surface-2);color:var(--ink);
  border-radius:8px;min-height:30px;padding:0 14px;font-size:12.5px;cursor:pointer;
  font-family:inherit;flex:none}
.cancel:hover{background:var(--surface-3)}
.bottomrow{display:flex;align-items:center;gap:8px}
/* 左侧只是载入方式说明文字，不是按钮（开关只在设置里） */
.dblnote{flex:1;color:var(--muted);font-size:12px;text-align:left;white-space:nowrap}
.reset{flex:none;min-width:110px;border:none;background:var(--surface-2);color:var(--muted);
  font-size:12.5px;font-weight:600;min-height:32px;padding:0 10px;cursor:pointer;
  font-family:inherit;border-radius:9px;white-space:nowrap}
.reset:hover{background:var(--surface-3);color:var(--ink)}
.skel{display:flex;flex-direction:column;gap:8px;padding:2px 0}
.skel i{display:block;height:12px;border-radius:4px;background:var(--surface-3);
  animation:skel 1.2s ease-in-out infinite}
@keyframes skel{50%{opacity:.4}}

.histsec{display:none;flex-direction:column;gap:4px}
.histsec.show{display:flex}
.histlist{display:flex;flex-direction:column;gap:6px}
.histrow{display:flex;align-items:center;gap:10px;padding:6px 8px;border-radius:10px;cursor:pointer}
.histrow:hover{background:var(--surface-2)}
.histrow img{width:40px;height:40px;border-radius:8px;object-fit:cover;flex:none;background:var(--surface-2)}
.histmeta{flex:1;min-width:0}
.histname{font-size:12px;font-weight:650;color:var(--ink)}
.histtext{font-size:12px;color:var(--muted);line-height:1.5;overflow:hidden;
  display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;word-break:break-word}
.histcopy{border:none;background:var(--surface-2);color:var(--ink-2);
  border-radius:8px;min-height:28px;padding:0 10px;font-size:12px;cursor:pointer;flex:none;font-family:inherit}
.histcopy:hover{background:var(--surface-3);color:var(--ink)}

.lightbox{position:fixed;inset:0;z-index:99;background:rgba(10,10,12,.88);
  display:grid;place-items:center;cursor:zoom-out;padding:24px;box-sizing:border-box}
.lightbox img{max-width:100%;max-height:100%;border-radius:10px;object-fit:contain}
.histrow img{cursor:zoom-in}
.histhead{order:2;display:flex;align-items:center;justify-content:center;width:100%;
  height:30px;border:none;background:none;border-radius:9px;padding:0;cursor:pointer;
  font-family:inherit}
.histhead:hover{background:var(--surface-2)}
.histchev{color:var(--ink-2);display:grid;place-items:center;
  transform:rotate(0);transition:transform .16s}
.histchev svg{width:21px;height:21px}
.histsec.open .histchev{transform:rotate(180deg)}
.histlist{order:1}
.histlist{display:none}
.histsec.open .histlist{display:flex}
.histthumb{width:40px;height:40px;border-radius:8px;object-fit:cover;flex:none;
  background:var(--surface-2);display:grid;place-items:center;color:var(--muted)}
.histthumb svg{width:18px;height:18px}
img.histthumb{cursor:zoom-in}
.settings{display:none;flex-direction:column}
.settings.show{display:flex}
.seg,.modes{display:grid;gap:6px}
.seg.c2{grid-template-columns:repeat(2,1fr)}
.seg.c3,.modes{grid-template-columns:repeat(3,1fr)}
.seg button,.mode{border:none;background:var(--surface-2);color:var(--ink-2);
  border-radius:8px;min-height:34px;font-size:12.5px;cursor:pointer;font-family:inherit;padding:0}
.seg button:hover,.mode:hover{background:var(--surface-3);color:var(--ink)}
.seg button.on,.mode.on{background:var(--ink);color:var(--surface);font-weight:600}
.dimrow{display:flex;gap:6px}.dimrow input{flex:1;min-width:0}
.dimrow button{flex:none;border:none;background:var(--ink);color:var(--surface);
  border-radius:8px;min-height:34px;padding:0 14px;font-size:12.5px;font-weight:600;cursor:pointer;font-family:inherit}
.dimrow button:disabled{opacity:.4;cursor:default}
.dimlist{display:flex;flex-direction:column;gap:4px;margin-top:6px}
.dimitem{display:flex;align-items:center;gap:8px;background:var(--surface-2);
  border-radius:8px;padding:6px 6px 6px 12px;font-size:12.5px}
.dimitem span{flex:1;font-weight:600}
.dimitem button{border:none;background:none;color:var(--muted);font-size:12px;
  cursor:pointer;font-family:inherit;padding:4px 8px;border-radius:6px}
.dimitem button:hover{color:var(--err);background:var(--err-soft)}
.dimmsg{font-size:12px;color:var(--muted);margin-top:6px;line-height:1.6}
.dimmsg.err{color:var(--err)}
.row{display:flex;gap:8px;margin-top:10px}
.row button{flex:1}
.state{font-size:13px;padding-top:10px}
.note{font-size:12px;color:var(--muted);margin-top:8px;line-height:1.6}
label{display:block;font-size:12px;color:var(--ink-2);margin:12px 0 5px;font-weight:550}
select,input,textarea{font-family:inherit;font-size:13px;color:var(--ink);width:100%;
  background:var(--surface-2);border:1px solid transparent;border-radius:8px;
  padding:9px 12px;outline:none;pointer-events:auto;
  user-select:text;-webkit-user-select:text}
select:focus,input:focus,textarea:focus{background:var(--surface);box-shadow:0 0 0 2px var(--surface-3)}

.errrow{display:none;align-items:center;gap:10px}
.errrow.show{display:flex}.errrow .err{flex:1}
.retry{border:none;background:var(--surface-2);color:var(--ink);
  border-radius:8px;min-height:28px;padding:0 14px;font-size:12.5px;cursor:pointer;
  font-family:inherit;flex:none}
.go:disabled{background:var(--surface-3);color:var(--muted);opacity:1;cursor:default}
@media (prefers-reduced-motion:reduce){
  *,*::before,*::after{animation:none!important;transition:none!important}}

  .pill{position:fixed;pointer-events:auto;background:#17181a;color:#fff;border:none;
    border-radius:999px;padding:8px 16px;font-size:12.5px;font-weight:600;cursor:pointer;
    font-family:inherit;box-shadow:0 8px 24px -6px rgba(23,24,26,.4);touch-action:none}
  .crop{position:fixed;inset:0;pointer-events:auto;cursor:crosshair;z-index:4;
    background:rgba(23,24,26,.32)}
  .crop .sel{position:absolute;border:1.5px solid #e4572e;background:rgba(228,87,46,.10)}
  .crop .hint{position:absolute;left:50%;top:18px;transform:translateX(-50%);
    background:rgba(23,24,26,.85);color:#fff;border-radius:999px;padding:6px 14px;
    font-size:12px;white-space:nowrap}
`;

  shadow.innerHTML = `<style>${CSS}</style>
  <div class="panel" hidden>
    <div class="head">
      <button class="backbtn" hidden title="返回上一页"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 5l-7 7 7 7"/></svg>返回</button>
      <span class="mark">U</span><span class="name">Unprompt</span>
      <span class="conn"></span>
      <button class="alert">未接入</button>
      <button class="iconbtn gear" title="设置"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2.2"/><circle cx="9" cy="17" r="2.2"/></svg></button>
      <button class="iconbtn min" title="最小化">−</button>
      <button class="iconbtn close" title="关闭">×</button>
    </div>
    <div class="body">
      <div class="main">
        <div class="source"><div class="drop">
          <img alt="" draggable="false">
          <div class="empty"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>添加 / 粘贴图片</div>
          <button class="swap">换图</button>
        </div>
        <div class="shotrow"><button class="shotCrop"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M6 2v14a2 2 0 0 0 2 2h14"/><path d="M18 22V8a2 2 0 0 0-2-2H2"/></svg>截图反推</button></div>
        </div>
        <input type="file" accept="image/*" hidden>
        <div class="chips"></div>
        <div class="customchips"></div>
        <div class="errrow"><div class="err"></div><button class="retry">重试</button></div>
        <div class="resultwrap"><div class="result"></div><div class="resulthandle" title="拖动拉高提示词框，双击恢复"><i></i></div></div>
        <button class="btn-primary go" disabled>先添加图片</button>
        <div class="runrow"><span class="runstatus"></span><button class="cancel">取消</button></div>
        <button class="copy">复制提示词</button>
        <div class="bottomrow">
          <span class="dblnote">右键双击图片</span>
          <button class="reset">重置状态</button>
        </div>
        <div class="histsec"><div class="histlist"></div><button class="histhead" type="button" aria-label="展开最近记录" aria-expanded="false"><span class="histchev" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M5 9l7 7 7-7"/></svg></span></button></div>
      </div>
      <div class="settings">
        <label style="margin-top:0">右键双击</label>
        <div class="seg c2 dblseg">
          <button data-dbl="on">开</button>
          <button data-dbl="off">关</button>
        </div>
        <label>自定义维度</label>
        <div class="dimrow"><input class="dimKeyword" placeholder="填关键词，如：发型" maxlength="8"><button class="dimGen">生成维度</button></div>
        <div class="dimmsg" hidden></div>
        <div class="dimlist"></div>
        <label>接入</label>
        <div class="seg c3 modes">
          <button data-b="muse">Muse</button>
          <button data-b="chatgpt">ChatGPT</button>
          <button data-b="api">API</button>
        </div>
        <div class="pane pane-muse">
          <div class="state claudeState" hidden>已接入 Muse</div>
          <div class="claudeWizard">
            <div class="row"><button class="btn-ghost openTokens">1 · 打开 token 网站</button></div>
            <label>2 · 粘贴 SDK token</label>
            <input class="sdkToken" type="password" placeholder="mgst_…" autocomplete="off">
            <label>3 · 邮箱或手机号收验证码</label>
            <input class="contact" autocomplete="off">
            <div class="row"><button class="btn-primary sendOtp">发送验证码</button></div>
            <div class="otpRow" hidden>
              <label>验证码</label>
              <input class="otp" autocomplete="off">
              <div class="row"><button class="btn-primary connect">连接</button></div>
            </div>
          </div>
          <div class="row claudeDiscRow" hidden><button class="btn-ghost claudeDisconnect">断开</button></div>
        </div>
        <div class="pane pane-chatgpt" hidden>
          <div class="state gptState" hidden></div>
          <div class="gptWizard">
            <div class="row"><button class="btn-primary gptLogin">登录 ChatGPT</button></div>
            <div class="note">需 Plus / Pro</div>
          </div>
          <div class="row gptDiscRow" hidden><button class="btn-ghost gptDisconnect">退出登录</button></div>
        </div>
        <div class="pane pane-api" hidden>
          <label>Base URL</label><input class="apiBaseUrl" placeholder="https://api.openai.com/v1">
          <label>API Key</label><input class="apiKey" type="password" autocomplete="off">
          <label>模型</label><input class="apiModel">
          <div class="row"><button class="btn-primary saveApi">保存</button></div>
        </div>
        <div class="note">接入状态自动保存 · 右键双击图片</div>
        <div class="err setErr" style="margin-top:10px"></div>
      </div>
    </div>
  </div>
  <button class="pill" hidden>Unprompt</button>`;
  (document.documentElement || document.body).appendChild(host);
  const $ = s => shadow.querySelector(s);
  const panel = $(".panel"), pill = $(".pill");
  // 事件隔离：面板内一切交互不冒泡给网页。否则站点全局快捷键/拖拽插件会收到
  // 面板内的按键与点击，且 Shadow DOM 事件重定向让站点以为焦点不在输入框里，
  // 把打字当快捷键 preventDefault 掉（SDK token 等输入框点不进/打不了字）。
  const EDITABLE = "input:not([type=file]):not([type=checkbox]),textarea,select";
  for (const ev of ["pointerdown","mousedown","mouseup","click","dblclick","wheel",
      "contextmenu","submit","focusin","focusout","keydown","keyup","keypress",
      "beforeinput","input","compositionstart","compositionupdate","compositionend",
      "paste","cut","copy","dragstart"])
    shadow.addEventListener(ev, e => e.stopPropagation());
  // 显式聚焦：站点在捕获阶段 preventDefault mousedown 时浏览器默认聚焦被取消，
  // 程序化 focus 不受影响；已聚焦时不重复 focus，保留点击落点光标。点 label 同理。
  const focusFromEvent = e => {
    let el = e.target.closest?.(EDITABLE);
    if (!el) {
      const lab = e.target.closest?.("label");
      const f = lab?.nextElementSibling;
      if (f?.matches?.(EDITABLE)) el = f;
    }
    if (el && shadow.activeElement !== el) el.focus({ preventScroll: true });
  };
  shadow.addEventListener("pointerdown", focusFromEvent, true);
  shadow.addEventListener("click", focusFromEvent, true);
  // 键盘盾：焦点在面板内时，window 捕获阶段截断按键，不让站点快捷键处理。
  // stopPropagation 不影响默认输入；若站点更早注册的捕获监听已 preventDefault，
  // 则手动插入/删除/粘贴兜底，保证 token、邮箱、验证码在任何站点都能打。
  function manualInsert(el, text, inputType = "insertText") {
    try {
      const st = el.selectionStart ?? el.value.length;
      const en = el.selectionEnd ?? st;
      const room = el.maxLength > 0
        ? Math.max(0, el.maxLength - (el.value.length - (en - st))) : Infinity;
      const ins = text.slice(0, room);
      el.setRangeText(ins, st, en, "end");
      el.dispatchEvent(new InputEvent("input",
        { bubbles: true, inputType, data: ins || null }));
    } catch { el.value += text; }
  }
  function manualKey(e, el) {
    if (el.tagName === "SELECT") return;
    if ((e.ctrlKey || e.metaKey) && !e.altKey) {
      const k = (e.key || "").toLowerCase();
      if (k === "a") el.select?.();
      else if (k === "c" || k === "x") {
        const t = el.value.slice(el.selectionStart ?? 0, el.selectionEnd ?? 0);
        if (t) navigator.clipboard?.writeText(t).catch(() => {});
        if (k === "x" && t) manualInsert(el, "", "deleteByCut");
      } else if (k === "v") {
        navigator.clipboard?.readText()
          .then(t => { if (t) manualInsert(el, t, "insertFromPaste"); })
          .catch(() => {});
      }
      return;
    }
    if (e.altKey) return;
    if (e.key === "Backspace") {
      if (el.selectionStart === el.selectionEnd && el.selectionStart > 0)
        el.setSelectionRange(el.selectionStart - 1, el.selectionStart);
      manualInsert(el, "", "deleteContentBackward");
    } else if (e.key === "Delete") {
      if (el.selectionStart === el.selectionEnd &&
          el.selectionStart < el.value.length)
        el.setSelectionRange(el.selectionStart, el.selectionStart + 1);
      manualInsert(el, "", "deleteContentForward");
    } else if (e.key.length === 1) manualInsert(el, e.key);
  }
  const onKeyShield = e => {
    const el = shadow.activeElement;
    if (!el || !e.composedPath?.().includes(host)) return;
    const editable = el.matches?.(EDITABLE);
    if (e.key === "Escape" && !editable) return; // 交给下方 Esc 关闭面板
    e.stopImmediatePropagation();
    if (e.type !== "keydown") return;
    if (e.key === "Escape") { el.blur(); return; }
    if (editable && e.defaultPrevented && !e.isComposing) manualKey(e, el);
  };
  for (const ev of ["keydown", "keyup", "keypress"])
    addEventListener(ev, onKeyShield, true);

  const op = (name, args) => new Promise((res, rej) => {
    try {
      chrome.runtime.sendMessage({ type: "panelOp", op: name, args: args || {} }, r => {
        if (chrome.runtime.lastError) return rej(new Error(chrome.runtime.lastError.message));
        if (r?.ok) res(r); else rej(new Error(r?.error || "操作失败"));
      });
    } catch (e) { rej(e); }
  });

  // ---------- 悬浮窗（唯一形态） ----------
  let minimized = false;
  function applyPos() {
    const p = CFG.panelPos;
    const x = p ? p.x : innerWidth - 408, y = p ? p.y : 24;
    panel.style.left = Math.min(Math.max(x, 8), Math.max(8, innerWidth - 392)) + "px";
    panel.style.top = Math.min(Math.max(y, 8), Math.max(8, innerHeight - 120)) + "px";
    panel.style.right = ""; panel.style.bottom = "";
    if (CFG.panelPos) {
      pill.style.left = Math.min(Math.max(CFG.panelPos.x, 8), innerWidth - 90) + "px";
      pill.style.top = Math.min(Math.max(CFG.panelPos.y, 8), innerHeight - 48) + "px";
    }
  }
  function show() {
    minimized = false;
    pill.hidden = true;
    applyPos();
    panel.hidden = false;
    refreshStatus();
    // 打开面板就预热 Muse 连接，不等第一次反推才重连
    op("warmupClaude").then(r => paintConn(r.conn?.state)).catch(() => {});
    // 截图后打开面板自动抓取剪贴板图片（无剪贴板按钮；读不到静默，
    // 还可 Ctrl+V 粘贴）。设置打开/正在输入时不读、不抢焦点。
    if (!$(".settings").classList.contains("show"))
      readClipboardImage(false).catch(() => {});
    loadConfig(true); // 位置/开关可能已在别的标签页改过
    op("panelSettings").then(st => applyCustomDims(st.customDims)).catch(() => {});
    $(".histsec").classList.remove("open"); // 最近默认收起，每次打开不撑高悬浮窗
    $(".histhead").setAttribute("aria-expanded", "false");
    $(".histhead").setAttribute("aria-label", "展开最近记录");
    syncShared();     // 图片/维度/结果与所有标签页一致
  }
  function hide() { panel.hidden = true; pill.hidden = true; minimized = false;
    shadow.querySelector(".crop")?.remove(); } // 框选遮罩绝不残留盖住面板
  function minimize() {
    minimized = true;
    panel.hidden = true;
    applyPos();
    pill.hidden = false;
  }
  $(".min").onclick = minimize;
  $(".close").onclick = hide;
  pill.addEventListener("click", () => { if (!pillMoved) show(); });

  // 悬浮窗标题栏拖动（只在标题栏，按钮除外）+ 药丸拖动，位置记忆
  function dragMove(el, onDone) {
    el.addEventListener("pointerdown", e => {
      if (e.target.closest("button")) return;
      const r = el.getBoundingClientRect();
      const dx = e.clientX - r.left, dy = e.clientY - r.top;
      let moved = false;
      el.setPointerCapture(e.pointerId);
      const mv = ev => {
        if (Math.hypot(ev.clientX - e.clientX, ev.clientY - e.clientY) > 3) moved = true;
        if (!moved) return;
        el.style.left = Math.min(Math.max(ev.clientX - dx, 0), innerWidth - 60) + "px";
        el.style.top = Math.min(Math.max(ev.clientY - dy, 0), innerHeight - 40) + "px";
        el.style.right = ""; el.style.bottom = "";
      };
      const up = () => {
        el.removeEventListener("pointermove", mv);
        el.removeEventListener("pointerup", up);
        onDone(moved);
      };
      el.addEventListener("pointermove", mv);
      el.addEventListener("pointerup", up);
    });
  }
  const savePos = () => {
    const r = panel.hidden ? pill.getBoundingClientRect() : panel.getBoundingClientRect();
    CFG.panelPos = { x: Math.round(r.left), y: Math.round(r.top) };
    op("savePanel", { panelPos: CFG.panelPos }).catch(() => {});
  };
  // 标题栏拖动移动 panel
  $(".head").addEventListener("pointerdown", e => {
    if (e.target.closest("button")) return;
    const r = panel.getBoundingClientRect();
    const dx = e.clientX - r.left, dy = e.clientY - r.top;
    const head = $(".head");
    head.setPointerCapture(e.pointerId);
    const mv = ev => {
      panel.style.left = Math.min(Math.max(ev.clientX - dx, 0), innerWidth - 80) + "px";
      panel.style.top = Math.min(Math.max(ev.clientY - dy, 0), innerHeight - 48) + "px";
    };
    const up = () => {
      head.removeEventListener("pointermove", mv);
      head.removeEventListener("pointerup", up);
      savePos();
    };
    head.addEventListener("pointermove", mv);
    head.addEventListener("pointerup", up);
  });
  let pillMoved = false;
  dragMove(pill, moved => {
    pillMoved = moved;
    if (moved) savePos();
    setTimeout(() => { pillMoved = false; }, 0);
  });


  // 提示词框拉高：拖下方把手只改结果框高度（66–320px），不影响图片框等
  // 其它区块；pointer capture 锁在把手上，不与页面/Eagle 拖拽冲突。
  const clampResultH = h => Math.min(320, Math.max(66, Math.round(h) || 66));
  function applyResultH() {
    panel.style.setProperty("--result-h", clampResultH(CFG.resultH) + "px");
  }
  applyResultH();
  let resultHRev = 0; // 本地刚拖过时，迟到的旧配置响应不许盖掉新高度
  const rHandle = $(".resulthandle");
  rHandle.addEventListener("pointerdown", e => {
    e.preventDefault(); e.stopPropagation();
    const startY = e.clientY, startH = clampResultH(CFG.resultH);
    rHandle.classList.add("dragging");
    rHandle.setPointerCapture(e.pointerId);
    const mv = ev => { CFG.resultH = clampResultH(startH + ev.clientY - startY);
      applyResultH(); };
    const up = () => {
      rHandle.classList.remove("dragging");
      rHandle.removeEventListener("pointermove", mv);
      rHandle.removeEventListener("pointerup", up);
      rHandle.removeEventListener("pointercancel", up);
      resultHRev++;
      op("savePanel", { resultH: CFG.resultH }).catch(() => {});
    };
    rHandle.addEventListener("pointermove", mv);
    rHandle.addEventListener("pointerup", up);
    rHandle.addEventListener("pointercancel", up);
  });
  rHandle.addEventListener("dblclick", e => {
    e.preventDefault(); e.stopPropagation();
    CFG.resultH = 66; resultHRev++; applyResultH();
    op("savePanel", { resultH: 66 }).catch(() => {});
  });

  // ---------- 主区 ----------
  let imageRef = null, categoryId = "full", busy = false, port = null;
  let applyingShared = false, sharedRev = 0;
  const publish = patch => { if (!applyingShared)
    op("setSharedState", patch).catch(() => {}); };
  const chipsEl = $(".chips"), customChipsEl = $(".customchips");
  // 13 个内置维度弹性占满左右；自定义维度在下方独立成行、固定宽居中
  let customDims = [];
  const esc = t => String(t).replace(/[&<>"]/g, c =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  function renderChips() {
    chipsEl.innerHTML = CATS.filter(([id]) => id !== "custom").map(([id, name]) =>
      `<button class="chip${id === categoryId ? " on" : ""}" data-id="${esc(id)}">${esc(name)}</button>`).join("");
    customChipsEl.innerHTML = customDims.map(d =>
      `<button class="chip${d.id === categoryId ? " on" : ""}" data-id="${esc(d.id)}" title="${esc(d.name)}">${esc(d.name)}</button>`).join("");
  }
  function applyCustomDims(dims) {
    customDims = Array.isArray(dims) ? dims : [];
    renderChips(); renderDimList(); refreshGo();
  }
  function renderDimList() {
    $(".dimlist").innerHTML = customDims.map(d =>
      `<div class="dimitem"><span>${esc(d.name)}</span><button data-del="${esc(d.id)}">删除</button></div>`).join("");
  }
  renderChips();
  const catName = id => (CATS.find(c => c[0] === id) || [])[1] ||
    customDims.find(d => d.id === id)?.name || id;
  function refreshGo() {
    const go = $(".go");
    go.disabled = busy || !imageRef;
    go.textContent = busy ? "反推中…"
      : !imageRef ? "先添加图片"
      : ($(".main").classList.contains("has-result") ? "重新反推 · " : "反推 · ")
        + catName(categoryId);
  }
  function pick(id) {
    categoryId = id;
    shadow.querySelectorAll(".chip").forEach(c =>
      c.classList.toggle("on", c.dataset.id === id));
    publish({ categoryId: id });
    refreshGo();
  }
  for (const el of [chipsEl, customChipsEl]) el.addEventListener("click", e => {
    const b = e.target.closest(".chip"); if (b) pick(b.dataset.id);
  });
  function showErr(t) {
    const e = $(".main .err");
    e.textContent = t || ""; e.classList.toggle("show", !!t);
    $(".errrow").classList.toggle("show", !!t);
    $(".retry").style.display =
      t && imageRef && !/已取消/.test(t) ? "" : "none";
  }
  async function blobToDataUrl(blob) {
    // 大图等比压缩到 2048 内：防共享状态/请求被数 MB data URL 撑爆，细节足够反推
    try {
      const bmp = await createImageBitmap(blob);
      const scale = Math.min(1, 2048 / Math.max(bmp.width, bmp.height));
      if (scale < 1 || blob.size > 3_000_000) {
        const cv = document.createElement("canvas");
        cv.width = Math.round(bmp.width * scale);
        cv.height = Math.round(bmp.height * scale);
        cv.getContext("2d").drawImage(bmp, 0, 0, cv.width, cv.height);
        return cv.toDataURL("image/jpeg", 0.9);
      }
    } catch {}
    return new Promise((res, rej) => {
      const fr = new FileReader(); fr.onload = () => res(fr.result);
      fr.onerror = rej; fr.readAsDataURL(blob); });
  }
  // blob: 只在原页面有效，必须在页面上下文 fetch 转 data URL，绝不能把 blob 地址发给后台/中转。
  // 右键时记下目标图 currentSrc（srcset 实际选中的那张）与 canvas，供取图兜底。
  let lastCtx = null, lastRight = null;
  // 右键双击（两次间隔 ≤350ms、同一张图）：打开面板载入图片停在选维度，不自动分析。
  // 单击右键完全不拦截、不延迟（站点/浏览器菜单照常）；第二次右键在 window 捕获阶段
  // preventDefault+stopImmediatePropagation，抢在站点 document/target 监听之前抑制菜单。
  // 边界：第一次右键的菜单（站点或原生）会先闪现，这是「不延迟单击」的必然代价，
  // 无法在不拖慢普通右键的前提下消除；第二次菜单可被抑制（站点若在 window 捕获阶段
  // 更早注册并拦截传播则抢不赢，兜底用截图反推）。
  const onContextMenu = e => {
    if (e.composedPath?.().includes(host)) return; // 面板内部右键不参与
    const t = e.target;
    let el = t?.closest?.("img,canvas") || null;
    if (!el) { // 站点遮罩盖住图片时穿透找图
      for (const n of document.elementsFromPoint(e.clientX, e.clientY)) {
        if (n === host) continue;
        el = n.closest?.("img,canvas");
        if (el) break;
      }
    }
    const img = el?.tagName === "IMG" ? el : null;
    const cv = el?.tagName === "CANVAS" ? el : null;
    lastCtx = { ts: Date.now(),
      currentSrc: img?.currentSrc || img?.src || null, canvas: cv };
    const now = Date.now();
    if (CFG.dblRightClick !== false && el && lastRight &&
        now - lastRight.ts <= 350 &&
        (lastRight.el === el ||
         (img && lastRight.src && lastRight.src === (img.currentSrc || img.src)))) {
      e.preventDefault(); e.stopPropagation(); e.stopImmediatePropagation();
      lastRight = null;
      loadImageEl(el);
      return;
    }
    lastRight = el ? { ts: now, el,
      src: img ? (img.currentSrc || img.src) : null } : null;
  };
  addEventListener("contextmenu", onContextMenu, true);
  function canvasExport(el) {
    // 跨域污染的 canvas toDataURL 会抛错，交由调用方给人话提示
    const cv = document.createElement("canvas");
    cv.width = el.naturalWidth || el.width; cv.height = el.naturalHeight || el.height;
    if (!cv.width || !cv.height) throw new Error("empty");
    cv.getContext("2d").drawImage(el, 0, 0);
    return cv.toDataURL("image/png");
  }
  async function resolveImageRef(ref) {
    if (!ref || ref.startsWith("data:") || /^https?:/.test(ref)) return ref;
    if (ref.startsWith("blob:")) {
      try {
        const r = await fetch(ref);
        if (r.ok) return await blobToDataUrl(await r.blob());
      } catch {}
      // fetch 失败兜底：找页面里这张图（或右键记下的 canvas）画到 canvas 导出
      const img = [...document.images].find(i =>
        i.currentSrc === ref || i.src === ref) ||
        (lastCtx && Date.now() - lastCtx.ts < 60e3
          ? [...document.images].find(i => i.currentSrc === lastCtx.currentSrc)
          : null);
      try {
        if (img) return canvasExport(img);
        if (lastCtx?.canvas && Date.now() - lastCtx.ts < 60e3)
          return canvasExport(lastCtx.canvas);
      } catch {}
      throw new Error("这张图取不到，右键页面空白处用「截图反推」试试");
    }
    throw new Error("这种图片地址不支持，右键页面空白处用「截图反推」试试");
  }
  // 异步取图后 setImage；blob 在此被转成 data URL，共享状态里永远不出现 blob 地址
  async function setImageResolved(ref) {
    const cur = lastCtx && Date.now() - lastCtx.ts < 60e3 ? lastCtx.currentSrc : null;
    const src = cur && (ref === cur || ref?.startsWith("blob:")) ? cur : ref;
    setImage(await resolveImageRef(src));
  }
  function setImage(ref) {
    imageRef = ref;
    if (ref) { $(".drop img").src = ref; $(".drop").classList.add("has"); }
    else $(".drop").classList.remove("has");
    showErr("");
    // 换图即清旧结果：绝不让复制按钮复制到上一张图的提示词
    showResult(""); $(".result").classList.remove("show");
    publish({ imageRef: ref, resultText: "", error: "" });
    refreshGo();
  }
  // 应用全局共享状态（其他标签页/侧边栏/设置页的修改同步到本页）。
  // 本地维护一份完整镜像再合并 patch：旧版拿本地 DOM 现拼 cur 再合并，
  // patch 没带的字段会被本地旧值冒充，导致各标签页越同步越不一致。
  let sharedMirror = null;
  function applyShared(patch) {
    if (!patch || (patch.rev || 0) <= sharedRev) return;
    sharedRev = patch.rev || 0;
    sharedMirror = { ...(sharedMirror || {}), ...patch };
    const st = sharedMirror;
    applyingShared = true;
    try {
      if (st.view && st.view !== view) setView(st.view, false);
      if (st.categoryId && st.categoryId !== categoryId) pick(st.categoryId);
      if (st.imageRef !== undefined && st.imageRef !== imageRef &&
          !st.imageRef?.startsWith("blob:")) setImage(st.imageRef);
      if (st.error) { showResult(""); $(".result").classList.remove("show"); showErr(st.error); }
      else if (st.resultText) { showErr(""); showResult(st.resultText); }
      else if (st.busy) { showErr(""); showSkeleton(); }
      else if (!st.resultText && !busy) {
        showResult(""); $(".result").classList.remove("show"); }
     
      if (st.busy && st.status) showStatus(st.status, st.busySince);
      else if (!st.busy && st.status && !port) showStatus(st.status, 0, false);
      else if (!st.busy && !port) showStatus("");
      if (st.busy !== undefined && !port) {
        busy = !!st.busy;
        refreshGo();
      }
    } finally { applyingShared = false; }
  }
  async function syncShared() {
    try { const r = await op("getSharedState"); applyShared(r.state); } catch {}
  }
  const drop = $(".drop"), fileInput = $(".main input[type=file]");
  drop.onclick = () => fileInput.click();
  fileInput.onchange = async () => {
    const f = fileInput.files[0];
    if (f?.type.startsWith("image/")) setImage(await blobToDataUrl(f));
    fileInput.value = "";
  };
  // 面板打开时拖入图片区由我们接管：捕获阶段 + stopImmediatePropagation，
  // 尽量抢在 Eagle 等收藏插件之前；页面其他区域拖拽完全不受影响。
  // 边界：同为 content script 且对方更早在 document 捕获阶段监听时，
  // 事件先到对方，无法保证抢赢——此时用悬停快捷键/粘贴/截图替代（均不经拖拽）。
  const takeDrop = e => { e.preventDefault(); e.stopPropagation();
    e.stopImmediatePropagation(); };
  drop.addEventListener("dragenter", e => { takeDrop(e); drop.classList.add("over"); }, true);
  drop.addEventListener("dragover", e => { takeDrop(e); drop.classList.add("over"); }, true);
  drop.addEventListener("dragleave", () => drop.classList.remove("over"), true);
  drop.addEventListener("drop", async e => {
    takeDrop(e); drop.classList.remove("over");
    const f = [...(e.dataTransfer?.files || [])].find(f => f.type.startsWith("image/"));
    if (f) return setImage(await blobToDataUrl(f));
    const url = (e.dataTransfer?.getData("text/uri-list") || "").split("\n")
      .map(s => s.trim()).find(s => s && !s.startsWith("#"));
    if (url) setImageResolved(url).catch(err => showErr(err.message));
  }, true);
  shadow.addEventListener("paste", async e => {
    if (e.target.closest("input,textarea,select")) return;
    const item = [...(e.clipboardData?.items || [])].find(i => i.type.startsWith("image/"));
    if (item) setImage(await blobToDataUrl(item.getAsFile()));
  });
  // 微信截图进系统剪贴板后：打开面板自动抓取载入。
  // 打开面板时也尝试静默检测（权限未给时不报错、不弹窗骚扰，只等用户点按钮）。
  let lastClipSig = "";
  async function readClipboardImage(manual) {
    if (!manual && (imageRef || shadow.activeElement?.matches?.(EDITABLE))) return false; // 自动抓取不覆盖正在看的图
    try {
      const items = await navigator.clipboard.read();
      for (const it of items) {
        const type = it.types.find(t => t.startsWith("image/"));
        if (!type) continue;
        const blob = await it.getType(type);
        const sig = blob.size + ":" + type;
        if (!manual && sig === lastClipSig) return false;
        lastClipSig = sig;
        setImage(await blobToDataUrl(blob));
        return true;
      }
      if (manual) showErr("剪贴板里没有图片，先用微信截图再点这里");
    } catch {
      if (manual) showErr("读不到剪贴板，允许权限后再试，或在页面按 Ctrl+V 粘贴");
    }
    return false;
  }
  // 面板打开状态下页面任意处 Ctrl+V 粘贴图片进面板；
  // 用户在页面输入框/可编辑区粘贴时不拦截。
  const onPagePaste = async e => {
    if (panel.hidden) return;
    if (e.composedPath?.().includes(host)) return; // 面板内粘贴（含输入框）不拦截
    const t = e.target;
    if (t?.closest?.("input,textarea,select,[contenteditable]")) return;
    const item = [...(e.clipboardData?.items || [])]
      .find(i => i.type.startsWith("image/"));
    if (!item) return;
    e.preventDefault(); e.stopPropagation();
    setImage(await blobToDataUrl(item.getAsFile()));
  };
  addEventListener("paste", onPagePaste, true);

  function showSkeleton() {
    const r = $(".result");
    r.classList.add("show");
    r.querySelector(".skel")?.remove();
    r.childNodes.forEach(n => { if (n.nodeType === 3) n.remove(); });
    const s = document.createElement("div");
    s.className = "skel";
    s.innerHTML = [96,100,88,100,62].map(w => `<i style="width:${w}%"></i>`).join("");
    r.prepend(s);
    $(".copy").classList.remove("show");
    $(".main").classList.remove("has-result");
  }
  function showResult(t) {
    const r = $(".result");
    r.classList.add("show");
    r.querySelector(".skel")?.remove();
    r.childNodes.forEach(n => { if (n.nodeType === 3) n.remove(); });
    if (t) r.prepend(document.createTextNode(t));
    $(".copy").classList.toggle("show", !!t);
    $(".main").classList.toggle("has-result", !!t);
    refreshGo();
  }
  let statusTimer = null, statusSince = 0, statusMsg = "";
  function showStatus(msg, since, showCancel = true) {
    $(".cancel").style.display = showCancel ? "" : "none";
    statusMsg = msg || "";
    if (since) statusSince = since;
    if (!statusSince) statusSince = Date.now();
    const row = $(".runrow");
    if (!statusMsg) { row.classList.remove("show");
      clearInterval(statusTimer); statusTimer = null; return; }
    row.classList.add("show");
    const paint = () => { const sec = Math.max(0,
        Math.round((Date.now() - statusSince) / 1000));
      $(".runstatus").textContent = statusMsg +
        (showCancel && sec >= 3 && !/已等待/.test(statusMsg)
          ? "（" + sec + " 秒）" : ""); };
    paint();
    clearInterval(statusTimer);
    statusTimer = setInterval(paint, 1000);
  }
  async function run() {
    if (busy) return;
    if (!imageRef) { showErr("先添加图片"); return; }
    const st = await refreshStatus();
    if (st && !st.ready) { showSettings(true);
      setErr("先接入一种方式，再回来反推"); return; }
    if (!imageRef.startsWith("data:") && !/^https?:/.test(imageRef)) {
      try { setImage(await resolveImageRef(imageRef)); }
      catch (err) { showErr(err.message); return; }
    }
    busy = true;
    refreshGo();
    showErr(""); showSkeleton(); showStatus("正在连接…", Date.now());
    port?.disconnect();
    port = chrome.runtime.connect({ name: "dim14-panel" });
    const myPort = port;
    const done = () => {
      if (port !== myPort) return;
      showStatus("");
      busy = false; refreshGo();
      refreshStatus();
    };
    port.onMessage.addListener(m => {
      if (port !== myPort) return;
      if (m.type === "status") showStatus(m.message);
      else if (m.type === "delta" && m.text) { showStatus("正在生成提示词…"); showResult(m.text); }
      else if (m.type === "done") {
        showResult(m.text || "");
        saveToHistory(categoryId, m.text || "");
        done();
      } else if (m.type === "error") {
        showResult(""); $(".result").classList.remove("show");
        showErr(m.message || "分析失败");
        if (/未接入|未填|未登录/.test(m.message || "")) showSettings(true);
        done();
      }
    });
    port.onDisconnect.addListener(done);
    port.postMessage({ type: "analyze", imageRef, categoryId,
      });
  }

  // 最近 10 条：缩略图+维度+摘要，点击复制，点图片看大图。只存本地，
  // 图片压缩到最长边 640px JPEG 防占空间。
  // 缩略图必须落成 data URL 存 storage.local（覆盖重装保留）；
  // 绝不存 http 外链（防盗链/过期后变空白框），超限就逐级缩小而不是丢图。
  async function historyImage(ref) {
    if (!ref) return "";
    try {
      let src = ref;
      if (/^https?:/.test(ref)) {
        const blob = await (await fetch(ref)).blob();
        src = await new Promise((res, rej) => {
          const fr = new FileReader(); fr.onload = () => res(fr.result); fr.onerror = rej;
          fr.readAsDataURL(blob);
        });
      }
      const img = new Image();
      await new Promise((res, rej) => { img.onload = res; img.onerror = rej; img.src = src; });
      for (const [edge, q] of [[640, .82], [480, .75], [320, .7], [192, .65]]) {
        const scale = Math.min(1, edge / Math.max(img.naturalWidth, img.naturalHeight));
        const cv = document.createElement("canvas");
        cv.width = Math.max(1, Math.round(img.naturalWidth * scale));
        cv.height = Math.max(1, Math.round(img.naturalHeight * scale));
        cv.getContext("2d").drawImage(img, 0, 0, cv.width, cv.height);
        const out = cv.toDataURL("image/jpeg", q);
        if (out.length < 850000) return out;
      }
      return "";
    } catch { return ""; }
  }
  async function saveToHistory(cat, text) {
    if (!(text || "").trim()) return;
    const image = await historyImage(imageRef);
    op("saveHistory", { categoryId: cat, text, ts: Date.now(), image })
      .then(() => renderHistory()).catch(() => {});
  }
  function showLightbox(src) {
    const ov = document.createElement("div");
    ov.className = "lightbox";
    const im = document.createElement("img"); im.src = src; im.alt = "";
    ov.appendChild(im);
    ov.onclick = () => ov.remove();
    shadow.appendChild(ov);
  }
  function histPlaceholder() {
    const d = document.createElement("div");
    d.className = "histthumb"; d.title = "旧记录无图片";
    d.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="10" r="1.6"/><path d="M21 16l-5-5-9 9"/></svg>';
    return d;
  }
  async function renderHistory() {
    let hist = [];
    try { hist = (await op("getHistory")).history || []; } catch {}
    const sec = $(".histsec"), list = $(".histlist");
    sec.classList.toggle("show", hist.length > 0);
    list.innerHTML = "";
    for (const h of hist) {
      const row = document.createElement("div");
      row.className = "histrow"; row.title = "点击复制提示词";
      let img;
      if (h.image) {
        img = document.createElement("img"); img.alt = ""; img.className = "histthumb";
        img.src = h.image;
        img.onerror = () => img.replaceWith(histPlaceholder());
      } else img = histPlaceholder();
    img.onclick = e => { e.stopPropagation(); if (h.image) showLightbox(h.image); };
      const meta = document.createElement("div"); meta.className = "histmeta";
      const name = document.createElement("div"); name.className = "histname";
      name.textContent = catName(h.categoryId);
      const tx = document.createElement("div"); tx.className = "histtext";
      tx.textContent = h.text || "";
      meta.append(name, tx);
      const cp = document.createElement("button");
      cp.className = "histcopy"; cp.textContent = "复制";
      cp.onclick = async e => {
        e.stopPropagation();
        try { await navigator.clipboard.writeText(h.text || ""); } catch {}
        cp.textContent = "已复制"; setTimeout(() => cp.textContent = "复制", 1200);
      };
      row.onclick = () => cp.click();
      row.append(img, meta, cp);
      list.appendChild(row);
    }
  }
  $(".histhead").onclick = () => {
    const sec = $(".histsec"), open = sec.classList.toggle("open");
    $(".histhead").setAttribute("aria-expanded", String(open));
    $(".histhead").setAttribute("aria-label", open ? "收起最近记录" : "展开最近记录");
  };
  $(".go").onclick = run;
  $(".retry").onclick = () => { showErr(""); run(); };
  // 自定义维度：填关键词 → AI 生成约束 → 主面板多一个胶囊；可删除
  const dimMsg = (t, isErr) => { const el = $(".dimmsg");
    el.textContent = t || ""; el.hidden = !t;
    el.classList.toggle("err", !!isErr); };
  $(".dimGen").onclick = async () => {
    const kw = ($(".dimKeyword")?.value || "").trim();
    if (!kw) { dimMsg("先填关键词，如：发型", true);
      $(".dimKeyword").focus({ preventScroll: true }); return; }
    const btn = $(".dimGen"); btn.disabled = true; btn.textContent = "生成中…";
    dimMsg("正在生成「" + kw + "」维度的约束…");
    try {
      const st = await op("generateCustomDim", { keyword: kw });
      applyCustomDims(st.customDims);
      $(".dimKeyword").value = ""; delete $(".dimKeyword").dataset.dirty;
      dimMsg("已生成，回主面板点「" + kw + "」胶囊即可反推。");
    } catch (e) { dimMsg(e.message + "（可重试）", true); }
    btn.disabled = false; btn.textContent = "生成维度";
  };
  $(".dimlist").addEventListener("click", async e => {
    const b = e.target.closest("[data-del]"); if (!b) return;
    try { const st = await op("deleteCustomDim", { id: b.dataset.del });
      applyCustomDims(st.customDims); dimMsg("");
    } catch (err) { dimMsg(err.message, true); }
  });
  $(".cancel").onclick = () => {
    // 本页发起的走端口取消；其他标签页发起的经 background 取消
    if (port) port.postMessage({ type: "cancel" });
    else op("cancelAnalyze").catch(() => {});
    showStatus("");
    busy = false; refreshGo();
    showResult(""); $(".result").classList.remove("show");
    showErr("已取消，可重新点开始反推。");
   
  };
  $(".shotCrop").onclick = () => op("screenshotCrop").catch(err => showErr(err.message));
  $(".copy").onclick = async () => {
    const t = ($(".result")?.textContent || "").trim();
    if (!t) return;
    try { await navigator.clipboard.writeText(t); }
    catch {
      const ta = document.createElement("textarea");
      ta.value = t; document.body.appendChild(ta); ta.select();
      document.execCommand("copy"); ta.remove();
    }
    $(".copy").textContent = "已复制 ✓";
    $(".copy").classList.add("copied");
    setTimeout(() => { $(".copy").textContent = "复制提示词";
      $(".copy").classList.remove("copied"); }, 1400);
  };

  $(".reset").onclick = async () => {
    // 合并原「重置状态+清除」：复位连接/队列/busy，并清当前图片/结果/错误；
    // 历史记录与登录凭据保留。
    port?.disconnect(); port = null;
    busy = false;
    showResult(""); $(".result").classList.remove("show");
    setImage(null); // publish 同步清图片/结果/错误到所有标签页
    publish({ busy: false });
    showErr(""); refreshGo();
    try { await op("resetState"); } catch {}
    showStatus("状态已重置，可重新添加图片。", Date.now(), false);
    setTimeout(() => { if (!busy) showStatus(""); }, 3000);
  };
  // 右键双击开关只在设置里（底部左侧只是说明文字）；此处只同步设置段选
  function paintDbl() {
    const on = CFG.dblRightClick !== false;
    shadow.querySelectorAll(".dblseg button").forEach(b =>
      b.classList.toggle("on", (b.dataset.dbl === "on") === on));
  }

  // ---------- 设置（面板内原地展开） ----------
  let setupId = null;
  function setErr(t) {
    const e = $(".setErr");
    e.textContent = t || ""; e.classList.toggle("show", !!t);
  }
  function paintConn(state) {
    const el = $(".conn");
    const label = { connected: "Muse 已连接", connecting: "Muse 连接中…",
      failed: "Muse 未连接" }[state];
    el.textContent = label || "";
    el.classList.toggle("show", !!label);
    el.classList.toggle("bad", state === "failed");
  }
  async function refreshStatus() {
    try {
      const st = await op("panelSettings");
      $(".alert").classList.toggle("show", !st.ready);
      paintConn(st.backend === "muse" && st.claudeConnected
        ? st.claudeConn : "off");
      return st;
    } catch { return null; }
  }
  // 重渲染不覆盖正在输入/已改未保存的值（广播触发的 renderSettings 曾冲掉输入）
  shadow.addEventListener("input", e => {
    if (e.target.matches?.(EDITABLE)) e.target.dataset.dirty = "1";
  });
  shadow.addEventListener("change", e => {
    if (e.target.matches?.("select")) e.target.dataset.dirty = "1";
  });
  const setVal = (sel, v) => {
    const el = $(sel);
    if (el && shadow.activeElement !== el && el.dataset.dirty !== "1") el.value = v;
  };
  const clearDirty = (...sels) => sels.forEach(sel => {
    const el = $(sel); if (el) delete el.dataset.dirty;
  });
  async function renderSettings() {
    const st = await refreshStatus();
    if (!st) return;
    shadow.querySelectorAll(".modes button").forEach(b =>
      b.classList.toggle("on", b.dataset.b === st.backend));
    for (const b of ["muse","chatgpt","api"])
      $(".pane-" + b).hidden = st.backend !== b;
    $(".claudeState").hidden = !st.claudeConnected;
    $(".claudeWizard").hidden = !!st.claudeConnected;
    $(".claudeDiscRow").hidden = !st.claudeConnected;
    $(".gptState").hidden = !st.chatgptConnected;
    $(".gptState").textContent = st.chatgptConnected
      ? "已登录" + (st.chatgptEmail ? " " + st.chatgptEmail : "") : "";
    $(".gptWizard").hidden = !!st.chatgptConnected;
    $(".gptDiscRow").hidden = !st.chatgptConnected;
    setVal(".apiBaseUrl", st.apiBaseUrl || "");
    setVal(".apiModel", st.apiModel || "");
    $(".apiKey").placeholder = st.apiKeySet ? "已保存，留空不改" : "";
    applyCustomDims(st.customDims);
    paintDbl();
  }
  // 子视图（设置）是悬浮窗内页：顶部返回上一页 + 关闭，主视图隐藏返回。
  // view 进全局共享状态，所有标签页/侧边栏打开看到同一页。
  let view = "main";
  function setView(v, publishIt = true) {
    view = v;
    const isSettings = v === "settings";
    $(".main").classList.toggle("hide", isSettings);
    $(".settings").classList.toggle("show", isSettings);
    $(".backbtn").hidden = !isSettings;
    $(".mark").hidden = isSettings;
    $(".gear").hidden = isSettings;
    $(".min").hidden = isSettings;
    $(".name").textContent = isSettings ? "设置" : "Unprompt";
    if (isSettings) { setErr(""); renderSettings(); }
    if (publishIt) publish({ view: v });
  }
  function showSettings(v) { setView(v ? "settings" : "main"); }
  $(".gear").onclick = () => showSettings(true);
  $(".alert").onclick = () => showSettings(true);
  $(".backbtn").onclick = () => showSettings(false);
  shadow.querySelector(".dblseg").addEventListener("click", e => {
    const b = e.target.closest("button"); if (!b) return;
    CFG.dblRightClick = b.dataset.dbl === "on";
    paintDbl();
    op("savePanel", { dblRightClick: CFG.dblRightClick }).catch(() => {});
  });
  shadow.querySelector(".modes").addEventListener("click", async e => {
    const b = e.target.closest("button"); if (!b) return;
    await op("setBackend", { backend: b.dataset.b }).catch(() => {});
    renderSettings();
  });
  $(".openTokens").onclick = () => op("openTokens").catch(() => {});
  $(".sendOtp").onclick = async () => {
    const sdkToken = ($(".sdkToken")?.value || "").trim(), contact = ($(".contact")?.value || "").trim();
    if (!sdkToken) return setErr("先粘贴 SDK token");
    if (!contact) return setErr("填邮箱或手机号");
    $(".sendOtp").disabled = true; setErr("");
    try {
      setupId = (await op("claudeSetupStart", { sdkToken })).setupId;
      await op("claudeSendOtp", { setupId, contact });
      $(".otpRow").hidden = false;
    } catch (e) { setErr(e.message); }
    $(".sendOtp").disabled = false;
  };
  $(".connect").onclick = async () => {
    const code = ($(".otp")?.value || "").trim();
    if (!code) return setErr("填验证码");
    $(".connect").disabled = true; setErr("");
    try {
      await op("claudeConfirm", { setupId, code });
      $(".sdkToken").value = ""; $(".otp").value = ""; $(".otpRow").hidden = true;
      clearDirty(".sdkToken", ".otp", ".contact");
      await renderSettings(); showSettings(false);
    } catch (e) { setErr(e.message); }
    $(".connect").disabled = false;
  };
  $(".claudeDisconnect").onclick = async () => {
    await op("claudeDisconnect").catch(() => {}); renderSettings();
  };
  $(".gptLogin").onclick = async () => {
    $(".gptLogin").disabled = true; setErr("");
    try { await op("chatgptLogin"); await renderSettings(); showSettings(false); }
    catch (e) { setErr(e.message); }
    $(".gptLogin").disabled = false;
  };
  $(".gptDisconnect").onclick = async () => {
    await op("chatgptDisconnect").catch(() => {}); renderSettings();
  };
  $(".saveApi").onclick = async () => {
    if (!($(".apiModel")?.value || "").trim()) return setErr("填模型名");
    clearDirty(".apiBaseUrl", ".apiKey", ".apiModel");
    await op("saveApi", { apiBaseUrl: ($(".apiBaseUrl")?.value || "").trim(),
      apiKey: ($(".apiKey")?.value || "").trim(), apiModel: ($(".apiModel")?.value || "").trim() })
      .catch(e => setErr(e.message));
    $(".apiKey").value = "";
    await renderSettings(); showSettings(false);
  };

  // ---------- 截图框选 ----------
  function startCrop(dataUrl) {
    hide();
    shadow.querySelector(".crop")?.remove();
    const ov = document.createElement("div");
    ov.className = "crop";
    ov.innerHTML = `<div class="hint">拖动框选要反推的区域，Esc 取消</div>`;
    shadow.appendChild(ov);
    let sx = 0, sy = 0, sel = null;
    const cancel = () => { ov.remove(); removeEventListener("keydown", onKey, true); };
    const onKey = e => { if (e.key === "Escape") { e.stopPropagation(); cancel(); } };
    addEventListener("keydown", onKey, true);
    ov.addEventListener("pointercancel", cancel);
    ov.addEventListener("pointerdown", e => {
      sx = e.clientX; sy = e.clientY;
      sel = document.createElement("div"); sel.className = "sel"; ov.appendChild(sel);
      ov.setPointerCapture(e.pointerId);
    });
    ov.addEventListener("pointermove", e => {
      if (!sel) return;
      const x = Math.min(sx, e.clientX), y = Math.min(sy, e.clientY);
      sel.style.cssText = `left:${x}px;top:${y}px;width:${Math.abs(e.clientX-sx)}px;height:${Math.abs(e.clientY-sy)}px`;
    });
    ov.addEventListener("pointerup", e => {
      const x = Math.min(sx, e.clientX), y = Math.min(sy, e.clientY);
      const w = Math.abs(e.clientX - sx), h = Math.abs(e.clientY - sy);
      cancel();
      if (w < 24 || h < 24) { show(); showSettings(false);
        showErr("选区太小，拖大一点再试"); return; }
      const img = new Image();
      img.onload = () => {
        const dpr = img.naturalWidth / innerWidth;
        const cv = document.createElement("canvas");
        cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr);
        cv.getContext("2d").drawImage(img, x * dpr, y * dpr, w * dpr, h * dpr,
          0, 0, cv.width, cv.height);
        show(); showSettings(false);
        setImage(cv.toDataURL("image/png")); // 只载入局部截图，选维度后点开始反推
      };
      img.src = dataUrl;
    });
  }

  // ---------- 右键双击载入 ----------
  // 打开面板载入图片，停在选维度状态——不自动分析，用户选维度后点「开始反推」。
  async function loadImageEl(el) {
    show(); showSettings(false);
    lastCtx = { ts: Date.now(),
      currentSrc: el.currentSrc || el.src || null,
      canvas: el.tagName === "CANVAS" ? el : null };
    try {
      if (el.tagName === "CANVAS") setImage(canvasExport(el));
      else await setImageResolved(el.currentSrc || el.src);
    } catch (err) { showErr(err.message); }
  }

  // ---------- background 消息 ----------
  let captureHidden = false;
  chrome.runtime.onMessage.addListener((m, sender, sendResponse) => {
    if (window.__dim14?.instance !== instance) return; // 旧版残留监听不响应
    if (m?.type === "dim14-ping") { sendResponse({ version: VERSION }); return; }
    if (m?.type === "dim14-state") {
      applyShared({ ...m.patch, rev: m.rev }); // 合并进完整镜像，rev 防旧消息覆盖
      return;
    }
    if (m?.type === "dim14-conn") { paintConn(m.conn?.state); return; }
    if (m?.type === "dim14-history") { renderHistory(); return; }
    if (m?.type === "dim14-settings") {
      refreshStatus();
      op("panelSettings").then(st => applyCustomDims(st.customDims)).catch(() => {});
      if (view === "settings") renderSettings();
      return;
    }
    if (m?.type === "dim14-open") {
      show();
      if (m.settings) showSettings(true);
    }
    if (m?.type === "dim14-task" && (m.imageUrl || m.imageRef)) {
      show(); showSettings(false);
      if (m.categoryId) pick(m.categoryId);
      setImageResolved(m.imageRef || m.imageUrl)
        .then(() => { if (m.run !== false) run(); })
        .catch(err => showErr(err.message));
    }
    if (m?.type === "dim14-crop" && m.dataUrl) startCrop(m.dataUrl);
    if (m?.type === "dim14-pre-capture") {
      captureHidden = !panel.hidden || !pill.hidden;
      panel.hidden = true; pill.hidden = true;
    }
    if (m?.type === "dim14-restore") {
      if (captureHidden) { captureHidden = false; minimized ? minimize() : show(); }
    }
    if (m?.type === "dim14-config") loadConfig(true);
  });
  const onKeydown = e => {
    if (e.key === "Escape" && !panel.hidden &&
        !shadow.activeElement?.matches?.(EDITABLE)) hide();
  };
  const onResize = () => { if (!panel.hidden || !pill.hidden) applyPos(); };
  addEventListener("keydown", onKeydown, true);
  addEventListener("resize", onResize);

  async function loadConfig(apply) {
    const revAtStart = resultHRev;
    try {
      const r = await op("getConfig");
      if (r.config) {
        const localH = CFG.resultH;
        CFG = { ...CFG, ...r.config };
        if (resultHRev !== revAtStart) CFG.resultH = localH; // 拖动后于本次读取
        paintDbl(); applyResultH();
      }
      if (apply) applyPos(); // 隐藏时也更新位置，下次打开即一致
    } catch {}
  }
  loadConfig(false);

  window.__dim14 = { version: VERSION, instance, show, hide,
    state: () => ({ visible: !panel.hidden, minimized,
      settingsOpen: view === "settings" }),
    teardown: () => {
      try { port?.disconnect(); } catch {}
      removeEventListener("keydown", onKeydown, true);
      for (const ev of ["keydown", "keyup", "keypress"])
        removeEventListener(ev, onKeyShield, true);
      removeEventListener("resize", onResize);
      removeEventListener("paste", onPagePaste, true);
      removeEventListener("contextmenu", onContextMenu, true);
      host.remove();
    } };
  // 被新版替换时恢复旧界面的可见状态，内容由共享状态同步
  if (restore?.visible) { show(); if (restore.settingsOpen) showSettings(true); }
  else if (restore?.minimized) minimize();
  syncShared(); renderHistory();
  // 预览/调试钩子（不影响正常使用）
  window.__dim14Debug = {
    open: () => show(),
    readClipboard: readClipboardImage,
    dropEl: () => drop,
    setImage, pick, showSettings,
    showResult: t => { showResult(t); },
    snapshot: () => ({ version: VERSION, categoryId, hasImage: !!imageRef,
      resultText: ($(".result")?.textContent || "").trim(), busy,
      view, visible: !panel.hidden,
      chipsOn: [...shadow.querySelectorAll(".chip.on")].map(c=>c.dataset.id),
      chipBg: Object.fromEntries([...shadow.querySelectorAll(".chip")]
        .filter(c=>["color","lighting"].includes(c.dataset.id))
        .map(c=>[c.dataset.id, getComputedStyle(c).backgroundColor])) })
  };
})();
