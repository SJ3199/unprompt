// 「登录 ChatGPT」模式：官方 Sign in with ChatGPT（SIWC）动态注册路线。
// 依据 developers.openai.com/siwc/token-sharing-open-source（2026-12-29 核实）：
// - 首次 client_id=dynamic_agent_client + agent_name_hint + ext_agent_host_id，
//   PKCE S256，回调固定 http://127.0.0.1:1455/auth/callback；
// - 插件不能监听端口，登录期间挂 declarativeNetRequest session 规则，
//   把跳往 loopback 的导航在浏览器内改写到插件 callback.html，完事删规则；
// - token 只存插件本地（storage.local + TRUSTED_CONTEXTS），直连
//   auth.openai.com / api.openai.com，绝不经任何中转服务器；
// - 推理 POST /v1/responses，store:false + stream:true，instructions 代替 system。
const AUTH = "https://auth.openai.com/api/accounts/authorize";
const TOKEN_URL = "https://auth.openai.com/api/accounts/oauth/token";
const REDIRECT = "http://127.0.0.1:1455/auth/callback";
const SCOPE = "openid profile email offline_access resource.invoke chatgpt.tokens.use.direct";
const RULE_ID = 145501;

const b64url = buf => btoa(String.fromCharCode(...new Uint8Array(buf)))
  .replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const rand = n => b64url(crypto.getRandomValues(new Uint8Array(n)).buffer);

export async function getChatgpt() {
  const d = await chrome.storage.local.get({ chatgpt: null, chatgptHostId: "" });
  return d;
}

export async function startChatgptLogin() {
  const { chatgpt, chatgptHostId } = await getChatgpt();
  const hostId = chatgptHostId || ("urn:uuid:" + crypto.randomUUID());
  const verifier = rand(48), state = rand(24), nonce = rand(24);
  const challenge = b64url(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier)));
  const issued = chatgpt?.clientId || "";
  await chrome.storage.local.set({ chatgptHostId: hostId });
  await chrome.storage.session.set({
    siwcPending: { verifier, state, nonce, issuedClientId: issued, ts: Date.now() }
  });
  // loopback 回调截获规则（仅登录期间存在）
  await chrome.declarativeNetRequest.updateSessionRules({
    removeRuleIds: [RULE_ID],
    addRules: [{
      id: RULE_ID, priority: 1,
      action: { type: "redirect", redirect: {
        regexSubstitution: chrome.runtime.getURL("callback.html") + "?\\1" } },
      condition: {
        regexFilter: "^http://127\\.0\\.0\\.1:1455/auth/callback\\?(.*)$",
        resourceTypes: ["main_frame"] }
    }]
  });
  const p = new URLSearchParams({
    client_id: issued || "dynamic_agent_client",
    ext_agent_host_id: hostId,
    response_type: "code",
    redirect_uri: REDIRECT,
    scope: SCOPE,
    resource: "https://api.openai.com/v1",
    state, nonce,
    code_challenge_method: "S256",
    code_challenge: challenge
  });
  if (!issued) p.set("agent_name_hint", "Unprompt");
  if (chatgpt?.idToken) p.set("id_token_hint", chatgpt.idToken);
  await chrome.tabs.create({ url: AUTH + "?" + p.toString() });
}

async function clearRule() {
  try { await chrome.declarativeNetRequest.updateSessionRules({ removeRuleIds: [RULE_ID] }); } catch {}
}

function decodeJwt(t) {
  const part = t.split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
  return JSON.parse(atob(part.padEnd(Math.ceil(part.length / 4) * 4, "=")));
}

// JWKS 验签（RS256）+ iss/aud/exp/nonce 校验
async function verifyIdToken(idToken, aud, nonce) {
  const [h, p, s] = idToken.split(".");
  const header = JSON.parse(atob(h.replace(/-/g, "+").replace(/_/g, "/")));
  const jwks = await (await fetch("https://auth.openai.com/.well-known/jwks.json")).json();
  const jwk = jwks.keys.find(k => k.kid === header.kid);
  if (!jwk) throw new Error("ID token 签名密钥未知");
  const key = await crypto.subtle.importKey("jwk", jwk,
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["verify"]);
  const sig = Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), c => c.charCodeAt(0));
  const ok = await crypto.subtle.verify("RSASSA-PKCS1-v1_5", key, sig,
    new TextEncoder().encode(h + "." + p));
  if (!ok) throw new Error("ID token 验签失败");
  const claims = decodeJwt(idToken);
  if (claims.iss !== "https://auth.openai.com") throw new Error("ID token issuer 不符");
  if (claims.aud !== aud) throw new Error("ID token audience 不符");
  if (claims.exp * 1000 < Date.now()) throw new Error("ID token 已过期");
  if (nonce && claims.nonce !== nonce) throw new Error("ID token nonce 不符");
  return claims;
}

export async function handleCallback(params) {
  await clearRule();
  const { siwcPending } = await chrome.storage.session.get("siwcPending");
  if (!siwcPending) throw new Error("登录会话已失效，请重新点「Continue with ChatGPT」");
  if (params.state !== siwcPending.state) throw new Error("state 校验失败，已中止登录");
  if (params.error) throw new Error(params.error === "access_denied"
    ? "你取消了授权，或账号未开通 ChatGPT 套餐用量（需 Plus/Pro）" : "授权失败：" + params.error);
  const clientId = params.client_id || siwcPending.issuedClientId;
  if (!clientId || clientId === "dynamic_agent_client")
    throw new Error("注册未完成：回调未返回签发 client_id");
  if (siwcPending.issuedClientId && params.client_id && params.client_id !== siwcPending.issuedClientId)
    throw new Error("回调 client_id 与已注册账号不一致，已拒绝");
  const body = new URLSearchParams({
    grant_type: "authorization_code",
    client_id: clientId,
    code: params.code,
    code_verifier: siwcPending.verifier,
    redirect_uri: REDIRECT,
    resource: "https://api.openai.com/v1"
  });
  const r = await fetch(TOKEN_URL, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body
  });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error("换取 token 失败：" + (d.error_description || d.error || r.status) +
    "（Free 账号不支持套餐用量，需 Plus/Pro）");
  const scopes = (d.scope || "").split(/\s+/).filter(Boolean);
  if (!scopes.includes("chatgpt.tokens.use.direct"))
    throw new Error("授权未包含 ChatGPT 套餐用量权限（需 Plus/Pro 并在授权页同意）");
  const claims = await verifyIdToken(d.id_token, clientId, siwcPending.nonce);
  await chrome.storage.session.remove("siwcPending");
  const record = {
    clientId, email: claims.email || "", subject: claims.sub,
    idToken: d.id_token, accessToken: d.access_token, refreshToken: d.refresh_token,
    expiresAt: Date.now() + (d.expires_in || 3600) * 1000, scopes, model: ""
  };
  await chrome.storage.local.set({ chatgpt: record, backend: "chatgpt" });
  // 拉模型目录选默认模型（visibility=list 第一项）
  try {
    const models = await listChatgptModels(record.accessToken);
    if (models.length) { record.model = models[0].slug; await chrome.storage.local.set({ chatgpt: record }); }
  } catch {}
  return record;
}

export async function listChatgptModels(accessToken) {
  const r = await fetch("https://api.openai.com/v1/models",
    { headers: { authorization: "Bearer " + accessToken } });
  if (!r.ok) throw new Error("模型列表失败 " + r.status);
  const d = await r.json();
  return (d.models || []).filter(m => m.visibility === "list")
    .map(m => ({ slug: m.slug, name: m.display_name || m.slug }));
}

let refreshing = null;
export async function freshAccessToken() {
  const { chatgpt } = await getChatgpt();
  if (!chatgpt?.accessToken) throw new Error("尚未登录 ChatGPT：打开设置点「Continue with ChatGPT」（需 Plus/Pro）。");
  if (chatgpt.expiresAt - Date.now() > 120e3) return chatgpt;
  refreshing ??= (async () => {
    const body = new URLSearchParams({
      grant_type: "refresh_token",
      client_id: chatgpt.clientId,
      refresh_token: chatgpt.refreshToken,
      resource: "https://api.openai.com/v1"
    });
    const r = await fetch(TOKEN_URL, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body
    });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error("ChatGPT 登录已过期，请重新登录。");
    const next = { ...chatgpt,
      accessToken: d.access_token,
      refreshToken: d.refresh_token || chatgpt.refreshToken,
      idToken: d.id_token || chatgpt.idToken,
      expiresAt: Date.now() + (d.expires_in || 3600) * 1000 };
    await chrome.storage.local.set({ chatgpt: next });
    return next;
  })().finally(() => { refreshing = null; });
  return refreshing;
}

export async function analyzeChatgpt({ system, user, imageRef, onDelta, signal }) {
  const rec = await freshAccessToken();
  const model = rec.model || "gpt-5.2";
  const r = await fetch("https://api.openai.com/v1/responses", {
    method: "POST", signal,
    headers: { "content-type": "application/json", authorization: "Bearer " + rec.accessToken },
    body: JSON.stringify({
      model, store: false, stream: true,
      instructions: system,
      input: [{ role: "user", content: imageRef ? [
        { type: "input_text", text: user },
        { type: "input_image", image_url: imageRef }
      ] : [{ type: "input_text", text: user }] }]
    })
  });
  if (!r.ok) {
    const raw = await r.text().catch(() => "");
    let msg = "";
    try { msg = JSON.parse(raw).error?.message || ""; } catch {}
    if (r.status === 429 || /usage_limit/.test(raw))
      msg = "ChatGPT 套餐额度已用满（与 ChatGPT/Codex 共享窗口），稍后再试或换接入方式。";
    throw new Error(msg || ("ChatGPT 请求失败 " + r.status));
  }
  const reader = r.body.getReader(), dec = new TextDecoder();
  let buf = "", out = "", completed = false;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    let i;
    while ((i = buf.indexOf("\n")) >= 0) {
      const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
      if (!line.startsWith("data:")) continue;
      const d = line.slice(5).trim();
      if (!d || d === "[DONE]") continue;
      let ev; try { ev = JSON.parse(d); } catch { continue; }
      if (ev.type === "response.output_text.delta") { out += ev.delta || ""; onDelta?.(out); }
      else if (ev.type === "response.completed") completed = true;
      else if (ev.type === "response.failed") {
        const code = ev.response?.error?.code || "";
        throw new Error(/usage_limit|usage_unavailable/.test(code)
          ? "ChatGPT 套餐额度已用满（与 ChatGPT/Codex 共享窗口），稍后再试或换接入方式。"
          : "ChatGPT 分析失败：" + (ev.response?.error?.message || code));
      }
    }
  }
  if (!completed && !out) throw new Error("ChatGPT 响应中断，请再点一次。");
  return out.trim();
}

export async function disconnectChatgpt() {
  await clearRule();
  await chrome.storage.local.set({ chatgpt: null });
}
