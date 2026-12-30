// 设置页：与悬浮窗设置子视图同 UI 同状态。所有操作统一经 background
// panelOp 执行（不再直写 storage / 直连中转），状态变化经广播实时同步，
// 杜绝设置页与各标签页面板各看一份。
const $ = id => document.getElementById(id);
let backend = "muse", setupId = null;
const msg = t => { $("msg").textContent = t; };
const op = (name, args) => chrome.runtime.sendMessage(
  { type: "panelOp", op: name, args: args || {} })
  .then(r => { if (!r?.ok) throw new Error(r?.error || "操作失败"); return r; });

$("backBtn").onclick = () => {
  if (history.length > 1) history.back(); else window.close();
};
$("closeBtn").onclick = () => window.close();

function paintConn(state) {
  const el = $("conn");
  const label = { connected: "Muse 已连接", connecting: "Muse 连接中…",
    failed: "Muse 未连接" }[state];
  el.textContent = label || "";
  el.classList.toggle("show", !!label);
  el.classList.toggle("bad", state === "failed");
}
function renderMode() {
  for (const b of ["muse", "chatgpt", "api"]) {
    $("mode-" + b).classList.toggle("on", backend === b);
    $("panel-" + b).hidden = backend !== b;
  }
}
for (const b of ["muse", "chatgpt", "api"])
  $("mode-" + b).onclick = async () => {
    backend = b; renderMode();
    await op("setBackend", { backend }).catch(() => {});
    load();
  };

// 重载不覆盖正在输入的值
document.addEventListener("input", e => {
  if (e.target.matches?.("input,textarea,select")) e.target.dataset.dirty = "1";
});
async function load() {
  const st = await op("panelSettings").catch(() => null);
  if (!st) return;
  backend = st.backend;
  for (const k of ["apiBaseUrl", "apiModel"]) {
    const el = $(k);
    if (document.activeElement !== el && el.dataset.dirty !== "1")
      el.value = st[k] ?? "";
  }
  $("apiKey").placeholder = st.apiKeySet ? "已保存，留空不改" : "";
  document.querySelectorAll("#dblseg button").forEach(b =>
    b.classList.toggle("on", (b.dataset.dbl === "on") === (st.dblRightClick !== false)));
  renderMode();
  $("claude-connected").hidden = !st.claudeConnected;
  $("claude-wizard").hidden = !!st.claudeConnected;
  $("claudeDiscRow").hidden = !st.claudeConnected;
  $("gpt-connected").hidden = !st.chatgptConnected;
  $("gpt-wizard").hidden = !!st.chatgptConnected;
  $("gptDiscRow").hidden = !st.chatgptConnected;
  if (st.chatgptConnected)
    $("gpt-connected").textContent =
      "已登录" + (st.chatgptEmail ? " " + st.chatgptEmail : "");
  paintConn(st.backend === "muse" && st.claudeConnected ? st.claudeConn : "off");
  renderDimList(st.customDims);
}
const esc = t => String(t).replace(/[&<>"]/g, c =>
  ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
let dimNames = {};
function renderDimList(dims) {
  dimNames = Object.fromEntries((dims || []).map(d => [d.id, d.name]));
  $("dimList").innerHTML = (dims || []).map(d =>
    `<div class="dimitem"><span>${esc(d.name)}</span><button data-del="${esc(d.id)}">删除</button></div>`).join("");
}
const dimMsg = (t, isErr) => { const el = $("dimMsg");
  el.textContent = t || ""; el.hidden = !t; el.classList.toggle("err", !!isErr); };
$("dimGen").onclick = async () => {
  const kw = ($("dimKeyword")?.value || "").trim();
  if (!kw) { dimMsg("先填关键词，如：发型", true); $("dimKeyword").focus(); return; }
  const btn = $("dimGen"); btn.disabled = true; btn.textContent = "生成中…";
  dimMsg("正在生成「" + kw + "」维度的约束…");
  try {
    const st = await op("generateCustomDim", { keyword: kw });
    renderDimList(st.customDims);
    $("dimKeyword").value = ""; delete $("dimKeyword").dataset.dirty;
    dimMsg("已生成，回主面板点「" + kw + "」胶囊即可反推。");
  } catch (e) { dimMsg(e.message + "（可重试）", true); }
  btn.disabled = false; btn.textContent = "生成维度";
};
$("dimList").addEventListener("click", async e => {
  const b = e.target.closest("[data-del]"); if (!b) return;
  try { const st = await op("deleteCustomDim", { id: b.dataset.del });
    renderDimList(st.customDims); dimMsg("");
  } catch (err) { dimMsg(err.message, true); }
});
document.querySelectorAll("#dblseg button").forEach(b => {
  b.onclick = async () => {
    await op("savePanel", { dblRightClick: b.dataset.dbl === "on" }).catch(() => {});
    load();
  };
});

$("openTokens").onclick = () => op("openTokens").catch(() => {});
$("sendOtp").onclick = async () => {
  const sdkToken = ($("sdkToken")?.value || "").trim(), contact = ($("contact")?.value || "").trim();
  if (!sdkToken) return msg("先粘贴 SDK token");
  if (!contact) return msg("填邮箱或手机号");
  $("sendOtp").disabled = true; msg("");
  try {
    setupId = (await op("claudeSetupStart", { sdkToken })).setupId;
    await op("claudeSendOtp", { setupId, contact });
    $("otpRow").hidden = false;
    msg("验证码已发送");
  } catch (e) { msg("失败：" + e.message); }
  $("sendOtp").disabled = false;
};
$("connect").onclick = async () => {
  const code = ($("otp")?.value || "").trim();
  if (!setupId) return msg("先发送验证码");
  if (!code) return msg("填验证码");
  $("connect").disabled = true; msg("");
  try {
    await op("claudeConfirm", { setupId, code });
    $("sdkToken").value = ""; $("otp").value = ""; $("otpRow").hidden = true;
    delete $("sdkToken").dataset.dirty; delete $("otp").dataset.dirty;
    await load(); msg("已接入 Muse");
  } catch (e) { msg("失败：" + e.message); }
  $("connect").disabled = false;
};
$("disconnect").onclick = async () => {
  await op("claudeDisconnect").catch(() => {});
  await load(); msg("已断开");
};
$("gptLogin").onclick = async () => {
  $("gptLogin").disabled = true; msg("");
  try { await op("chatgptLogin"); await load(); }
  catch (e) { msg("失败：" + e.message); }
  $("gptLogin").disabled = false;
};
$("gptDisconnect").onclick = async () => {
  await op("chatgptDisconnect").catch(() => {});
  await load(); msg("已退出登录");
};
$("saveApi").onclick = async () => {
  if (!($("apiModel")?.value || "").trim()) return msg("填模型名");
  try {
    await op("saveApi", { apiBaseUrl: ($("apiBaseUrl")?.value || "").trim(),
      apiKey: ($("apiKey")?.value || "").trim(), apiModel: ($("apiModel")?.value || "").trim() });
  } catch (e) { msg("失败：" + e.message); return; }
  $("apiKey").value = ""; delete $("apiKey").dataset.dirty;
  await load(); msg("已保存");
};

// 最近 10 条：缩略图+维度+摘要，点击复制，点图片看大图（与面板同一份历史）
const CAT_NAMES = { full: "全图复现", style: "风格", color: "色彩", lighting: "光线",
  perspective: "透视机位", composition: "构图版式", material: "材质质感",
  typography: "文字排版", person: "人物造型", product: "产品结构", scene: "场景氛围",
  fingerprint: "画风指纹", negative: "负面约束", custom: "自定义" };
function showLightbox(src) {
  const ov = document.createElement("div");
  ov.className = "lightbox";
  const im = document.createElement("img"); im.src = src; im.alt = "";
  ov.appendChild(im);
  ov.onclick = () => ov.remove();
  document.body.appendChild(ov);
}
$("histHead").onclick = () => {
  const open = $("histSec").classList.toggle("open");
  $("histHead").setAttribute("aria-expanded", String(open));
  $("histHead").setAttribute("aria-label", open ? "收起最近记录" : "展开最近记录");
};
function histPlaceholder() {
  const d = document.createElement("div");
  d.className = "histthumb"; d.title = "旧记录无图片";
  d.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="10" r="1.6"/><path d="M21 16l-5-5-9 9"/></svg>';
  return d;
}
async function renderHistory() {
  const hist = (await op("getHistory").catch(() => ({}))).history || [];
  $("histEmpty").hidden = hist.length > 0;
  const list = $("histList"); list.innerHTML = "";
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
    name.textContent = CAT_NAMES[h.categoryId] || dimNames[h.categoryId] || h.categoryId;
    const tx = document.createElement("div"); tx.className = "histtext";
    tx.textContent = h.text;
    meta.append(name, tx);
    const cp = document.createElement("button");
    cp.className = "histcopy"; cp.textContent = "复制";
    cp.onclick = async e => {
      e.stopPropagation();
      try { await navigator.clipboard.writeText(h.text); } catch {}
      cp.textContent = "已复制"; setTimeout(() => cp.textContent = "复制", 1200);
    };
    row.onclick = () => cp.click();
    row.append(img, meta, cp);
    list.appendChild(row);
  }
}

// 实时同步：任一标签页改接入/开关/历史/连接状态，这里立即一致
chrome.runtime.onMessage.addListener(m => {
  if (m?.type === "dim14-settings" || m?.type === "dim14-config") load();
  if (m?.type === "dim14-history") renderHistory();
  if (m?.type === "dim14-conn") paintConn(m.conn?.state);
});
chrome.storage.local.onChanged.addListener(ch => {
  if (ch.history) renderHistory();
  if (ch.backend || ch.relayCredential || ch.chatgpt || ch.apiKey ||
      ch.apiBaseUrl || ch.apiModel || ch.dblRightClick || ch.customDims) load();
});
op("warmupClaude").then(r => paintConn(r.conn?.state)).catch(() => {});
load(); renderHistory();
