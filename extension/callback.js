document.getElementById("mark").innerHTML =
  ["#ff7a59","#f96a6b","#f2597f","#e94f8a","#d94f9e","#c452b4","#a95ac6","#7c5cff"]
  .map((c,i)=>`<i style="background:${c};height:${8+i*2}px"></i>`).join("");
const params = Object.fromEntries(new URLSearchParams(location.search));
chrome.runtime.sendMessage({ type: "siwcCallback", params }).then(r => {
  if (r?.ok) {
    document.getElementById("t").textContent = "✓ 已登录 ChatGPT";
    document.getElementById("m").textContent =
      (r.email ? r.email + " · " : "") + "回到任意网页，右键图片或点工具栏图标即可拆解。本页可关闭。";
  } else {
    document.getElementById("t").textContent = "登录未完成";
    document.getElementById("m").textContent = r?.error || "未知错误，请回设置页重试。";
  }
}).catch(e => {
  document.getElementById("t").textContent = "登录未完成";
  document.getElementById("m").textContent = e.message;
});
