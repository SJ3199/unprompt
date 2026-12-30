// Unprompt background：右键菜单（图片选维度 / 页面截图反推）、
// 工具栏图标打开悬浮面板、截图、分析端口、面板内设置
// （接入向导在此执行，凭据不进 content script）、ChatGPT 登录回调。
import { loadData, analyze, getSettings, RELAY_URL, generateDimensionConstraint,
  mirrorCredentialsToSync, restoreCredentialsFromSync } from "./shared.js";
import { handleCallback, startChatgptLogin, disconnectChatgpt } from "./chatgpt.js";

async function buildMenus() {
  await chrome.contextMenus.removeAll();
  const data = await loadData();
  // 右键图片：Unprompt 子菜单，选维度直接分析
  chrome.contextMenus.create({
    id: "dim14-root", title: "Unprompt 拆解", contexts: ["image"]
  });
  for (const c of data.categories.filter(c => c.id !== "custom")) {
    chrome.contextMenus.create({
      id: "dim14-cat-" + c.id, parentId: "dim14-root",
      title: c.name, contexts: ["image"]
    });
  }
  const st = await getSettings().catch(() => ({ customDims: [] }));
  for (const d of st.customDims || []) {
    chrome.contextMenus.create({
      id: "dim14-cat-" + d.id, parentId: "dim14-root",
      title: d.name, contexts: ["image"]
    });
  }
  // 右键页面（非图片区域）：截图反推 / 当前画面 / 打开面板
  chrome.contextMenus.create({
    id: "dim14-page", title: "Unprompt", contexts: ["page", "frame", "selection", "link", "video"]
  });
  chrome.contextMenus.create({
    id: "dim14-crop", parentId: "dim14-page", title: "截图反推",
    contexts: ["page", "frame", "selection", "link", "video"]
  });
  chrome.contextMenus.create({
    id: "dim14-viewport", parentId: "dim14-page", title: "反推当前画面",
    contexts: ["page", "frame", "selection", "link", "video"]
  });
  chrome.contextMenus.create({
    id: "dim14-open", parentId: "dim14-page", title: "打开 Unprompt",
    contexts: ["page", "frame", "selection", "link", "video"]
  });
}
const VERSION = chrome.runtime.getManifest().version;

// ---- 全局共享面板状态（所有标签页同一份图片/维度/结果）----
let shared = null; // {imageRef, categoryId, resultText, error, busy, status, busySince, rev, updatedAt}
async function loadShared() {
  if (!shared) {
    const d = await chrome.storage.session.get("dim14Shared").catch(() => ({}));
    shared = d.dim14Shared || { imageRef: null, categoryId: "full",
      resultText: "", error: "", busy: false, status: "", busySince: 0,
      view: "main", rev: 0, updatedAt: 0 };
    // service worker 冷启动/被杀后残留的 busy 是僵尸状态：无进行中请求
    // 且超过 3 分钟没更新，直接复位，不让面板永远「反推中」点不动。
    if (shared.busy && Date.now() - (shared.updatedAt || 0) > 180000) {
      shared = { ...shared, busy: false, status: "",
        error: "上次反推已中断，请再点一次开始反推。" };
    }
  }
  return shared;
}
async function broadcast(msg) {
  const tabs = await chrome.tabs.query({}).catch(() => []);
  for (const t of tabs)
    if (t.id != null) chrome.tabs.sendMessage(t.id, msg).catch(() => {});
  chrome.runtime.sendMessage(msg).catch(() => {}); // 侧边栏/设置页
}
// 串行化共享状态写入：流式 delta/status 与最终 busy:false 并发时
// 若交错执行，迟到的 busy:true 会把面板打回「反推中」骨架屏卡死。
let sharedQueue = Promise.resolve();
function setShared(patch) {
  const run = () => setSharedNow(patch);
  sharedQueue = sharedQueue.then(run, run);
  return sharedQueue;
}
async function setSharedNow(patch) {
  const cur = await loadShared();
  shared = { ...cur, ...patch, rev: (cur.rev || 0) + 1, updatedAt: Date.now() };
  // 截图 data URL 可能数 MB：session 配额不够时只持久化去掉图片的版本，内存里仍是全量
  try { await chrome.storage.session.set({ dim14Shared: shared }); }
  catch {
    try { await chrome.storage.session.set({
      dim14Shared: { ...shared, imageRef: null } }); } catch {}
  }
  await broadcast({ type: "dim14-state", patch, rev: shared.rev });
  return shared;
}
// 任何设置写入（面板/侧边栏/设置页直写 storage）都广播，杜绝各页各看一份
chrome.storage.local.onChanged.addListener(ch => {
  if (ch.panelPos || ch.dblRightClick || ch.resultH)
    broadcast({ type: "dim14-config" });
  if (ch.history) broadcast({ type: "dim14-history" });
  if (ch.backend || ch.relayCredential || ch.chatgpt || ch.apiKey ||
      ch.apiBaseUrl || ch.apiModel || ch.customTarget || ch.customDims)
    broadcast({ type: "dim14-settings" });
  if (ch.customDims) buildMenus().catch(() => {});
  // 凭据自动保存：登录/断开/刷新 token 后自动镜像到 storage.sync（防抖）
  if (ch.backend || ch.relayCredential || ch.chatgpt || ch.chatgptHostId ||
      ch.apiKey || ch.apiBaseUrl || ch.apiModel || ch.dblRightClick) {
    clearTimeout(mirrorTimer);
    mirrorTimer = setTimeout(() => mirrorCredentialsToSync(), 500);
  }
});
let mirrorTimer = null;
// 首次打开/唤醒：本地无凭据则从 sync 自动恢复（重装/换电脑），恢复后预热校验；
// 本地已有凭据则顺手镜像一份到 sync（老用户不用重新登录就完成自动备份）。
let restorePromise = null;
function ensureCredentials() {
  if (!restorePromise) restorePromise = (async () => {
    const restored = await restoreCredentialsFromSync();
    if (restored) warmupClaude("sync-restored", true);
    else mirrorCredentialsToSync();
    return restored;
  })().catch(() => false);
  return restorePromise;
}


// ---- Muse 连接预热：打开面板/浏览器启动就建连，不等第一次反推 ----
// 状态机 idle/connecting/connected/failed/off，广播给所有面板小字显示；
// 节流：已连接 60 秒内不重复、失败退避 5→15→30→60 秒静默重试；
// API/ChatGPT 模式不预热。中转 /warmup 只建连不发分析不占次数。
let connState = { state: "idle", at: 0, retryAt: 0, error: "" };
let warmPromise = null, warmFails = 0, warmRetryTimer = null;
function setConn(state, error = "", retryAt = 0) {
  connState = { state, at: Date.now(), retryAt, error };
  chrome.storage.session.set({ dim14Warm: connState }).catch(() => {});
  broadcast({ type: "dim14-conn", conn: connState });
}
async function warmupClaude(reason, force = false) {
  const st = await getSettings().catch(() => null);
  if (!st || st.backend !== "muse" || !st.relayCredential) {
    if (connState.state !== "off") setConn("off");
    return connState;
  }
  if (warmPromise) return warmPromise; // 已在建连：分析等同一条，不重复建
  const now = Date.now();
  if (!force && connState.state === "connected" && now - connState.at < 60000)
    return connState;
  if (!force && connState.state === "failed" && now < connState.retryAt)
    return connState;
  clearTimeout(warmRetryTimer);
  setConn("connecting");
  warmPromise = (async () => {
    try {
      const r = await fetch(RELAY_URL + "/warmup", {
        method: "POST", signal: AbortSignal.timeout(25000),
        headers: { "content-type": "application/json",
          authorization: "Bearer " + st.relayCredential },
        body: "{}"
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok || !d.connected) {
        const e = new Error(d.error || ("连接失败 " + r.status));
        e.status = r.status; throw e;
      }
      warmFails = 0;
      setConn("connected");
    } catch (e) {
      if (e.status === 401 || e.status === 403) {
        // 凭据已失效：静默清掉本地+sync 备份，面板回到未接入重新连接，不报错吓人
        await chrome.storage.local.set({ relayCredential: "" }).catch(() => {});
        warmFails = 0; setConn("off");
        return connState;
      }
      warmFails++;
      const backoff = Math.min(60000, 5000 * 2 ** (warmFails - 1));
      setConn("failed", e.message || "连接失败", Date.now() + backoff);
      // 静默退避重试（SW 存活期间）；SW 被杀后下次打开面板/唤醒再试
      warmRetryTimer = setTimeout(() => warmupClaude("retry"), backoff);
    } finally { warmPromise = null; }
    return connState;
  })();
  return warmPromise;
}
// service worker 唤醒（浏览器启动/扩展重载/闲置后首次事件）：
// 距上次预热超过 90 秒就预热一次，节流防频繁唤醒刷请求
ensureCredentials();
chrome.storage.session.get("dim14Warm").then(d => {
  if (d.dim14Warm) connState = d.dim14Warm;
  if (Date.now() - (connState.at || 0) > 90000) warmupClaude("sw-wake");
}).catch(() => warmupClaude("sw-wake"));

chrome.runtime.onInstalled.addListener(async () => {
  buildMenus();
  ensureCredentials();
  warmupClaude("installed", true);
  chrome.storage.local.setAccessLevel?.({ accessLevel: "TRUSTED_CONTEXTS" }).catch(() => {});
  // 更新后主动把新版 content script 注入所有已打开标签页，替换旧版界面，
  // 不等用户刷新页面（受限页注入失败静默跳过，打开时走侧边栏兜底）
  const tabs = await chrome.tabs.query({}).catch(() => []);
  for (const t of tabs) {
    if (t.id == null || !/^(https?|file):/.test(t.url || "")) continue;
    chrome.scripting.executeScript({ target: { tabId: t.id }, files: ["content.js"] })
      .catch(() => {});
  }
});
chrome.runtime.onStartup.addListener(() => {
  buildMenus();
  warmupClaude("startup", true); // 浏览器启动即预热
});

// 向 tab 发消息；content script 未就绪先注入；受限页回退 Chrome 侧边栏
async function sendToTab(tab, msg, fallbackTask) {
  if (tab?.id == null) return false;
  try {
    // 版本握手：旧版 content script 无 ping 应答或版本不一致，先注入新版替换再发消息
    let ver = null;
    try { ver = (await chrome.tabs.sendMessage(tab.id, { type: "dim14-ping" }))?.version; }
    catch {}
    if (ver !== VERSION)
      await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ["content.js"] });
    await chrome.tabs.sendMessage(tab.id, msg);
    return true;
  } catch {
    try {
      if (fallbackTask)
        await chrome.storage.session.set({ pendingTask: { ...fallbackTask, ts: Date.now() } });
      await chrome.sidePanel.open({ tabId: tab.id });
    } catch { chrome.runtime.openOptionsPage(); }
    return false;
  }
}
const openPanel = (tab, task) =>
  sendToTab(tab, { type: "dim14-task", ...task },
    { imageUrl: task.imageUrl, imageRef: task.imageRef,
      categoryId: task.categoryId, run: task.run });

// 截图前先藏面板，避免把自己截进去
async function capture(tab) {
  await sendToTab(tab, { type: "dim14-pre-capture" });
  await new Promise(r => setTimeout(r, 80));
  try {
    return await chrome.tabs.captureVisibleTab(tab.windowId, { format: "png" });
  } finally {
    // 成功时由后续 task/crop 消息恢复显示；失败才在此恢复
  }
}
async function screenshotCrop(tab) {
  let dataUrl;
  try { dataUrl = await capture(tab); }
  catch { await sendToTab(tab, { type: "dim14-restore" }); return; }
  await sendToTab(tab, { type: "dim14-crop", dataUrl },
    { imageRef: dataUrl, categoryId: "full", run: false });
}
async function screenshotViewport(tab) {
  let dataUrl;
  try { dataUrl = await capture(tab); }
  catch { await sendToTab(tab, { type: "dim14-restore" }); return; }
  await openPanel(tab, { imageRef: dataUrl, categoryId: "full", run: false }); // 只载入，与框选一致
}

chrome.contextMenus.onClicked.addListener((info, tab) => {
  const id = String(info.menuItemId);
  if ((id || "").startsWith("dim14-cat-"))
    openPanel(tab, { imageUrl: info.srcUrl, categoryId: id.slice(10) });
  else if (id === "dim14-crop") screenshotCrop(tab);
  else if (id === "dim14-viewport") screenshotViewport(tab);
  else if (id === "dim14-open") sendToTab(tab, { type: "dim14-open" });
});
chrome.action.onClicked.addListener(tab => sendToTab(tab, { type: "dim14-open" }));

async function relayPost(path, body, credential) {
  const r = await fetch(RELAY_URL + path, {
    method: "POST",
    headers: { "content-type": "application/json",
      ...(credential ? { authorization: "Bearer " + credential } : {}) },
    body: JSON.stringify(body || {})
  });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(d.error || ("请求失败 " + r.status));
  return d;
}

// 面板设置状态：只回状态与偏好，不回任何凭据值
async function panelSettings() {
  await ensureCredentials();
  const st = await getSettings();
  return {
    backend: st.backend,
    ready: st.backend === "api" ? !!(st.apiKey && st.apiModel)
      : st.backend === "chatgpt" ? !!st.chatgpt : !!st.relayCredential,
    claudeConnected: !!st.relayCredential,
    claudeConn: connState.state,
    chatgptConnected: !!st.chatgpt,
    chatgptEmail: st.chatgpt?.email || "",
    apiBaseUrl: st.apiBaseUrl, apiModel: st.apiModel, apiKeySet: !!st.apiKey,
    customTarget: st.customTarget, customDims: st.customDims || [],
    dblRightClick: st.dblRightClick
  };
}

let genDimBusy = false;
const OPS = {
  async panelSettings() { return panelSettings(); },
  async warmupClaude() {
    // 面板打开即触发预热（不阻塞打开，状态经 dim14-conn 广播）
    warmupClaude("panel-open");
    return { conn: connState };
  },
  async setBackend({ backend }) {
    await chrome.storage.local.set({ backend });
    if (backend === "muse") warmupClaude("backend-switch");
    else if (connState.state !== "off") setConn("off");
    return panelSettings();
  },
  async saveCustomTarget({ customTarget }) {
    await chrome.storage.local.set({ customTarget: String(customTarget || "") });
    return panelSettings();
  },
  async generateCustomDim({ keyword }) {
    const kw = String(keyword || "").trim();
    if (!kw) throw new Error("先填关键词，如：发型");
    if (kw.length > 8) throw new Error("关键词太长，控制在 8 个字内，如：发型");
    const st = await getSettings();
    const dims = st.customDims || [];
    if (dims.some(d => d.name === kw)) throw new Error(`「${kw}」维度已存在`);
    if (dims.length >= 10) throw new Error("自定义维度最多 10 个，先删一个再加");
    const ready = st.backend === "api" ? !!(st.apiKey && st.apiModel)
      : st.backend === "chatgpt" ? !!st.chatgpt : !!st.relayCredential;
    if (!ready) throw new Error("还没接入，先在下面完成接入再生成");
    if (genDimBusy) throw new Error("正在生成中，稍等一下");
    genDimBusy = true;
    try {
      const constraint = await generateDimensionConstraint(kw);
      const dim = { id: "custom-" + Date.now().toString(36), name: kw, constraint };
      await chrome.storage.local.set({ customDims: [...dims, dim] });
      return { ...(await panelSettings()), dim };
    } finally { genDimBusy = false; }
  },
  async deleteCustomDim({ id }) {
    const st = await getSettings();
    await chrome.storage.local.set({
      customDims: (st.customDims || []).filter(d => d.id !== id) });
    const shared = await loadShared();
    if (shared.categoryId === id)
      await setShared({ categoryId: "full" });
    return panelSettings();
  },
  async saveApi({ apiBaseUrl, apiKey, apiModel }) {
    const st = await getSettings();
    await chrome.storage.local.set({ backend: "api", apiBaseUrl,
      apiKey: apiKey || st.apiKey, apiModel });
    return panelSettings();
  },
  async claudeSetupStart({ sdkToken }) {
    const s = await relayPost("/setup/start", { sdkToken });
    return { setupId: s.setupId };
  },
  async claudeSendOtp({ setupId, contact }) {
    const d = await relayPost("/setup/send-otp", { setupId, contact });
    return { msg: d.msg || "验证码已发送" };
  },
  async claudeConfirm({ setupId, code }) {
    const d = await relayPost("/setup/confirm", { setupId, code });
    await chrome.storage.local.set({ backend: "muse", relayCredential: d.credential });
    warmupClaude("just-connected", true);
    return panelSettings();
  },
  async claudeDisconnect() {
    const st = await getSettings();
    try { await relayPost("/disconnect", {}, st.relayCredential); } catch {}
    await chrome.storage.local.set({ relayCredential: "" });
    clearTimeout(warmRetryTimer); warmFails = 0; setConn("off");
    return panelSettings();
  },
  async chatgptLogin() {
    await startChatgptLogin();
    return panelSettings();
  },
  async chatgptDisconnect() {
    await disconnectChatgpt();
    return panelSettings();
  },
  async getConfig() {
    const st = await getSettings();
    return { config: { panelPos: st.panelPos,
      dblRightClick: st.dblRightClick, resultH: st.resultH } };
  },
  async savePanel({ panelPos, dblRightClick, resultH }) {
    // 旧版 panelMode 字段直接忽略：只剩悬浮窗一种形态
    const patch = {};
    if (panelPos) patch.panelPos = panelPos;
    if (dblRightClick !== undefined) patch.dblRightClick = !!dblRightClick;
    if (resultH !== undefined)
      patch.resultH = Math.min(320, Math.max(66, Math.round(resultH) || 66));
    await chrome.storage.local.set(patch); // 广播由 storage.onChanged 统一发
    return {};
  },
  async getSharedState() { return { state: await loadShared() }; },
  async setSharedState(patch) {
    const { imageRef, categoryId, resultText, error, busy, status, view } = patch || {};
    const clean = {};
    if (imageRef !== undefined) clean.imageRef = imageRef;
    if (categoryId) clean.categoryId = categoryId;
    if (resultText !== undefined) clean.resultText = resultText;
    if (error !== undefined) clean.error = error;
    if (busy !== undefined) clean.busy = !!busy;
    if (status !== undefined) clean.status = status;
    if (view === "main" || view === "settings") clean.view = view;
    // 任一标签页清除/取消（busy 置 false）都要真正中断进行中的请求，
    // 否则僵尸请求占着中转串行队列，下一次点击排队零反馈。
    if (busy === false) cancelActiveRun();
    return { state: await setShared(clean) };
  },
  async resetState() {
    // 手动兜底：强制复位连接/队列/busy（中断进行中请求释放中转队列），
    // 不清图片/结果，不动登录凭据。
    cancelActiveRun();
    warmupClaude("reset", true);
    return { state: await setShared({ busy: false,
      status: "状态已重置，可重新点开始反推。", error: "" }) };
  },
  async cancelAnalyze() {
    cancelActiveRun();
    return { state: await setShared({ busy: false, status: "",
      error: "已取消，可重新点开始反推。" }) };
  },
  async saveHistory({ categoryId, text, ts, image }) {
    if (!text?.trim()) return {};
    const st = await getSettings();
    const entry = { categoryId, text, ts: ts || Date.now(),
      image: typeof image === "string" && image.length < 900000 ? image : "" };
    const history = [entry, ...(st.history || [])
      .filter(h => !(h.text === entry.text && h.categoryId === entry.categoryId))]
      .slice(0, 10); // 默认 10 条，超了自动淘汰最旧
    await chrome.storage.local.set({ history });
    return { history };
  },
  async getHistory() {
    const st = await getSettings();
    return { history: (st.history || []).slice(0, 10) };
  },
  async screenshotCrop(_args, sender) {
    const tab = sender?.tab ||
      (await chrome.tabs.query({ active: true, currentWindow: true }))[0];
    if (tab) await screenshotCrop(tab);
    return {};
  },
  async screenshotViewport(_args, sender) {
    const tab = sender?.tab ||
      (await chrome.tabs.query({ active: true, currentWindow: true }))[0];
    if (tab) await screenshotViewport(tab);
    return {};
  },
  async openTokens() {
    await chrome.tabs.create({ url: "https://gadgets.muse.ai/settings/sdk-tokens" });
    return {};
  }
};

chrome.runtime.onMessage.addListener((m, sender, sendResponse) => {
  if (m?.type === "openOptions") { chrome.runtime.openOptionsPage(); return; }
  if (m?.type === "backendStatus") {
    panelSettings().then(st => sendResponse({ ready: st.ready })).catch(() => sendResponse({ ready: false }));
    return true;
  }
  if (m?.type === "panelOp" && OPS[m.op]) {
    OPS[m.op](m.args || {}, sender)
      .then(d => sendResponse({ ok: true, ...d }))
      .catch(e => sendResponse({ ok: false, error: e.message }));
    return true;
  }
  if (m?.type === "siwcCallback") {
    handleCallback(m.params)
      .then(rec => sendResponse({ ok: true, email: rec.email }))
      .catch(e => sendResponse({ ok: false, error: e.message }));
    return true;
  }
});

// 进行中的分析（全局一份，与共享状态一致）：可取消、新请求顶掉旧请求。
let activeRun = null; // {id, controller}
let runSeq = 0;
function cancelActiveRun() {
  if (activeRun) { activeRun.controller.abort(); activeRun = null; }
}

chrome.runtime.onConnect.addListener(port => {
  if (port.name !== "dim14-panel") return;
  let myRunId = 0;
  port.onDisconnect.addListener(() => {
    // 关面板/清除断开端口 = 取消分析并真正中断请求，释放中转队列
    if (activeRun && activeRun.id === myRunId) cancelActiveRun();
  });
  port.onMessage.addListener(async m => {
    if (m?.type === "cancel") {
      if (activeRun && activeRun.id === myRunId) {
        cancelActiveRun();
        await setShared({ busy: false, status: "",
          error: "已取消，可重新点开始反推。" });
      }
      try { port.postMessage({ type: "error", message: "已取消", code: "cancelled" }); } catch {}
      return;
    }
    if (m?.type !== "analyze") return;
    if (!m.imageRef?.startsWith("data:") && !/^https?:/.test(m.imageRef || "")) {
      const message = "这张图取不到，右键页面空白处用「截图反推」试试";
      await setShared({ resultText: "", error: message, busy: false, status: "" });
      try { port.postMessage({ type: "error", message }); } catch {}
      return;
    }
    cancelActiveRun(); // 新点击顶掉旧请求，第二次点击必定真正发出
    const controller = new AbortController();
    const id = ++runSeq;
    myRunId = id;
    activeRun = { id, controller };
    const isCurrent = () => activeRun && activeRun.id === id;
    await setShared({ imageRef: m.imageRef, categoryId: m.categoryId,
      resultText: "", error: "", busy: true,
      status: "正在连接…", busySince: Date.now() });
    let lastPub = 0, lastStatus = "";
    try {
      // 未预热好先等连接（面板打开时已在预热则等同一条，不重复建连）；
      // 预热失败也继续发，分析链路自带重连重试，不被预热挡死。
      const st0 = await getSettings().catch(() => null);
      if (st0?.backend === "muse" && st0.relayCredential &&
          !(connState.state === "connected" &&
            Date.now() - connState.at < 60000)) {
        try { port.postMessage({ type: "status", message: "正在连接 Muse…" }); } catch {}
        await warmupClaude("analyze");
        if (!isCurrent()) return;
      }
      const text = await analyze({
        imageRef: m.imageRef, categoryId: m.categoryId,
        lang: m.lang,
        signal: controller.signal,
        onStatus: msg => {
          if (!isCurrent()) return;
          try { port.postMessage({ type: "status", message: msg }); } catch {}
          if (msg !== lastStatus) { lastStatus = msg;
            setShared({ status: msg, busy: true }).catch(() => {}); }
        },
        onDelta: t => {
          if (!isCurrent()) return;
          try { port.postMessage({ type: "delta", text: t }); } catch {}
          const now = Date.now();
          if (now - lastPub > 150) { lastPub = now;
            setShared({ resultText: t, busy: true,
              status: "正在生成提示词…" }).catch(() => {}); }
        }
      });
      if (!isCurrent()) return;
      activeRun = null;
      await setShared({ resultText: text, error: "", busy: false, status: "" });
      try { port.postMessage({ type: "done", text }); } catch {}
    } catch (e) {
      if (!isCurrent()) return; // 已被取消/顶掉，共享状态由取消方负责
      activeRun = null;
      await setShared({ resultText: "", error: e.message, busy: false, status: "" });
      try { port.postMessage({ type: "error", message: e.message, code: e.code || "" }); } catch {}
    }
  });
});
