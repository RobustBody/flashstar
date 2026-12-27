/* ============================================================
 * FlashStar·闪电星 - 浏览器收藏夹整理工具
 * Copyright (c) 2026 RobustBody
 * Project: https://github.com/RobustBody
 * ============================================================ */

const data = {
  // 初始为空：页面打开时会自动从浏览器收藏夹读取真实数据。
  folders: [],
  bookmarks: [],
  rootOrder: []   // 顶层（根目录视图）下文件夹+收藏的混合顺序；子目录顺序挂在各 folder.childOrder 上
};

/* ============================================================
   子节点混合顺序：每个目录用一份 [folderId | bookmarkId, ...] 记录
   文件夹与收藏交叉排列的先后顺序。folder.childOrder / data.rootOrder。
   normalizeOrder 是安全网：任何遗漏维护的地方都能自动补齐，保证顺序表
   始终覆盖当前实际子节点（新增追加到末尾、删除移除、其余保持）。
   ============================================================ */
const ROOT_ORDER_KEY = "__ROOT__";
function getOrderArr(folderId) {
  if (folderId === null || folderId === undefined) {
    if (!Array.isArray(data.rootOrder)) data.rootOrder = [];
    return data.rootOrder;
  }
  const hit = findFolder(folderId);
  if (!hit) return null;
  if (!Array.isArray(hit.folder.childOrder)) hit.folder.childOrder = [];
  return hit.folder.childOrder;
}
/** 安全网：让每个目录的顺序数组覆盖其全部实际子节点（文件夹在前追加 + 收藏在后追加，已有顺序不变） */
function normalizeOrder() {
  const allFolderIds = new Set();
  const walk = list => (list || []).forEach(f => { allFolderIds.add(f.id); walk(f.children); });
  walk(data.folders);
  const ensure = (folderId, actualIds) => {
    const arr = getOrderArr(folderId);
    if (!arr) return;
    const present = new Set(arr);
    const kept = arr.filter(id => actualIds.has(id));      // 移除已删除的
    actualIds.forEach(id => { if (!present.has(id)) kept.push(id); }); // 追加新增的
    if (folderId === null || folderId === undefined) data.rootOrder = kept;
    else {
      const hit = findFolder(folderId);
      if (hit) hit.folder.childOrder = kept;
    }
  };
  // 顶层
  const rootActual = new Set();
  data.folders.forEach(f => rootActual.add(f.id));
  data.bookmarks.filter(b => b.folderId === null || b.folderId === undefined).forEach(b => rootActual.add(b.id));
  ensure(null, rootActual);
  // 每个文件夹
  const walkEnsure = list => (list || []).forEach(f => {
    const actual = new Set();
    (f.children || []).forEach(c => actual.add(c.id));
    data.bookmarks.filter(b => b.folderId === f.id).forEach(b => actual.add(b.id));
    ensure(f.id, actual);
    walkEnsure(f.children);
  });
  walkEnsure(data.folders);
}
/** 把某子节点 id 插入目标目录顺序中的 beforeId 之前/之后；同目录重排先移除再插入 */
function orderPlace(folderId, id, beforeId, before) {
  const arr = getOrderArr(folderId);
  if (!arr) return;
  const clean = arr.filter(x => x !== id);
  let idx = beforeId ? clean.indexOf(beforeId) : -1;
  if (idx < 0) idx = clean.length;
  clean.splice(before ? idx : idx + 1, 0, id);
  if (folderId === null || folderId === undefined) data.rootOrder = clean;
  else { const hit = findFolder(folderId); if (hit) hit.folder.childOrder = clean; }
}
/* ============================================================
   浏览器收藏夹同步层（Manifest V3 / chrome.bookmarks）
   ------------------------------------------------------------
   - 扩展环境：打开页面自动读取浏览器收藏夹；所有改动差异同步写回。
   - 内部 id 与 Chrome id 分离：内部 id 稳定，现有业务逻辑无需改动。
   - 管理范围：浏览器「其他收藏夹」根节点下的全部内容。
   - 直接双击 HTML（非扩展环境）：自动回退 localStorage。
   ============================================================ */
const BM_DIRECT = (typeof chrome !== "undefined" && chrome.bookmarks) ? chrome.bookmarks : null;

/**
 * 部分浏览器内核只把 bookmarks 权限暴露给后台 service worker，
 * 扩展页面里 chrome.bookmarks 是 undefined。此时经后台代理调用，
 * 页面侧用法保持不变（bmCall 照旧）。
 */
function createBmProxy() {
  const methods = ["getTree", "get", "getChildren", "getSubTree", "search",
    "create", "update", "move", "remove", "removeTree"];
  const proxy = {};
  methods.forEach(method => {
    proxy[method] = function (...args) {
      const cb = typeof args[args.length - 1] === "function" ? args.pop() : null;
      const task = chrome.runtime.sendMessage({ __bmCall: true, method, args })
        .then(res => {
          if (!res) throw new Error("后台无响应");
          if (res.error) throw new Error(res.error);
          return res.result;
        });
      if (cb) task.then(r => cb(r), () => cb(undefined));
      return task;
    };
  });
  return proxy;
}

const BM = BM_DIRECT || (typeof chrome !== "undefined" && chrome.runtime && chrome.runtime.id ? createBmProxy() : null);
const IS_EXTENSION = !!BM;

/* 版本号唯一来源：manifest.json。扩展环境读到后写入标题与角标；
   双击 HTML 读不到 manifest，标题不带版本号、角标保持为空（由 CSS 隐藏） */
if (IS_EXTENSION && chrome.runtime.getManifest && chrome.runtime.getManifest().version) {
  const APP_VERSION = chrome.runtime.getManifest().version;
  document.title = `FlashStar·闪电星 - 浏览器收藏夹整理工具 v${APP_VERSION}`;
  const badgeEl = document.querySelector(".badge");
  if (badgeEl) badgeEl.textContent = `v${APP_VERSION}`;
  const settingVersionEl = document.getElementById("settingVersion");
  if (settingVersionEl) settingVersionEl.textContent = `v${APP_VERSION}`;
}

/**
 * 图标方案：优先用彩色 Emoji，当前内核渲染不了时才回退内联 SVG。
 * 检测方式：离屏 canvas 分别绘制一个 Emoji 和一个必然显示为豆腐块的未定义字符，
 * 像素有内容且与豆腐块不同，就认定该内核的 Emoji 字形可用。
 */
const ICON_EMOJI = {
  book: "📖",
  folder: "📁",
  folderVirtual: "🗂️",
  home: "🏠",
  globe: "🌐",
  pin: "📌",
  pinOff: "📌",
  search: "🔍"
  // searchClear 无合适 Emoji，保持 SVG（iconHtml 会在无 Emoji 映射时回退）
};
/* 内联 SVG 作为回退：不依赖系统字体，兼容未内置彩色 Emoji 字体的内核 */
const ICONS = {
  book: `<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="#2f80ed" d="M4 4h11a3 3 0 0 1 3 3v13H7a3 3 0 0 1-3-3z"/><path fill="#fff" d="M8 8h7v2H8zm0 4h7v2H8z"/></svg>`,
  folder: `<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="#f5b301" d="M2 6.5A1.5 1.5 0 0 1 3.5 5h5.2l1.8 2h10A1.5 1.5 0 0 1 22 8.5v9a1.5 1.5 0 0 1-1.5 1.5h-17A1.5 1.5 0 0 1 2 17.5z"/><path fill="#ffd257" d="M2 9.5h20v8A1.5 1.5 0 0 1 20.5 19h-17A1.5 1.5 0 0 1 2 17.5z"/></svg>`,
  folderVirtual: `<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="#6c8ebf" d="M3 5h6l2 2h10v12H3z"/><path fill="#9bb6d6" d="M3 9h18v10H3z"/></svg>`,
  home: `<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="#e67e22" d="M12 2 2 11h3v9h6v-6h2v6h6v-9h3z"/></svg>`,
  globe: `<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9" fill="#e8edf3" stroke="#9aa7b4" stroke-width="1.4"/><path d="M3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18" fill="none" stroke="#9aa7b4" stroke-width="1.2"/></svg>`,
  pin: `<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="#e74c3c" d="M9 2h6l-1 6 4 4v2H6v-2l4-4z"/><path d="M12 14v8" stroke="#c0392b" stroke-width="2" stroke-linecap="round"/></svg>`,
  pinOff: `<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="#9aa7b4" d="M9 2h6l-1 6 4 4v2H6v-2l4-4z"/><path d="M12 14v8" stroke="#7f8c8d" stroke-width="2" stroke-linecap="round"/></svg>`,
  search: `<svg viewBox="0 0 24 24"><defs><linearGradient id="bmSrch" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#8ec9ff"/><stop offset="1" stop-color="#4a9df0"/></linearGradient></defs><circle cx="10.5" cy="10.5" r="6.3" fill="none" stroke="url(#bmSrch)" stroke-width="2.4"/><circle cx="10.5" cy="10.5" r="6.3" fill="none" stroke="#2f6db5" stroke-width="3.8" opacity="0.25"/><path d="M15.6 15.6 21 21" stroke="#5a6b7d" stroke-width="3.6" stroke-linecap="round"/><path d="M15.6 15.6 20.4 20.4" stroke="#8a97a5" stroke-width="2" stroke-linecap="round"/></svg>`,
  searchClear: `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 5 19 19M19 5 5 19" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/></svg>`
};
/** 检测当前内核能否在页面默认字体栈下渲染出彩色 Emoji */
function detectEmojiSupport() {
  try {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 32;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) return false;
    // 页面默认字体栈（与 body 一致），不额外指定 Emoji 字体
    const pageFont = getComputedStyle(document.body).fontFamily || "sans-serif";
    ctx.clearRect(0, 0, 32, 32);
    ctx.font = "20px " + pageFont;
    ctx.textBaseline = "top";
    ctx.fillText("🔴", 2, 2); // 纯色红圆：彩色 Emoji 有大量彩色像素，单色符号/方块几乎没有
    const d = ctx.getImageData(0, 0, 32, 32).data;
    let colored = 0;
    for (let i = 0; i < d.length; i += 4) {
      if (d[i + 3] > 8) {
        const mx = Math.max(d[i], d[i + 1], d[i + 2]);
        const mn = Math.min(d[i], d[i + 1], d[i + 2]);
        if (mx - mn > 24) colored++;
      }
    }
    return colored >= 12;
  } catch (e) { return false; } // 内核不支持 canvas / getImageData 时回退 SVG
}
const USE_EMOJI = detectEmojiSupport();
document.documentElement.classList.add(USE_EMOJI ? "emoji-icons" : "svg-icons");

/** 统一取图标内容：有 Emoji 映射且内核支持则返回字符，否则返回内联 SVG */
function iconHtml(name) {
  return (USE_EMOJI && ICON_EMOJI[name]) || ICONS[name];
}
function folderIcon(virtual) { return iconHtml(virtual ? "folderVirtual" : "folder"); }

// 搜索框图标统一由脚本注入（Emoji 优先，清除按钮无 Emoji 映射则回退 SVG）
const searchIconEl = document.querySelector(".head-search .search-icon");
if (searchIconEl) searchIconEl.innerHTML = iconHtml("search");
const searchClearEl = document.getElementById("searchClear");
if (searchClearEl) searchClearEl.innerHTML = iconHtml("searchClear");

/**
 * 统一调用 chrome.bookmarks：同时兼容 Promise 版和旧内核的 callback 版。
 * 部分内核即使修好了写入，也可能只走 callback，直接用 await 会拿不到结果。
 */
function bmCall(method, ...args) {
  return new Promise((resolve, reject) => {
    let settled = false;
    const done = value => { if (!settled) { settled = true; clearTimeout(timer); resolve(value); } };
    const fail = err => { if (!settled) { settled = true; clearTimeout(timer); reject(err); } };
    // 定时器先于接口调用建立：即使回调同步触发，也能立即清除，不会空转 4 秒
    const timer = setTimeout(() => fail(new Error("timeout")), 4000);
    let ret;
    try {
      ret = BM[method](...args, (result) => {
        const lastError = (typeof chrome !== "undefined" && chrome.runtime && chrome.runtime.lastError) || null;
        if (lastError) fail(new Error(lastError.message || String(lastError)));
        else done(result);
      });
    } catch (e) { fail(e); return; }
    if (ret && typeof ret.then === "function") ret.then(done, fail);
  });
}

const internalToChrome = new Map(); // 内部 id -> Chrome 书签节点 id
const chromeToInternal = new Map(); // Chrome id -> 内部 id
const ROOT_LABELS = { bar: "收藏夹栏", other: "其他收藏夹", mobile: "移动收藏夹" };
const ROOT_ORDER = ["bar", "other", "mobile"];
/** 内置根目录别名当前限定为三组（中英文标题）：
 *    收藏夹栏 / 收藏栏 / 书签栏                      → bar
 *    其它收藏 / 其他收藏夹 / 其他书签                → other
 *    手机收藏夹 / 移动收藏夹 / 移动设备书签           → mobile
 *  英文别名是同一批浏览器的英文界面标题，避免英文版根节点漏判；界面提示一律中性，不点名浏览器。 */
const ROOT_ALIASES = {
  bar:    ["收藏夹栏", "收藏栏", "书签栏", "favorites bar", "bookmarks bar"],
  other:  ["其它收藏", "其他收藏", "其他收藏夹", "其它收藏夹", "其他书签", "其它书签", "other favorites", "other bookmarks"],
  mobile: ["手机收藏夹", "移动收藏夹", "移动设备书签", "mobile favorites", "mobile bookmarks"]
};
/** 标题（去首尾空白、忽略大小写）精确命中内置根类型，否则 null；导入与浏览器根识别共用 */
function rootTypeFromTitle(title) {
  const t = String(title || "").trim().toLowerCase();
  if (!t) return null;
  for (const type of ROOT_ORDER) {
    if (ROOT_ALIASES[type].includes(t)) return type;
  }
  return null;
}
/** 归一化根目录类型：标题（精确别名）→ folderType → id 兜底。
 *  各浏览器根 id 不统一（Chromium内核默认为 1/2/3，但各浏览器登录账号后的根id不固定），故以标题为主、id 仅作兜底。 */
function rootTypeOf(root) {
  const titleType = rootTypeFromTitle(root.title || root.name);
  if (titleType) return titleType;
  // 兼容旧缓存中保存的类型名（bookmark_bar / synced）
  const ft = root.folderType === "bookmark_bar" ? "bar"
           : root.folderType === "synced" ? "mobile"
           : root.folderType;
  if (ft === "bar" || ft === "other" || ft === "mobile") return ft;
  // 标题无法识别时才用 id 兜底（标准 Chromium 布局）
  const id = String(root.id != null ? root.id : (root.chromeId != null ? root.chromeId : ""));
  if (id === "1") return "bar";
  if (id === "2") return "other";
  if (id === "3") return "mobile";
  return "custom";
}
let browserRoots = [];              // 浏览器内置根目录元数据
let ROOT_CHROME_ID = null;          // 新建顶层内容时默认落到「其他收藏夹」
let browserSnapshot = null;         // 上次成功同步时的结构快照（用于 diff）
let syncing = false;                // 同步进行中，忽略浏览器事件回环
let selfSyncUntil = 0;              // 自己写回后的一小段时间内忽略事件回环
let syncSeq = 0;                    // 同步序号，避免旧结果覆盖新状态
let syncQueue = Promise.resolve();  // 串行化同步，避免连续操作竞态
let bookmarkWriteSupported = true;  // 运行时探测：部分浏览器不提供可用的书签写入接口
const LOCAL_EDIT_KEY = "bookmark-manager:local-edit:v1"; // 不支持写回时，把整理结果暂存在页面本地
const CACHE_KEY = "bookmark-manager:cache:v1";           // 上次读取结果，用于新标签页秒开
const PROBE_KEY = "bookmark-manager:write-probe:v1";     // 写入能力探测结果缓存（仅当前标签页会话有效）
const CURRENT_FOLDER_KEY = "bookmark-manager:current-folder:v2"; // 记住用户上次打开的目录
let lastSyncError = "";                                  // 最近一次同步失败的原始信息，供诊断面板显示

const ICON_STORAGE_KEY = "bookmark-manager:icon-map:v1";
const GRID_COLS_KEY = "bookmark-manager:grid-cols:v1";     // 网格列数记忆（默认 4）
let iconMap = {};                   // url -> 导入时保留的 ICON（Chrome 书签节点不支持自定义图标）

function loadIconMap() {
  try { iconMap = JSON.parse(localStorage.getItem(ICON_STORAGE_KEY) || "{}") || {}; }
  catch (e) { iconMap = {}; }
  // 清理历史版本遗留的外链 ICON，避免旧数据继续触发外部请求
  let cleaned = false;
  for (const url of Object.keys(iconMap)) {
    const safe = safeIcon(iconMap[url]);
    if (safe !== iconMap[url]) { delete iconMap[url]; cleaned = true; }
  }
  if (cleaned) persistIconMap();
}
function persistIconMap() {
  try { localStorage.setItem(ICON_STORAGE_KEY, JSON.stringify(iconMap)); } catch (e) { /* 忽略 */ }
}

/* ---- 上次读取结果缓存：新标签页先用缓存秒开，再异步读浏览器 ---- */
function saveCache() {
  try {
    localStorage.setItem(CACHE_KEY, JSON.stringify({
      folders: data.folders,
      bookmarks: data.bookmarks,
      rootOrder: data.rootOrder, // 顶层混合顺序（子目录顺序挂在各自 folder.childOrder 上，随 folders 一起序列化）
      browserRoots: browserRoots, // 一并缓存根目录元数据，供缓存帧确定默认打开的「收藏夹栏」
      savedAt: Date.now()
    }));
  } catch (e) { /* 存储满或不可用时忽略 */ }
}
function readCache() {
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    if (!raw) return null;
    const obj = JSON.parse(raw);
    if (!obj || !Array.isArray(obj.folders) || !Array.isArray(obj.bookmarks)) return null;
    return obj;
  } catch (e) { return null; }
}
function readProbeCache() {
  try {
    const raw = sessionStorage.getItem(PROBE_KEY);
    if (!raw) return null;
    const rec = JSON.parse(raw);
    if (!rec || typeof rec.ok !== "boolean") return null;
    return rec; // 会话级缓存：关闭标签页后失效，下次打开重新探测
  } catch (e) { return null; }
}
function writeProbeCache(ok) {
  try {
    sessionStorage.setItem(PROBE_KEY, JSON.stringify({ ok, at: Date.now() }));
  } catch (e) { /* 忽略 */ }
}
function chromeIdOf(internalId) {
  return internalToChrome.get(internalId) || internalId;
}
function isVirtualRoot(id) {
  const hit = findFolder(id);
  return !!(hit && hit.folder.virtualRoot);
}
function defaultRootInternalId() {
  if (!IS_EXTENSION || !browserRoots.length) return null;
  const r = browserRoots.find(x => x.folderType === "other") || browserRoots[0];
  return r ? r.internalId : null;
}
/** 默认打开的文件夹：优先「收藏夹栏」，缺失时退回「其他收藏夹」/第一个根目录 */
function defaultOpenFolderId() {
  if (!IS_EXTENSION || !browserRoots.length) return null;
  const r = browserRoots.find(x => x.folderType === "bar")
    || browserRoots.find(x => x.folderType === "other")
    || browserRoots[0];
  return r ? r.internalId : null;
}
/** 初始打开目录：优先用户上次打开的（且仍存在），否则退回默认「收藏夹栏」 */
function initialOpenFolderId(saved = readSavedCurrentFolder()) {
  if (saved === undefined) return defaultOpenFolderId();
  if (saved === null) return null;                 // 用户上次停在根目录
  return findFolder(saved) ? saved : defaultOpenFolderId(); // 目录已不存在则回默认
}

/** 初始化只展开当前目录所在的顶级根（默认即「收藏夹栏」），其他顶级根保持折叠 */
function expandInitialTree(openFolderId) {
  const roots = document.querySelectorAll("#treeRoot > .tree-node");
  const targetId = openFolderId || defaultOpenFolderId();
  roots.forEach(topNode => {
    const match = Array.from(topNode.querySelectorAll(".tree-row"))
      .some(r => r.dataset.id === targetId);
    if (match) topNode.classList.add("expanded");
  });
}
/** 扩展里页面根目录统一映射到「其他收藏夹」，避免数据落到顶层 */
function effectiveTargetId(targetId) {
  if (targetId === null || targetId === undefined) {
    return defaultRootInternalId() || targetId;
  }
  return targetId;
}
function snapshotNow() {
  return JSON.parse(JSON.stringify({ folders: data.folders, bookmarks: data.bookmarks, rootOrder: data.rootOrder }));
}

/** parentInternalId -> [childInternalIds]（文件夹+收藏混合顺序；无 childOrder 时回退文件夹在前收藏在后） */
function buildChildOrder(folders, bookmarks, rootOrder) {
  const map = new Map();
  const ensure = key => { if (!map.has(key)) map.set(key, []); return map.get(key); };
  // 收集每个目录下实际存在的子节点，保证顺序表不遗漏
  const actual = new Map();
  const addActual = (parentId, id) => {
    if (!actual.has(parentId)) actual.set(parentId, new Set());
    actual.get(parentId).add(id);
  };
  folders.forEach(f => addActual(null, f.id));
  const walkActual = list => list.forEach(f => {
    (f.children || []).forEach(c => addActual(f.id, c.id));
    walkActual(f.children || []);
  });
  walkActual(folders);
  bookmarks.forEach(b => addActual(b.folderId, b.id));

  // 按 key 找到 folder 的 childOrder（顶层用 rootOrder）
  const orderOf = parentId => {
    if (parentId === null || parentId === undefined) return Array.isArray(rootOrder) ? rootOrder : null;
    let found = null;
    const walk = list => { for (const f of list) { if (f.id === parentId) { found = f; return; } walk(f.children || []); if (found) return; } };
    walk(folders);
    return found && Array.isArray(found.childOrder) ? found.childOrder : null;
  };

  actual.forEach((ids, parentId) => {
    const arr = ensure(parentId);
    const saved = (orderOf(parentId) || []).filter(id => ids.has(id)); // 只保留仍存在的
    saved.forEach(id => arr.push(id));
    ids.forEach(id => { if (!arr.includes(id)) arr.push(id); });        // 补齐遗漏（末尾）
  });
  // 确保顶层 key 一定存在（即使为空），供同步逻辑使用
  ensure(null);
  return map;
}

/** 从浏览器读取书签树，转换为页面 data 结构（包含全部内置根目录） */
async function readBrowserBookmarks() {
  const tree = await bmCall("getTree");
  const roots = (tree[0] && tree[0].children) || [];
  // 部分内核在内置目录被清空后，getTree 不再返回空目录；用上次读到的元数据补齐，
  // 避免「手机收藏夹」等内容被清空后整个目录从界面上消失。
  const knownRoots = new Map(browserRoots.map(r => [r.folderType, r]));
  ROOT_ORDER.forEach(type => {
    if (roots.some(r => rootTypeOf(r) === type)) return;
    const known = knownRoots.get(type);
    if (known && known.chromeId != null) {
      roots.push({ id: known.chromeId, title: known.name, folderType: type, children: [] });
    }
  });

  // 固定顺序：收藏夹栏 → 其他收藏夹 → 移动收藏夹；未知根目录排最后
  const ordered = [];
  ROOT_ORDER.forEach(type => {
    const r = roots.find(n => rootTypeOf(n) === type);
    if (r) ordered.push(r);
  });
  roots.forEach(r => { if (!ordered.includes(r)) ordered.push(r); });

  internalToChrome.clear();
  chromeToInternal.clear();
  browserRoots = [];
  const folders = [], bookmarks = [];

  ordered.forEach(root => {
    const type = rootTypeOf(root);
    const internalId = "__ROOT__" + root.id;
    // 显示名一律用浏览器原始标题；ROOT_LABELS 仅作标题缺失时的兜底。
    // 归类靠 rootTypeOf(root.title) 的别名表，与显示名无关，故显示差异不影响导入映射。
    const name = root.title || ROOT_LABELS[type] || "收藏夹";
    browserRoots.push({ internalId, chromeId: root.id, name, folderType: type });
    internalToChrome.set(internalId, root.id);
    chromeToInternal.set(root.id, internalId);
    if (type === "other" || root.id === "2") ROOT_CHROME_ID = root.id;

    const virtual = { id: internalId, name, children: [], childOrder: [], virtualRoot: true };
    folders.push(virtual);

    const mapNode = (node, id) => {
      internalToChrome.set(id, node.id);
      chromeToInternal.set(node.id, id);
    };
    const walk = (nodes, folderId, outFolders, parentObj) => {
      // 按浏览器原始顺序记录该目录下文件夹+收藏的混合顺序（直接挂到正在构建的父对象上）
      const orderArr = nodes.map(n => n.id);
      if (parentObj) parentObj.childOrder = orderArr.slice();
      nodes.forEach(node => {
        if (node.url === undefined) {
          mapNode(node, node.id);
          const f = { id: node.id, name: node.title || "未命名文件夹", children: [], childOrder: [] };
          outFolders.push(f);
          walk(node.children || [], node.id, f.children, f);
        }
      });
      nodes.forEach(node => {
        if (node.url !== undefined) {
          mapNode(node, node.id);
          bookmarks.push({
            id: node.id,
            name: node.title || node.url,
            url: node.url,
            folderId,
            icon: iconMap[node.url] || ""
          });
        }
      });
    };
    walk(root.children || [], internalId, virtual.children, virtual);
  });

  if (!ROOT_CHROME_ID && browserRoots.length) ROOT_CHROME_ID = browserRoots[0].chromeId;
  const rootOrder = data.rootOrder; // 顶层混合顺序沿用当前 data.rootOrder；各目录原始顺序由 walk 写入对应父对象的 childOrder
  return { folders, bookmarks, rootOrder };
}

/** 重新读取浏览器收藏夹并渲染 */
async function reloadFromBrowser() {
  const { folders, bookmarks, rootOrder } = await readBrowserBookmarks();
  data.folders = folders;
  data.bookmarks = bookmarks;
  data.rootOrder = Array.isArray(rootOrder) ? rootOrder : [];
  normalizeOrder(); // 安全网：补齐任何遗漏的顺序项
  browserSnapshot = snapshotNow();
  saveCache(); // 供下次新标签页秒开
  updateSidebarTitle(); // 用浏览器真实标题刷新侧栏目录名
  // 外部改动才刷新：若当前目录已被删掉则回到根目录，但保留用户的多选状态
  if (currentFolderId !== null && !findFolder(currentFolderId)) currentFolderId = null;
  renderTree();
  renderBookmarks();
  // 已知不可写（缓存命中）时直接显示只读状态，避免先闪“已读取浏览器收藏夹”再改成“仅本地保存”
  const probe = readProbeCache();
  if (probe && probe.ok === false) {
    applyReadOnlyUI();
  } else {
    setSaveState("已读取浏览器收藏夹 · " + fmtTime(new Date()), "ok");
  }
}

/** 移动收藏夹保底：部分浏览器内核在 synced 根被清空到 0 时会把根从书签树整个摘除，
 *  之后 Chrome 书签 API 无法再向它写入（create/move/update/get 全部报
 *  "Can't find parent bookmark for id."），用户再也无法往移动收藏夹新增内容。
 *  为保证根目录常驻，清空前先在 data 里补一条占位收藏（chrome://newtab/）。
 *  仅在「快照里该根曾有内容（说明浏览器确实存在此根）且当前 data 已清空」时补，
 *  避免在本就没有移动根的内核（如无同步账号）里插入必然失败的写入。 */
const MOBILE_KEEPER_NAME = "chrome://newtab/";
const MOBILE_KEEPER_URL = "chrome://newtab/";
function ensureMobileRootKeeper(snap) {
  const mob = browserRoots.find(r => r.folderType === "mobile");
  if (!mob || mob.chromeId == null) return false;
  const rootInternalId = mob.internalId;
  //  Snap 中该根是否有内容（含直属收藏与子文件夹内的收藏）——判断浏览器里根是否真实存在
  const snapRootHit = (snap.folders || []).find(f => f.id === rootInternalId);
  const snapHasContent = !!snapRootHit && (
    (snapRootHit.children && snapRootHit.children.length > 0)
    || (snap.bookmarks || []).some(b => b.folderId === rootInternalId || isFolderInTree(b.folderId, snapRootHit, snap.folders))
  );
  if (!snapHasContent) return false;
  // 当前 data 中该根下（含子文件夹）是否还有收藏/文件夹
  const curRoot = findFolder(rootInternalId);
  const curHasContent = !!curRoot && (
    (curRoot.folder.children && curRoot.folder.children.length > 0)
    || data.bookmarks.some(b => b.folderId === rootInternalId || isFolderInTree(b.folderId, curRoot.folder, data.folders))
  );
  if (curHasContent) return false;
  // 根将被清空：补一条占位，让差异同步只删除旧内容、不会把根删空
  const id = genId(collectAllIds(), "bm");
  data.bookmarks.push({ id, name: MOBILE_KEEPER_NAME, url: MOBILE_KEEPER_URL, folderId: rootInternalId, icon: "" });
  const arr = getOrderArr(rootInternalId) || [];
  arr.push(id);
  return true;
}
/** folderId 是否属于 rootFolder 的子孙文件夹（不含自身） */
function isFolderInTree(folderId, rootFolder, allFolders) {
  if (!folderId || !rootFolder) return false;
  const walk = (list) => {
    for (const f of list || []) {
      if (f.id === folderId) return true;
      if (f.children && walk(f.children)) return true;
    }
    return false;
  };
  return walk(rootFolder.children);
}

/** 差异同步：把内存 data 写回浏览器收藏夹 */
async function syncToBrowser() {
  if (!BM) return;
  if (!bookmarkWriteSupported) { persistLocalEdit(); return; } // 已判定不可写：不再调用浏览器写入接口
  const seq = ++syncSeq;
  syncing = true;
  selfSyncUntil = Date.now() + 1500; // 忽略自己写回触发的 onCreated/onChanged 等事件
  // 基线工作副本：同步中途失败时，把已成功落地的节点并入它，避免下次重复创建/删除
  const snap = JSON.parse(JSON.stringify(browserSnapshot || { folders: [], bookmarks: [], rootOrder: [] }));
  const snapFindFolder = (list, id) => {
    for (const f of list || []) {
      if (f.id === id) return f;
      const hit = snapFindFolder(f.children, id);
      if (hit) return hit;
    }
    return null;
  };
  const snapOrderArr = parentId => {
    if (!parentId) {
      if (!Array.isArray(snap.rootOrder)) snap.rootOrder = [];
      return snap.rootOrder;
    }
    const f = snapFindFolder(snap.folders, parentId);
    return f ? (Array.isArray(f.childOrder) ? f.childOrder : (f.childOrder = [])) : null;
  };
  const snapRemoveFolder = (list, id) => {
    for (let i = 0; i < list.length; i++) {
      if (list[i].id === id) { list.splice(i, 1); return true; }
      if (snapRemoveFolder(list[i].children || [], id)) return true;
    }
    return false;
  };
  try { ensureMobileRootKeeper(snap); } catch (e) { console.warn("[mobile keeper] 保底失败", e); }

  const oldById = new Map(), oldParentOf = new Map();
  const indexOld = (list, parentId) => list.forEach(f => {
    oldById.set(f.id, { kind: "folder", item: f });
    oldParentOf.set(f.id, parentId);
    indexOld(f.children || [], f.id);
  });
  snap.bookmarks.forEach(b => { oldById.set(b.id, { kind: "bm", item: b }); oldParentOf.set(b.id, b.folderId); });
  indexOld(snap.folders, null);

  const newById = new Map(), newParentOf = new Map();
  const indexNew = (list, parentId) => list.forEach(f => {
    newById.set(f.id, { kind: "folder", item: f });
    newParentOf.set(f.id, parentId);
    indexNew(f.children || [], f.id);
  });
  data.bookmarks.forEach(b => { newById.set(b.id, { kind: "bm", item: b }); newParentOf.set(b.id, b.folderId); });
  indexNew(data.folders, null);

  try {
    // ① 改名 / 改链接
    for (const [id, cur] of newById) {
      const old = oldById.get(id);
      if (!old) continue;
      if (cur.kind === "folder" && cur.item.virtualRoot) continue; // 浏览器内置根目录不可改名
      const changes = {};
      if (old.item.name !== cur.item.name) changes.title = cur.item.name;
      if (cur.kind === "bm" && old.item.url !== cur.item.url) {
        changes.url = cur.item.url;
        const oldIcon = iconMap[old.item.url];
        if (oldIcon) { iconMap[cur.item.url] = oldIcon; delete iconMap[old.item.url]; }
      }
      if (Object.keys(changes).length) await bmCall("update", chromeIdOf(id), changes);
    }

    // ② 新建（父节点先建）
    const created = new Set();
    const createNode = async (id) => {
      if (created.has(id)) return;
      const cur = newById.get(id);
      const p = newParentOf.get(id);
      if (p !== null && p !== undefined && newById.has(p) && !oldById.has(p)) await createNode(p);
      const details = {
        parentId: (p === null || p === undefined) ? ROOT_CHROME_ID : chromeIdOf(p),
        title: cur.item.name
      };
      if (cur.kind === "bm") details.url = cur.item.url;
      const node = await bmCall("create", details);
      internalToChrome.set(id, node.id);
      chromeToInternal.set(node.id, id);
      created.add(id);
      // 已成功创建，立即并入基线副本：失败后下次同步不再重复创建
      const pFolder = p ? snapFindFolder(snap.folders, p) : null;
      if (cur.kind === "bm") snap.bookmarks.push(Object.assign({}, cur.item));
      else {
        const fCopy = Object.assign({}, cur.item, { children: [], childOrder: [] });
        if (pFolder) pFolder.children.push(fCopy);
        else snap.folders.push(fCopy);
      }
      const snapOrder = snapOrderArr(p);
      if (snapOrder && snapOrder.indexOf(id) < 0) snapOrder.push(id);
      if (cur.kind === "bm" && cur.item.icon) iconMap[cur.item.url] = cur.item.icon;
    };
    for (const id of newById.keys()) {
      if (!oldById.has(id)) await createNode(id);
    }

    // ③ 移动 / 排序（先移走保留节点，再删除旧文件夹，避免误删）
    const oldOrder = buildChildOrder(snap.folders, snap.bookmarks, snap.rootOrder);
    const newOrder = buildChildOrder(data.folders, data.bookmarks, data.rootOrder);
    for (const [parentInternal, childIds] of newOrder) {
      const oldList = oldOrder.get(parentInternal) || [];
      const parentChrome = parentInternal === null ? ROOT_CHROME_ID : chromeIdOf(parentInternal);
      for (let i = 0; i < childIds.length; i++) {
        const id = childIds[i];
        const curNode = newById.get(id);
        if (curNode && curNode.item.virtualRoot) continue; // 根目录不可移动
        const oldIdx = oldList.indexOf(id);
        const parentChanged = oldParentOf.get(id) !== parentInternal;
        const indexChanged = oldIdx !== -1 && oldIdx !== i;
        if (parentChanged || indexChanged) {
          await bmCall("move", chromeIdOf(id), { parentId: parentChrome, index: i });
        }
      }
    }

    // ④ 删除（快照有、当前没有）
    for (const [id, old] of oldById) {
      if (newById.has(id)) continue;
      if (old.item.virtualRoot) continue; // 浏览器内置根目录不可删除
      const cid = chromeIdOf(id);
      try {
        if (old.kind === "folder") await bmCall("removeTree", cid);
        else await bmCall("remove", cid);
      } catch (err) { /* 已被级联删除或节点失效 */ }
      internalToChrome.delete(id);
      chromeToInternal.delete(cid);
      // 已处理删除，立即从基线副本移除：失败后下次同步不再重复删除
      if (old.kind === "folder") snapRemoveFolder(snap.folders, id);
      else {
        const bi = snap.bookmarks.findIndex(x => x.id === id);
        if (bi >= 0) snap.bookmarks.splice(bi, 1);
      }
      const so = snapOrderArr(oldParentOf.get(id));
      if (so) {
        const si = so.indexOf(id);
        if (si >= 0) so.splice(si, 1);
      }
    }

    if (seq === syncSeq) {
      browserSnapshot = snapshotNow();
      persistIconMap();
      setSaveState("已同步到浏览器收藏夹 · " + fmtTime(new Date()), "ok");
    }
  } catch (err) {
    console.warn("[bookmarks sync] 同步失败", err);
    const msg = err && err.message ? err.message : "未知错误";
    lastSyncError = msg;
    // 此代码针对无法同步收藏夹的浏览器：写入接口不可用时切换为本地整理模式，不再反复报错
    if (/Bookmark id is invalid/i.test(msg)) {
      writeProbeCache(false); // 记住结论，避免每次打开都再试一次
      persistLocalEdit();
      enterLocalEditMode("Bookmark id is invalid");
      browserSnapshot = snapshotNow();
    } else {
      browserSnapshot = snap; // 保留已成功落地的部分，未成功项下次仍会重试
      setSaveState("同步到浏览器收藏夹失败：" + msg, "error");
    }
  } finally {
    syncing = false;
  }
}

/** 浏览器中手动改动书签时自动重新读取（编辑中不打断） */
let externalReloadTimer = null;
function scheduleExternalReload() {
  if (!bookmarkWriteSupported) return; // 本地整理模式：不要用浏览器数据覆盖本地修改
  if (syncing || Date.now() < selfSyncUntil) return;
  clearTimeout(externalReloadTimer);
  let tries = 0;
  // 拖拽进行中不重建卡片 DOM，否则飞入/淡出的源卡影子会被新节点替换回原位；
  // 等拖拽结束后补一次刷新，最多延后 2 秒以免异常状态下数据长期不更新
  const tryReload = () => {
    if (dragData && tries++ < 10) {
      externalReloadTimer = setTimeout(tryReload, 200);
      return;
    }
    if (document.querySelector(".inline-input")) return;
    reloadFromBrowser().catch(err => console.warn("[bookmarks] 重新读取失败", err));
  };
  externalReloadTimer = setTimeout(tryReload, 400);
}
if (BM) {
  ["onCreated", "onChanged", "onRemoved", "onMoved"].forEach(ev => {
    if (BM[ev] && typeof BM[ev].addListener === "function") BM[ev].addListener(scheduleExternalReload);
  });
}

/* ---------- 状态 ---------- */
let pendingRenderWhileDragging = false; // 拖拽中被拦下的重绘请求，结束时补一次
const ROOT_ID = "__ROOT__";   // 左侧"根目录"行的 DOM id；数据层仍用 null 表示根目录
let currentFolderId = null;   // 当前选中的文件夹 id（null = 根"收藏夹"）
let gridCols = 4;             // 网格列数（行数不限制，全部渲染）
let multiSelectMode = false;  // 多选模式
let searchKeyword = "";       // 当前目录搜索关键词（名称 / URL / 文件夹名）
const selectedKeys = new Set(); // 选中项：bm:<id> / folder:<id>
let selectionAnchor = null;     // Shift 范围选择的锚点项 key（普通点击更新）
let focusedBookmarkId = null;   // 单击卡片空白选中的单个收藏 id（独立于多选勾选，供 Ctrl+C/V 使用）

/** 选中项 key */
function itemKey(type, id) { return type + ":" + id; }
function clearSelection() { selectedKeys.clear(); selectionAnchor = null; }
/** 退出多选模式：关闭开关并清空勾选，批量操作成功后调用。 */
function exitMultiSelect() {
  multiSelectMode = false;
  clearSelection();
  const tg = $("#multiToggle");
  if (tg) tg.checked = false;
}

/**
 * 复选框点击统一处理（click 事件才带 shiftKey，change 事件不带）。
 * - 普通点击：按当前勾选状态增删该项，并把它设为新锚点；
 * - Shift 点击：若锚点有效，把锚点到当前项之间所有项设为当前勾选状态，锚点保持不变。
 * @param {HTMLInputElement} check 复选框
 * @param {MouseEvent} e click 事件
 */
function onItemCheckClick(check, e) {
  e.stopPropagation();
  const key = check.dataset.key;
  if (e.shiftKey && selectionAnchor && selectionAnchor !== key) {
    const keys = currentItems().map(it => itemKey(it.kind, it.data.id));
    const a = keys.indexOf(selectionAnchor);
    const b = keys.indexOf(key);
    if (a >= 0 && b >= 0) {
      const lo = Math.min(a, b), hi = Math.max(a, b);
      for (let i = lo; i <= hi; i++) {
        if (check.checked) selectedKeys.add(keys[i]);
        else selectedKeys.delete(keys[i]);
      }
      syncSelectionUI();
      return;
    }
  }
  // 普通点击（或锚点失效时降级）：按勾选状态处理，并更新锚点
  if (check.checked) selectedKeys.add(key);
  else selectedKeys.delete(key);
  selectionAnchor = key;
  syncSelectionUI();
}

/* ---------- 工具函数 ---------- */
const $ = (sel) => document.querySelector(sel);

/** HTML 文本转义（用于弹窗里拼接用户数据）：& < > " ' ` 全覆盖，& 必须最先替换 */
function escHtml(s) {
  return String(s)
    .replace(/&/g, "&amp;").replace(/</g, "&lt;")
    .replace(/>/g, "&gt;").replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;").replace(/`/g, "&#96;");
}

/** 根据 folderId 在树中查找文件夹对象，返回 { folder, path } 或 null */
function findFolder(id, list = data.folders, path = []) {
  for (const f of list) {
    const curPath = [...path, f.name];
    if (f.id === id) return { folder: f, path: curPath };
    if (f.children && f.children.length) {
      const hit = findFolder(id, f.children, curPath);
      if (hit) return hit;
    }
  }
  return null;
}

/** 返回从根到该文件夹的祖先链 [{id, name}]（含自身）；根目录/null 返回空数组 */
function findFolderChain(id, list = data.folders, chain = []) {
  for (const f of list) {
    const next = [...chain, { id: f.id, name: f.name }];
    if (f.id === id) return next;
    if (f.children && f.children.length) {
      const hit = findFolderChain(id, f.children, next);
      if (hit) return hit;
    }
  }
  return null;
}

/** 渲染可点击面包屑：祖先为按钮可点返回，当前级为普通文本不可点。
 *  用 createElement/textContent 构建，避免文件夹名含 HTML 时注入。 */
function renderBreadcrumb(folderId) {
  const box = $("#currentFolderPath");
  if (!box) return;
  box.replaceChildren();
  const crumbs = [{ id: null, name: "收藏夹" }]; // 第一级固定为虚拟根
  if (folderId != null) {
    const chain = findFolderChain(folderId);
    if (chain) crumbs.push(...chain);
  }
  crumbs.forEach((crumb, i) => {
    if (i > 0) {
      const sep = document.createElement("span");
      sep.className = "crumb-sep";
      sep.textContent = "/";
      box.appendChild(sep);
    }
    const isCurrent = i === crumbs.length - 1;
    if (isCurrent) {
      const span = document.createElement("span");
      span.className = "crumb-current";
      span.textContent = crumb.name;
      box.appendChild(span);
    } else {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "crumb-link";
      btn.textContent = crumb.name;
      btn.title = "返回到「" + crumb.name + "」";
      btn.addEventListener("click", () => selectFolder(crumb.id));
      box.appendChild(btn);
    }
  });
}

/** 递归计算某文件夹下的收藏数量（含子文件夹） */
function countBookmarks(folderId) {
  let n = 0;
  const walk = (id) => {
    n += data.bookmarks.filter(b => b.folderId === id).length;
    const f = findFolder(id);
    if (f && f.folder.children) f.folder.children.forEach(c => walk(c.id));
  };
  walk(folderId);
  return n;
}

/* ============================================================
   本地持久化（localStorage）
   ------------------------------------------------------------
   存储内容：{ version, updatedAt, folders, bookmarks }
   - save()      ：改名/改链接/删除/拖拽归类/新增/导入 之后统一调用
                   （这些调用点在代码里本来就有，接上就能真正落盘）
   - loadState() ：启动时读取本地数据；没有就用空数据
   注意：同一台电脑 + 同一个浏览器 + 同一个文件路径才会读到同一份数据；
        清浏览器缓存 / 换浏览器 / 换目录 都会看不到已保存内容，
        重要数据请先用顶部「导出」备份成 .html。
   ============================================================ */
const STORAGE_KEY = "bookmark-manager:v2";
const LEGACY_STORAGE_KEY = "bookmark-manager:v1"; // 旧示例数据：初始化时清除，避免刷新后再次出现

/** 更新顶部保存状态文字（kind: "ok" | "error"） */
function setSaveState(text, kind) {
  const el = $("#saveState");
  if (!el) return;
  // 本地整理模式：成功提示补一句“仅本地”，避免误以为已同步到浏览器
  if (BM && !bookmarkWriteSupported && kind === "ok") {
    text += "（仅本地保存）";
    kind = "warn";
  }
  el.textContent = text;
  el.className = "save-state" + (kind ? " " + kind : "");
  el.title = text;
}

/** 时间显示成 HH:MM:SS */
function fmtTime(value) {
  const d = value instanceof Date ? value : new Date(value);
  if (isNaN(d.getTime())) return "";
  return d.toLocaleTimeString("zh-CN", { hour12: false });
}

/* ---------- 写回能力探测 + 本地整理模式（针对无法同步收藏夹的浏览器） ---------- */

/** 把当前整理结果暂存到页面本地，刷新后仍可继续查看（导出可备份） */
function persistLocalEdit() {
  try {
    localStorage.setItem(LOCAL_EDIT_KEY, JSON.stringify({
      savedAt: Date.now(),
      folders: data.folders,
      bookmarks: data.bookmarks,
      rootOrder: data.rootOrder
    }));
  } catch (e) { /* 存储不可用时忽略 */ }
}
function readLocalEdit() {
  try {
    const raw = localStorage.getItem(LOCAL_EDIT_KEY);
    if (!raw) return null;
    const obj = JSON.parse(raw);
    if (!obj || !Array.isArray(obj.folders) || !Array.isArray(obj.bookmarks)) return null;
    return obj;
  } catch (e) { return null; }
}
function clearLocalEdit() {
  try { localStorage.removeItem(LOCAL_EDIT_KEY); } catch (e) { /* 忽略 */ }
}

function showCompatBanner(text) {
  const banner = $("#compatBanner");
  if (!banner) return;
  if (text) $("#compatText").textContent = text;
  banner.hidden = false;
}
function hideCompatBanner() {
  const banner = $("#compatBanner");
  if (banner) banner.hidden = true;
}

/**
 * 运行时探测能否写入浏览器书签：新建一个临时文件夹再删除。
 * 此代码针对无法同步收藏夹的浏览器：部分内核的书签写入接口不可用，
 * 命中后切换到「本地整理模式」，避免每次操作都弹同步失败。
 */
async function probeBookmarkWrite() {
  if (!BM || !ROOT_CHROME_ID) return bookmarkWriteSupported;
  syncing = true;
  selfSyncUntil = Date.now() + 1500;
  let probeId = null;
  try {
    const node = await bmCall("create", { parentId: ROOT_CHROME_ID, title: "__bm_probe_" + Date.now() });
    probeId = node && node.id;
    if (!probeId) throw new Error("create 未返回节点");
    await bmCall("remove", probeId);
    bookmarkWriteSupported = true;
  } catch (e) {
    bookmarkWriteSupported = false;
    lastSyncError = String(e && e.message || e);
    if (probeId) { try { await bmCall("remove", probeId); } catch (e2) { /* 清理失败忽略 */ } }
  } finally {
    syncing = false;
    writeProbeCache(bookmarkWriteSupported);
  }
  return bookmarkWriteSupported;
}

/**
 * 不可写模式：套用兼容提示条 + 顶部状态栏。
 * init 首帧预判与探测完成后共用同一函数，确保文案完全一致、刷新不跳变。
 */
function applyReadOnlyUI(reason) {
  const local = readLocalEdit();
  if (local) {
    showCompatBanner("当前浏览器暂不支持扩展写入收藏夹。已载入本地整理副本（"
      + fmtTime(new Date(local.savedAt)) + " 保存），改动只留在本页，请用「导出」备份。");
    setSaveState("仅本地保存 · 已载入本地整理副本", "warn");
  } else {
    const tip = "当前浏览器的扩展书签写入接口暂不可用，改动只保存在本页，可点「导出备份」后在浏览器收藏夹管理器中导入。";
    showCompatBanner(reason ? (tip + "（" + reason + "）") : tip);
    setSaveState("仅本地保存 · 浏览器不支持写回收藏夹", "warn");
  }
}

/** 探测到不可写：提示并进入本地整理模式 */
function enterLocalEditMode(reason) {
  bookmarkWriteSupported = false;
  applyReadOnlyUI(reason);
}

/**
 * 新版浏览器可能修好了书签写入接口：手动重试探测。
 * 探测通过后，把当前页面里的整理结果（含本地修改）真正同步回浏览器。
 */
async function retryBrowserSync() {
  const btn = $("#compatRetry");
  if (btn) { btn.disabled = true; btn.textContent = "检测中…"; }
  setSaveState("正在检测浏览器写入能力…", "warn");

  const writable = await probeBookmarkWrite();
  if (!writable) {
    if (btn) { btn.disabled = false; btn.textContent = "重试同步"; }
    showCompatBanner("当前浏览器仍不支持扩展写入收藏夹，改动继续保存在本页，可用「导出备份」后手动导入。");
    setSaveState("仍无法写回浏览器收藏夹", "error");
    return false;
  }

  bookmarkWriteSupported = true;
  hideCompatBanner();
  // 写入能力在同一标签页会话内热恢复时，init 的只读分支可能把「本地副本」设成了同步基线；
  // 先按浏览器真实书签树重置基线，确保下面的同步能把副本完整写回，而不是判成无差异后清空副本。
  try {
    const real = await readBrowserBookmarks();
    browserSnapshot = {
      folders: real.folders,
      bookmarks: real.bookmarks,
      rootOrder: Array.isArray(real.rootOrder) ? real.rootOrder.slice() : []
    };
  } catch (e) { /* 读取失败则保留原基线，交由 syncToBrowser 报错 */ }
  await syncToBrowser();
  clearLocalEdit(); // 写回成功后才清理本地副本，失败时保留以便重试

  if (btn) { btn.disabled = false; btn.textContent = "重试同步"; }
  if (!bookmarkWriteSupported) return false; // 同步中被判定仍然不可写
  setSaveState("已重新连接浏览器同步 · " + fmtTime(new Date()), "ok");
  return true;
}


/* ============================================================
   备份与回退（IndexedDB，零权限、存本机、容量远大于 localStorage）
   ------------------------------------------------------------
   - 浏览器会话内首次打开页面自动存一条「全量备份」（刷新不重复存，关闭浏览器再开才存）；
   - 每次 save()（增删改/拖拽/导入/批量）自动存一条「增量快照」；
   - 「立即备份」手动存一条「全量备份」；
   - 「备份/回退」面板按时间线列出，任选一条回退：把浏览器当前状态作为
     diff 基线，将 data 恢复成该快照后调用 syncToBrowser() 真正写回浏览器。
   - 全部数据只存本机 IndexedDB，不联网、不上传；全量备份最多 50 条、增量快照最多 100 条，超出自动裁剪。
   ============================================================ */
const BACKUP_DB = "FlashStarBackup";
const BACKUP_STORE = "snaps";
const BACKUP_MAX_FULL = 50;  // 全量备份（kind=base）上限
const BACKUP_MAX_INCR = 100; // 增量快照（其余 kind）上限
const BACKUP_SESSION_KEY = "flashstar_full_backup_done"; // 会话内已做过首条全量备份的标记（刷新保留、关浏览器清除）
let backupDbPromise = null;

function backupOpen() {
  if (backupDbPromise) return backupDbPromise;
  backupDbPromise = new Promise((resolve, reject) => {
    try {
      const req = indexedDB.open(BACKUP_DB, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(BACKUP_STORE)) {
          const st = db.createObjectStore(BACKUP_STORE, { keyPath: "id" });
          st.createIndex("by_time", "at");
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error || new Error("打开备份库失败"));
    } catch (e) { reject(e); }
  }).catch(e => { backupDbPromise = null; throw e; });
  return backupDbPromise;
}

function backupTx(mode, fn) {
  return backupOpen().then(db => new Promise((resolve, reject) => {
    let result;
    const tx = db.transaction(BACKUP_STORE, mode);
    const store = tx.objectStore(BACKUP_STORE);
    try { result = fn(store); } catch (e) { reject(e); return; }
    tx.oncomplete = () => resolve(result && result.result !== undefined ? result.result : result);
    tx.onerror = () => reject(tx.error || new Error("备份操作失败"));
    tx.onabort = () => reject(tx.error || new Error("备份操作被中止"));
  }));
}

/** 写一条快照；返回其 id */
function backupAdd(rec) {
  return backupTx("readwrite", store => store.put(rec)).then(() => rec.id);
}
/** 列出全部快照（按时间倒序） */
function backupList() {
  return backupTx("readonly", store => {
    const idx = store.index("by_time");
    const req = idx.getAll();
    req.onsuccess = () => {}; // 结果由下面读取
    return req;
  }).then(rows => (rows || []).slice().reverse());
}
/** 删除单条 */
function backupDelete(id) {
  return backupTx("readwrite", store => store.delete(id));
}
/** 预览裁剪将删除哪些旧快照（不改动数据）。rows 时间倒序：新→旧，slice 从最旧一端取。
 *  只删「超出保留上限」的最旧部分；remainFull/remainIncr 为裁剪后各类实际剩余数（非上限常量）。
 *  返回 { full, incr, total, toDelete, remainFull, remainIncr }。 */
async function backupTrimPreview(keepFull = BACKUP_MAX_FULL, keepIncr = BACKUP_MAX_INCR) {
  const rows = await backupList();
  if (!rows || !rows.length) return { full: 0, incr: 0, total: 0, toDelete: [], remainFull: 0, remainIncr: 0 };
  const full = rows.filter(r => r.kind === "base");
  const incr = rows.filter(r => r.kind !== "base");
  const delFull = full.length > keepFull ? full.slice(keepFull) : [];
  const delIncr = incr.length > keepIncr ? incr.slice(keepIncr) : [];
  const toDelete = delFull.concat(delIncr);
  return {
    full: delFull.length, incr: delIncr.length, total: toDelete.length, toDelete,
    remainFull: full.length - delFull.length, remainIncr: incr.length - delIncr.length
  };
}

/** 删除指定快照（逐条，忽略单条失败） */
async function deleteSnapshots(toDelete) {
  for (const r of toDelete) {
    try { await backupDelete(r.id); } catch (e) { /* 忽略单条删除失败 */ }
  }
}

/** 按类型裁剪：全量备份保留最近 keepFull 条，增量快照保留最近 keepIncr 条。
 *  默认走常规上限；配额满导致写入失败时可传更小的数量做紧急裁剪以腾出空间。 */
async function backupTrim(keepFull = BACKUP_MAX_FULL, keepIncr = BACKUP_MAX_INCR) {
  const pv = await backupTrimPreview(keepFull, keepIncr);
  await deleteSnapshots(pv.toDelete);
}

/** 裁剪前询问用户：告知将删除的最旧回退点数量、以及其余保留的实际数量。确定返回 true，取消返回 false。
 *  urgent=true 表示紧急裁剪（保留数量更少），文案相应强调。
 *  没有可裁剪的快照时直接返回 true（无需打扰用户）。 */
async function confirmBackupTrim(keepFull, keepIncr, urgent) {
  const pv = await backupTrimPreview(keepFull, keepIncr);
  if (pv.total <= 0) return true;
  const parts = [];
  if (pv.full) parts.push(`<b>${pv.full}</b> 条全量备份`);
  if (pv.incr) parts.push(`<b>${pv.incr}</b> 条自动快照`);
  const scope = urgent ? "常规清理后仍空间不足，需要进一步清理" : "本机存储空间不足，需要清理旧快照";
  const ok = await askConfirm({
    title: "备份空间不足 · 清理旧快照确认",
    bodyHtml: `本次自动备份未能写入（${scope}）。<br><br>` +
      `继续前将删除 <b>${pv.total}</b> 条最旧的回退点：${parts.join("、")}。<br>` +
      `删除后这些旧状态将无法再回退；其余 <b>${pv.remainFull}</b> 条全量备份和 <b>${pv.remainIncr}</b> 条自动快照不受影响。<br><br>` +
      `确定要清理旧快照并继续备份吗？<span class="tip-note">取消则本次备份与操作都不执行。</span>`,
    confirmText: "清理并继续",
    danger: false
  });
  return ok;
}
/** 统计快照里的收藏/文件夹数量 */
function backupCount(snap) {
  let folders = 0, bookmarks = (snap.bookmarks || []).length;
  const walk = list => (list || []).forEach(f => { folders++; walk(f.children); });
  walk(snap.folders);
  return { folders, bookmarks };
}
/** 记录一条快照（label 为操作描述）。失败不打断主流程。
 *  返回 { ok, error } 供调用方判断备份是否成功（如删除确认提示）。 */
async function recordBackup(label, kind) {
  if (!recordBackup.enabled) return { ok: false, error: new Error("备份功能当前不可用") };
  try {
    const snap = snapshotNow();
    const counted = backupCount(snap);
    const rec = {
      id: "b" + Date.now().toString(36) + Math.random().toString(36).slice(2, 7),
      at: Date.now(),
      label: label || "自动备份",
      kind: kind || "auto",
      folders: snap.folders,
      bookmarks: snap.bookmarks,
      rootOrder: snap.rootOrder,
      iconMap: Object.assign({}, iconMap),
      counts: counted
    };
    try {
      await backupAdd(rec);
    } catch (addErr) {
      // 写入失败（多为配额满）：先征询用户是否清理旧快照，确定才裁剪重试；取消则放弃本次备份。
      console.warn("[backup] 快照写入失败，询问是否清理旧快照", addErr);
      if (!await confirmBackupTrim(BACKUP_MAX_FULL, BACKUP_MAX_INCR, false)) {
        return { ok: false, cancelled: true, error: addErr };
      }
      await backupTrim();
      try {
        await backupAdd(rec);
      } catch (retryErr) {
        // 常规清理后仍写不下：再次征询是否做紧急裁剪（保留数量更少）
        console.warn("[backup] 常规清理后仍写不下，询问是否紧急清理", retryErr);
        if (!await confirmBackupTrim(10, 20, true)) {
          return { ok: false, cancelled: true, error: retryErr };
        }
        await backupTrim(10, 20);
        await backupAdd(rec);
      }
    }
    await backupTrim();
    return { ok: true };
  } catch (e) {
    console.warn("[backup] 记录快照失败", e);
    setSaveState("备份失败（回退不可用）：" + (e && e.message ? e.message : "本地存储不可用"), "error");
    return { ok: false, error: e };
  }
}
recordBackup.enabled = true;

/** 操作前备份（阻塞式）：所有改动数据的操作必须先 await 本函数，成功才继续执行。
 *  - 备份成功 → 返回 true，调用方执行操作；
 *  - 备份失败 → 弹「备份异常请手动备份」提示并返回 false，调用方取消本次操作，
 *    保证不会在「无备份可回退」的状态下改动数据。
 *  recordBackup 内的 snapshotNow() 在首个 await 之前同步执行，抓取的是操作前状态。 */
async function backupBefore(opName) {
  const res = await recordBackup(opName + "前", "auto");
  if (res && res.ok) return true;
  // 用户主动取消「清理旧快照」：本次操作未执行，给出明确提示（不是异常）
  if (res && res.cancelled) {
    alert(`「${opName}」已取消。\n\n你选择了不清理旧快照，本次备份与操作都没有执行，收藏夹保持不变。`);
    return false;
  }
  // 备份失败：区分原因给提示
  let reason = "";
  if (res && res.error) {
    const n = (res.error && res.error.name) || "";
    const m = (res.error && res.error.message) || "";
    if (/QuotaExceeded/i.test(n + m)) reason = "本机存储空间不足";
    else if (n || m) reason = n + (m ? "：" + m : "");
  }
  const reasonText = reason ? `\n\n原因：${reason}` : "";
  alert(`「${opName}」前自动备份异常，本次操作已取消。\n\n自动回退备份异常，请手动备份文件后谨慎操作：请先点顶部「导出」把收藏保存为 HTML 文件，再重试本操作。${reasonText}`);
  return false;
}

/** 备份成功后的统一提示文案（放进确认框，告知可回退到操作前状态） */
const BACKUP_OK_TIP = "已自动备份当前状态，操作后可在「备份/回退」中回退到操作前的状态。";

/** 回退到指定快照：恢复数据 → 真正写回浏览器（差异同步） */
async function restoreBackup(id) {
  let rec;
  try {
    rec = await backupTx("readonly", store => store.get(id));
  } catch (e) { throw new Error("读取备份失败：" + (e && e.message ? e.message : "未知错误")); }
  if (!rec || !Array.isArray(rec.folders) || !Array.isArray(rec.bookmarks)) {
    throw new Error("备份记录不存在或已损坏");
  }
  recordBackup.enabled = false; // 回退过程不自动记录，避免污染时间线
  const overlay = $("#restoreOverlay");
  if (overlay) overlay.classList.add("show"); // 遮住全部操作，避免同步期间误改数据
  try {
    data.folders = rec.folders;
    data.bookmarks = rec.bookmarks;
    data.rootOrder = Array.isArray(rec.rootOrder) ? rec.rootOrder.slice() : [];
    normalizeOrder();
    iconMap = Object.assign({}, rec.iconMap || {});
    persistIconMap();
    saveCache();
    renderTree();
    clearSelection();
    if (currentFolderId !== null && !findFolder(currentFolderId)) currentFolderId = null;
    selectFolder(initialOpenFolderId(readSavedCurrentFolder()), false);
    expandInitialTree(currentFolderId);
    if (BM) {
      if (!bookmarkWriteSupported) { persistLocalEdit(); }
      else { await syncToBrowser(); }
    } else { save(); }
  } finally {
    recordBackup.enabled = true;
    if (overlay) overlay.classList.remove("show");
  }
}

/** 备份面板：渲染时间线 */
async function renderBackupPanel() {
  const list = $("#backupList");
  if (!list) return;
  list.innerHTML = '<div class="backup-empty">正在读取备份…</div>';
  let rows = [];
  try { rows = await backupList(); }
  catch (e) { list.innerHTML = '<div class="backup-empty">读取备份失败：' + (e && e.message ? e.message : "未知错误") + '</div>'; return; }
  if (!rows || !rows.length) { list.innerHTML = '<div class="backup-empty">暂无备份记录</div>'; return; }
  const esc = s => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;").replace(/`/g, "&#96;");
  list.innerHTML = rows.map((r, i) => {
    const d = new Date(r.at);
    const time = isNaN(d.getTime()) ? "未知时间" : d.toLocaleString("zh-CN", { hour12: false });
    const c = r.counts || backupCount(r);
    const isBase = r.kind === "base";
    return '<div class="backup-item">' +
      '<div class="backup-meta"><span class="backup-time">' + time + '</span>' +
      '<span class="backup-tag' + (isBase ? ' base' : '') + '">' + (isBase ? "全量备份" : "增量快照") + '</span>' +
      '<span class="backup-label">' + esc(r.label) + ' · ' + c.bookmarks + ' 收藏 / ' + c.folders + ' 文件夹</span></div>' +
      '<button class="backup-restore" data-id="' + esc(r.id) + '" title="把收藏夹恢复到这个状态并写回浏览器">回退到此</button>' +
      '</div>';
  }).join("");
}

/** 保存当前数据到本机浏览器；失败不打断操作，只在顶部提示 */
function save() {
  normalizeOrder(); // 任何数据变更后保存前，先保证混合顺序表与数据一致
  // 扩展环境：所有改动自动差异同步到浏览器收藏夹（串行执行，避免竞态）
  if (BM) {
    // 浏览器暂不支持写入：只存页面本地，避免报错
    if (!bookmarkWriteSupported) {
      persistLocalEdit();
      setSaveState("已保存到页面本地（浏览器不支持写回收藏夹，可用「导出」备份）", "warn");
      return;
    }
    syncQueue = syncQueue.then(() => syncToBrowser()).catch(err => {
      console.warn("[bookmarks] 同步失败", err);
      setSaveState("同步失败：" + (err && err.message ? err.message : "未知错误"), "error");
    });
    return;
  }
  // 非扩展环境（直接双击 HTML）：回退到 localStorage
  const now = new Date();
  const payload = JSON.stringify({
    version: 1,
    updatedAt: now.toISOString(),
    folders: data.folders,
    bookmarks: data.bookmarks,
    rootOrder: data.rootOrder
  });
  try {
    localStorage.setItem(STORAGE_KEY, payload);
    setSaveState("已保存到本机 · " + fmtTime(now), "ok");
  } catch (err) {
    // 隐私模式 / 禁用本地存储 / 超出配额
    const reason = err && err.name === "QuotaExceededError"
      ? "存储空间不足"
      : "浏览器禁止本地存储";
    setSaveState("保存失败：" + reason + "（可用「导出」备份）", "error");
    console.warn("[save] 持久化失败", err);
  }
}

/** 规整文件夹树：保证 id / name / children 结构合法，id 唯一 */
function normalizeFolders(list, ids) {
  const out = [];
  (Array.isArray(list) ? list : []).forEach(f => {
    if (!f || typeof f.name !== "string") return;
    let id = typeof f.id === "string" && f.id ? f.id : "";
    if (!id || ids.has(id)) id = genId(ids, "folder");
    ids.add(id);
    const node = { id, name: f.name, children: normalizeFolders(f.children, ids), childOrder: Array.isArray(f.childOrder) ? f.childOrder.slice() : [] };
    out.push(node);
  });
  return out;
}

/** 合法的图标值：只接受 data:image/...;base64,... 内联图片。
 *  导入 HTML 里的 http(s):// ICON 外链一律丢弃，避免扩展依据收藏夹内容发出外部网络请求。 */
function safeIcon(value) {
  if (typeof value !== "string") return "";
  const v = value.trim();
  return /^data:image\/[a-z0-9.+-]+;base64,[a-z0-9+/=\s]+$/i.test(v) ? v : "";
}

/** 规整收藏条目：丢掉缺字段的脏数据，补齐唯一 id，保留导入时的 ICON 图标 */
function normalizeBookmarks(list, ids) {
  const out = [];
  (Array.isArray(list) ? list : []).forEach(b => {
    if (!b || typeof b.name !== "string" || typeof b.url !== "string") return;
    let id = typeof b.id === "string" && b.id && !ids.has(b.id) ? b.id : genId(ids, "bm");
    ids.add(id);
    out.push({
      id,
      name: b.name,
      url: b.url,
      folderId: typeof b.folderId === "string" ? b.folderId : null,
      icon: safeIcon(b.icon)   // ★ 保留 ICON，否则刷新后图标会全部丢失
    });
  });
  return out;
}

/** 启动时恢复本地数据；返回 true 表示成功用上了本地数据 */
function loadState() {
  let raw = null;
  try {
    raw = localStorage.getItem(STORAGE_KEY);
  } catch (err) {
    // 例如隐私模式下 localStorage 访问即抛错
    setSaveState("浏览器禁止本地存储，本次改动不会被保存", "error");
    return false;
  }
  if (!raw) return false;   // 首次打开：使用空数据

  try {
    const parsed = JSON.parse(raw);
    if (!parsed || !Array.isArray(parsed.folders) || !Array.isArray(parsed.bookmarks)) {
      throw new Error("数据结构不完整");
    }
    const ids = new Set();
    data.folders = normalizeFolders(parsed.folders, ids);
    data.bookmarks = normalizeBookmarks(parsed.bookmarks, ids);
    data.rootOrder = Array.isArray(parsed.rootOrder) ? parsed.rootOrder.slice() : [];
    normalizeOrder();
    setSaveState("已恢复本机数据" + (parsed.updatedAt ? " · " + fmtTime(parsed.updatedAt) : ""), "ok");
    return true;
  } catch (err) {
    console.warn("[load] 本地数据读取失败，已重置为空数据", err);
    setSaveState("本地数据不完整，已重置为空数据", "error");
    return false;
  }
}

/* ============================================================
   渲染：左侧菜单树
   ============================================================ */
function renderTree() {
  const root = $("#treeRoot");
  // 重建前记录：已展开的文件夹 + 当前选中项，重建后恢复
  const expandedIds = new Set();
  root.querySelectorAll(".tree-node.expanded").forEach(n => expandedIds.add(n.dataset.id));
  const activeId = currentFolderId;

  root.innerHTML = "";

  // 根目录行：点击回到"收藏夹"根，右侧展示所有一级文件夹
  const rootLi = document.createElement("li");
  rootLi.className = "tree-node root-node";
  const rootRow = document.createElement("div");
  rootRow.className = "tree-row root-row" + (activeId === null ? " active" : "");
  rootRow.dataset.id = ROOT_ID;
  rootRow.title = "回到根目录（右侧显示所有一级文件夹）";

  const rootArrow = document.createElement("span");
  rootArrow.className = "arrow";
  const rootIcon = document.createElement("span");
  rootIcon.className = "icon-folder";
  rootIcon.innerHTML = iconHtml("home");
  const rootName = document.createElement("span");
  rootName.className = "node-name";
  rootName.textContent = "收藏夹（根目录）";
  const rootCount = document.createElement("span");
  rootCount.className = "node-count";
  rootCount.textContent = data.bookmarks.length;
  rootRow.append(rootArrow, rootIcon, rootName, rootCount);
  rootRow.addEventListener("click", (e) => {
    e.stopPropagation();
    selectFolder(null);
  });
  rootLi.appendChild(rootRow);
  root.appendChild(rootLi);

  data.folders.forEach(folder => root.appendChild(buildNode(folder, 1)));

  // 恢复展开状态
  root.querySelectorAll(".tree-node").forEach(n => {
    if (expandedIds.has(n.dataset.id)) n.classList.add("expanded");
  });
  // 恢复选中高亮（否则刷新数量后左侧会丢失高亮）
  if (activeId !== null) {
    const row = Array.from(root.querySelectorAll(".tree-row"))
      .find(r => r.dataset.id === activeId);
    if (row) row.classList.add("active");
  }
}

/** 递归构建树节点（depth 仅用于可读性，缩进由 CSS 控制） */
function buildNode(folder, depth) {
  const li = document.createElement("li");
  li.className = "tree-node";
  li.dataset.id = folder.id;

  // 行主体
  const row = document.createElement("div");
  row.className = "tree-row";
  row.dataset.id = folder.id;
  row.draggable = false; // 整行不拖拽；只允许名称触发拖动

  // 展开箭头：有子节点才显示（叶子节点留空白占位，保持缩进对齐）
  const arrow = document.createElement("span");
  arrow.className = "arrow";
  arrow.textContent = (folder.children && folder.children.length) ? "▶" : "";
  row.appendChild(arrow);

  // 文件夹图标 + 名称
  const icon = document.createElement("span");
  icon.className = "icon-folder";
  icon.innerHTML = folderIcon(folder.virtualRoot);
  row.appendChild(icon);

  const name = document.createElement("span");
  name.className = "node-name";
  name.textContent = folder.name;
  name.draggable = !folder.virtualRoot; // 浏览器内置根目录不可拖动
  name.title = folder.virtualRoot ? "浏览器内置目录（不可重命名/删除/移动）" : "拖动可移动到其他文件夹";
  row.appendChild(name);

  // 收藏数量角标
  const count = document.createElement("span");
  count.className = "node-count";
  count.textContent = countBookmarks(folder.id);
  row.appendChild(count);

  // 有子节点才响应展开/折叠
  const hasChildren = !!(folder.children && folder.children.length);
  const toggleExpand = () => {
    if (hasChildren) li.classList.toggle("expanded");
  };

  // 单击三角箭头：展开/折叠
  arrow.addEventListener("click", (e) => {
    e.stopPropagation();
    toggleExpand();
  });

  // 单击文件夹图标（及附近）：展开/折叠
  icon.addEventListener("click", (e) => {
    e.stopPropagation();
    toggleExpand();
  });

  // 单击整行：仅选中目录，不再展开/折叠
  row.addEventListener("click", (e) => {
    e.stopPropagation();
    selectFolder(folder.id);
  });

  // 双击整行（目录名称及右侧空白）：展开/折叠
  row.addEventListener("dblclick", (e) => {
    e.stopPropagation();
    toggleExpand();
  });

  li.appendChild(row);

  // 子节点
  if (folder.children && folder.children.length) {
    const ul = document.createElement("ul");
    ul.className = "tree-children";
    folder.children.forEach(child => ul.appendChild(buildNode(child, depth + 1)));
    li.appendChild(ul);
  }
  return li;
}

/** 记住/读取用户上次打开的目录（null=根目录，用 JSON 存储以区分“未存过”与“存的是根目录”） */
function saveCurrentFolder(folderId) {
  try { localStorage.setItem(CURRENT_FOLDER_KEY, JSON.stringify({ id: folderId })); } catch (e) { /* 忽略 */ }
}
function readSavedCurrentFolder() {
  try {
    const raw = localStorage.getItem(CURRENT_FOLDER_KEY);
    if (!raw) return undefined; // 未存过
    const obj = JSON.parse(raw);
    if (!obj || !("id" in obj)) return undefined;
    return obj.id; // 可能是 null（根目录）
  } catch (e) { return undefined; }
}

/** 选中文件夹：更新高亮并重绘右侧列表。persist=false 用于初始化，避免把默认目录写成用户记忆 */
function selectFolder(folderId, persist = true) {
  // 切换目录时清掉上一目录遗留的勾选，避免批量操作误伤
  if (folderId !== currentFolderId) clearSelection();
  currentFolderId = folderId;
  if (persist) saveCurrentFolder(folderId);
  document.querySelectorAll(".tree-row").forEach(r => r.classList.remove("active"));
  const targetId = folderId === null ? ROOT_ID : folderId;
  const row = Array.from(document.querySelectorAll(".tree-row"))
    .find(r => r.dataset.id === targetId);
  if (row) row.classList.add("active");

  // 更新路径面包屑（祖先可点返回，见 renderBreadcrumb）
  const hit = findFolder(folderId);
  $("#currentFolderName").textContent = hit ? hit.folder.name : "收藏夹（根目录）";
  renderBreadcrumb(folderId);

  renderBookmarks();
}

/* ============================================================
   渲染：右侧内容（网格），只控制列数，不限制行数、不分页
   ============================================================ */
/**
 * 当前目录下要展示的内容：子文件夹 + 收藏链接（文件夹在前）
 * 有搜索词时：递归搜索当前目录（根目录=全部）下的文件夹名称、收藏名称与 URL，
 * 并用 path 字段标注所在目录；无搜索词时仅取直接子项。
 */
function currentItems() {
  const kw = searchKeyword.trim().toLowerCase();

  if (!kw) {
    let childFolders = [];
    if (currentFolderId === null) {
      childFolders = data.folders;
    } else {
      const hit = findFolder(currentFolderId);
      childFolders = hit && hit.folder.children ? hit.folder.children : [];
    }
    const folderItems = childFolders.map(f => ({ kind: "folder", data: f }));
    const bmItems = data.bookmarks
      .filter(b => b.folderId === currentFolderId)
      .map(b => ({ kind: "bm", data: b })); // 与复选框 key 的 "bm:" 前缀保持一致
    // 按混合顺序表排列文件夹+收藏（交叉）；顺序表缺失/不全时补齐到末尾
    const byId = new Map();
    folderItems.concat(bmItems).forEach(it => byId.set(it.data.id, it));
    const arr = getOrderArr(currentFolderId) || [];
    const result = [];
    arr.forEach(id => { if (byId.has(id)) { result.push(byId.get(id)); byId.delete(id); } });
    byId.forEach(it => result.push(it)); // 顺序表里没有的追加到末尾（兼容旧数据/新增项）
    return result;
  }

  const items = [];
  // 当前目录范围内的文件夹（含所有层级）
  const walkFolders = (folders, parentPath) => {
    folders.forEach(f => {
      const path = parentPath.concat(f.name);
      if (f.name.toLowerCase().includes(kw)) {
        items.push({ kind: "folder", data: f, path: path.join(" / ") });
      }
      walkFolders(f.children || [], path);
    });
  };
  if (currentFolderId === null) {
    walkFolders(data.folders, []);
  } else {
    const hit = findFolder(currentFolderId);
    if (hit) walkFolders(hit.folder.children || [], hit.path);
  }

  // 当前目录范围内的收藏（含子文件夹里的）
  const allowedFolderIds = new Set(
    currentFolderId === null ? [] : collectFolderTreeIds(currentFolderId)
  );
  data.bookmarks.forEach(b => {
    if (currentFolderId !== null && !allowedFolderIds.has(b.folderId)) return;
    if (!b.name.toLowerCase().includes(kw) && !b.url.toLowerCase().includes(kw)) return;
    const hit = findFolder(b.folderId);
    items.push({
      kind: "bm",
      data: b,
      path: hit ? hit.path.join(" / ") : "收藏夹（根目录）"
    });
  });
  return items;
}

function renderBookmarks() {
  // 拖拽进行中不重建卡片 DOM：挤压让位、飞入淡出都依赖拖起时的那一批节点，
  // 任何路径（外部书签重载等）在此时重绘都会让影子占位瞬移回原位
  if (dragData) { pendingRenderWhileDragging = true; return; }
  normalizeOrder(); // 渲染前保证顺序表覆盖当前所有子节点
  const list = $("#bookmarkList");
  const tip = $("#emptyTip");
  list.innerHTML = "";
  list.classList.remove("drop-target");
  tip.style.display = "none";

  const items = currentItems();
  if (!items.length) {
    tip.style.display = "flex"; // 空目录 / 无搜索结果提示
    tip.textContent = searchKeyword.trim()
      ? `没有找到与「${searchKeyword.trim()}」匹配的收藏或文件夹，换个关键词试试`
      : (currentFolderId === null
        ? "还没有任何文件夹或收藏，可点击「＋ 新建文件夹」或「导入」开始整理（右键空白处可快速添加）"
        : "该目录暂无子文件夹和收藏链接，可从其他文件夹把条目拖进来（右键空白处可快速添加）");
    updateGridStatus(0);
    syncSelectionUI();
    return;
  }

  // 一次性渲染全部内容，不限制行数
  items.forEach(item => {
    list.appendChild(item.kind === "folder"
      ? buildFolderCard(item.data, item.path)
      : buildBookmarkItem(item.data, item.path));
  });
  updateGridStatus(items.length);
  syncSelectionUI();
}

/** 同步多选相关 UI：复选框、选中高亮、批量按钮、全选文案 */
function syncSelectionUI() {
  $("#btnBatchMove").hidden = !multiSelectMode;
  $("#btnBatchDelete").hidden = !multiSelectMode;
  $("#btnSelectAll").hidden = !multiSelectMode;
  $("#multiToggle").checked = multiSelectMode;

  const items = currentItems();
  const allSelected = items.length > 0 &&
    items.every(it => selectedKeys.has(itemKey(it.kind, it.data.id)));
  $("#btnSelectAll").textContent = allSelected ? "取消全选" : "全选";

  document.querySelectorAll(".item-check").forEach(cb => {
    cb.checked = selectedKeys.has(cb.dataset.key);
  });
  document.querySelectorAll(".bookmark-item").forEach(li => {
    const key = li.dataset.folderId
      ? itemKey("folder", li.dataset.folderId)
      : (li.dataset.id ? itemKey("bm", li.dataset.id) : "");
    li.classList.toggle("selected", !!key && selectedKeys.has(key));
  });
  // 单个收藏的单击选中态：数据已不存在时自动清除，避免残留高亮
  if (focusedBookmarkId && !data.bookmarks.some(b => b.id === focusedBookmarkId)) {
    focusedBookmarkId = null;
  }
  document.querySelectorAll(".bookmark-item:not(.folder-card)").forEach(li => {
    li.classList.toggle("focused", !!focusedBookmarkId && li.dataset.id === focusedBookmarkId);
  });
}

/** 更新右上角状态文字：共 N 项 · M 列 */
function updateGridStatus(total) {
  const prefix = searchKeyword.trim() ? "搜索结果" : "共";
  $("#gridStatus").textContent = `${prefix} ${total} 项 · ${gridCols} 列`;
}

/** 应用网格列数：立即重排 */
function applyGrid() {
  gridCols = Math.max(1, Math.min(20, parseInt($("#gridCols").value, 10) || 4));
  $("#gridCols").value = gridCols;
  document.querySelector(".bookmark-list").style.setProperty("--grid-cols", gridCols);
  // 记住用户修改后的列数，下次打开沿用（默认 4 列）
  try { localStorage.setItem(GRID_COLS_KEY, String(gridCols)); } catch (e) { /* 忽略 */ }
  renderBookmarks();
}

/** 读取上次保存的列数（默认 4） */
function readSavedGridCols() {
  try {
    const v = parseInt(localStorage.getItem(GRID_COLS_KEY), 10);
    if (v >= 1 && v <= 20) return v;
  } catch (e) { /* 忽略 */ }
  return 4;
}

/** 恢复网格列数：读一次持久化参数，同步列数 / 输入框 / 预设高亮 / CSS 变量（唯一入口，避免多处重复） */
function restoreGridCols() {
  const saved = readSavedGridCols();
  gridCols = saved;
  const input = $("#gridCols");
  if (input) input.value = saved;
  document.querySelectorAll(".preset-btn").forEach(b => {
    b.classList.toggle("active", parseInt(b.dataset.cols, 10) === saved);
  });
  const list = document.querySelector(".bookmark-list");
  if (list) list.style.setProperty("--grid-cols", saved);
}

/** 构建文件夹卡片：单击进入该文件夹 */
function buildFolderCard(folder, path = "") {
  const li = document.createElement("li");
  li.className = "bookmark-item folder-card";
  li.dataset.folderId = folder.id;
  li.draggable = !folder.virtualRoot; // 浏览器内置根目录不可拖动
  li.title = folder.virtualRoot
    ? "单击进入「" + folder.name + "」 · 浏览器内置目录"
    : "单击进入「" + folder.name + "」 · 右键管理 · 拖动可移动";

  const icon = document.createElement("span");
  icon.className = "folder-emoji";
  icon.innerHTML = folderIcon(folder.virtualRoot);
  li.appendChild(icon);

  const text = document.createElement("div");
  text.className = "bm-text";
  const name = document.createElement("span");
  name.className = "bm-name";
  name.textContent = folder.name;
  const meta = document.createElement("span");
  meta.className = "folder-meta";
  const childCount = folder.children ? folder.children.length : 0;
  meta.textContent = path
    ? path
    : `${countBookmarks(folder.id)} 条收藏${childCount ? " · " + childCount + " 个子文件夹" : ""}`;
  meta.title = meta.textContent;
  text.append(name, meta);
  li.appendChild(text);

  const open = document.createElement("span");
  open.className = "folder-open";
  open.textContent = "进入 →";
  li.appendChild(open);

  // 多选模式：名称头部显示复选框
  if (multiSelectMode) {
    const check = document.createElement("input");
    check.type = "checkbox";
    check.className = "item-check";
    check.dataset.key = itemKey("folder", folder.id);
    check.checked = selectedKeys.has(check.dataset.key);
    check.addEventListener("click", e => onItemCheckClick(check, e));
    li.insertBefore(check, li.firstChild);
  }

  li.addEventListener("click", () => {
    // 多选且确实有勾选时才不进入；若 multiSelectMode 因某条路径残留为 true 但没有任何
    // 勾选项（用户主观上是普通浏览），仍允许进入，避免"没开多选却点不进文件夹、刷新
    // 后恢复"。无选中项时进入也不会误伤任何批量操作。
    if (multiSelectMode && selectedKeys.size > 0) return;
    if (multiSelectMode && !selectedKeys.size) exitMultiSelect();
    selectFolder(folder.id);
    // 同步展开左侧对应节点
    const node = Array.from(document.querySelectorAll(".tree-node"))
      .find(n => n.dataset.id === folder.id);
    if (node) node.classList.add("expanded");
  });
  return li;
}

/** 浏览器本地 favicon：只用标准 MV3 _favicon 端点，读取浏览器已缓存的站点图标 */
function localFaviconSources(pageUrl) {
  let u;
  try { u = new URL(pageUrl); } catch (e) { return []; }
  if (!/^https?:$/.test(u.protocol)) return [];
  if (!IS_EXTENSION || !chrome.runtime || !chrome.runtime.getURL) return [];

  try {
    const fav = new URL(chrome.runtime.getURL("/_favicon/"));
    fav.searchParams.set("pageUrl", pageUrl);
    fav.searchParams.set("size", "32");
    return [fav.toString()];
  } catch (e) {
    return [];
  }
}

/** 收藏名称前的 ico 图标：导入 ICON > 浏览器本地 favicon > 地球占位 */
function makeBookmarkIcon(bm) {
  const fallback = () => {
    const span = document.createElement("span");
    span.className = "bm-icon bm-icon-fallback";
    span.innerHTML = iconHtml("globe");
    span.title = "该收藏未包含图标";
    return span;
  };
  const trySources = (sources, index = 0) => {
    if (index >= sources.length) return fallback();
    const img = document.createElement("img");
    img.className = "bm-icon";
    img.alt = "";
    img.src = sources[index];
    img.onerror = () => { img.replaceWith(trySources(sources, index + 1)); };
    return img;
  };

  const sources = [];
  const imported = safeIcon(bm.icon || iconMap[bm.url]);
  if (imported) sources.push(imported);       // 导入时保留的 base64 内联图标
  sources.push(...localFaviconSources(bm.url)); // 浏览器本地缓存，无需外网
  return trySources(sources);
}

/** 构建单个收藏链接条目 */
function buildBookmarkItem(bm, path = "") {
  const li = document.createElement("li");
  li.className = "bookmark-item";
  li.dataset.id = bm.id;
  li.draggable = true; // 允许拖动

  // ---- 文本区（名称 + 链接，单击进入编辑）----
  const text = document.createElement("div");
  text.className = "bm-text";

  const nameEl = document.createElement("span");
  nameEl.className = "bm-name editable";
  nameEl.textContent = bm.name;
  nameEl.title = "单击修改名称";

  const urlEl = document.createElement("span");
  urlEl.className = "bm-url editable";
  urlEl.textContent = bm.url;
  urlEl.title = "单击修改链接";

  nameEl.addEventListener("click", (e) => {
    e.stopPropagation();
    startInlineEdit(nameEl, "name", bm, e);
  });
  urlEl.addEventListener("click", (e) => {
    e.stopPropagation();
    startInlineEdit(urlEl, "url", bm, e);
  });
  // 右键名称/网址：在 mousedown 阶段全选该段文字，浏览器原生菜单即可直接「复制」完整名称或网址。
  // 必须在 mousedown（而非 contextmenu）设置：浏览器在右键按下时就会决定选区与菜单项可用性，
  // 到 contextmenu 再设置已来不及，原生菜单里的「复制」仍不可用。
  function selectWholeTextOnRightClick(e) {
    if (e.button !== 2) return; // 仅右键
    const el = e.currentTarget;
    const sel = window.getSelection();
    if (!sel) return;
    // 用户已在本元素内拖选出局部文字时，保留其选区，不覆盖
    if (!sel.isCollapsed && el.contains(sel.anchorNode) && el.contains(sel.focusNode)) return;
    const range = document.createRange();
    range.selectNodeContents(el);
    sel.removeAllRanges();
    sel.addRange(range);
  }
  nameEl.addEventListener("mousedown", selectWholeTextOnRightClick, true);
  urlEl.addEventListener("mousedown", selectWholeTextOnRightClick, true);

  // 左侧图标（占两行高）+ 右侧名称/URL 列（左对齐）
  const info = document.createElement("div");
  info.className = "bm-info";
  info.appendChild(nameEl);
  info.appendChild(urlEl);
  text.appendChild(makeBookmarkIcon(bm));
  text.appendChild(info);
  // 搜索结果：额外显示所在目录路径，便于区分同名收藏
  if (path) {
    const pathEl = document.createElement("span");
    pathEl.className = "bm-path";
    pathEl.textContent = path;
    pathEl.title = path;
    info.appendChild(pathEl);
  }
  li.appendChild(text);

  // ---- 操作按钮（删除：弹窗二次确认）----
  const actions = document.createElement("div");
  actions.className = "bm-actions";
  const delBtn = document.createElement("button");
  delBtn.className = "btn-mini del";
  delBtn.textContent = "✕";
  delBtn.title = "删除该收藏";
  delBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    showDeleteConfirm(bm);   // 弹出确认弹窗，确认后才真正删除
  });
  actions.appendChild(delBtn);
  li.appendChild(actions);

  // 多选模式：名称头部显示复选框
  if (multiSelectMode) {
    const check = document.createElement("input");
    check.type = "checkbox";
    check.className = "item-check";
    check.dataset.key = itemKey("bm", bm.id);
    check.checked = selectedKeys.has(check.dataset.key);
    check.addEventListener("click", e => onItemCheckClick(check, e));
    li.insertBefore(check, li.firstChild);
  }

  // 单击卡片空白区域：选中该收藏（高亮），供 Ctrl+C 复制「名称\n网址」。
  // 名称/网址单击仍是行内编辑、双击空白仍是打开链接，均不受影响。
  li.addEventListener("click", (e) => {
    if (multiSelectMode && selectedKeys.size > 0) return;
    if (e.target.closest(".editable, .inline-input, .bm-actions, .item-check, .bm-tag, .bm-tag-add, button, input, a")) return;
    focusedBookmarkId = bm.id;
    syncSelectionUI();
  });

  // 双击卡片空白区域：在新标签页打开该收藏。多选模式下同样允许（勾选靠复选框，
  // 双击空白不影响选中状态），避免"进入多选后就无法双击打开链接"。
  li.title = "双击空白处在新标签页打开链接";
  li.addEventListener("dblclick", (e) => {
    if (e.target.closest(".editable, .inline-input, .bm-actions, .item-check")) return;
    // 仅拦截可执行脚本协议；ftp/mailto/tel 等其他协议照常打开
    let u;
    try { u = new URL(bm.url, location.href); } catch (err) { return; }
    if (/^(javascript|data|vbscript):$/i.test(u.protocol)) return;
    // 扩展页里 window.open 会被静默拦截（不抛错也不开标签）、但扩展 API 可打开的特殊协议：
    // chrome:// / chrome-native:// / chrome-untrusted:// / chrome-extension:// /
    // chrome-search:// / chrome-error:// / edge:// / about: / view-source: /
    // devtools:// / file:// / filesystem:// / externalfile:// / googlechrome://。
    // 统一走 chrome.tabs.create（无需额外权限），与下方"导入书签"打开设置页同理。
    if (/^(chrome|chrome-native|chrome-untrusted|chrome-extension|chrome-search|chrome-error|edge|about|view-source|devtools|file|filesystem|externalfile|googlechrome):$/i.test(u.protocol)) {
      if (chrome && chrome.tabs && chrome.tabs.create) {
        chrome.tabs.create({ url: bm.url });
      } else {
        window.open(bm.url, "_blank", "noopener,noreferrer"); // 降级
      }
    } else {
      window.open(bm.url, "_blank", "noopener,noreferrer");
    }
  });

  return li;
}

/* ============================================================
   删除确认弹窗：二次确认后才删除并调用 save()
   ============================================================ */
let pendingConfirm = null;
let pendingCancel = null;   // 取消回调（供 Promise 版确认框使用）

/** 单个删除的「首次确认」是否已展示过（持久化）：首次弹确认框，之后单个删除直接执行。 */
const DELETE_TIP_SHOWN_KEY = "bookmark-manager:delete-tip-shown:v1";
function isDeleteTipShown() {
  try { return localStorage.getItem(DELETE_TIP_SHOWN_KEY) === "1"; } catch (e) { return false; }
}
function markDeleteTipShown() {
  try { localStorage.setItem(DELETE_TIP_SHOWN_KEY, "1"); } catch (e) { /* 存储不可用时退化为每次确认，可接受 */ }
}

/** 通用确认弹窗：删除收藏 / 删除文件夹 / 裁剪备份确认共用 */
function showConfirm({ title, bodyHtml, confirmText = "确认", danger = true, onConfirm, onCancel }) {
  $("#modalTitle").textContent = title;
  $("#modalBody").innerHTML = bodyHtml;
  const btn = $("#modalConfirm");
  btn.textContent = confirmText;
  btn.className = "modal-btn " + (danger ? "danger" : "primary");
  pendingConfirm = onConfirm || null;
  pendingCancel = onCancel || null;
  $("#confirmModal").classList.add("show");
}

function closeConfirm() {
  $("#confirmModal").classList.remove("show");
  pendingConfirm = null;
  pendingCancel = null;
}

/** Promise 版确认框：确定 resolve(true)，取消/遮罩/Esc resolve(false)。
 *  与 showConfirm 共用同一个 modal，调用方需确保同一时刻只弹一个。 */
function askConfirm(opts) {
  return new Promise(resolve => {
    showConfirm({
      ...opts,
      onConfirm: () => resolve(true),
      onCancel: () => resolve(false)
    });
  });
}

/** 删除单个收藏：先备份，备份失败则取消操作；首次弹确认框（说明后续不再确认），之后直接删除。 */
async function showDeleteConfirm(bm) {
  if (!await backupBefore("删除单个收藏")) return; // 备份失败：已弹提示并取消
  const doDelete = () => {
    data.bookmarks = data.bookmarks.filter(b => b.id !== bm.id);
    renderBookmarks();
    renderTree();
    save();
  };
  if (isDeleteTipShown()) { doDelete(); return; } // 后续：不再弹确认框，直接删除

  showConfirm({
    title: "删除收藏",
    bodyHtml: `确定要删除收藏「<b>${escHtml(bm.name)}</b>」吗？<br>删除后将不再显示该链接。<br>${BACKUP_OK_TIP}` +
      `<span class="tip-note">这是首次删除确认：之后删除单个收藏将直接执行、不再弹此确认框；每次删除仍会自动备份，误删可在「备份/回退」中恢复。</span>`,
    confirmText: "确认删除",
    onConfirm: () => {
      markDeleteTipShown(); // 真正删除过一次后才记住，取消的话下次仍提醒
      doDelete();
    }
  });
}

// 取消：关闭弹窗，并触发取消回调（若有）
$("#modalCancel").addEventListener("click", cancelConfirm);

// 确认：执行当前挂起的操作
$("#modalConfirm").addEventListener("click", () => {
  const fn = pendingConfirm;
  closeConfirm();
  if (fn) fn();
});

// 点击遮罩空白处 = 取消（同样触发取消回调）
$("#confirmModal").addEventListener("click", (e) => {
  if (e.target === $("#confirmModal")) cancelConfirm();
});

// Esc 取消确认弹窗
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && $("#confirmModal").classList.contains("show")) cancelConfirm();
});

// 统一取消：关闭并触发取消回调（避免三处重复代码）
function cancelConfirm() {
  const cancel = pendingCancel;
  closeConfirm();
  if (cancel) cancel();
}

/* ============================================================
   行内编辑：单击名称/链接 → input → Enter 保存 / blur 自动保存 / Esc 取消
   ------------------------------------------------------------
   关键约束：
   1) 写回文字必须用传入的 el；复位与 input.remove() 放在 try/finally 兜底。
   2) 内容清空按取消处理，保留原值，不产生空白卡片。
   3) e.isComposing / keyCode 229 时不保存，避免中文选词误触发。
   4) 编辑期临时关闭卡片拖拽，避免输入框内划选文字被识别为拖拽。
   ============================================================ */
/** 估算字符视觉宽度（中文/全角算 2，其它算 1），用于输入框宽度自适应 */
function visualCharLength(s) {
  return Array.from(s).reduce((n, ch) => n + (/[^\x00-\xff]/.test(ch) ? 2 : 1), 0);
}

/** 由点击坐标求其在纯文本元素内的字符偏移，用于进入行内编辑时把光标落到点击处 */
function caretOffsetAt(el, clientX, clientY) {
  if (typeof clientX !== "number" || typeof clientY !== "number") return null;
  let node = null, offset = 0;
  if (document.caretRangeFromPoint) {
    const r = document.caretRangeFromPoint(clientX, clientY);
    if (r) { node = r.startContainer; offset = r.startOffset; }
  } else if (document.caretPositionFromPoint) {
    const p = document.caretPositionFromPoint(clientX, clientY);
    if (p) { node = p.offsetNode; offset = p.offset; }
  }
  if (!node || !el.contains(node)) return null;
  const range = document.createRange();
  range.selectNodeContents(el);
  try { range.setEnd(node, offset); } catch (err) { return null; }
  return range.toString().length;
}

/** 计算输入框内指定字符偏移处的横向像素位置（用于把视口滚到光标处） */
function caretPixelX(input, caret) {
  const st = getComputedStyle(input);
  const probe = document.createElement("span");
  probe.style.cssText = "position:fixed;left:-9999px;top:-9999px;white-space:pre;visibility:hidden;";
  probe.style.fontFamily = st.fontFamily;
  probe.style.fontSize = st.fontSize;
  probe.style.fontWeight = st.fontWeight;
  probe.style.fontStyle = st.fontStyle;
  probe.style.letterSpacing = st.letterSpacing;
  probe.textContent = input.value.slice(0, caret);
  document.body.appendChild(probe);
  const w = probe.getBoundingClientRect().width;
  probe.remove();
  return w + parseFloat(st.paddingLeft || 0) + parseFloat(st.borderLeftWidth || 0);
}

function startInlineEdit(el, field, bm, clickEvent) {
  // 隐藏原元素前先算出点击位置对应的字符偏移，并记下原文字的字体与高度
  const caret = clickEvent ? caretOffsetAt(el, clickEvent.clientX, clickEvent.clientY) : null;
  const srcStyle = getComputedStyle(el);
  const srcHeight = el.getBoundingClientRect().height;
  const item = el.closest(".bookmark-item");
  // 全局只保留一个编辑框：先把其他正在编辑的提交掉
  document.querySelectorAll(".inline-input").forEach(inp => { inp.blur(); });

  const input = document.createElement("input");
  input.className = "inline-input";
  input.type = "text";
  input.value = field === "url" ? bm.url : bm.name;
  input.spellcheck = false;
  // 同步原文字的字号/字重/行高，避免 .bm-name/.bm-url 的 clamp 字号在编辑时突变
  input.style.fontFamily = srcStyle.fontFamily;
  input.style.fontSize = srcStyle.fontSize;
  input.style.fontWeight = srcStyle.fontWeight;
  input.style.fontStyle = srcStyle.fontStyle;
  input.style.letterSpacing = srcStyle.letterSpacing;
  if (item && srcHeight > 0) {
    input.style.height = srcHeight + "px";
    input.style.lineHeight = srcHeight + "px";
  }

  // 编辑框宽度随文字长短自动变化
  function autoSizeInput() {
    input.setAttribute("size", Math.max(4, visualCharLength(input.value) + 2));
  }
  autoSizeInput();
  input.addEventListener("input", autoSizeInput);

  const original = input.value;
  let finished = false; // 防止 blur 与 Enter 重复触发

  // 编辑期间临时关闭祖先的可拖拽性：draggable 祖先会抢走 input 内的鼠标拖选，
  // 在窄卡片里尤其明显（dragstart 由祖先直接发出，input 上的 mousedown 拦不住）。
  const dragOwners = [];
  for (let p = input.parentElement || el.parentElement; p; p = p.parentElement) {
    if (p.draggable) { dragOwners.push(p); p.draggable = false; }
  }

  /** 结束编辑：commit=true 保存并退出，false 放弃并退出 */
  async function finish(commit) {
    if (finished) return;
    finished = true;

    try {
      if (commit) {
        const val = input.value.trim();
        if (!val) {
          // 清空 → 当取消处理，保留原值
          el.textContent = original;
        } else if (val !== original) {
          // 先备份，失败则保留原值并取消本次改名/改链接
          if (!await backupBefore(field === "url" ? "修改链接" : "重命名收藏")) {
            el.textContent = original;
          } else {
            if (field === "url") {
              // 图标映射跟随 URL 迁移，避免改链接后图标丢失
              if (iconMap[original]) { iconMap[val] = iconMap[original]; delete iconMap[original]; }
              bm.icon = iconMap[val] || "";
              bm.url = val;
            } else {
              bm.name = val;
            }
            el.textContent = val;   // ★ 直接写回被编辑的那个元素
            save();
          }
        }
      }
    } finally {
      // 无论保存、取消还是出错，都必须退出编辑态
      if (item) {
        item.classList.remove("editing");
        item.draggable = true;      // 恢复可拖拽
      }
      // 恢复编辑期临时禁用的祖先拖拽，避免卡片卡在不可拖状态
      dragOwners.forEach(p => { if (p.isConnected) p.draggable = true; });
      el.style.display = "";        // 显示原来的名称/链接
      input.remove();               // 移除输入框
    }
  }

  // 替换目标元素为输入框
  el.style.display = "none";
  el.parentNode.insertBefore(input, el);
  if (item) {
    item.draggable = false;
    item.classList.add("editing");
  }
  // 拦截编辑框内的鼠标/拖拽事件冒泡：否则点击会传到卡片的单击/双击处理，
  // 在浏览器里拖选文字还可能被祖先识别为卡片拖动、使输入框失焦；
  // 拦截后拖选与卡片拖动互不干扰（统一两处编辑框的拖拽行为，与文件夹编辑框一致）。
  input.addEventListener("click", (e) => e.stopPropagation());
  input.addEventListener("mousedown", (e) => e.stopPropagation());
  input.addEventListener("dragstart", (e) => { e.preventDefault(); e.stopPropagation(); });
  input.focus();
  if (caret !== null && caret >= 0 && caret <= input.value.length) {
    input.setSelectionRange(caret, caret);
    // Chromium 在 focus 时可能把长文本滚到末尾，需显式将视口滚回光标处：
    // 只做最小滚动保证光标可见，点击可见区内的文字时保持 scrollLeft=0，
    // 避免文本突然向左窜动、光标跳离点击位置。
    if (input.scrollWidth > input.clientWidth) {
      const caretPx = caretPixelX(input, caret);
      const pad = 8;
      input.scrollLeft = caretPx > input.clientWidth - pad
        ? caretPx - input.clientWidth + pad
        : 0;
    }
  } else {
    input.select(); // 无法定位点击处时退回全选
    input.scrollLeft = 0;
  }

  input.addEventListener("keydown", (e) => {
    // 输入法组词/选词状态下的 Enter 是"确认候选词"，不能当作保存
    if (e.isComposing || e.keyCode === 229) { e.stopPropagation(); return; }
    if (e.key === "Enter") { e.preventDefault(); e.stopPropagation(); finish(true); }
    else if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); finish(false); }
    else e.stopPropagation();
  });
  // blur：自动保存
  input.addEventListener("blur", () => finish(true));
}

/* ============================================================
   拖拽归类 / 移动文件夹
   - 拖动源：左侧树文件夹行、右侧文件夹卡片（移动文件夹）
             右侧收藏卡片（移动收藏）
   - 放置目标：左侧树任意文件夹行/根目录行、右侧文件夹卡片、
             右侧展示区空白处（= 当前目录）
   - 限制：文件夹不能拖进自身或其后代
   ============================================================ */
let dragData = null; // { type: "bookmark" | "folder", id }
let dragBatch = null; // 多选整组拖拽时的 key 数组；null = 单条目拖拽
let treeDropPlan = null; // 左侧树放置计划：{ mode: "into"|"reorder", targetId, before }
let listDropPlan = null; // 右侧展示区放置计划：{ mode: "reorder", targetId, before } | { mode: "into", targetId }
let squeezeState = null; // 右侧网格挤压让位状态：{ dragEl, originalNodes, index }

function dragKey(data) {
  return data.type === "folder" ? itemKey("folder", data.id) : itemKey("bm", data.id);
}

// 跟手拖拽卡片：浏览器原生半透明幽灵图在部分内核几乎不可见，改用可见的克隆卡片实体
let dragGhost = null;
let dragGrabOffset = { x: 0, y: 0 };

/** 创建跟手卡片，并用 1×1 透明图屏蔽浏览器默认幽灵图 */
function beginDragGhost(sourceEl, e) {
  const rect = sourceEl.getBoundingClientRect();
  if (rect.width < 1 || rect.height < 1) return;
  const ghost = sourceEl.cloneNode(true);
  ghost.classList.remove("dragging", "drag-gap", "drop-before", "drop-after", "drop-target", "selected", "focused");
  ghost.classList.add("drag-ghost-follow");
  ghost.style.cssText = `left:${rect.left}px;top:${rect.top}px;width:${rect.width}px;height:${rect.height}px;`;
  document.body.appendChild(ghost);
  dragGhost = ghost;
  dragGrabOffset = { x: e.clientX - rect.left, y: e.clientY - rect.top };
  try {
    const blank = document.createElement("canvas");
    blank.width = blank.height = 1;
    blank.style.cssText = "position:fixed;left:-9999px;top:0;pointer-events:none;";
    document.body.appendChild(blank);
    if (typeof e.dataTransfer.setDragImage === "function") e.dataTransfer.setDragImage(blank, 0, 0);
    setTimeout(() => blank.remove(), 0);
  } catch (err) { /* 不支持时保留原生拖拽图 */ }
}

function moveDragGhost(clientX, clientY) {
  if (!dragGhost) return;
  dragGhost.style.left = (clientX - dragGrabOffset.x) + "px";
  dragGhost.style.top = (clientY - dragGrabOffset.y) + "px";
}

function endDragGhost() {
  if (dragGhost) { dragGhost.remove(); dragGhost = null; }
}

document.addEventListener("dragover", (e) => moveDragGhost(e.clientX, e.clientY));
document.addEventListener("drag", (e) => {
  if (e.clientX || e.clientY) moveDragGhost(e.clientX, e.clientY);
});

/** 整组拖拽时，给所有勾选项加上拖拽中样式 */
function markBatchDragging(keys) {
  document.querySelectorAll(".bookmark-item").forEach(el => {
    const key = el.dataset.folderId
      ? itemKey("folder", el.dataset.folderId)
      : (el.dataset.id ? itemKey("bm", el.dataset.id) : "");
    if (keys.includes(key)) el.classList.add("dragging");
  });
  document.querySelectorAll(".tree-row[data-id]").forEach(row => {
    if (row.dataset.id === ROOT_ID) return;
    if (!keys.includes(itemKey("folder", row.dataset.id))) return;
    row.classList.add("dragging");
    const nameEl = row.querySelector(".node-name");
    if (nameEl) nameEl.classList.add("dragging");
  });
}

/** targetId 是否为 folderId 的后代（不含自身） */
function isDescendantOf(folderId, targetId) {
  return targetId !== null && targetId !== folderId &&
    collectFolderTreeIds(folderId).includes(targetId);
}

/** 放置目标是否合法（targetId 为 null 表示根目录） */
function isValidDropTarget(targetId) {
  if (!dragData) return false;
  targetId = effectiveTargetId(targetId);
  const keys = dragBatch || [dragKey(dragData)];
  // 只有后代文件夹不可作为目标；悬停自身时允许放下（实际移动会被忽略），
  // 否则拖动一开始光标就变成"禁用"图标，体验很差。
  for (const key of keys) {
    if (!key.startsWith("folder:")) continue;
    const id = key.slice(key.indexOf(":") + 1);
    if (isVirtualRoot(id)) return false; // 浏览器内置根目录不可拖动
    if (isDescendantOf(id, targetId)) return false;
  }
  return true;
}

function clearDropHighlights() {
  document.querySelectorAll(".drop-target, .drop-before, .drop-after, .edge-top, .edge-bottom, .edge-left, .edge-right")
    .forEach(el => el.classList.remove("drop-target", "drop-before", "drop-after", "edge-top", "edge-bottom", "edge-left", "edge-right"));
}

function clearDragState() {
  const keepIntoMerge = dropIntoPending || !!(squeezeState && squeezeState.preserveVisual);
  dragData = null;
  dragBatch = null;
  treeDropPlan = null;
  listDropPlan = null;
  endDragGhost();
  resetSqueeze();
  clearDropHighlights();
  document.querySelectorAll(".dragging, .drag-source-hidden, .into-merge").forEach(el => {
    el.classList.remove("dragging", "drag-source-hidden");
    // 放进文件夹的 drop 保留 into-merge 淡出态直到重绘，避免影子瞬间显形或弹回原位
    if (!keepIntoMerge) el.classList.remove("into-merge");
  });
  // 拖拽中被拦下的重绘请求延后到状态清理完成再执行，避免打断飞入淡出
  if (pendingRenderWhileDragging) {
    pendingRenderWhileDragging = false;
    setTimeout(() => renderBookmarks(), 0);
  }
}

/** 移动收藏到目标文件夹 */
async function moveBookmarkTo(bmId, targetId) {
  targetId = effectiveTargetId(targetId);
  const bm = data.bookmarks.find(b => b.id === bmId);
  if (!bm) return false;
  if (!await backupBefore("移动收藏")) return false;
  bm.folderId = targetId;
  renderTree();
  renderBookmarks();
  save();
  return true;
}

/** 移动文件夹到目标文件夹下（targetId 为 null = 根目录） */
async function moveFolderTo(folderId, targetId) {
  if (isVirtualRoot(folderId)) return false;
  targetId = effectiveTargetId(targetId);
  const parentId = findParentFolderId(folderId);
  if (parentId === undefined || targetId === folderId || !isValidDropTarget(targetId)) return false;
  const parentHit = findFolder(parentId);
  const targetHit = targetId === null ? null : findFolder(targetId);
  if (parentId !== null && !parentHit) return false;
  if (targetId !== null && !targetHit) return false;

  const sourceList = parentId === null ? data.folders : parentHit.folder.children;
  const targetList = targetHit ? (targetHit.folder.children || (targetHit.folder.children = [])) : data.folders;
  const idx = sourceList.findIndex(f => f.id === folderId);
  if (idx < 0) return false;
  if (!await backupBefore("移动文件夹")) return false;

  const [folder] = sourceList.splice(idx, 1);
  targetList.push(folder);
  renderTree();
  renderBookmarks();
  save();
  return true;
}

/**
 * 左侧树拖拽排序：把文件夹插入到目标行的前/后（可跨层级）
 * 目标为根目录行时用 targetId = null、before 决定插到根节点列表首尾
 */
async function reorderFolder(folderId, targetId, before) {
  if (isVirtualRoot(folderId)) return false;
  if (isVirtualRoot(targetId)) return false; // 内置根目录不参与排序
  if (IS_EXTENSION && targetId === null) return false; // 根目录统一落到「其他收藏夹」
  if (folderId === targetId) return false;
  if (targetId !== null && collectFolderTreeIds(folderId).includes(targetId)) return false;

  const sourceParent = findParentFolderId(folderId);
  const targetParent = targetId === null ? null : findParentFolderId(targetId);
  if (sourceParent === undefined || targetParent === undefined) return false;

  const sourceHit = sourceParent === null ? null : findFolder(sourceParent);
  const targetHit = targetParent === null ? null : findFolder(targetParent);
  const sourceList = sourceParent === null ? data.folders : sourceHit.folder.children;
  const targetList = targetParent === null ? data.folders : targetHit.folder.children;

  const srcIdx = sourceList.findIndex(f => f.id === folderId);
  if (srcIdx < 0) return false;
  if (!await backupBefore("文件夹排序")) return false;
  const [folder] = sourceList.splice(srcIdx, 1);

  if (targetId === null) {
    targetList.splice(before ? 0 : targetList.length, 0, folder);
  } else {
    let idx = targetList.findIndex(f => f.id === targetId);
    if (idx < 0) targetList.push(folder);
    else targetList.splice(before ? idx : idx + 1, 0, folder);
  }

  // 顺序表同步：左侧树按 children 数组渲染，右侧显示与写回浏览器走 childOrder/rootOrder。
  // 跨层级时先从源父目录顺序表移除，再插到目标父目录顺序表的目标项前/后（与 children splice 语义一致）。
  const clearFromSource = parentId => {
    const arr = getOrderArr(parentId);
    if (!arr) return;
    const c = arr.filter(x => x !== folderId);
    if (parentId === null || parentId === undefined) data.rootOrder = c;
    else { const h = findFolder(parentId); if (h) h.folder.childOrder = c; }
  };
  if (sourceParent !== targetParent) clearFromSource(sourceParent);
  orderPlace(targetParent, folderId, targetId, before);
  normalizeOrder();

  renderTree();
  renderBookmarks();
  save();
  setSaveState("已调整文件夹排序", "ok");
  return true;
}

/** 右侧展示区混排排序：把拖拽项放到当前目录，并插入到目标项前/后（文件夹+收藏可交叉） */
async function reorderInList(dragId, dragType, targetId, before) {
  if (targetId === dragId) return false;
  const parentId = currentFolderId;
  const parentHit = parentId === null ? null : findFolder(parentId);
  if (parentId !== null && !parentHit) return false;
  if (!await backupBefore("卡片排序")) return false;

  // ① 若拖拽项不在当前目录，先移入当前目录
  if (dragType === "folder") {
    if (isVirtualRoot(dragId)) return false;             // 内置根目录不可移动
    if (isDescendantOf(dragId, parentId)) return false;  // 不能移入自身后代
    const oldParent = findParentFolderId(dragId);
    if (oldParent === undefined) return false;
    if (oldParent !== parentId) {
      const oldList = oldParent === null ? data.folders : (findFolder(oldParent).folder.children || []);
      const idx = oldList.findIndex(f => f.id === dragId);
      if (idx < 0) return false;
      const [folder] = oldList.splice(idx, 1);
      const newList = parentHit ? (parentHit.folder.children || (parentHit.folder.children = [])) : data.folders;
      newList.push(folder);
    }
  } else {
    const bm = data.bookmarks.find(b => b.id === dragId);
    if (!bm) return false;
    bm.folderId = parentId;
  }

  // ② 在当前目录混合顺序表里，把 dragId 插到 targetId 前/后
  orderPlace(parentId, dragId, targetId, before);
  normalizeOrder();
  renderTree();
  renderBookmarks();
  save();
  setSaveState("已调整排列顺序", "ok");
  return true;
}

/** 执行放下：多选状态下整组移动，否则单条目移动 */
async function performDrop(targetId) {
  targetId = effectiveTargetId(targetId);
  if (!dragData || !isValidDropTarget(targetId)) return false;
  // 两个 drop 处理器不 await 本函数，返回后即清空全局 dragData/dragBatch；
  // 因此在第一个 await 之前把状态快照到局部变量，后续一律用局部副本。
  const batch = dragBatch ? dragBatch.slice() : null;
  const drag = dragData;
  let ok = false;

  if (batch && batch.length > 1) {
    if (!await backupBefore("拖拽批量移动")) { clearDragState(); return false; }
    batch.forEach(key => {
      const split = key.indexOf(":");
      const type = key.slice(0, split), id = key.slice(split + 1);
      if (type === "bm") {
        const bm = data.bookmarks.find(b => b.id === id);
        if (bm) { bm.folderId = targetId; ok = true; }
      } else if (moveFolderQuiet(id, targetId)) {
        ok = true;
      }
    });
    if (ok) {
      exitMultiSelect();
      renderTree();
      selectFolder(currentFolderId);
      save();
      setSaveState(`已移动 ${batch.length} 项`, "ok");
    }
  } else {
    ok = drag.type === "folder"
      ? await moveFolderTo(drag.id, targetId)
      : await moveBookmarkTo(drag.id, targetId);
  }

  clearDragState();
  return ok;
}

// 右侧：拖起收藏卡片或文件夹卡片
$("#bookmarkList").addEventListener("dragstart", (e) => {
  const item = e.target.closest(".bookmark-item");
  if (!item || e.target.closest(".inline-input")) return;
  const card = item.closest(".folder-card");
  dragData = card
    ? { type: "folder", id: card.dataset.folderId }
    : { type: "bookmark", id: item.dataset.id };
  // 多选模式下拖动已勾选项：整组一起移动
  const key = dragKey(dragData);
  dragBatch = (multiSelectMode && selectedKeys.size > 1 && selectedKeys.has(key))
    ? Array.from(selectedKeys) : null;
  beginDragGhost(item, e);
  if (dragBatch) markBatchDragging(dragBatch);
  item.classList.add("dragging", "drag-source-hidden", "drag-gap");
  // 拖起时快照恒定槽位；整个拖动过程不改 DOM 顺序，只写视觉位移
  const nodes = Array.from($("#bookmarkList").querySelectorAll(".bookmark-item"));
  const rects = new Map(nodes.map(el => [el, layoutRect(el)]));
  const originRect = rects.get(item);
  squeezeState = {
    dragEl: item,
    originalNodes: nodes,
    originRects: rects,
    slots: nodes.map(el => rects.get(el)),
    originIndex: nodes.indexOf(item),
    originCenterX: originRect.left + originRect.width / 2,
    originCenterY: originRect.top + originRect.height / 2,
    lastX: originRect.left + originRect.width / 2,
    lastY: originRect.top + originRect.height / 2,
    dirX: 1, dirY: 0,
    lastTarget: null,
    switchAt: 0,
    index: -1
  };
  e.dataTransfer.effectAllowed = "move";
  // 不写 text/plain：部分内核会把拖拽文本 drop 进搜索框触发以 id 为关键词的误搜索。
  // 扩展内部拖拽只用全局 dragData，故改用自定义 MIME 承载，避免被当普通文本处理。
  e.dataTransfer.setData("application/x-flashstar-drag", dragData.id);
});

// 左侧：只有文件夹名称可拖起（三角、图标、行空白都不触发）
$("#treeRoot").addEventListener("dragstart", (e) => {
  const nameEl = e.target.closest(".node-name");
  if (!nameEl || e.target.closest(".inline-input")) return;
  const row = nameEl.closest(".tree-row");
  if (!row || row.dataset.id === ROOT_ID) return;
  dragData = { type: "folder", id: row.dataset.id };
  // 多选模式下拖动已勾选项：整组一起移动
  const key = itemKey("folder", row.dataset.id);
  dragBatch = (multiSelectMode && selectedKeys.size > 1 && selectedKeys.has(key))
    ? Array.from(selectedKeys) : null;
  beginDragGhost(row, e);
  if (dragBatch) markBatchDragging(dragBatch);
  row.classList.add("dragging");
  nameEl.classList.add("dragging");
  e.dataTransfer.effectAllowed = "move";
  // 同上：不写 text/plain，避免把 id 当文本 drop 到搜索框误触发搜索
  e.dataTransfer.setData("application/x-flashstar-drag", dragData.id);
});

// 全局兜底：拖拽取消/结束时清理状态
document.addEventListener("dragend", clearDragState);

// 左侧树：上/下边缘 = 排序插入，行中间 = 移入；空白处 = 根目录（支持多选整组拖入）
$("#treeRoot").addEventListener("dragover", (e) => {
  if (!dragData) return;
  const row = e.target.closest(".tree-row");
  const isRootRow = row && row.dataset.id === ROOT_ID;
  const targetId = row ? (isRootRow ? null : row.dataset.id) : null;

  let plan = null;
  // 单文件夹拖拽且悬停在非根目录行上/下边缘 → 排序
  if (dragData.type === "folder" && !dragBatch && row && !isRootRow && !isVirtualRoot(targetId)) {
    const rect = row.getBoundingClientRect();
    const rel = (e.clientY - rect.top) / rect.height;
    if (rel < 0.3) plan = { mode: "reorder", targetId, before: true };
    else if (rel > 0.7) plan = { mode: "reorder", targetId, before: false };
  }

  if (plan) {
    // 只有自身后代不可作为插入位置（悬停自身视为可放下，避免禁用光标）
    if (isDescendantOf(dragData.id, targetId)) {
      treeDropPlan = null; clearDropHighlights(); return;
    }
  } else {
    if (!isValidDropTarget(targetId)) { treeDropPlan = null; clearDropHighlights(); return; }
    plan = { mode: "into", targetId };
  }

  treeDropPlan = plan;
  e.preventDefault();
  e.dataTransfer.dropEffect = "move";
  clearDropHighlights();
  if (plan.mode === "reorder") row.classList.add(plan.before ? "drop-before" : "drop-after");
  else (row || $("#treeRoot")).classList.add("drop-target");
});
$("#treeRoot").addEventListener("dragleave", (e) => {
  const row = e.target.closest(".tree-row");
  if (row) row.classList.remove("drop-target", "drop-before", "drop-after");
  if (!e.relatedTarget || !$("#treeRoot").contains(e.relatedTarget)) {
    $("#treeRoot").classList.remove("drop-target");
    treeDropPlan = null;
  }
});
$("#treeRoot").addEventListener("drop", (e) => {
  if (!dragData) return;
  const plan = treeDropPlan;
  e.preventDefault();
  if (plan && plan.mode === "reorder") {
    reorderFolder(dragData.id, plan.targetId, plan.before);
  } else {
    const row = e.target.closest(".tree-row");
    const targetId = row ? (row.dataset.id === ROOT_ID ? null : row.dataset.id) : null;
    if (!isValidDropTarget(targetId)) return;
    performDrop(targetId);
  }
  clearDragState();
});

/* ---------- 右侧网格：恒定槽位命中 + 视觉挤压让位 + 四向彩色边缘线 ---------- */
const HIT_PAD = 13; // 命中容差，略大于 12px 卡片间隙：跟手卡片刚碰边即触发
const SETTING_DRAG_SHADOW_KEY = "bookmarkManager:dragShadow";
const SETTING_DRAG_SPEED_KEY = "bookmarkManager:dragSpeed";
const DRAG_SHADOW_DEFAULT = "outline"; // 推荐：空白轮廓
const DRAG_SPEED_DEFAULT = 200;        // 毫秒，推荐 0.20s
const DRAG_SPEED_MARKS = [150, 200, 250, 300, 350, 400]; // 标记点（毫秒）
const DRAG_SPEED_TICK_COUNT = 10;      // 每 50ms 一条刻度，共 11 条
const DRAG_SPEED_SNAP_MS = 5;          // 拖动靠近标记点时的吸附容差
const DRAG_SPEED_EASING = "cubic-bezier(.2,.8,.25,1)";

function readSettingDragShadow() {
  try {
    const v = localStorage.getItem(SETTING_DRAG_SHADOW_KEY);
    return (v === "content" || v === "outline" || v === "none") ? v : DRAG_SHADOW_DEFAULT;
  } catch (e) { return DRAG_SHADOW_DEFAULT; }
}
function writeSettingDragShadow(val) {
  try { localStorage.setItem(SETTING_DRAG_SHADOW_KEY, val); } catch (e) { /* 忽略 */ }
}
// 兼容旧的秒字符串档位（如 "0.20"），统一换算为毫秒整数
function parseDragSpeed(v) {
  if (v === null || v === undefined || v === "") return DRAG_SPEED_DEFAULT;
  const n = Number(v);
  if (!isFinite(n) || n < 0) return DRAG_SPEED_DEFAULT;
  return Math.max(0, Math.min(500, n <= 0.5 ? Math.round(n * 1000) : Math.round(n)));
}
function readSettingDragSpeed() {
  try { return parseDragSpeed(localStorage.getItem(SETTING_DRAG_SPEED_KEY)); }
  catch (e) { return DRAG_SPEED_DEFAULT; }
}
function writeSettingDragSpeed(ms) {
  try { localStorage.setItem(SETTING_DRAG_SPEED_KEY, String(ms)); } catch (e) { /* 忽略 */ }
}
function formatDragSpeed(ms) {
  return (ms % 10 === 0 ? (ms / 1000).toFixed(2) : (ms / 1000).toFixed(3)) + "s";
}
function describeDragSpeed(ms) {
  return ms === 0 ? "无动画" : ms <= 120 ? "利落" : ms <= 220 ? "均衡" : ms <= 320 ? "柔和" : ms <= 420 ? "舒缓" : "从容";
}
function squeezeTransition() {
  const ms = readSettingDragSpeed();
  return ms === 0 ? "none" : `transform ${formatDragSpeed(ms)} ${DRAG_SPEED_EASING}`;
}
function applyDragShadow() {
  document.body.dataset.dragShadow = readSettingDragShadow();
}
function syncDragSpeedUI() {
  const ms = readSettingDragSpeed();
  // 放入文件夹的目标高亮与挤压归位共用同一节奏
  document.body.style.setProperty("--drag-speed", formatDragSpeed(ms));
  const range = $("#settingDragSpeed");
  range.value = String(ms);
  $("#settingDragSpeedValue").textContent = formatDragSpeed(ms) + " " + describeDragSpeed(ms) + (ms === DRAG_SPEED_DEFAULT ? " · 推荐" : "");
  const nearest = Math.round(ms / 50) * 50;
  Array.from($("#settingDragSpeedTicks").children).forEach(el => {
    el.classList.toggle("on", Number(el.dataset.ms) === nearest);
  });
}
function commitDragSpeed(ms) {
  writeSettingDragSpeed(ms);
  syncDragSpeedUI();
  if (squeezeState && squeezeState.index >= 0) {
    const trans = squeezeTransition();
    squeezeState.originalNodes.forEach(el => { el.style.transition = trans; });
  }
}
// 生成 11 条刻度，仅 0.15–0.40 六处为可点击标记点
(function initDragSpeedTicks() {
  const container = $("#settingDragSpeedTicks");
  for (let i = 0; i <= DRAG_SPEED_TICK_COUNT; i++) {
    const ms = i * 50, isMark = DRAG_SPEED_MARKS.indexOf(ms) >= 0;
    const el = document.createElement("div");
    el.className = "setting-speed-tick" + (isMark ? " major" : "") + (ms === DRAG_SPEED_DEFAULT ? " rec" : "");
    el.style.left = `calc(8px + (100% - 16px) * ${i / DRAG_SPEED_TICK_COUNT})`;
    el.dataset.ms = ms;
    if (isMark) {
      const label = document.createElement("span");
      label.textContent = (ms / 1000).toFixed(2);
      el.appendChild(label);
      el.addEventListener("click", () => commitDragSpeed(ms));
    }
    container.appendChild(el);
  }
})();
$("#settingDragSpeed").addEventListener("input", (e) => {
  const raw = Number(e.target.value);
  const near = DRAG_SPEED_MARKS.find(m => Math.abs(raw - m) <= DRAG_SPEED_SNAP_MS);
  commitDragSpeed(near !== undefined ? near : raw);
});
applyDragShadow();
$("#settingDragShadow").value = readSettingDragShadow();
syncDragSpeedUI();

/** 按拖起时快照的恒定槽位命中卡片（排除源卡，含间隙容差），多个命中取中心最近者 */
function hitCardInList(x, y, pad) {
  if (!squeezeState) return null;
  const { originalNodes, originRects, dragEl } = squeezeState;
  const hits = originalNodes.filter(el => {
    if (el === dragEl) return false;
    const r = originRects.get(el);
    return r && x >= r.left - pad && x <= r.right + pad && y >= r.top - pad && y <= r.bottom + pad;
  });
  if (!hits.length) return null;
  return hits.sort((a, b) => {
    const ra = originRects.get(a), rb = originRects.get(b);
    return Math.hypot(x - (ra.left + ra.width / 2), y - (ra.top + ra.height / 2))
      - Math.hypot(x - (rb.left + rb.width / 2), y - (rb.top + rb.height / 2));
  })[0];
}

/** 四向彩色边缘线：上/下横线、左/右竖线 */
function edgeClass(axis, before) {
  return axis === "y" ? (before ? "edge-top" : "edge-bottom") : (before ? "edge-left" : "edge-right");
}

/** 拖拽键：文件夹 / 收藏 */
function itemDropKey(el) {
  return el.classList.contains("folder-card") ? el.dataset.folderId : el.dataset.id;
}


let squeezeReleaseTimer = null;
let dropIntoPending = false; // drop 已判为移入文件夹：重绘前保留飞入淡出态，不受 dragend 二次清理影响

/** 移除飞入态的 CSS 变量，避免残留影响下一次拖拽 */
function clearMergeVars(el) {
  if (!el) return;
  el.style.removeProperty("--fs-merge-x");
  el.style.removeProperty("--fs-merge-y");
}

/** 切换为「放进文件夹」时：源卡影子从插入位平滑移向目标文件夹并淡出，其余卡片保持让位 */
function releaseSqueeze(targetEl) {
  if (!squeezeState || squeezeState.preserveVisual) return;
  const { dragEl, originalNodes, slots, originIndex } = squeezeState;
  // 已处于飞入态时，无新目标或目标不变都不打断：重新计算会把源卡 transform 清零，
  // 让影子从插入位平滑滑回原槽位（历史上「触发移入影子跑回原位」的根因）
  if (squeezeState.releasing && (!targetEl || squeezeState.intoTarget === targetEl)) return;
  // 没有可汇入的目标槽位时保持当前挤压/飞入态：不进入飞入、也不归零源卡位移
  const targetIdx = targetEl ? originalNodes.indexOf(targetEl) : -1;
  if (targetIdx < 0) return;
  if (squeezeState.index < 0) return;
  squeezeState.index = -1;
  squeezeState.releasing = true;
  squeezeState.intoTarget = targetEl;
  const trans = squeezeTransition();
  const ms = readSettingDragSpeed();
  const from = slots[originIndex];
  const to = slots[targetIdx];
  $("#bookmarkList").querySelectorAll(".bookmark-item").forEach(el => {
    el.style.transition = trans;
    if (el === dragEl && to && from) {
      // 从当前插入位飞向目标文件夹槽位并轻微缩小，表达「这张卡将被收进该文件夹」。
      // 位移同时写入 CSS 变量，由 .into-merge 的 !important 规则托管：
      // 后续任何路径清空内联 transform 都不会让影子滑回原槽位。
      const mx = to.left - from.left + 12, my = to.top - from.top + 10;
      el.style.setProperty("--fs-merge-x", mx + "px");
      el.style.setProperty("--fs-merge-y", my + "px");
      el.style.transform = `translate3d(${mx}px, ${my}px, 0) scale(.86)`;
    }
    // 其余卡片保持当前让位，不在此处归位：一旦清 transform，它们会带过渡滑回 DOM 槽位，
    // 让出的空白从插入位回填到源卡原始槽位，观感就是「一触发移入，影子占位飞回原位」。
    // 让位一直保留到 drop 重绘（或切回排序时由 applySqueeze 重新计算）。
  });
  if (dragEl) dragEl.classList.add("into-merge");
  clearTimeout(squeezeReleaseTimer);
  squeezeReleaseTimer = setTimeout(() => {
    $("#bookmarkList").querySelectorAll(".bookmark-item").forEach(el => {
      el.style.transition = "";
      // 飞入态影子与其余卡片的让位都保留，等重绘统一替换；
      // 在此清零会让影子或空白占位在定时器到期时弹回源卡原位
    });
    squeezeReleaseTimer = null;
  }, ms + 80);
}

/** 退出挤压预览：清位移，保留拖拽状态以便继续拖到其他插入点 */
function clearSqueeze() {
  if (!squeezeState || squeezeState.preserveVisual || squeezeState.releasing) return;
  const { dragEl } = squeezeState;
  squeezeState.index = -1;
  if (dragEl) dragEl.classList.remove("drag-gap");
  $("#bookmarkList").querySelectorAll(".bookmark-item").forEach(el => {
    el.style.transition = "";
    el.style.transform = "";
  });
}

/** 落位时释放挤压状态：仅排序保留视觉让位，放进文件夹由 releaseSqueeze 处理 */
function finishSqueeze() {
  if (!squeezeState) return;
  if (squeezeState.releasing) { resetSqueeze(); return; }
  const { dragEl } = squeezeState;
  squeezeState.preserveVisual = true;
  if (dragEl) dragEl.classList.remove("drag-gap", "dragging", "drag-source-hidden");
}

/** 拖拽结束：彻底释放挤压状态（保留排序落位时的视觉让位，避免重绘前闪回） */
function resetSqueeze() {
  clearSqueeze();
  if (squeezeReleaseTimer) { clearTimeout(squeezeReleaseTimer); squeezeReleaseTimer = null; }
  // drop 后紧随的 dragend 会再次调用 clearDragState：此时状态已清理，
  // 不再二次清零 transform，避免飞入态影子在重绘前弹回源卡原位
  if (!squeezeState) return;
  // 放进文件夹的 drop 已标记保留视觉：等重绘自然替换 DOM，不让影子先弹回原位
  if (dropIntoPending || squeezeState.preserveVisual) { squeezeState = null; return; }
  $("#bookmarkList").querySelectorAll(".bookmark-item.into-merge, .bookmark-item.drag-gap").forEach(el => {
    el.classList.remove("into-merge", "drag-gap");
    clearMergeVars(el);
    el.style.transition = "";
    el.style.transform = "";
  });
  squeezeState = null;
}

/** 读取不受 transform 影响的布局矩形，用于拖起时快照恒定槽位 */
function layoutRect(el) {
  const r = el.getBoundingClientRect();
  const tf = getComputedStyle(el).transform;
  if (!tf || tf === "none") return r;
  try {
    const m = new DOMMatrixReadOnly(tf);
    return {
      left: r.left - m.m41, top: r.top - m.m42,
      right: r.right - m.m41, bottom: r.bottom - m.m42,
      width: r.width, height: r.height
    };
  } catch (e) { return r; }
}

/** 拖动期不搬 DOM：只按最终顺序给所有卡片写视觉位移，源卡化为插入位影子 */
function applySqueeze(insertAt, folderEdge) {
  if (!squeezeState || !squeezeState.dragEl) return false;
  if (squeezeReleaseTimer) { clearTimeout(squeezeReleaseTimer); squeezeReleaseTimer = null; }
  // 从「放进文件夹」的飞入淡出态回摆到排序时：其他卡片照常恢复让位与边缘线，
  // 但源卡影子保持飞入淡出态，不再写新的挤压位移、也不拆掉 into-merge。
  // 否则影子会从文件夹位置滑回插入位，或残留缩放的飞入位移后重新显形。
  const wasReleasing = squeezeState.releasing;
  squeezeState.releasing = false;
  squeezeState.intoTarget = null;
  const { dragEl, originalNodes, slots, originIndex } = squeezeState;
  const at = Math.max(0, Math.min(insertAt, originalNodes.length - 1));
  if (at === squeezeState.index) return true;
  // 命中文件夹 24% 边缘、且插入位跨行/跨列大幅切换时，源卡影子保持在当前挤压位：
  // 否则会先滑回行首插入位、再飞向文件夹，形成两段式「影子跑回去」的观感。
  const prevSlot = slots[squeezeState.index >= 0 ? squeezeState.index : originIndex];
  const nextSlot = slots[at];
  const keepSrc = !!folderEdge && prevSlot && nextSlot && (
    Math.abs(nextSlot.left - prevSlot.left) > (nextSlot.width || 0) * 0.9 ||
    Math.abs(nextSlot.top - prevSlot.top) > (nextSlot.height || 0) * 0.9);
  const finalOrder = originalNodes.filter(el => el !== dragEl);
  finalOrder.splice(at, 0, dragEl);
  const targetIdx = new Map();
  finalOrder.forEach((el, k) => targetIdx.set(el, k));
  const trans = squeezeTransition();
  originalNodes.forEach((el, m) => {
    if (el === dragEl && (keepSrc || wasReleasing)) return;
    const from = slots[m], to = slots[targetIdx.get(el)];
    if (!from || !to) return;
    const dx = to.left - from.left, dy = to.top - from.top;
    el.style.transition = trans;
    el.style.transform = (Math.abs(dx) > 0.5 || Math.abs(dy) > 0.5)
      ? `translate3d(${dx}px, ${dy}px, 0)` : "";
  });
  if (!wasReleasing) {
    dragEl.classList.remove("into-merge");
    clearMergeVars(dragEl);
  }
  dragEl.classList.add("drag-gap");
  squeezeState.index = at;
  return true;
}

// 右侧展示区：恒定槽位命中（源卡不挡路）+ 每卡双落点 + 四向彩色边缘线
$("#bookmarkList").addEventListener("dragover", (e) => {
  if (!dragData) return;
  const x = e.clientX, y = e.clientY;
  const st = squeezeState;
  const nodes = st ? st.originalNodes : Array.from($("#bookmarkList").querySelectorAll(".bookmark-item"));
  const dragEl = st ? st.dragEl : null;
  // 拖动期按拖起时快照的恒定槽位命中，源卡不参与命中；树拖入走事件目标兜底
  const itemEl = st ? hitCardInList(x, y, HIT_PAD) : (e.target.closest(".bookmark-item") || null);
  // 指针停在网格空隙时沿用当前插入点，避免快速拖动掠过间隙时清空挤压
  if (!itemEl || itemEl === dragEl) {
    if (st && st.index >= 0) {
      e.preventDefault();
      e.dataTransfer.dropEffect = "move";
    }
    return;
  }
  const isFolder = itemEl.classList.contains("folder-card");
  const targetId = isFolder ? itemEl.dataset.folderId : itemEl.dataset.id;
  let plan = null, el = itemEl, axis = null, edgeBefore = null, insertAt = null;
  if (!dragBatch && targetId && targetId !== dragData.id) {
    const rect = st ? st.originRects.get(itemEl) : layoutRect(itemEl);
    const relX = (x - rect.left) / rect.width;
    const relY = (y - rect.top) / rect.height;
    const rest = nodes.filter(node => node !== dragEl);
    const idx = rest.indexOf(itemEl);
    if (isFolder) {
      // 文件夹卡片：上下或左右 24% 边缘触发排序，中间 = 移入该文件夹
      if (relY < 0.24 || relX < 0.24) {
        axis = relY < 0.24 ? "y" : "x";
        plan = { mode: "reorder", targetId, before: true, axis };
        insertAt = idx; edgeBefore = true;
      } else if (relY > 0.76 || relX > 0.76) {
        axis = relY > 0.76 ? "y" : "x";
        plan = { mode: "reorder", targetId, before: false, axis };
        insertAt = idx + 1; edgeBefore = false;
      }
    } else if (st) {
      // 收藏卡片：按恒定槽位 + 指针位移方向定插前/插后，同一张卡有前后两个落点；
      // 与已挤压次数、当前空位位置无关，左右/上下对称，反向拖动即在同卡切换落点
      const dx = x - st.lastX, dy = y - st.lastY;
      const dirX = Math.abs(dx) >= 1.5 ? (dx < 0 ? -1 : 1) : st.dirX;
      const dirY = Math.abs(dy) >= 1.5 ? (dy < 0 ? -1 : 1) : (st.dirY || (y < st.originCenterY ? -1 : 1));
      st.dirX = dirX; st.dirY = dirY;
      const targetCenterY = rect.top + rect.height / 2;
      const crossRow = Math.abs(targetCenterY - st.originCenterY) > rect.height * 0.5;
      axis = crossRow ? "y" : "x";
      const before = crossRow ? dirY < 0 : dirX < 0;
      insertAt = idx + (before ? 0 : 1);
      edgeBefore = before;
      plan = { mode: "reorder", targetId: itemDropKey(itemEl), before, axis };
    } else {
      // 目录树拖入等无本地被拖卡片：插到目标之后
      axis = "x";
      insertAt = idx + 1;
      edgeBefore = false;
      plan = { mode: "reorder", targetId, before: false, axis };
    }
  }
  if (!plan) {
    // 文件夹卡片中间区域 = 移入该文件夹；收藏卡片不作为放置目标
    if (!isFolder) { listDropPlan = null; releaseSqueeze(); clearDropHighlights(); return; }
    // 恒定槽位命中在卡片被挤压让位后可能落在视觉空白区：
    // 移入必须指针确实位于该文件夹当前视觉位置，否则沿用当前插入点、不触发飞入
    const vr = itemEl.getBoundingClientRect();
    if (x < vr.left - HIT_PAD || x > vr.right + HIT_PAD || y < vr.top - HIT_PAD || y > vr.bottom + HIT_PAD) {
      if (listDropPlan && listDropPlan.mode === "into") listDropPlan = null;
      if (st && st.index >= 0) { e.preventDefault(); e.dataTransfer.dropEffect = "move"; }
      return;
    }
    plan = { mode: "into", targetId: itemEl.dataset.folderId };
  }
  if (!isValidDropTarget(plan.targetId)) { listDropPlan = null; releaseSqueeze(); clearDropHighlights(); return; }
  listDropPlan = plan;
  if (st) { st.lastX = x; st.lastY = y; }
  e.preventDefault();
  e.dataTransfer.dropEffect = "move";
  clearDropHighlights();
  if (plan.mode === "reorder") {
    if (insertAt !== null && axis && edgeBefore !== null) itemEl.classList.add(edgeClass(axis, edgeBefore));
    if (insertAt === null || !applySqueeze(insertAt, isFolder)) {
      if (insertAt === null) el.classList.add(plan.before ? "drop-before" : "drop-after");
    }
  } else {
    releaseSqueeze(el);
    el.classList.add("drop-target");
  }
});
$("#bookmarkList").addEventListener("dragleave", (e) => {
  const itemEl = e.target.closest(".bookmark-item");
  if (itemEl) itemEl.classList.remove("drop-target", "drop-before", "drop-after");
  if (e.target === $("#bookmarkList")) $("#bookmarkList").classList.remove("drop-target");
  if (!e.relatedTarget || !$("#bookmarkList").contains(e.relatedTarget)) {
    const lr = $("#bookmarkList").getBoundingClientRect();
    const inside = e.clientX >= lr.left && e.clientX <= lr.right && e.clientY >= lr.top && e.clientY <= lr.bottom;
    if (!inside) { listDropPlan = null; clearSqueeze(); }
  }
});
$("#bookmarkList").addEventListener("drop", (e) => {
  if (!dragData) return;
  const plan = listDropPlan;
  e.preventDefault();
  if (plan && plan.mode === "reorder") {
    finishSqueeze(); // 仅排序保留视觉让位，等重绘新顺序，避免闪回
    reorderInList(dragData.id, dragData.type, plan.targetId, plan.before)
      .then(ok => { if (ok === false) renderBookmarks(); });
  } else {
    // 放进文件夹：保留飞入淡出视觉直到重绘，避免同步 clearDragState 让空位弹回源卡原位
    dropIntoPending = true;
    if (squeezeState) squeezeState.preserveVisual = true;
    performDrop(plan ? plan.targetId : currentFolderId).then(() => {
      dropIntoPending = false;
      renderBookmarks();
      // 重绘后兜底清掉可能残留的影子类，避免个别内核未派发 dragend 时留下空白轮廓
      document.querySelectorAll(".drag-gap, .into-merge, .drag-source-hidden")
        .forEach(el => el.classList.remove("drag-gap", "into-merge", "drag-source-hidden"));
    });
  }
  clearDragState();
});

/* ============================================================
   网格工具栏事件：1-6 列预设 + 自定义列数
   ============================================================ */
function setupGridControls() {
  document.querySelectorAll(".preset-btn").forEach(btn => {
    btn.addEventListener("click", () => {
      document.querySelectorAll(".preset-btn").forEach(b => b.classList.remove("active"));
      btn.classList.add("active");
      $("#gridCols").value = btn.dataset.cols;
      applyGrid();
    });
  });

  const input = $("#gridCols");
  input.addEventListener("keydown", (e) => {
    if (e.key === "Enter") { e.preventDefault(); input.blur(); }
  });
  input.addEventListener("blur", () => {
    // 自定义列数时取消预设高亮
    document.querySelectorAll(".preset-btn").forEach(b => b.classList.remove("active"));
    applyGrid();
  });
}

/* ============================================================
   左侧树：全部展开 / 全部折叠
   ============================================================ */
$("#expandAllTree").addEventListener("click", () => {
  document.querySelectorAll("#treeRoot .tree-node").forEach(n => {
    if (n.querySelector(":scope > .tree-children")) n.classList.add("expanded");
  });
});
$("#collapseAllTree").addEventListener("click", () => {
  document.querySelectorAll("#treeRoot .tree-node").forEach(n => n.classList.remove("expanded"));
});

/* ============================================================
   左侧目录树：图钉固定 / 悬停显示（自动隐藏）
   ------------------------------------------------------------
   - 默认固定：侧边栏常驻显示
   - 点图钉取消固定：侧边栏滑出，鼠标移到最左边缘即临时显示，移出后隐藏
   ============================================================ */
const appMainEl = document.querySelector(".app-main");
const sidebarEl = $("#sidebar");
const sidebarEdge = $("#sidebarEdge");
const pinBtn = $("#pinSidebar");

function setSidebarPinned(pinned) {
  appMainEl.classList.toggle("sidebar-collapsed", !pinned); // 取消固定 = 自动隐藏模式
  sidebarEl.classList.remove("peek");                       // 复位临时显示
  pinBtn.classList.toggle("pinned", pinned);
  pinBtn.classList.toggle("pin-off", !pinned);           // Emoji 模式下用灰度区分未固定态
  pinBtn.innerHTML = pinned ? iconHtml("pin") : iconHtml("pinOff");
  pinBtn.title = pinned
    ? "已固定目录树栏，点击可取消固定（改为悬停显示）"
    : "已取消固定，鼠标移到最左边缘可显示目录树栏；点击可重新固定";
}

pinBtn.addEventListener("click", () => {
  setSidebarPinned(!pinBtn.classList.contains("pinned"));
});

// 初始为固定态：用渐变图钉图标覆盖 HTML 里的占位图标
pinBtn.innerHTML = iconHtml("pin");

// 自动隐藏模式：鼠标移到最左边缘热区 → 滑出侧边栏
sidebarEdge.addEventListener("mouseenter", () => {
  if (appMainEl.classList.contains("sidebar-collapsed")) sidebarEl.classList.add("peek");
});
// 鼠标移出侧边栏 → 收回隐藏
sidebarEl.addEventListener("mouseleave", () => {
  if (appMainEl.classList.contains("sidebar-collapsed")) sidebarEl.classList.remove("peek");
});

/* ============================================================
   当前目录搜索：名称 / URL / 文件夹名称（含子目录）
   ============================================================ */
// 「实时搜索」开关状态：与设置里的复选框一样存 localStorage（"1"/"0"），无记录默认不启用
const SETTING_REALTIME_SEARCH_KEY = "bookmarkManager:realtimeSearch";

function readRealtimeSearch() {
  try {
    return localStorage.getItem(SETTING_REALTIME_SEARCH_KEY) === "1";
  } catch (e) { return false; }
}

function writeRealtimeSearch(val) {
  try {
    localStorage.setItem(SETTING_REALTIME_SEARCH_KEY, val ? "1" : "0");
  } catch (e) { /* 忽略 */ }
}

// 打开页面时回填上次状态；勾选状态变化即时保存（关闭插件再打开仍记住）
$("#realtimeSearch").checked = readRealtimeSearch();
$("#realtimeSearch").addEventListener("change", (e) => {
  writeRealtimeSearch(e.target.checked);
});

// 拖拽收藏时 dragstart 只写自定义 MIME（application/x-flashstar-drag），不写 text/plain；
// 这里仍阻止搜索框接收任何拖拽落入，避免外部文本等被 drop 进输入框触发误搜索。
$("#searchInput").addEventListener("dragover", (e) => { e.preventDefault(); });
$("#searchInput").addEventListener("drop", (e) => { e.preventDefault(); });
// 真正执行搜索：把输入框当前值写进 searchKeyword 再渲染（避免输入过程中频繁重建列表）
function commitSearch() {
  searchKeyword = $("#searchInput").value;
  $("#searchClear").hidden = !searchKeyword;
  renderBookmarks();
}
// 输入事件：只更新清除按钮显隐；仅「实时搜索」勾选时才搜索（默认不勾选 → 输入不卡）
$("#searchInput").addEventListener("input", (e) => {
  $("#searchClear").hidden = !e.target.value;
  if ($("#realtimeSearch").checked) commitSearch();
});
// 回车：无论是否实时搜索，都按当前输入执行一次搜索
$("#searchInput").addEventListener("keydown", (e) => {
  if (e.key === "Enter") { e.preventDefault(); commitSearch(); }
});
// 清除按钮：清空并立即恢复未搜索状态
$("#searchClear").addEventListener("click", () => {
  $("#searchInput").value = "";
  searchKeyword = "";
  $("#searchClear").hidden = true;
  renderBookmarks();
  $("#searchInput").focus();
});

/* ============================================================
   浏览器收藏夹导入：解析 Netscape Bookmark HTML（<DL><DT>…）
   ------------------------------------------------------------
   主流浏览器导出的书签 HTML 标准结构：
     <DT><H3>文件夹</H3>
     <DL><p>
       <DT><A HREF="https://…">链接</A>
       <DT><H3>子文件夹</H3>
       <DL><p>…</DL><p>
     </DL><p>
   导入策略：顶层目录名映射内置根目录（收藏夹栏 / 其他收藏夹 / 移动收藏夹），
   内容一律追加到目标目录末尾；同级同名文件夹合并，链接仅在「同一落点文件夹下浏览器已有相同 URL」时去重；
   只追加，不删除或改动任何现有数据。
   ============================================================ */

/** 收集当前 data 中全部 id（文件夹树 + 收藏），供新 id 去重 */
function collectAllIds() {
  const ids = new Set(data.bookmarks.map(b => b.id));
  const walk = (list) => list.forEach(f => {
    ids.add(f.id);
    if (f.children && f.children.length) walk(f.children);
  });
  walk(data.folders);
  return ids;
}

/** 生成不与现有数据冲突的唯一 id */
function genId(ids, prefix) {
  let i = 1, id;
  do { id = prefix + (i++); } while (ids.has(id));
  ids.add(id);
  return id;
}

/** 导入顶层标题命中内置根目录类型：与浏览器根识别共用 ROOT_ALIASES */
function importRootType(title) {
  return rootTypeFromTitle(title);
}

/** 点击「增量导入」时先弹出的目录对应确认文案（只列别名，不点名具体浏览器） */
const IMPORT_CONFIRM_TEXT = [
  "增量导入在不同浏览器的目录对应如下：",
  "收藏夹栏 == 收藏栏 == 书签栏",
  "其它收藏 == 其他收藏夹 == 其他书签",
  "手机收藏夹 == 移动收藏夹 == 移动设备书签"
].join("\n");

/** 取内置根目录对应的 folder 对象（扩展环境外返回 null）。
 *  优先按浏览器真实一级目录名匹配 data.folders 里的虚拟根——名称来自 getTree，最可靠；
 *  browserRoots.folderType 在缓存帧里可能是旧值/失配，仅作兜底，避免全部落进 other。 */
function importRootFolder(type) {
  if (!IS_EXTENSION || !type) return null;
  const aliases = ROOT_ALIASES[type] || [];
  const byName = data.folders.find(f => f.virtualRoot
    && aliases.some(a => a.toLowerCase() === String(f.name || "").trim().toLowerCase()));
  if (byName) return byName;
  const root = browserRoots.find(r => r.folderType === type);
  if (!root) return null;
  const hit = findFolder(root.internalId);
  return hit ? hit.folder : null;
}

/** 默认落点：收藏夹栏 → 其他收藏夹 → 移动收藏夹；再兜底到第一个虚拟根，绝不落到数据顶层
 *  （否则写回时 parentId 会用 ROOT_CHROME_ID，把所有一级目录挤进「其他收藏夹」）。 */
function importFallbackFolder() {
  return importRootFolder("bar") || importRootFolder("other") || importRootFolder("mobile")
    || data.folders.find(f => f.virtualRoot) || null;
}

/** 检测导入文件顶层是否含「手机收藏夹」内置根别名（用于未激活时的降级目录选择） */
function detectTopMobile(htmlText) {
  const doc = new DOMParser().parseFromString(htmlText, "text/html");
  const dl = doc.querySelector("dl");
  if (!dl) return false;
  const dts = dl.querySelectorAll(":scope > dt");
  for (let i = 0; i < dts.length; i++) {
    const h3 = dts[i].querySelector(":scope > h3");
    if (h3 && importRootType((h3.textContent || "").trim()) === "mobile") return true;
  }
  return false;
}

/** 把新 id 追加到目标目录混合顺序表末尾，保证导入内容排在最后 */
function appendOrder(folderId, id) {
  const arr = getOrderArr(folderId);
  if (arr && !arr.includes(id)) arr.push(id);
}

/** 解析 Netscape 书签 HTML，合并进 data 树，返回 { folders, bookmarks, skipped } 统计。
 *  mobileFallbackType：移动收藏夹未激活时，用户选择的降级落点（"bar" 或 "other"）；为空则维持默认。 */
function importBookmarks(htmlText, mobileFallbackType) {
  const doc = new DOMParser().parseFromString(htmlText, "text/html");
  const rootDl = doc.querySelector("dl");
  if (!rootDl) return { folders: 0, bookmarks: 0, skipped: 0 };

  const ids = collectAllIds();
  const stats = { folders: 0, bookmarks: 0, skipped: 0 };
  // 去重基准：只与浏览器现有书签对比，且必须落在同一个文件夹（同级同名）下才算重复。
  // 用 folderId -> Set(url) 分组；导入文件内部的重复不写入这些集合，因此不会被互相跳过。
  const existingByFolder = new Map();
  data.bookmarks.forEach(b => {
    if (!existingByFolder.has(b.folderId)) existingByFolder.set(b.folderId, new Set());
    existingByFolder.get(b.folderId).add(b.url);
  });

  // 顶层散落链接与无法识别的顶层目录，统一落到收藏夹栏（本地模式落到数据顶层）
  const fallback = importFallbackFolder();
  const topList = fallback ? fallback.children : data.folders;
  const topFolderId = fallback ? fallback.id : null;

  /** 同级同名文件夹合并，否则新建并追加到末尾 */
  const ensureFolder = (list, folderId, name) => {
    let f = list.find(x => x.name === name);
    if (f) return f;
    f = { id: genId(ids, "folder"), name, children: [], childOrder: [] };
    list.push(f);
    appendOrder(folderId, f.id);
    stats.folders++;
    return f;
  };

  /** 追加一条收藏；仅当同一落点文件夹下浏览器已有相同 URL 才跳过（文件内部重复不跳过） */
  const addBookmark = (folderId, name, url, icon) => {
    if (!url) return;
    const bucket = existingByFolder.get(folderId);
    if (bucket && bucket.has(url)) { stats.skipped++; return; }
    const id = genId(ids, "bm");
    icon = safeIcon(icon); // 只保留内联 base64 图标，外链 ICON 一律丢弃
    data.bookmarks.push({ id, name, url, folderId, icon });
    if (icon) iconMap[url] = icon;
    appendOrder(folderId, id);
    stats.bookmarks++;
  };

  /** 解析一个 <DL>；list 为当前落点的 children，folderId 为落点 id，isTop 表示是否为导入文件顶层 */
  const parseDl = (dl, list, folderId, isTop) => {
    const dts = dl.querySelectorAll(":scope > dt");
    dts.forEach(dt => {
      const h3 = dt.querySelector(":scope > h3");
      const a = dt.querySelector(":scope > a[href]");
      const childDl = dt.querySelector(":scope > dl");

      if (h3) {
        const name = (h3.textContent || "未命名文件夹").trim();
        // 只有顶层才做内置根目录映射；子层级同名的按普通文件夹处理
        const rootType = isTop ? importRootType(name) : null;
        let rootFolder = rootType ? importRootFolder(rootType) : null;
        // 移动收藏夹未激活（API 读不到空的移动收藏夹）时，按用户选择的降级目录落点，
        // 并在该目录下保留一个同名子文件夹，便于日后在浏览器里手动搬回移动收藏夹。
        if (isTop && rootType === "mobile" && !rootFolder && mobileFallbackType) {
          const fallbackRoot = importRootFolder(mobileFallbackType);
          if (fallbackRoot) {
            const mobileFolder = ensureFolder(fallbackRoot.children, fallbackRoot.id, name);
            if (childDl) parseDl(childDl, mobileFolder.children, mobileFolder.id, false);
            return;
          }
        }
        if (rootFolder) {
          if (childDl) parseDl(childDl, rootFolder.children, rootFolder.id, false);
        } else {
          const f = ensureFolder(list, folderId, name);
          if (childDl) parseDl(childDl, f.children, f.id, false);
        }
      } else if (a) {
        const url = a.getAttribute("href") || "";
        const name = (a.textContent || url).trim();
        const icon = a.getAttribute("ICON") || a.getAttribute("ICON_URI") || a.getAttribute("ICON_URL") || "";
        addBookmark(folderId, name, url, icon);
      } else if (childDl) {
        // 无标题包裹的 <dl> → 递归到同一层级
        parseDl(childDl, list, folderId, isTop);
      }
    });
  };

  parseDl(rootDl, topList, topFolderId, true);
  return stats;
}

/* ---------- 导入：只追加，不删除任何现有收藏 ---------- */
/** 弹出「手机收藏夹」落点选择弹窗，返回用户选择的内置根类型（"bar" / "other"） */
let mobileFallbackResolve = null;
function askMobileFallback() {
  $("#mobileFallbackModal").classList.add("show");
  return new Promise(resolve => { mobileFallbackResolve = resolve; });
}
function settleMobileFallback(type) {
  $("#mobileFallbackModal").classList.remove("show");
  if (mobileFallbackResolve) { const r = mobileFallbackResolve; mobileFallbackResolve = null; r(type); }
}
$("#mobileFallbackBar").addEventListener("click", () => settleMobileFallback("bar"));
$("#mobileFallbackOther").addEventListener("click", () => settleMobileFallback("other"));

$("#btnImportAppend").addEventListener("click", () => {
  // 先说明不同浏览器的目录对应关系，用户确认后才弹出文件选择框
  if (!window.confirm(IMPORT_CONFIRM_TEXT)) return;
  $("#importFile").click();
});

// 选择文件后读取并解析
$("#importFile").addEventListener("change", (e) => {
  const file = e.target.files && e.target.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = async () => {
    // 导入前先刷新一次浏览器收藏夹：确保内存中的一级目录（虚拟根）与浏览器实际一致。
    // 若刚清空/删除过一级目录却没刷新，内存里可能已无虚拟根，直接导入会因找不到落点
    // 而全部挤进「其他收藏夹」；从浏览器读回完整根目录后再导入即可正确归位。
    if (IS_EXTENSION) {
      try { await reloadFromBrowser(); }
      catch (err) { console.warn("[import] 导入前刷新浏览器收藏夹失败", err); }
    }
    // 移动端收藏夹在部分浏览器未激活时 API 完全读不到、也无法写入（电脑端通常不显示该目录）。
    // 此时若导入文件含「手机收藏夹」，弹出两个明确选项让用户选落点，避免静默降级。
    let mobileFallbackType = null;
    if (IS_EXTENSION && detectTopMobile(reader.result) && !importRootFolder("mobile")) {
      mobileFallbackType = await askMobileFallback();
    }
    if (!await backupBefore("导入收藏")) return; // 备份失败：取消导入
    const result = importBookmarks(reader.result, mobileFallbackType);
    normalizeOrder(); // 新内容已追加到各目录 children 末尾，这里补齐混合顺序表
    renderTree();
    clearSelection();
    selectFolder(currentFolderId);
    save();
    if (result.folders || result.bookmarks) {
      const dup = result.skipped ? `，跳过 ${result.skipped} 条重复链接` : "";
      alert(`导入完成：新增 ${result.bookmarks} 条收藏、${result.folders} 个文件夹${dup}`);
    } else if (result.skipped) {
      alert(`导入完成：${result.skipped} 条链接已存在，未重复添加`);
    } else {
      alert("未解析到有效收藏（文件中没有标准的 Netscape <A>/<H3> 书签结构）");
    }
  };
  reader.readAsText(file, "UTF-8");
  e.target.value = ""; // 允许重复选择同一文件
});

/* ============================================================
   导出：当前 data 树 → 标准 Netscape Bookmark HTML
   ------------------------------------------------------------
   生成浏览器可直接导入的 HTML，通过 <a download> 触发下载。
   ============================================================ */
/* ------------------------------------------------------------
   导出图标：从浏览器 favicon 缓存抓取并内嵌为 base64（MV3 标准 /_favicon/ 端点）
   - 只处理 http(s) 且当前无 icon 的条目（已有导入 ICON 的原样沿用）
   - 浏览器对"无缓存站点"会返回统一的默认图，必须识别并跳过
   - 失败/不支持时降级为无图标导出，不阻断备份
   ------------------------------------------------------------ */
const FAVICON_B64_PREFIX = "data:image/png;base64,";

/** Uint8Array → base64（分块转，避免 apply 参数过多栈溢出） */
function bytesToBase64(bytes) {
  let bin = "";
  const CH = 0x8000;
  for (let i = 0; i < bytes.length; i += CH) {
    bin += String.fromCharCode.apply(null, bytes.subarray(i, i + CH));
  }
  return btoa(bin);
}

/** 抓单个 URL 的 favicon 字节；非 PNG 或失败返回 null */
async function fetchFaviconBytes(pageUrl, size) {
  try {
    const u = new URL(chrome.runtime.getURL("/_favicon/"));
    u.searchParams.set("pageUrl", pageUrl);
    u.searchParams.set("size", String(size || 16));
    const resp = await fetch(u.toString());
    if (!resp || !resp.ok) return null;
    const buf = new Uint8Array(await resp.arrayBuffer());
    // PNG 魔数 89 50 4E 47；错误页/非图标直接丢弃
    if (buf.length < 8 || buf[0] !== 0x89 || buf[1] !== 0x50 || buf[2] !== 0x4e || buf[3] !== 0x47) return null;
    return buf;
  } catch (e) { return null; }
}

/** 字节签名（长度 + 校验和），用于识别浏览器统一默认图 */
function faviconSig(buf) {
  let sum = 0;
  for (let i = 0; i < buf.length; i++) sum = (sum + buf[i]) | 0;
  return buf.length + ":" + sum;
}

/** 为导出抓取图标：返回 { url -> data:image/png;base64,... }；默认图与失败项跳过 */
async function collectExportIcons(onProgress) {
  const out = {};
  if (!IS_EXTENSION || !chrome.runtime || !chrome.runtime.getURL || typeof fetch !== "function") return out;
  const targets = data.bookmarks.filter(b => !b.icon && /^https?:\/\//i.test(b.url));
  if (!targets.length) return out;

  // 默认图基准：抓一个绝不可能缓存的 host；拿到签名后据此过滤统一默认图
  const probe = await fetchFaviconBytes("https://__flashstar_probe_invalid__.invalid/");
  const probeSig = probe ? faviconSig(probe) : null;

  const CONC = 24;
  let done = 0;
  for (let i = 0; i < targets.length; i += CONC) {
    const batch = targets.slice(i, i + CONC);
    await Promise.all(batch.map(async b => {
      const buf = await fetchFaviconBytes(b.url, 16);
      if (buf) {
        const sig = faviconSig(buf);
        if (sig !== probeSig) out[b.url] = FAVICON_B64_PREFIX + bytesToBase64(buf);
      }
      done++;
    }));
    if (onProgress) onProgress(done, targets.length);
    await new Promise(r => setTimeout(r, 0)); // 让出主线程，保持界面响应
  }
  return out;
}

/** 生成标准 Netscape 书签 HTML 文本。
 *  顺序严格沿用界面显示的混合顺序表：顶层 data.rootOrder、各目录 folder.childOrder；
 *  文件夹与收藏交叉输出；三个内置根目录各自作为一级文件夹输出，回环导入时才能按别名归位。
 *  iconOverride：导出前异步抓取到的 { url -> dataURI }，优先于 b.icon。 */
function buildExportHtml(iconOverride) {
  const esc = (s) => String(s)
    .replace(/&/g, "&amp;").replace(/</g, "&lt;")
    .replace(/>/g, "&gt;").replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;").replace(/`/g, "&#96;");
  const ts = Math.floor(Date.now() / 1000);
  const iconAttr = (b) => {
    const ic = safeIcon((iconOverride && iconOverride[b.url]) || b.icon || "");
    return ic ? ` ICON="${esc(ic)}"` : "";
  };

  // 按父目录预分组：避免逐层重复 filter 全量收藏
  const linksByFolder = new Map();
  data.bookmarks.forEach(b => {
    const key = (b.folderId === null || b.folderId === undefined) ? ROOT_ORDER_KEY : b.folderId;
    if (!linksByFolder.has(key)) linksByFolder.set(key, []);
    linksByFolder.get(key).push(b);
  });
  const linksOf = folderId => linksByFolder.get(
    (folderId === null || folderId === undefined) ? ROOT_ORDER_KEY : folderId
  ) || [];

  /** 与 currentItems() 一致：按混合顺序表列出该目录的直接子项（文件夹 + 收藏） */
  const orderedItems = (folderId, folders) => {
    const byId = new Map();
    folders.forEach(f => byId.set(f.id, { kind: "folder", data: f }));
    linksOf(folderId).forEach(b => byId.set(b.id, { kind: "bm", data: b }));
    const order = getOrderArr(folderId) || [];
    const out = [], seen = new Set();
    order.forEach(id => {
      if (byId.has(id) && !seen.has(id)) { out.push(byId.get(id)); seen.add(id); }
    });
    byId.forEach((item, id) => { if (!seen.has(id)) out.push(item); }); // 顺序表遗漏的追加到末尾
    return out;
  };

  /** 输出一层条目；内置根目录也输出为一级文件夹，三个目录各自成组，回环导入才能归位 */
  const emitItems = (folderId, folders, indent) => orderedItems(folderId, folders).map(item => {
    if (item.kind === "bm") {
      const b = item.data;
      return `${indent}<DT><A HREF="${esc(b.url)}" ADD_DATE="${ts}"${iconAttr(b)}>${esc(b.name)}</A>\n`;
    }
    const f = item.data;
    const kids = f.children || [];
    return `${indent}<DT><H3 ADD_DATE="${ts}">${esc(f.name)}</H3>\n`
      + `${indent}<DL><p>\n`
      + emitItems(f.id, kids, indent + "    ")
      + `${indent}</DL><p>\n`;
  }).join("");

  let html = `<!DOCTYPE NETSCAPE-Bookmark-file-1>
<!-- This is an automatically generated file.
     It will be read and overwritten.
     DO NOT EDIT! -->
<META HTTP-EQUIV="Content-Type" CONTENT="text/html; charset=UTF-8">
<TITLE>Bookmarks</TITLE>
<H1>Bookmarks</H1>
<DL><p>`;

  html += emitItems(null, data.folders, "    ");
  html += `</DL><p>`;
  return html;
}

/** 保存导出：优先用系统保存窗口选位置，不支持则回退到下载。
 *  图标抓取放在保存窗口确认之后：showSaveFilePicker 必须在用户手势内调用，
 *  否则 transient activation 过期会被浏览器拒绝；拿到 handle 后再慢慢抓图标。 */
async function saveExport(name) {
  let handle = null;
  if (window.showSaveFilePicker) {
    try {
      handle = await window.showSaveFilePicker({
        suggestedName: name,
        types: [{ description: "HTML 书签文件", accept: { "text/html": [".html", ".htm"] } }]
      });
    } catch (err) {
      if (err && err.name === "AbortError") return false; // 用户取消
      handle = null; // 其它错误 → 回退到普通下载
    }
  }

  // 抓图标（失败不阻断导出）：有进度提示，无图标时保持原行为
  let icons = null;
  try {
    icons = await collectExportIcons((done, total) => {
      setSaveState(`正在抓取图标 ${done}/${total}…`, "warn");
    });
  } catch (e) { icons = null; }
  const html = buildExportHtml(icons);

  if (handle) {
    try {
      const writable = await handle.createWritable();
      await writable.write(html);
      await writable.close();
      return true;
    } catch (err) { /* 写入失败 → 回退到普通下载 */ }
  }
  const blob = new Blob([html], { type: "text/html;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
  return true;
}

$("#btnExport").addEventListener("click", async () => {
  // 直接调系统保存窗口选位置并编辑文件名
  const name = `bookmarks-${new Date().toISOString().slice(0, 10)}.html`;
  const ok = await saveExport(name);
  if (!ok) return; // 用户取消了保存

  // 根据设置决定是否跳转到浏览器导入界面（默认不跳转）
  if (readSettingJumpImport()) {
    setSaveState("已导出 " + name + " · 已打开浏览器导入页，请选择刚下载的文件导入", "ok");
    try {
      if (chrome && chrome.tabs && chrome.tabs.create) {
        chrome.tabs.create({ url: "chrome://settings/importExportBookmark" });
      } else {
        window.open("chrome://settings/importExportBookmark", "_blank");
      }
    } catch (e) {
      setSaveState("已导出，请手动打开浏览器设置 → 导入/导出收藏夹 导入", "warn");
    }
  } else {
    setSaveState("已导出 " + name, "ok");
  }
});

/* ============================================================
   设置：导出后是否跳转浏览器导入界面（默认关闭）
   ============================================================ */
const SETTING_JUMP_IMPORT_KEY = "bookmarkManager:exportJumpImport";

function readSettingJumpImport() {
  try {
    return localStorage.getItem(SETTING_JUMP_IMPORT_KEY) === "1";
  } catch (e) { return false; }
}

function writeSettingJumpImport(val) {
  try {
    localStorage.setItem(SETTING_JUMP_IMPORT_KEY, val ? "1" : "0");
  } catch (e) { /* 忽略 */ }
}

// 打开设置弹窗：回填当前复选框与下拉选项状态
$("#btnSettings").addEventListener("click", () => {
  $("#settingJumpImport").checked = readSettingJumpImport();
  $("#settingFooterAlways").checked = readSettingFooterAlways();
  $("#settingDragShadow").value = readSettingDragShadow();
  syncDragSpeedUI();
  $("#settingsModal").classList.add("show");
});

// 复选框变化即时保存（关闭弹窗即生效）
$("#settingJumpImport").addEventListener("change", (e) => {
  writeSettingJumpImport(e.target.checked);
});

// 拖拽影子与让位速度即时保存并生效
$("#settingDragShadow").addEventListener("change", (e) => {
  writeSettingDragShadow(e.target.value);
  applyDragShadow();
});

// 关闭设置弹窗
$("#settingsClose").addEventListener("click", () => $("#settingsModal").classList.remove("show"));

/* 设置弹窗内容区可滚动：展开折叠项后仅在其未完整可见时滚入视野
   - 展开内容在当前可视区已完整显示时，不做滚动
   - 折叠项整体能放下但被截断时，居中显示完整内容
   - 折叠项比可视区高时，把展开标题（summary）滚到可视区中间
   - 展开后稍作延迟再平滑滚动，让展开动作先呈现
   - 用捕获阶段监听 toggle（该事件不冒泡），动态插入的标签忽略名单同样生效 */
(function () {
  const body = document.querySelector("#settingsModal .modal-body");
  if (!body) return;
  body.addEventListener("toggle", (e) => {
    const d = e.target;
    if (!d || d.tagName !== "DETAILS" || !d.open) return;
    setTimeout(() => {
      if (!d.open) return;
      const cRect = body.getBoundingClientRect();
      const dRect = d.getBoundingClientRect();
      if (dRect.top >= cRect.top - 1 && dRect.bottom <= cRect.bottom + 1) return;
      const sRect = (d.querySelector("summary") || d).getBoundingClientRect();
      const maxScroll = body.scrollHeight - body.clientHeight;
      let target;
      if (dRect.height <= cRect.height) {
        target = body.scrollTop + (dRect.top - cRect.top) - (cRect.height - dRect.height) / 2;
      } else {
        target = body.scrollTop + (sRect.top - cRect.top) - cRect.height / 2;
      }
      target = Math.max(0, Math.min(target, maxScroll));
      if (typeof body.scrollTo === "function") {
        body.scrollTo({ top: target, behavior: "smooth" });
      } else {
        body.scrollTop = target;
      }
    }, 80);
  }, true);
})();

/* ============================================================
   设置：底部操作提示是否常显示（默认常显示）
   - 提示整行是一个 footer div，隐藏即给它加 hidden 属性
   - 点最右侧「×」隐藏（取消常显示）；设置里勾选「常显示」则去掉 hidden
   - 状态存 localStorage，写法与「导出后跳转」设置一致
   ============================================================ */
const SETTING_FOOTER_ALWAYS_KEY = "bookmarkManager:footerAlways";
const tipsFooterEl = $("#tipsFooter");
const footerHideBtn = $("#footerHideBtn");
const settingFooterAlways = $("#settingFooterAlways");

function readSettingFooterAlways() {
  try {
    const v = localStorage.getItem(SETTING_FOOTER_ALWAYS_KEY);
    return v === null ? true : v === "1"; // 无记录=首次打开，默认常显示
  } catch (e) { return true; }
}

function writeSettingFooterAlways(val) {
  try {
    localStorage.setItem(SETTING_FOOTER_ALWAYS_KEY, val ? "1" : "0");
  } catch (e) { /* 忽略 */ }
}

// 应用状态：always=true 去掉 hidden 属性显示；false 加上 hidden 属性隐藏整行
function applyFooterAlways(always) {
  if (always) tipsFooterEl.removeAttribute("hidden");
  else tipsFooterEl.setAttribute("hidden", "");
  settingFooterAlways.checked = always;
  writeSettingFooterAlways(always);
}

// 点最右侧「×」：隐藏整行（取消常显示）
footerHideBtn.addEventListener("click", () => applyFooterAlways(false));

// 设置里的常显示开关
settingFooterAlways.addEventListener("change", (e) => applyFooterAlways(e.target.checked));

// 初始化：按持久化状态套用（默认常显示）
applyFooterAlways(readSettingFooterAlways());

// 底部提示：默认只显示一行卡片；点击「▾ 点击查看更多操作提示」原地展开为多行
(function () {
  const btn = $("#footerMoreBtn");
  const arrow = $("#footerArrow");
  const label = $("#footerMoreText");
  if (!btn) return;
  const setExpanded = (expanded) => {
    tipsFooterEl.classList.toggle("expanded", expanded);
    btn.classList.toggle("open", expanded);
    btn.title = expanded ? "折叠操作提示" : "查看更多操作提示";
    if (arrow) arrow.textContent = expanded ? "▴" : "▾";
    if (label) label.textContent = expanded ? "点击折叠" : "点击查看更多操作提示";
  };
  btn.addEventListener("click", () => setExpanded(!tipsFooterEl.classList.contains("expanded")));
  footerHideBtn.addEventListener("click", () => setExpanded(false));
})();


/* ============================================================
   备份/回退面板事件
   ============================================================ */
$("#btnBackup").addEventListener("click", () => {
  $("#backupModal").classList.add("show");
  renderBackupPanel();
});
$("#backupClose").addEventListener("click", () => $("#backupModal").classList.remove("show"));
$("#backupModal").addEventListener("click", (e) => {
  if (e.target === $("#backupModal")) $("#backupModal").classList.remove("show");
});
$("#backupExport").addEventListener("click", () => $("#btnExport").click());
$("#backupNow").addEventListener("click", async () => {
  const btn = $("#backupNow");
  btn.disabled = true;
  await recordBackup("立即备份 · 全量备份", "base");
  await renderBackupPanel();
  btn.disabled = false;
});
$("#backupList").addEventListener("click", async (e) => {
  const btn = e.target.closest(".backup-restore");
  if (!btn) return;
  const id = btn.getAttribute("data-id");
  const row = btn.closest(".backup-item");
  const time = row ? (row.querySelector(".backup-time") || {}).textContent : "";
  if (!confirm("确定回退到 " + (time || "该备份") + " 的收藏状态吗？\n\n将写回浏览器收藏夹：这段时间之后新增的内容会被移除、被删的内容会恢复。建议先点「立即备份」保存当前状态。")) return;
  btn.disabled = true;
  btn.textContent = "回退中…";
  try {
    await restoreBackup(id);
    $("#backupModal").classList.remove("show");
    setSaveState("已回退到 " + (time || "所选备份") + " · " + fmtTime(new Date()), "ok");
  } catch (err) {
    alert("回退失败：" + (err && err.message ? err.message : "未知错误"));
    btn.disabled = false;
    btn.textContent = "回退到此";
  }
});


$("#settingsModal").addEventListener("click", (e) => {
  if (e.target === $("#settingsModal")) $("#settingsModal").classList.remove("show");
});

/* ============================================================
   添加收藏：右上角按钮 → 弹窗表单 → 新增到当前文件夹
   ============================================================ */
function showAddModal() {
  $("#addName").value = "";
  $("#addUrl").value = "";
  // 扩展里页面根目录映射到「其他收藏夹」，避免收藏落到浏览器外
  const hit = findFolder(effectiveTargetId(currentFolderId));
  $("#addTargetFolder").textContent = hit ? hit.folder.name : "收藏夹（根目录）";
  $("#addModal").classList.add("show");
  setTimeout(() => $("#addName").focus(), 30);
}

async function confirmAddBookmark() {
  const name = $("#addName").value.trim();
  const url = $("#addUrl").value.trim();
  if (!name) { alert("请输入收藏名称"); return; }
  if (!url) { alert("请输入链接 URL"); return; }
  const ids = collectAllIds();
  if (!await backupBefore("新增收藏")) return; // 备份失败：取消新增
  data.bookmarks.push({ id: genId(ids, "bm"), name, url, folderId: effectiveTargetId(currentFolderId) });
  $("#addModal").classList.remove("show");
  renderTree();
  renderBookmarks();
  save();
}

$("#btnAdd").addEventListener("click", showAddModal);
$("#addCancel").addEventListener("click", () => $("#addModal").classList.remove("show"));
$("#addConfirm").addEventListener("click", confirmAddBookmark);
// 弹窗内 Enter 快捷确认（输入法组词时按 Enter 只确认候选词，不提交表单）
$("#addModal").addEventListener("keydown", (e) => {
  if (e.isComposing || e.keyCode === 229) return;
  if (e.key === "Enter") { e.preventDefault(); confirmAddBookmark(); }
});
// 点击遮罩空白处 = 取消
$("#addModal").addEventListener("click", (e) => {
  if (e.target === $("#addModal")) $("#addModal").classList.remove("show");
});

/* ============================================================
   文件夹管理：新建 / 右键重命名 / 右键删除
   ============================================================ */
let ctxFolderId = null;
const folderMenu = $("#folderMenu");

function hideFolderMenu() {
  folderMenu.classList.remove("show");
  ctxFolderId = null;
}

/** 递归收集文件夹及其所有后代 id */
function collectFolderTreeIds(folderId, out = []) {
  out.push(folderId);
  const hit = findFolder(folderId);
  if (hit && hit.folder.children) {
    hit.folder.children.forEach(c => collectFolderTreeIds(c.id, out));
  }
  return out;
}

/** 从文件夹树中移除指定 id 的文件夹 */
function removeFolderFromList(list, id) {
  const i = list.findIndex(f => f.id === id);
  if (i >= 0) { list.splice(i, 1); return true; }
  for (const f of list) {
    if (f.children && removeFolderFromList(f.children, id)) return true;
  }
  return false;
}

/** 删除文件夹（含子文件夹与其中的收藏），二次确认；内置根目录只能清空内容、目录本身保留 */
async function confirmDeleteFolder(id) {
  const hit = findFolder(id);
  if (!hit) return;
  const ids = collectFolderTreeIds(id);
  const bmCount = data.bookmarks.filter(b => ids.includes(b.folderId)).length;
  const subCount = ids.length - 1;
  if (hit.folder.virtualRoot) {
    if (!subCount && !bmCount) {
      showConfirm({
        title: "清空目录",
        bodyHtml: "「" + escHtml(hit.folder.name) + "」已经是空的，无需清空。",
        confirmText: "知道了",
        danger: false,
        onConfirm: () => {}
      });
      return;
    }
    if (!await backupBefore("清空内置目录")) return;
    showConfirm({
      title: "清空目录",
      bodyHtml: `「<b>${escHtml(hit.folder.name)}</b>」是浏览器内置目录，不能删除。<br>` +
        `确定清空其中的 <b>${subCount}</b> 个子文件夹和 <b>${bmCount}</b> 条收藏吗？目录本身会保留。<br>${BACKUP_OK_TIP}`,
      confirmText: "确认清空",
      onConfirm: () => {
        ids.slice(1).forEach(x => removeFolderFromList(data.folders, x));
        data.bookmarks = data.bookmarks.filter(b => !ids.includes(b.folderId));
        if (currentFolderId !== null && ids.includes(currentFolderId)) currentFolderId = id;
        renderTree();
        selectFolder(currentFolderId);
        save();
      }
    });
    return;
  }
  if (!await backupBefore("删除文件夹")) return; // 备份失败：已弹提示并取消
  showConfirm({
    title: "删除文件夹",
    bodyHtml: `确定要删除文件夹「<b>${escHtml(hit.folder.name)}</b>」吗？<br>` +
      `其中的 <b>${subCount}</b> 个子文件夹和 <b>${bmCount}</b> 条收藏将一并删除。<br>${BACKUP_OK_TIP}`,
    confirmText: "确认删除",
    onConfirm: () => {
      removeFolderFromList(data.folders, id);
      data.bookmarks = data.bookmarks.filter(b => !ids.includes(b.folderId));
      if (currentFolderId !== null && ids.includes(currentFolderId)) currentFolderId = null;
      renderTree();
      if (currentFolderId === null) selectFolder(null); // 当前目录被删则回到根目录
      else renderBookmarks();
      save();
    }
  });
}

/** 文件夹行内重命名：area="tree" 编辑左侧树节点，area="card" 编辑右侧文件夹卡片 */
function startFolderRename(folderId, area = "tree") {
  const hit = findFolder(folderId);
  if (!hit) return;
  if (hit.folder.virtualRoot) {
    setSaveState("浏览器内置目录不能重命名", "error");
    return;
  }
  // 先把其他正在编辑的输入框提交掉，避免同时存在多个
  document.querySelectorAll(".inline-input").forEach(inp => inp.blur());

  let targetEl = null;
  if (area === "card") {
    const card = Array.from(document.querySelectorAll(".folder-card"))
      .find(el => el.dataset.folderId === folderId);
    if (card) targetEl = card.querySelector(".bm-name");
  }
  if (!targetEl) {
    const row = Array.from(document.querySelectorAll(".tree-row"))
      .find(r => r.dataset.id === folderId);
    if (row) targetEl = row.querySelector(".node-name");
  }
  if (!targetEl) return;

  const input = document.createElement("input");
  input.className = "inline-input";
  input.type = "text";
  input.value = hit.folder.name;
  input.spellcheck = false;
  const original = input.value;
  let finished = false;

  targetEl.style.display = "none";
  targetEl.parentNode.insertBefore(input, targetEl);
  // 编辑期间临时关闭祖先的可拖拽性：右侧文件夹卡片是 draggable，在输入框里拖选文字
  // 会被浏览器当成拖动文件夹（dragstart 由 draggable 祖先直接发出，input 上的
  // mousedown/click stopPropagation 拦不住）。左树编辑时 input 的祖先无 draggable，不受影响。
  const dragOwners = [];
  for (let p = input.parentElement; p; p = p.parentElement) {
    if (p.draggable) { dragOwners.push(p); p.draggable = false; }
  }
  // 双保险：若某些内核仍从输入框发出 dragstart，就地拦掉
  input.addEventListener("dragstart", (e) => { e.preventDefault(); e.stopPropagation(); });
  input.focus();
  input.select(); // 新建的"新建文件夹"可直接输入覆盖

  async function finish(commit) {
    if (finished) return;
    finished = true;
    try {
      const val = input.value.trim();
      if (commit && val && val !== original) {
        if (!await backupBefore("重命名文件夹")) return; // 备份失败：放弃改名
        hit.folder.name = val;
        save();
        renderTree();          // 刷新左侧名称（展开状态会被保留）
        renderBookmarks();     // 刷新右侧文件夹卡片名称
        // 若重命名的是当前目录或其祖先，标题与面包屑都要跟着更新
        if (currentFolderId === folderId || findFolderChain(currentFolderId)?.some(n => n.id === folderId)) {
          $("#currentFolderName").textContent = currentFolderId === folderId ? val : $("#currentFolderName").textContent;
          renderBreadcrumb(currentFolderId);
        }
      }
    } finally {
      // 无论保存/取消/备份失败，都恢复拖拽与原始显示，避免卡片卡在不可拖状态
      input.remove();
      if (targetEl.isConnected) targetEl.style.display = "";
      dragOwners.forEach(p => { if (p.isConnected) p.draggable = true; });
    }
  }

  input.addEventListener("click", (e) => e.stopPropagation());
  input.addEventListener("mousedown", (e) => e.stopPropagation());
  input.addEventListener("keydown", (e) => {
    // 输入法组词时按 Enter 只确认候选词
    if (e.isComposing || e.keyCode === 229) { e.stopPropagation(); return; }
    if (e.key === "Enter") { e.preventDefault(); e.stopPropagation(); finish(true); }
    else if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); finish(false); }
    else e.stopPropagation();
  });
  input.addEventListener("blur", () => finish(true)); // 点击空白处自动保存
}

/** 查找某文件夹的父 id：未找到返回 undefined，根目录返回 null */
function findParentFolderId(id, list = data.folders, parentId = null) {
  for (const f of list) {
    if (f.id === id) return parentId;
    if (f.children && f.children.length) {
      const hit = findParentFolderId(id, f.children, f.id);
      if (hit !== undefined) return hit;
    }
  }
  return undefined;
}

/** 在指定父目录新建文件夹并立即进入行内编辑。
 *  插到列表末尾：浏览器的 bookmarks.create 默认追加末尾、normalizeOrder 也把新 id
 *  追加到顺序表末尾，三处（显示/内存/浏览器）统一，避免顺序打架或触发额外的 move
 *  事件引发外部 reload 竞态。 */
async function addFolderAtTop(parentId, area = "card") {
  parentId = effectiveTargetId(parentId);
  const parentHit = findFolder(parentId);
  const siblings = parentHit ? parentHit.folder.children : data.folders;
  const folder = { id: genId(collectAllIds(), "folder"), name: "新建文件夹", children: [] };
  if (!await backupBefore("新建文件夹")) return; // 备份失败：取消新建
  siblings.push(folder);   // 末尾：与浏览器 create 默认位置、顺序表追加位置一致
  save(); // 先落盘占位；命名完成后再保存一次

  renderTree();
  if (parentHit) {
    const node = Array.from(document.querySelectorAll(".tree-node"))
      .find(n => n.dataset.id === parentId);
    if (node) node.classList.add("expanded");
  }
  if (parentId !== currentFolderId) selectFolder(parentId);
  else renderBookmarks();

  startFolderRename(folder.id, area);
}

let ctxParentId = null;    // 「添加文件夹」要插入的父目录（null = 根目录）
let ctxArea = "card";      // 重命名优先编辑哪一侧："tree" | "card"

/** 打开通用右键菜单：folderId 非空显示编辑/删除/添加文件夹三项，否则显示添加收藏、添加文件夹两项 */
function openFolderMenu(e, { folderId = null, parentId = null, area = "card" } = {}) {
  e.preventDefault();
  e.stopPropagation();
  ctxFolderId = folderId;
  ctxParentId = parentId;
  ctxArea = area;
  const isFolder = !!folderId;
  const isVirtual = folderId ? isVirtualRoot(folderId) : false;
  $("#ctxRename").style.display = (isFolder && !isVirtual) ? "" : "none";
  $("#ctxDelete").style.display = (isFolder && !isVirtual) ? "" : "none";
  // 「添加收藏」只在空白处右键出现
  $("#ctxAddBm").style.display = isFolder ? "none" : "";
  folderMenu.style.left = Math.min(e.clientX, window.innerWidth - 170) + "px";
  folderMenu.style.top = Math.min(e.clientY, window.innerHeight - 150) + "px";
  folderMenu.classList.add("show");
}

// 右侧展示区：右键文件夹卡片 → 编辑 / 删除 / 添加；右键空白处 → 仅添加（当前目录下）
$("#bookmarkList").addEventListener("contextmenu", (e) => {
  const card = e.target.closest(".folder-card");
  if (card) {
    openFolderMenu(e, { folderId: card.dataset.folderId, parentId: currentFolderId, area: "card" });
  } else if (e.target.closest(".bookmark-item")) {
    e.stopPropagation(); // 收藏卡片保留浏览器默认菜单（可复制名称/网址等）
    return;
  } else {
    openFolderMenu(e, { folderId: null, parentId: currentFolderId, area: "card" });
  }
});

// 左侧树：右键文件夹 → 编辑 / 删除 / 添加（在其下级末尾）；右键根目录或树内空白 → 仅添加
$("#treeRoot").addEventListener("contextmenu", (e) => {
  const row = e.target.closest(".tree-row");
  if (!row || row.dataset.id === ROOT_ID) {
    openFolderMenu(e, { folderId: null, parentId: null, area: "tree" });
    return;
  }
  // 右键某个文件夹后「添加文件夹」→ 建在它的下级（而不是同级）
  openFolderMenu(e, {
    folderId: row.dataset.id,
    parentId: row.dataset.id,
    area: "tree"
  });
});

// 点击空白处 / Esc / 滚动 / 窗口失焦：关闭右键菜单
document.addEventListener("click", (e) => {
  if (!folderMenu.contains(e.target)) hideFolderMenu();
  if (!e.target.closest(".bookmark-item") && focusedBookmarkId) {
    focusedBookmarkId = null;
    syncSelectionUI();
  }
});
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") {
    hideFolderMenu();
    if (focusedBookmarkId) { focusedBookmarkId = null; syncSelectionUI(); }
  }
});

/* ============================================================
   单个收藏的 Ctrl+C / Ctrl+V：纯剪贴板交互，零新增权限
   Ctrl+C：单击选中收藏后，复制「第一行名称、第二行网址」到剪贴板
   Ctrl+V：在当前目录识别两行且第二行是网址的内容，新建收藏
   ============================================================ */
function isTextInputTarget(el) {
  return !!el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.isContentEditable);
}
function isPasteUrl(s) {
  if (!s || /\s/.test(s)) return false;
  try {
    const u = new URL(s);
    return /^(https?|ftp|mailto|tel|chrome|edge|file|about):$/i.test(u.protocol);
  } catch (err) { return false; }
}
document.addEventListener("keydown", (e) => {
  if (!(e.ctrlKey || e.metaKey) || e.shiftKey || e.altKey) return;
  if (isTextInputTarget(e.target)) return;
  const sel = window.getSelection();
  if (sel && sel.toString()) return; // 有文本选区时走浏览器原生复制
  if ((e.key || "").toLowerCase() !== "c" || !focusedBookmarkId) return;
  const bm = data.bookmarks.find(b => b.id === focusedBookmarkId);
  if (!bm) return;
  e.preventDefault();
  const text = bm.name + "\n" + bm.url;
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(text)
      .then(() => setSaveState("已复制收藏名称与网址", "ok"))
      .catch(() => setSaveState("复制失败，请手动选中文字复制", "warn"));
  } else {
    setSaveState("当前环境不支持剪贴板写入", "warn");
  }
});
document.addEventListener("paste", (e) => {
  if (isTextInputTarget(e.target)) return;
  const cd = e.clipboardData;
  if (!cd) return;
  const raw = cd.getData("text/plain");
  if (!raw) return;
  const lines = raw.replace(/\r\n?/g, "\n").split("\n").map(s => s.trim());
  if (lines.length !== 2 || !lines[0] || !isPasteUrl(lines[1])) return;
  e.preventDefault();
  (async () => {
    const ids = collectAllIds();
    if (!await backupBefore("粘贴新增收藏")) return;
    data.bookmarks.push({
      id: genId(ids, "bm"),
      name: lines[0],
      url: lines[1],
      folderId: effectiveTargetId(currentFolderId)
    });
    focusedBookmarkId = null;
    renderTree();
    renderBookmarks();
    save();
    setSaveState("已粘贴新增收藏：" + lines[0], "ok");
  })();
});
window.addEventListener("scroll", hideFolderMenu, true);
window.addEventListener("blur", hideFolderMenu);

$("#ctxRename").addEventListener("click", () => {
  const id = ctxFolderId, area = ctxArea;
  hideFolderMenu();
  startFolderRename(id, area);
});
$("#ctxDelete").addEventListener("click", () => {
  const id = ctxFolderId;
  hideFolderMenu();
  confirmDeleteFolder(id);
});
$("#ctxAdd").addEventListener("click", () => {
  const parentId = ctxParentId, area = ctxArea;
  hideFolderMenu();
  addFolderAtTop(parentId, area);
});
$("#ctxAddBm").addEventListener("click", () => {
  hideFolderMenu();
  showAddModal();
});

/* ---------- 新建文件夹 ---------- */
function showNewFolderModal() {
  $("#newFolderName").value = "";
  const hit = findFolder(effectiveTargetId(currentFolderId));
  $("#newFolderParent").textContent = hit ? hit.folder.name : "收藏夹（根目录）";
  $("#newFolderModal").classList.add("show");
  setTimeout(() => $("#newFolderName").focus(), 30);
}

async function confirmNewFolder() {
  let name = $("#newFolderName").value.trim();
  if (!name) { alert("请输入文件夹名称"); return; }

  const parentId = effectiveTargetId(currentFolderId);
  const parentHit = findFolder(parentId);
  const siblings = parentHit
    ? (parentHit.folder.children || [])
    : data.folders;
  // 同级同名自动加序号，避免重复
  if (siblings.some(f => f.name === name)) {
    let i = 2;
    while (siblings.some(f => f.name === name + i)) i++;
    name = name + i;
  }

  const folder = { id: genId(collectAllIds(), "folder"), name, children: [] };
  if (!await backupBefore("新建文件夹")) return; // 备份失败：取消新建
  if (parentHit) parentHit.folder.children.push(folder);
  else data.folders.push(folder);

  $("#newFolderModal").classList.remove("show");
  renderTree();
  if (parentHit) {
    const parentNode = Array.from(document.querySelectorAll(".tree-node"))
      .find(n => n.dataset.id === parentId);
    if (parentNode) parentNode.classList.add("expanded");
  }
  selectFolder(folder.id);
  save();
}

$("#btnNewFolder").addEventListener("click", showNewFolderModal);
$("#newFolderCancel").addEventListener("click", () => $("#newFolderModal").classList.remove("show"));
$("#newFolderConfirm").addEventListener("click", confirmNewFolder);
$("#newFolderModal").addEventListener("keydown", (e) => {
  if (e.isComposing || e.keyCode === 229) return;
  if (e.key === "Enter") { e.preventDefault(); confirmNewFolder(); }
});
$("#newFolderModal").addEventListener("click", (e) => {
  if (e.target === $("#newFolderModal")) $("#newFolderModal").classList.remove("show");
});

/* ============================================================
   多选：批量移动 / 批量删除 / 全选
   ============================================================ */
$("#multiToggle").addEventListener("change", (e) => {
  multiSelectMode = e.target.checked;
  if (!multiSelectMode) clearSelection();
  renderBookmarks();
  syncSelectionUI();
});

$("#btnSelectAll").addEventListener("click", () => {
  const items = currentItems();
  const allSelected = items.length > 0 &&
    items.every(it => selectedKeys.has(itemKey(it.kind, it.data.id)));
  items.forEach(it => {
    const key = itemKey(it.kind, it.data.id);
    if (allSelected) selectedKeys.delete(key);
    else selectedKeys.add(key);
  });
  syncSelectionUI();
});

/** 只改数据、不渲染的文件夹移动（供批量操作使用） */
function moveFolderQuiet(folderId, targetId) {
  if (folderId === targetId) return false;
  if (targetId !== null && collectFolderTreeIds(folderId).includes(targetId)) return false;
  const parentId = findParentFolderId(folderId);
  if (parentId === undefined) return false;
  const parentHit = findFolder(parentId);
  const targetHit = targetId === null ? null : findFolder(targetId);
  if (targetId !== null && !targetHit) return false;
  if (parentId !== null && !parentHit) return false;

  const sourceList = parentId === null ? data.folders : parentHit.folder.children;
  const targetList = targetHit
    ? (targetHit.folder.children || (targetHit.folder.children = []))
    : data.folders;
  const idx = sourceList.findIndex(f => f.id === folderId);
  if (idx < 0) return false;
  const [folder] = sourceList.splice(idx, 1);
  targetList.push(folder);
  return true;
}

/** 批量移动：弹窗中的可折叠目录树（默认全部折叠） */
let moveTargetId = null; // null = 根目录

function buildMoveTree() {
  const wrap = $("#moveTree");
  wrap.innerHTML = "";
  moveTargetId = null; // 默认选中根目录
  // 所有文件夹都允许点击选中；非法目标（自身/后代）在确认时自动跳过


  // 根目录行（始终可选）
  const rootRow = document.createElement("div");
  rootRow.className = "move-tree-row selected";
  const rootArrow = document.createElement("span");
  rootArrow.className = "arrow arrow-leaf";
  rootArrow.textContent = "▶";
  const rootIco = document.createElement("span");
  rootIco.className = "tree-ico";
  rootIco.innerHTML = iconHtml("home");
  const rootLabel = document.createElement("span");
  rootLabel.textContent = "收藏夹（根目录）";
  rootRow.append(rootArrow, rootIco, rootLabel);
  rootRow.addEventListener("click", () => {
    moveTargetId = null;
    wrap.querySelectorAll(".move-tree-row.selected").forEach(r => r.classList.remove("selected"));
    rootRow.classList.add("selected");
  });
  wrap.appendChild(rootRow);

  /** 递归创建一个文件夹节点 */
  const makeNode = (folder) => {
    const node = document.createElement("div");
    node.className = "move-tree-node collapsed"; // ★ 默认折叠
    const row = document.createElement("div");
    row.className = "move-tree-row";

    const hasChildren = !!(folder.children && folder.children.length);
    const arrow = document.createElement("span");
    arrow.className = "arrow" + (hasChildren ? "" : " arrow-leaf");
    arrow.textContent = "▶";
    arrow.title = hasChildren ? "展开 / 折叠下级" : "";
    arrow.addEventListener("click", (e) => {
      e.stopPropagation();
      if (!hasChildren) return;
      node.classList.toggle("collapsed");
      node.classList.toggle("expanded");
    });

    const ico = document.createElement("span");
    ico.className = "tree-ico";
    ico.innerHTML = folderIcon(folder.virtualRoot);
    const label = document.createElement("span");
    label.textContent = folder.name;
    row.append(arrow, ico, label);

    // 任何文件夹都可点击选中（含一级目录），非法目标在确认时跳过
    row.addEventListener("click", () => {
      moveTargetId = folder.id;
      wrap.querySelectorAll(".move-tree-row.selected").forEach(r => r.classList.remove("selected"));
      row.classList.add("selected");
    });

    node.appendChild(row);
    if (hasChildren) {
      const children = document.createElement("div");
      children.className = "move-tree-children";
      folder.children.forEach(c => children.appendChild(makeNode(c)));
      node.appendChild(children);
    }
    return node;
  };

  data.folders.forEach(f => wrap.appendChild(makeNode(f)));
}

$("#btnBatchMove").addEventListener("click", () => {
  if (!selectedKeys.size) { alert("请先勾选要移动的收藏或文件夹"); return; }
  buildMoveTree();
  $("#moveTip").textContent = `已选中 ${selectedKeys.size} 项（点三角展开下级；若目标为所选文件夹自身或其子级，该项会自动跳过）`;
  $("#moveModal").classList.add("show");
});
$("#moveCancel").addEventListener("click", () => $("#moveModal").classList.remove("show"));
$("#moveModal").addEventListener("click", (e) => {
  if (e.target === $("#moveModal")) $("#moveModal").classList.remove("show");
});
$("#moveConfirm").addEventListener("click", async () => {
  const targetId = moveTargetId;
  let moved = 0, skipped = 0;
  if (!await backupBefore("批量移动")) return; // 备份失败：取消批量移动
  selectedKeys.forEach(key => {
    const split = key.indexOf(":");
    const type = key.slice(0, split), id = key.slice(split + 1);
    if (type === "bm") {
      const bm = data.bookmarks.find(b => b.id === id);
      if (bm) { bm.folderId = targetId; moved++; }
    } else if (moveFolderQuiet(id, targetId)) {
      moved++;
    } else {
      skipped++; // 目标为自身或其子文件夹
    }
  });
  $("#moveModal").classList.remove("show");
  exitMultiSelect();
  renderTree();
  selectFolder(currentFolderId);
  save();
  if (moved) setSaveState(`已移动 ${moved} 项${skipped ? `，跳过 ${skipped} 项` : ""}`, "ok");
});

/** 批量删除：普通文件夹级联删除；选中的浏览器内置根目录清空内容、目录本身保留 */
$("#btnBatchDelete").addEventListener("click", async () => {
  if (!selectedKeys.size) { alert("请先勾选要删除的收藏或文件夹"); return; }
  const bmIds = [], folderIds = [];
  selectedKeys.forEach(key => {
    const split = key.indexOf(":");
    const type = key.slice(0, split), id = key.slice(split + 1);
    if (type === "bm") bmIds.push(id); else folderIds.push(id);
  });
  // 内置根（收藏夹栏 / 其他收藏夹 / 手机收藏夹）不是普通文件夹，不能从书签树里删掉；
  // 选中它们表示「清空其中全部内容」，根目录保留，方便一次性清空所有收藏夹。
  const clearRootIds = folderIds.filter(id => isVirtualRoot(id));
  const deletableFolderIds = folderIds.filter(id => !isVirtualRoot(id));
  const removeFolderIds = new Set();   // 从 data.folders 移除（不含内置根）
  const affectedFolderIds = new Set(); // 其中的收藏要一并清掉（含内置根本身）
  deletableFolderIds.forEach(id => collectFolderTreeIds(id).forEach(x => {
    removeFolderIds.add(x); affectedFolderIds.add(x);
  }));
  clearRootIds.forEach(id => {
    const tree = collectFolderTreeIds(id);
    tree.forEach(x => affectedFolderIds.add(x));
    tree.slice(1).forEach(x => removeFolderIds.add(x)); // 只清内容，保留根
  });
  const extraBmCount = data.bookmarks.filter(b =>
    !bmIds.includes(b.id) && affectedFolderIds.has(b.folderId)).length;
  const rootNames = clearRootIds.map(id => {
    const hit = findFolder(id);
    return hit ? hit.folder.name : "";
  }).filter(Boolean);
  if (!await backupBefore("批量删除")) return; // 备份失败：已弹提示并取消

  const rootOnly = clearRootIds.length && !bmIds.length && !deletableFolderIds.length;
  showConfirm({
    title: rootOnly ? "清空目录" : "批量删除",
    bodyHtml: rootOnly
      ? `确定清空选中的 <b>${clearRootIds.length}</b> 个浏览器内置目录（${escHtml(rootNames.join("、"))}）中的全部内容吗？<br>` +
        `共 <b>${removeFolderIds.size}</b> 个子文件夹、<b>${extraBmCount}</b> 条收藏会被删除，目录本身保留。<br>${BACKUP_OK_TIP}`
      : `确定删除选中的 <b>${bmIds.length}</b> 条收藏、<b>${deletableFolderIds.length}</b> 个文件夹吗？` +
        (extraBmCount ? `<br>其中另有 <b>${extraBmCount}</b> 条收藏会一并删除。` : "") +
        (clearRootIds.length ? `<br>选中的 <b>${clearRootIds.length}</b> 个浏览器内置目录（${escHtml(rootNames.join("、"))}）将清空全部内容，目录本身保留。` : "") +
        `<br>${BACKUP_OK_TIP}`,
    confirmText: rootOnly ? "确认清空" : "确认删除",
    onConfirm: () => {
      removeFolderIds.forEach(id => removeFolderFromList(data.folders, id));
      data.bookmarks = data.bookmarks.filter(b =>
        !bmIds.includes(b.id) && !affectedFolderIds.has(b.folderId));
      // 内置根本身未被移除，停留在已清空的根目录时视图仍然有效
      if (currentFolderId !== null && removeFolderIds.has(currentFolderId)) currentFolderId = null;
      exitMultiSelect();
      renderTree();
      selectFolder(currentFolderId);
      save();
    }
  });
});

/* ============================================================
   扩展环境：管理范围提示
   ============================================================ */
/** 侧栏标题里的目录名取浏览器真实标题，不写死；缓存帧和真实帧都会调用 */
function updateSidebarTitle() {
  if (!IS_EXTENSION) return;
  const names = browserRoots.map(r => r.name || ROOT_LABELS[r.folderType] || "收藏夹");
  $("#sidebarTitle").textContent = "浏览器收藏夹 · 全部目录"
    + (names.length ? "（" + names.join(" / ") + "）" : "");
}

/* 兼容提示条：关闭 / 重试同步 / 导出备份 / 放弃本地副本并重新读取浏览器 */
if ($("#compatClose")) $("#compatClose").addEventListener("click", hideCompatBanner);
if ($("#compatRetry")) $("#compatRetry").addEventListener("click", () => { retryBrowserSync(); });
if ($("#compatExport")) $("#compatExport").addEventListener("click", () => $("#btnExport").click());
if ($("#compatReload")) $("#compatReload").addEventListener("click", async () => {
  const beforeId = currentFolderId; // 记住点击前所在目录，重新读取后恢复到它
  clearLocalEdit();
  hideCompatBanner();
  try {
    await reloadFromBrowser();
    renderTree();
    // 若点击前的目录仍存在则继续停留在它，否则退回默认
    const keepId = (beforeId === null || findFolder(beforeId)) ? beforeId : defaultOpenFolderId();
    selectFolder(keepId);
    setSaveState("已重新读取浏览器收藏夹", "ok");
  } catch (err) {
    setSaveState("重新读取失败：" + (err && err.message ? err.message : "未知错误"), "error");
  }
});

/* ============================================================
   初始化：默认展示根目录
   ============================================================ */
async function init() {
  loadIconMap();
  // 尽早恢复列数（唯一入口，在任何渲染前生效，避免刷新后先按默认值渲染再跳变）
  restoreGridCols();
  // 首帧预判：若当前会话已缓存「不可写」结论，同步套用只读 UI。
  // 探测结论按标签页会话保存，刷新首帧即显示提示条与「仅本地保存」。
  if (BM) {
    const _probe = readProbeCache();
    if (_probe && _probe.ok === false) {
      bookmarkWriteSupported = false;
      applyReadOnlyUI();
    }
  }
  try { localStorage.removeItem(LEGACY_STORAGE_KEY); } catch (e) { /* 忽略存储不可用 */ }
  let restored = false;
  // 只在最开头读一次用户上次的目录；后续 selectFolder 会改写存储，缓存帧/最终帧共用同一个初始值
  const bootSavedFolder = readSavedCurrentFolder();

  if (BM) {
    // ① 用上次读取结果先渲染一帧，避免新标签页白屏等待书签树
    const cache = readCache();
    if (cache) {
      data.folders = cache.folders;
      data.bookmarks = cache.bookmarks;
      data.rootOrder = Array.isArray(cache.rootOrder) ? cache.rootOrder.slice() : [];
      normalizeOrder();
      // 恢复根目录元数据，使缓存帧与真实帧用同一个「收藏夹栏」id，避免先根目录后收藏夹栏
      if (Array.isArray(cache.browserRoots) && cache.browserRoots.length && !browserRoots.length) {
        // 缓存里的 folderType 可能失准，恢复时重新归一化
        browserRoots = cache.browserRoots.map(r => ({ ...r, folderType: rootTypeOf(r) }));
      }
      browserSnapshot = snapshotNow();
      updateSidebarTitle(); // 缓存帧先用缓存里的真实标题显示，避免首帧写死统一名
      renderTree();
      // 初始化打开不写记忆：避免把默认目录当成"用户选择"持久化，污染下次刷新
      selectFolder(initialOpenFolderId(bootSavedFolder), false);
      expandInitialTree(currentFolderId);
    }

    // ② 再读浏览器真实数据覆盖（保证与实际书签一致）
    try {
      await reloadFromBrowser();
    } catch (err) {
      console.warn("[bookmarks] 读取浏览器收藏夹失败", err);
      setSaveState("读取浏览器收藏夹失败：" + (err && err.message ? err.message : "未知错误"), "error");
    }

    // ③ 探测写入能力：部分浏览器读正常但写接口不可用，结论仅在当前标签页会话内缓存，
    //    关闭标签页后重新探测，可感知同一主版本内浏览器修复写入能力的情况
    const cachedProbe = readProbeCache();
    const writable = cachedProbe ? cachedProbe.ok : await probeBookmarkWrite();
    if (!writable) {
      const local = readLocalEdit();
      if (local) {
        data.folders = local.folders;
        data.bookmarks = local.bookmarks;
        data.rootOrder = Array.isArray(local.rootOrder) ? local.rootOrder.slice() : [];
        normalizeOrder();
        browserSnapshot = snapshotNow(); // 让本地副本作为同步基线，避免下次写入误判
        showCompatBanner("当前浏览器暂不支持扩展写入收藏夹。已载入本地整理副本（"
          + fmtTime(new Date(local.savedAt)) + " 保存），改动只留在本页，请用「导出」备份。");
        setSaveState("仅本地保存 · 已载入本地整理副本", "warn");
      } else {
        enterLocalEditMode();
      }
    } else {
      const local = readLocalEdit();
      if (local) {
        // 浏览器已可写，但只读期整理的本地副本仍在：不静默删除，
        // 载入副本让用户选「重试同步」写回浏览器，或「重新读取浏览器」丢弃。
        data.folders = local.folders;
        data.bookmarks = local.bookmarks;
        data.rootOrder = Array.isArray(local.rootOrder) ? local.rootOrder.slice() : [];
        normalizeOrder();
        showCompatBanner("检测到浏览器已可写，已载入此前在本地整理的副本（"
          + fmtTime(new Date(local.savedAt)) + " 保存）。点「重试同步」把副本写回浏览器，点「重新读取浏览器」丢弃副本。");
        setSaveState("已载入本地整理副本 · 待同步回浏览器", "warn");
      } else {
        clearLocalEdit();
        hideCompatBanner();
      }
    }
  } else {
    // 直接双击 HTML：回退到本地存储
    restored = loadState();
  }

  renderTree();
  setupGridControls();
  // 浏览器会话内首次打开页面存一条全量备份；刷新页面不重复存（会话标记仍在），
  // 直到关闭浏览器/标签页后标记清除，下次打开才再存一条。
  try {
    if (!sessionStorage.getItem(BACKUP_SESSION_KEY)) {
      recordBackup("打开页面 · 全量备份", "base");
      sessionStorage.setItem(BACKUP_SESSION_KEY, "1");
    }
  } catch (e) { recordBackup("打开页面 · 全量备份", "base"); } // sessionStorage 不可用时退化为每次都存

  // 打开上次所在目录（缺失时退回「收藏夹栏」），只展开其所在顶级根，其他顶级根保持折叠
  // persist=false：初始化打开不写记忆，避免自动选中的目录被持久化后，下次刷新再也回不到真正的默认
  selectFolder(initialOpenFolderId(bootSavedFolder), false);
  expandInitialTree(currentFolderId);

  // 渲染完成后才显示收藏卡片区；搜索/标题/列数等固定功能区始终可见，刷新时不会白一片
  document.querySelectorAll(".content-booting").forEach(el => el.classList.remove("content-booting"));

  if (!BM && !restored) save();
}
init();

/* 演示模式：读不到版本号时注入角标、设置里的版本号、中央大字与演示数据导入；读到版本号则直接返回。
   本方法纯增量——注释掉调用后，正常模式的版本号与全部功能仍由本体代码独立完成。 */
function initDemoMode() {
  if (IS_EXTENSION && chrome.runtime.getManifest && chrome.runtime.getManifest().version) return;
  const badgeEl = document.querySelector(".badge");
  if (badgeEl) badgeEl.textContent = "演示模式";
  const settingVersionEl = document.getElementById("settingVersion");
  if (settingVersionEl) settingVersionEl.textContent = "演示模式";

  const contentEl = document.querySelector("#content");
  if (!contentEl) return;
  contentEl.style.position = "relative";
  const hint = document.createElement("div");
  hint.id = "demoHint";
  hint.innerHTML = '当前为演示模式，点击<span id="demoGenData" style="color:var(--primary);text-decoration:underline;cursor:pointer;pointer-events:auto;">[生成演示数据]</span>进行体验'
    + '<br>或右上角点击[增量导入]按钮，导入自己的数据进行整理，并导出';
  hint.style.cssText = "position:absolute;top:50%;left:50%;transform:translate(-50%,-50%);width:min(940px,92%);text-align:center;color:#9aa0aa;font-size:22px;font-weight:400;line-height:1.8;pointer-events:none;z-index:1;";
  contentEl.appendChild(hint);

  hint.querySelector("#demoGenData").addEventListener("click", async () => {
    try {
      const resp = await fetch(encodeURI("../bookmarks_demo.html"), { cache: "no-store" });
      if (!resp || !resp.ok) throw new Error("HTTP " + (resp && resp.status));
      const html = await resp.text();
      const result = importBookmarks(html, null);
      normalizeOrder();
      renderTree();
      clearSelection();
      selectFolder(currentFolderId);
      save();
      if (result.folders || result.bookmarks) {
        const dup = result.skipped ? `，跳过 ${result.skipped} 条重复链接` : "";
        alert(`演示数据已生成：新增 ${result.bookmarks} 条收藏、${result.folders} 个文件夹${dup}`);
      } else if (result.skipped) {
        alert(`演示数据已存在：${result.skipped} 条链接已在收藏中，未重复添加`);
      } else {
        alert("未解析到演示数据（../bookmarks_demo.html 可能不存在或格式异常）");
      }
    } catch (e) {
      alert("生成演示数据失败：" + (e && e.message ? e.message : e));
    }
  });

  // 有收藏时隐藏大字；无收藏时中央大字与空目录提示同时显示，提示始终按 renderBookmarks 的结果常显
  const syncHint = () => {
    const hasData = data.folders.length > 0 || data.bookmarks.length > 0;
    hint.style.display = hasData ? "none" : "block";
  };
  new MutationObserver(syncHint).observe(document.querySelector("#bookmarkList"), { childList: true });
  syncHint();
}
initDemoMode();
