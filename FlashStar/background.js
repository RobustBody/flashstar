/* ============================================================
 * FlashStar·闪电星 - 浏览器收藏夹整理工具
 * Copyright (c) 2026 RobustBody
 * Project: https://github.com/RobustBody
 * ============================================================ */

/* ===========================================================
   后台：工具栏图标入口 + 书签 API 代理
   -----------------------------------------------------------
   v4.0 精简：移除「设为新标签页」接管、alarms 保活、接管诊断日志。
   新标签页不再被本扩展接管，完全由浏览器原生行为决定。
   =========================================================== */
const PAGE = "FlashStar.html";
const EXT_PAGE_URL = chrome.runtime.getURL(PAGE);

/* 点击工具栏图标：在新标签页打开管理界面 */
chrome.action.onClicked.addListener(() => {
  chrome.tabs.create({ url: EXT_PAGE_URL, active: true });
});

/* ---------------- 书签 API 代理 ----------------
   部分内核只把 chrome.bookmarks 暴露给 service worker，
   扩展页面里没有该 API。页面通过消息请这里代办，读写行为保持一致。 */
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (!message || message.__bmCall !== true) return false;
  const method = message.method;
  const fn = chrome.bookmarks && chrome.bookmarks[method];
  if (typeof fn !== "function") {
    sendResponse({ error: "当前内核未提供 bookmarks." + method });
    return false;
  }
  let settled = false;
  const reply = (payload) => {
    if (settled) return;
    settled = true;
    sendResponse(payload);
  };
  try {
    const ret = fn.apply(chrome.bookmarks, (message.args || []).concat([(result) => {
      const lastError = chrome.runtime.lastError;
      if (lastError) reply({ error: lastError.message || String(lastError) });
      else reply({ result });
    }]));
    if (ret && typeof ret.then === "function") {
      ret.then(result => reply({ result }), err => reply({ error: String(err && err.message || err) }));
    }
  } catch (e) {
    reply({ error: String(e && e.message || e) });
  }
  return true; // 异步响应
});
