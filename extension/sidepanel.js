// 受限页兜底侧边栏：与悬浮窗同 UI 同状态。所有操作统一经 background
// panelOp / 分析端口执行，不再自己直连 analyze 或直写 storage（双轨是
// 此前各页状态不一致的根源之一）。
import { loadData, getSettings } from "./shared.js";
const $ = id => document.getElementById(id);
let imageRef = null, categoryId = "full", busy = false, setupId = null;
let applyingShared = false, sharedRev = 0;
const op = (name, args) => chrome.runtime.sendMessage(
  { type: "panelOp", op: name, args: args || {} })
  .then(r => { if (!r?.ok) throw new Error(r?.error || "操作失败"); return r; });
const publish = patch => { if (!applyingShared)
  return op("setSharedState", patch).catch(() => {}); };

function showErr(t) { const e = $("err"); e.textContent = t || "";
  e.classList.toggle("show", !!t);
  $("errRow").classList.toggle("show", !!t);
  $("retry").style.display = t && imageRef && !/已取消/.test(t) ? "" : "none"; }
function setErr(t) { const e = $("setErr"); e.textContent = t || ""; e.classList.toggle("show", !!t); }
function showSkeleton() {
  const r = $("result");
  r.classList.add("show");
  r.querySelector(".skel")?.remove();
  r.childNodes.forEach(n => { if (n.nodeType === 3) n.remove(); });
  const s = document.createElement("div");
  s.className = "skel";
  s.innerHTML = [96,100,88,100,62].map(w => `<i style="width:${w}%"></i>`).join("");
  r.prepend(s);
  $("copy").classList.remove("show");
  $("mainView").classList.remove("has-result");
}
function showResult(t) {
  const r = $("result");
  r.classList.add("show");
  r.querySelector(".skel")?.remove();
  r.childNodes.forEach(n => { if (n.nodeType === 3) n.remove(); });
  if (t) r.prepend(document.createTextNode(t));
  $("copy").classList.toggle("show", !!t);
  $("mainView").classList.toggle("has-result", !!t);
  refreshGo();
}


// 重渲染不覆盖正在输入/已改未保存的值（广播触发的 renderSettings 曾冲掉输入）
document.addEventListener("input", e => {
  if (e.target.matches?.("input,textarea,select")) e.target.dataset.dirty = "1";
});
const setVal = (id, v) => {
  const el = $(id);
  if (el && document.activeElement !== el && el.dataset.dirty !== "1") el.value = v;
};
const clearDirty = (...ids) => ids.forEach(id => {
  const el = $(id); if (el) delete el.dataset.dirty;
});

// 提示词框拉高（与悬浮窗同把手同高度，storage 记忆跨标签同步）
const clampResultH = h => Math.min(320, Math.max(66, Math.round(h) || 66));
let resultH = 66, resultHRev = 0;
function applyResultH(h) {
  resultH = clampResultH(h);
  document.documentElement.style.setProperty("--result-h", resultH + "px");
}
{
  const handle = $("resultHandle");
  handle.addEventListener("pointerdown", e => {
    e.preventDefault();
    const startY = e.clientY, startH = resultH;
    handle.classList.add("dragging");
    handle.setPointerCapture(e.pointerId);
    const mv = ev => applyResultH(startH + ev.clientY - startY);
    const up = () => {
      handle.classList.remove("dragging");
      handle.removeEventListener("pointermove", mv);
      handle.removeEventListener("pointerup", up);
      handle.removeEventListener("pointercancel", up);
      resultHRev++;
      op("savePanel", { resultH }).catch(() => {});
    };
    handle.addEventListener("pointermove", mv);
    handle.addEventListener("pointerup", up);
    handle.addEventListener("pointercancel", up);
  });
  handle.addEventListener("dblclick", () => {
    applyResultH(66); resultHRev++;
    op("savePanel", { resultH: 66 }).catch(() => {});
  });
}
function paintConn(state) {
  const el = $("conn");
  const label = { connected: "Muse 已连接", connecting: "Muse 连接中…",
    failed: "Muse 未连接" }[state];
  el.textContent = label || "";
  el.classList.toggle("show", !!label);
  el.classList.toggle("bad", state === "failed");
}
async function renderSettings() {
  const revAtStart = resultHRev;
  const st = await getSettings();
  const ready = st.backend === "api" ? !!(st.apiKey && st.apiModel)
    : st.backend === "chatgpt" ? !!st.chatgpt : !!st.relayCredential;
  $("alert").classList.toggle("show", !ready);
  if (st.backend !== "muse" || !st.relayCredential) paintConn("off");
  document.querySelectorAll(".mode").forEach(b => b.classList.toggle("on", b.dataset.b === st.backend));
  for (const b of ["muse","chatgpt","api"]) $("pane-"+b).hidden = st.backend !== b;
  $("claudeState").hidden = !st.relayCredential;
  $("claudeWizard").hidden = !!st.relayCredential;
  $("claudeDiscRow").hidden = !st.relayCredential;
  $("gptState").hidden = !st.chatgpt;
  $("gptState").textContent = st.chatgpt
    ? "已登录" + (st.chatgpt.email ? " " + st.chatgpt.email : "") : "";
  $("gptWizard").hidden = !!st.chatgpt;
  $("gptDiscRow").hidden = !st.chatgpt;
  setVal("apiBaseUrl", st.apiBaseUrl || "");
  setVal("apiModel", st.apiModel || "");
  $("apiKey").placeholder = st.apiKey ? "已保存，留空不改" : "";
  paintDbl(st.dblRightClick !== false);
  if (resultHRev === revAtStart) applyResultH(st.resultH); // 迟到旧读不盖新拖高
  applyCustomDims(st.customDims);
}
// 子视图（设置）顶部返回上一页 + 关闭，主视图隐藏返回；view 进共享状态
let view = "main";
function setView(v, publishIt = true) {
  view = v;
  const isSettings = v === "settings";
  $("mainView").classList.toggle("hide", isSettings);
  $("settingsView").classList.toggle("show", isSettings);
  $("backBtn").hidden = !isSettings;
  $("mark").hidden = isSettings;
  $("settingsBtn").hidden = isSettings;
  $("title").textContent = isSettings ? "设置" : "Unprompt";
  if (isSettings) { setErr(""); renderSettings(); }
  if (publishIt) publish({ view: v });
}
function showSettings(v) { setView(v ? "settings" : "main"); }
$("settingsBtn").onclick = () => showSettings(true);
$("alert").onclick = () => showSettings(true);
$("backBtn").onclick = () => showSettings(false);
$("closeBtn").onclick = () => window.close();
$("modes").addEventListener("click", async e => {
  const b = e.target.closest(".mode"); if (!b) return;
  await op("setBackend", { backend: b.dataset.b }).catch(() => {});
  renderSettings();
});
$("dblseg").addEventListener("click", async e => {
  const b = e.target.closest("button"); if (!b) return;
  await op("savePanel", { dblRightClick: b.dataset.dbl === "on" }).catch(() => {});
  renderSettings();
});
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
  const st = await getSettings();
  const hist = (st.history || []).slice(0, 10);
  $("histSec").classList.toggle("show", hist.length > 0);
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
    name.textContent = catName(h.categoryId);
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

$("openTokens").onclick = () => op("openTokens").catch(() => {});
$("sendOtp").onclick = async () => {
  const sdkToken = ($("sdkToken")?.value || "").trim(), contact = ($("contact")?.value || "").trim();
  if (!sdkToken) return setErr("先粘贴 SDK token");
  if (!contact) return setErr("填邮箱或手机号");
  $("sendOtp").disabled = true; setErr("");
  try {
    setupId = (await op("claudeSetupStart", { sdkToken })).setupId;
    await op("claudeSendOtp", { setupId, contact });
    $("otpRow").hidden = false;
  } catch (e) { setErr(e.message); }
  $("sendOtp").disabled = false;
};
$("connect").onclick = async () => {
  const code = ($("otp")?.value || "").trim();
  if (!code) return setErr("填验证码");
  $("connect").disabled = true; setErr("");
  try {
    await op("claudeConfirm", { setupId, code });
    $("sdkToken").value = ""; $("otp").value = ""; $("otpRow").hidden = true;
    clearDirty("sdkToken", "otp", "contact");
    await renderSettings(); showSettings(false);
  } catch (e) { setErr(e.message); }
  $("connect").disabled = false;
};
$("claudeDisconnect").onclick = async () => {
  await op("claudeDisconnect").catch(() => {});
  renderSettings();
};
$("gptLogin").onclick = async () => {
  $("gptLogin").disabled = true; setErr("");
  try { await op("chatgptLogin"); await renderSettings(); showSettings(false); }
  catch (e) { setErr(e.message); }
  $("gptLogin").disabled = false;
};
$("gptDisconnect").onclick = async () => { await op("chatgptDisconnect").catch(() => {}); renderSettings(); };
$("saveApi").onclick = async () => {
  if (!($("apiModel")?.value || "").trim()) return setErr("填模型名");
  clearDirty("apiBaseUrl", "apiKey", "apiModel");
  try {
    await op("saveApi", { apiBaseUrl: ($("apiBaseUrl")?.value || "").trim(),
      apiKey: ($("apiKey")?.value || "").trim(), apiModel: ($("apiModel")?.value || "").trim() });
  } catch (e) { setErr(e.message); return; }
  $("apiKey").value = "";
  await renderSettings(); showSettings(false);
};

const CATS = [["full","全图复现"],["style","风格"],["color","色彩"],["lighting","光线"],
  ["perspective","透视机位"],["composition","构图版式"],["material","材质质感"],
  ["typography","文字排版"],["person","人物造型"],["product","产品结构"],
  ["scene","场景氛围"],["fingerprint","画风指纹"],["negative","负面约束"],["custom","自定义"]];
let customDims = [];
const esc = t => String(t).replace(/[&<>"]/g, c =>
  ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
function renderChips() {
  $("chips").innerHTML = CATS.filter(([id]) => id !== "custom").map(([id, name]) =>
    `<button class="chip${id === categoryId ? " on" : ""}" data-id="${esc(id)}">${esc(name)}</button>`).join("");
  $("customChips").innerHTML = customDims.map(d =>
    `<button class="chip${d.id === categoryId ? " on" : ""}" data-id="${esc(d.id)}" title="${esc(d.name)}">${esc(d.name)}</button>`).join("");
}
function renderDimList() {
  $("dimList").innerHTML = customDims.map(d =>
    `<div class="dimitem"><span>${esc(d.name)}</span><button data-del="${esc(d.id)}">删除</button></div>`).join("");
}
function applyCustomDims(dims) {
  customDims = Array.isArray(dims) ? dims : [];
  renderChips(); renderDimList(); refreshGo();
}
const catName = id => (CATS.find(c => c[0] === id) || [])[1] ||
  customDims.find(d => d.id === id)?.name || id;
function refreshGo() {
  const go = $("go");
  go.disabled = busy || !imageRef;
  go.textContent = busy ? "反推中…" : !imageRef ? "先添加图片"
    : ($("mainView").classList.contains("has-result") ? "重新反推 · " : "反推 · ")
      + catName(categoryId);
}
function pick(id) {
  categoryId = id;
  document.querySelectorAll(".chip").forEach(c => c.classList.toggle("on", c.dataset.id === id));
  publish({ categoryId: id });
  refreshGo();
}
for (const id of ["chips", "customChips"]) $(id).addEventListener("click", e => {
  const b = e.target.closest(".chip"); if (b) pick(b.dataset.id);
});
async function blobToDataUrl(blob) {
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
function setImage(ref) {
  imageRef = ref;
  if (ref) { $("thumb").src = ref; $("drop").classList.add("has"); }
  else $("drop").classList.remove("has");
  showErr("");
  showResult(""); $("result").classList.remove("show"); // 换图清旧结果，防复制错图
  publish({ imageRef: ref, resultText: "", error: "" });
  refreshGo();
}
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
    if (st.error) { showResult(""); $("result").classList.remove("show"); showErr(st.error); }
    else if (st.resultText) { showErr(""); showResult(st.resultText); }
    else if (st.busy) { showErr(""); showSkeleton(); }
    else if (!st.resultText && !busy) {
      showResult(""); $("result").classList.remove("show"); }
    if (st.busy && st.status) showStatus(st.status, st.busySince);
    else if (!st.busy && st.status && !port) showStatus(st.status, 0, false);
    else if (!st.busy && !port) showStatus("");
    if (st.busy !== undefined) {
      busy = !!st.busy; refreshGo();
    }
  } finally { applyingShared = false; }
}
async function setImageFromUrl(url) {
  // blob: 只在原网页有效，侧边栏取不到；不要把 blob 地址塞进分析链路
  if (url?.startsWith("blob:")) {
    showErr("这张图取不到，回到原网页右键空白处用「截图反推」试试");
    return false;
  }
  try {
    const r = await fetch(url); if (!r.ok) throw new Error(r.status);
    setImage(await blobToDataUrl(await r.blob()));
    return true;
  } catch {
    if (/^https?:/.test(url || "")) { setImage(url); return true; }
    showErr("这张图取不到，回到原网页右键空白处用「截图反推」试试");
    return false;
  }
}
let statusTimer = null, statusSince = 0, statusMsg = "";
function showStatus(msg, since, showCancel = true) {
  $("cancel").style.display = showCancel ? "" : "none";
  statusMsg = msg || "";
  if (since) statusSince = since;
  if (!statusSince) statusSince = Date.now();
  if (!statusMsg) { $("runrow").classList.remove("show");
    clearInterval(statusTimer); statusTimer = null; return; }
  $("runrow").classList.add("show");
  const paint = () => { const sec = Math.max(0,
      Math.round((Date.now() - statusSince) / 1000));
    $("runstatus").textContent = statusMsg +
      (showCancel && sec >= 3 && !/已等待/.test(statusMsg)
        ? "（" + sec + " 秒）" : ""); };
  paint();
  clearInterval(statusTimer);
  statusTimer = setInterval(paint, 1000);
}
let port = null;
async function run() {
  if (busy) return;
  if (!imageRef) { showErr("先添加图片"); return; }
  const st = await op("panelSettings").catch(() => null);
  if (st && !st.ready) { showSettings(true);
    setErr("先接入一种方式，再回来反推"); return; }
  if (!imageRef.startsWith("data:") && !/^https?:/.test(imageRef)) {
    showErr("这张图取不到，回到原网页右键空白处用「截图反推」试试"); return; }
  busy = true; refreshGo();
  showErr(""); showSkeleton(); showStatus("正在连接…", Date.now());
  port?.disconnect();
  port = chrome.runtime.connect({ name: "dim14-panel" });
  const myPort = port;
  const done = () => {
    if (port !== myPort) return;
    showStatus(""); busy = false; refreshGo(); renderSettings();
  };
  port.onMessage.addListener(m => {
    if (port !== myPort) return;
    if (m.type === "status") showStatus(m.message);
    else if (m.type === "delta" && m.text) {
      showStatus("正在生成提示词…"); showResult(m.text); }
    else if (m.type === "done") {
      showResult(m.text || "");
      if ((m.text || "").trim())
        historyImage(imageRef).then(image =>
          op("saveHistory", { categoryId, text: m.text, ts: Date.now(), image }))
          .then(() => renderHistory()).catch(() => {});
      done();
    } else if (m.type === "error") {
      showResult(""); $("result").classList.remove("show");
      showErr(m.message || "分析失败");
      if (/未接入|未填|未登录/.test(m.message || "")) showSettings(true);
      done();
    }
  });
  port.onDisconnect.addListener(done);
  port.postMessage({ type: "analyze", imageRef, categoryId });
}
$("go").onclick = run;
$("retry").onclick = () => { showErr(""); run(); };
const dimMsg = (t, isErr) => { const el = $("dimMsg");
  el.textContent = t || ""; el.hidden = !t; el.classList.toggle("err", !!isErr); };
$("dimGen").onclick = async () => {
  const kw = ($("dimKeyword")?.value || "").trim();
  if (!kw) { dimMsg("先填关键词，如：发型", true); $("dimKeyword").focus(); return; }
  const btn = $("dimGen"); btn.disabled = true; btn.textContent = "生成中…";
  dimMsg("正在生成「" + kw + "」维度的约束…");
  try {
    const st = await op("generateCustomDim", { keyword: kw });
    applyCustomDims(st.customDims);
    $("dimKeyword").value = ""; delete $("dimKeyword").dataset.dirty;
    dimMsg("已生成，回主面板点「" + kw + "」胶囊即可反推。");
  } catch (e) { dimMsg(e.message + "（可重试）", true); }
  btn.disabled = false; btn.textContent = "生成维度";
};
$("dimList").addEventListener("click", async e => {
  const b = e.target.closest("[data-del]"); if (!b) return;
  try { const st = await op("deleteCustomDim", { id: b.dataset.del });
    applyCustomDims(st.customDims); dimMsg("");
  } catch (err) { dimMsg(err.message, true); }
});
$("cancel").onclick = () => {
  if (port) port.postMessage({ type: "cancel" });
  else op("cancelAnalyze").catch(() => {});
  showStatus(""); busy = false; refreshGo();
  showResult(""); $("result").classList.remove("show");
  showErr("已取消，可重新点开始反推。");
};
$("reset").onclick = async () => {
  // 合并原「重置状态+清除」：复位连接/队列/busy，并清当前图片/结果/错误；
  // 历史记录与登录凭据保留。
  port?.disconnect(); port = null;
  busy = false;
  showResult(""); $("result").classList.remove("show");
  setImage(null); publish({ busy: false });
  showErr(""); refreshGo();
  try { await op("resetState"); } catch {}
  showStatus("状态已重置，可重新添加图片。", Date.now(), false);
  setTimeout(() => { if (!busy) showStatus(""); }, 3000);
};
// 右键双击开关只在设置里（底部左侧只是说明文字）；此处只同步设置段选
function paintDbl(on) {
  document.querySelectorAll("#dblseg button").forEach(b =>
    b.classList.toggle("on", (b.dataset.dbl === "on") === on));
}
const shotOp = name => op(name).catch(e => showErr(e.message));
$("shotCrop").onclick = () => shotOp("screenshotCrop");
// 截图后自动抓取剪贴板图片（无剪贴板按钮）：打开侧边栏/切回时静默尝试，
// 读不到不报错，还可 Ctrl+V 粘贴。
let lastClipSig = "";
async function readClipboardAuto() {
  if (imageRef || document.activeElement?.matches?.("input,textarea,select")) return; // 自动抓取不覆盖正在看的图
  try {
    const items = await navigator.clipboard.read();
    for (const it of items) {
      const type = it.types.find(t => t.startsWith("image/"));
      if (!type) continue;
      const blob = await it.getType(type);
      const sig = blob.size + ":" + type;
      if (sig === lastClipSig) return;
      lastClipSig = sig;
      setImage(await blobToDataUrl(blob));
      return;
    }
  } catch {}
}
addEventListener("focus", () => readClipboardAuto());
$("copy").onclick = async () => {
  const t = ($("result")?.textContent || "").trim();
  if (!t) return;
  try { await navigator.clipboard.writeText(t); }
  catch {
    const ta = document.createElement("textarea");
    ta.value = t; document.body.appendChild(ta); ta.select();
    const ok = document.execCommand("copy"); ta.remove();
    if (!ok) { showErr("复制失败，手动选中结果复制"); return; }
  }
  $("copy").textContent = "已复制 ✓";
  $("copy").classList.add("copied");
  setTimeout(() => { $("copy").textContent = "复制提示词";
    $("copy").classList.remove("copied"); }, 1400);
};
const drop = $("drop");
drop.onclick = () => $("file").click();
$("file").onchange = async e => {
  const f = e.target.files[0];
  if (f?.type.startsWith("image/")) setImage(await blobToDataUrl(f));
  e.target.value = ""; // 同一文件可再次选择
};
drop.ondragover = e => { e.preventDefault(); drop.classList.add("over"); };
drop.ondragleave = () => drop.classList.remove("over");
drop.ondrop = async e => {
  e.preventDefault(); drop.classList.remove("over");
  const f = e.dataTransfer.files[0];
  if (f?.type.startsWith("image/")) return setImage(await blobToDataUrl(f));
  const url = (e.dataTransfer?.getData("text/uri-list") || "").split("\n")
    .map(x => x.trim()).find(x => x && !x.startsWith("#"));
  if (url) await setImageFromUrl(url); // 只载入，选维度后点反推
};
document.addEventListener("paste", e => {
  if (document.activeElement?.matches("input,textarea")) return;
  const item = [...(e.clipboardData?.items || [])].find(i => i.type.startsWith("image/"));
  if (item) blobToDataUrl(item.getAsFile()).then(setImage);
});

async function init() {
  // 打开侧边栏就预热 Muse 连接，不等第一次反推
  op("warmupClaude").then(r => paintConn(r.conn?.state)).catch(() => {});
  readClipboardAuto(); renderHistory();
  await renderSettings();
  await loadData();
  renderChips(); // 13 内置 + 自定义维度胶囊
  try { const r = await op("getSharedState"); if (r.state) applyShared(r.state); }
  catch {}
  const { pendingTask } = await chrome.storage.session.get("pendingTask");
  if (pendingTask && Date.now() - pendingTask.ts < 5 * 60e3) {
    pick(pendingTask.categoryId || "full");
    let ok = true;
    if (pendingTask.imageRef) setImage(pendingTask.imageRef);
    else ok = await setImageFromUrl(pendingTask.imageUrl);
    await chrome.storage.session.remove("pendingTask");
    if (ok && pendingTask.run !== false) run();
  }
  chrome.runtime.onMessage.addListener(m => {
    if (m?.type === "dim14-state") applyShared({ ...m.patch, rev: m.rev });
    if (m?.type === "dim14-conn") paintConn(m.conn?.state);
    if (m?.type === "dim14-history") renderHistory();
    if (m?.type === "dim14-settings" || m?.type === "dim14-config")
      renderSettings();
  });
  chrome.storage.session.onChanged.addListener(async ch => {
    const t = ch.pendingTask?.newValue; if (!t) return;
    pick(t.categoryId || "full");
    let ok = true;
    if (t.imageRef) setImage(t.imageRef);
    else ok = await setImageFromUrl(t.imageUrl);
    await chrome.storage.session.remove("pendingTask");
    if (ok && t.run !== false) run();
  });
}
init();
