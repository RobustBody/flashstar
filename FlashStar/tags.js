/* ============================================================
 * FlashStar·闪电星 - 标签功能插件（第一期 + 第二期）
 * ------------------------------------------------------------
 * 独立模块：不修改 app.js / styles.css 的任何既有代码。
 * 通过包装全局函数注入：
 *   buildBookmarkItem → 在卡片名称上方插入标签行
 *   currentItems      → 搜索词为 #标签 时做标签匹配
 *   renderBookmarks   → 数据变更后重建标签索引、刷新标签云
 *   syncSelectionUI   → 多选时显示批量打标 / 批量去标按钮
 * 功能默认关闭，由设置里的开关控制；关闭时不插入任何 UI、不挂任何事件。
 * 标签本身仍存放在收藏名称里（如 "bilibili #视频网站 #动漫"），
 * 本插件只做解析与展示，不新增任何持久化字段。
 * ============================================================ */
(function () {
  'use strict';

  var ENABLED_KEY = 'bookmarkManager:tagsEnabled';
  var CLOUD_KEY = 'bookmarkManager:tagsCloudCollapsed';
  var CASE_KEY = 'bookmarkManager:tagsCaseSensitive';
  var IGNORED_KEY = 'bookmarkManager:tagsIgnored';

  function isEnabled() {
    try { return localStorage.getItem(ENABLED_KEY) === '1'; }
    catch (e) { return false; }
  }
  function setEnabled(v) {
    try { localStorage.setItem(ENABLED_KEY, v ? '1' : '0'); } catch (e) {}
  }
  function isCaseSensitive() {
    try { return localStorage.getItem(CASE_KEY) === '1'; }
    catch (e) { return false; }
  }
  function setCaseSensitive(v) {
    try { localStorage.setItem(CASE_KEY, v ? '1' : '0'); } catch (e) {}
  }
  /* 标签匹配用的统一键：默认不区分大小写，用户在设置里开启后保留原样。
     索引、搜索、高亮、删除、重命名、批量操作全部走这里，保证规则一致。 */
  function tagKey(s) {
    return isCaseSensitive() ? String(s) : String(s).toLowerCase();
  }

  /* ---------- 忽略名单（只影响标签解析，不改收藏标题） ----------
     存标签文本数组；匹配走 tagKey，跟随「大小写匹配」开关。
     被忽略的标签不进索引、不生成 chip、不参与全局删除；搜 #xxx 仍退回普通文本搜索。 */
  function getIgnored() {
    try {
      var arr = JSON.parse(localStorage.getItem(IGNORED_KEY) || '[]');
      return Array.isArray(arr) ? arr.filter(function (t) { return typeof t === 'string' && normalizeTag(t); }).map(normalizeTag) : [];
    } catch (e) { return []; }
  }
  function setIgnored(list) {
    try { localStorage.setItem(IGNORED_KEY, JSON.stringify(list)); } catch (e) {}
  }
  function isIgnored(tag) {
    var k = tagKey(tag);
    return getIgnored().some(function (t) { return tagKey(t) === k; });
  }
  function addIgnoredTag(tag) {
    var t = normalizeTag(tag);
    if (!t) return false;
    var list = getIgnored();
    var k = tagKey(t);
    if (list.some(function (x) { return tagKey(x) === k; })) return false;
    list.push(t);
    setIgnored(list);
    return true;
  }
  function removeIgnoredTag(tag) {
    var k = tagKey(tag);
    setIgnored(getIgnored().filter(function (t) { return tagKey(t) !== k; }));
  }
  /* ---------- 标签解析 ----------
     只认收藏名称末尾连续的一段 #标签（空白分隔），从后往前扫描，遇到第一个非 # 段即停止。
     标题中间出现的 # 开头文字保留为标题原文，如 GitHub Issue/PR 的 #1978、营销语 The #1 App。
     用户通过 + 或手写添加的标签都追加在末尾，因此末尾连续段与手动打标行为一致。 */
  var TRAILING_TAG_RE = /^#([^\s#]+)$/;
  function splitTrailingTags(name) {
    var parts = String(name || '').trim().split(/\s+/).filter(Boolean);
    var raw = [];
    var i = parts.length;
    while (i > 0 && TRAILING_TAG_RE.test(parts[i - 1])) {
      raw.push(parts[i - 1].slice(1));
      i--;
    }
    raw.reverse();
    var out = [];
    // 去重跟随「大小写匹配」开关，与标签索引、搜索、chip 渲染保持一致
    raw.forEach(function (t) {
      if (!out.some(function (x) { return tagKey(x) === tagKey(t); })) out.push(t);
    });
    return { head: parts.slice(0, i).join(' '), tags: out };
  }
  function parseTags(name) {
    return splitTrailingTags(name).tags.filter(function (t) { return !isIgnored(t); });
  }
  // 把变更限定在末尾标签段，避免误改标题中间的 # 编号
  function mapTrailingTags(name, fn) {
    var split = splitTrailingTags(name);
    if (!split.tags.length) return String(name || '');
    var tags = fn(split.tags.slice()).map(function (t) { return '#' + t; });
    return (split.head ? split.head + (tags.length ? ' ' : '') : '') + tags.join(' ');
  }
  function normalizeTag(s) {
    return String(s || '').trim().replace(/^#+/, '').trim();
  }

  /* ---------- 标签索引（派生数据，页面关闭即丢） ----------
     tagKey(统一键) -> { display: 首次出现的写法, ids: Set(收藏id) } */
  var tagIndex = null;
  function rebuildTagIndex() {
    if (!isEnabled()) { tagIndex = null; return; }
    var map = new Map();
    (data.bookmarks || []).forEach(function (bm) {
      parseTags(bm.name).forEach(function (t) {
        var k = tagKey(t);
        var e = map.get(k);
        if (!e) { e = { display: t, ids: new Set() }; map.set(k, e); }
        e.ids.add(bm.id);
      });
    });
    tagIndex = map;
  }
  function cloudEntries() {
    if (!tagIndex) rebuildTagIndex();
    if (!tagIndex) return [];
    var out = [];
    tagIndex.forEach(function (e, k) {
      out.push({ key: k, name: e.display, count: e.ids.size });
    });
    out.sort(function (a, b) {
      return b.count - a.count || a.name.localeCompare(b.name, 'zh-CN');
    });
    return out;
  }

  /* ---------- 统一筛选入口：chip 与标签云共用 ---------- */
  // 当前搜索框是否只包含这一个标签筛选（不含其他关键词）
  function isOnlyTagFilter(tag) {
    var q = String(searchKeyword || '').trim();
    var m = q.match(/^#([^\s#]+)$/);
    return !!m && tagKey(m[1]) === tagKey(tag);
  }
  function clearSearch() {
    var input = document.querySelector('#searchInput');
    if (input) input.value = '';
    var clear = document.querySelector('#searchClear');
    if (clear) clear.hidden = true;
    searchKeyword = '';
    renderBookmarks();
  }
  function searchByTag(tag) {
    // 再次点击已筛选的标签即取消筛选，无需去搜索框点 ×
    if (isOnlyTagFilter(tag)) { clearSearch(); return; }
    var input = document.querySelector('#searchInput');
    if (input) { input.value = '#' + tag; commitSearch(); }
    else { searchKeyword = '#' + tag; renderBookmarks(); }
  }

  /* ---------- 卡片标签行 ---------- */
  function buildTagline(bm) {
    var row = document.createElement('span');
    row.className = 'bm-tagline';

    var tags = parseTags(bm.name);
    var searched = parseTags(String(searchKeyword || ''));
    tags.forEach(function (tag) {
      var chip = document.createElement('button');
      chip.type = 'button';
      chip.className = 'bm-tag';
      // 当前搜索命中该标签时才高亮，其余与标签云一致为灰色
      if (searched.some(function (s) { return tagKey(s) === tagKey(tag); })) chip.classList.add('active');
      var hash = document.createElement('span');
      hash.className = 'bm-tag-hash'; hash.textContent = '#';
      chip.appendChild(hash);
      chip.appendChild(document.createTextNode(tag));
      chip.title = isOnlyTagFilter(tag) ? '再次点击取消筛选 #' + tag : '点击筛选 #' + tag;
      chip.addEventListener('click', function (e) {
        e.stopPropagation();
        searchByTag(tag);
      });
      var x = document.createElement('span');
      x.className = 'bm-tag-x';
      x.textContent = '×';
      x.title = '移除标签 #' + tag;
      x.addEventListener('click', function (e) { e.stopPropagation(); removeTag(bm, tag); });
      chip.appendChild(x);
      row.appendChild(chip);
    });

    var add = document.createElement('button');
    add.type = 'button';
    add.className = 'bm-tag-add';
    add.textContent = '+';
    add.title = '给这条收藏添加标签';
    add.addEventListener('click', function (e) { e.stopPropagation(); addTag(bm, add); });
    row.appendChild(add);
    return row;
  }

  /* ---------- 打标输入框的自动补全（单条打标 / 批量打标共用） ----------
     下拉只负责候选与写入输入框，不碰数据；提交由调用方决定。
     opts: { ownKeys: 返回已有标签键数组, onEnter, onEscape, onBlur } */
  var acRegistry = [];
  function closeAllAutocomplete() {
    acRegistry.slice().forEach(function (a) { a.close(); });
  }
  function attachTagAutocomplete(input, opts) {
    var acBox = null, acItems = [], acIndex = -1, acNavigated = false, composing = false;
    var api = null;
    function acClose() {
      if (acBox) { acBox.remove(); acBox = null; }
      acItems = []; acIndex = -1; acNavigated = false;
      window.removeEventListener('scroll', acReposition, true);
      window.removeEventListener('resize', acReposition);
      var i = acRegistry.indexOf(api);
      if (i >= 0) acRegistry.splice(i, 1);
    }
    // fixed 定位的下拉需跟随滚动/窗口变化重定位，并做视口边界钳制
    function acReposition() {
      if (!acBox || !input.isConnected) { acClose(); return; }
      var r = input.getBoundingClientRect();
      var w = acBox.offsetWidth || Math.max(r.width, 120);
      var h = acBox.offsetHeight || 0;
      var left = r.left, top = r.bottom + 4;
      if (left + w > window.innerWidth - 6) left = window.innerWidth - w - 6;
      if (left < 6) left = 6;
      // 下方空间不足时翻到输入框上方
      if (top + h > window.innerHeight - 6 && r.top - h - 4 > 6) top = r.top - h - 4;
      acBox.style.left = left + 'px';
      acBox.style.top = top + 'px';
    }
    // 光标前正在输入的那一段（去掉开头的 #）；没有文字时不提示
    function acSegment() {
      var pos = input.selectionStart;
      var before = input.value.slice(0, pos);
      var m = before.match(/(?:^|\s)#?([^\s#]*)$/);
      return m ? { text: m[1], start: pos - m[1].length } : null;
    }
    function acHighlight() {
      if (!acBox) return;
      for (var i = 0; i < acBox.children.length; i++) {
        acBox.children[i].classList.toggle('active', i === acIndex);
      }
    }
    function acWrite(tag) {
      var seg = acSegment();
      if (seg && seg.text) {
        // 正在输入前缀：用候选替换这一段，补一个空格
        var pos = input.selectionStart;
        input.value = input.value.slice(0, seg.start) + tag + ' ' + input.value.slice(pos);
        var caret = seg.start + tag.length + 1;
        input.setSelectionRange(caret, caret);
      } else {
        // 直接点选：追加到末尾
        input.value = input.value + (input.value && !/\s$/.test(input.value) ? ' ' : '') + tag + ' ';
        input.setSelectionRange(input.value.length, input.value.length);
      }
    }
    function acApply(i) {
      var tag = acItems[i];
      if (!tag) return;
      acWrite(tag);
      acUpdate(); // 刷新候选，排除刚选中的，下拉保持打开以便连续多选
      input.focus();
    }
    function acUpdate() {
      var seg = acSegment();
      var q = seg ? tagKey(seg.text) : '';
      var own = opts.ownKeys ? opts.ownKeys().slice() : [];
      // 输入框里已确认的标签也排除（支持连续点选），但跳过当前正在输入的那一段
      var pos = input.selectionStart;
      var confirmed = input.value.slice(0, seg ? seg.start : pos) + ' ' + input.value.slice(pos);
      confirmed.trim().split(/\s+/).filter(Boolean).forEach(function (s) {
        var t = s.replace(/^#+/, '');
        if (t) own.push(tagKey(t));
      });
      // 前缀为空时列出全部已有标签；有输入时按前缀过滤
      var hits = cloudEntries().map(function (e) { return e.name; })
        .filter(function (t) {
          var low = tagKey(t);
          return own.indexOf(low) < 0 && low.indexOf(q) === 0;
        });
      if (!hits.length) { acClose(); return; }
      acItems = hits;
      acIndex = 0;
      acNavigated = false;
      if (!acBox) {
        acBox = document.createElement('div');
        acBox.className = 'tags-ac';
        document.body.appendChild(acBox);
      }
      acBox.innerHTML = '';
      acItems.forEach(function (t, i) {
        var it = document.createElement('div');
        it.className = 'tags-ac-item' + (i === acIndex ? ' active' : '');
        it.textContent = '#' + t;
        // mousedown 里 preventDefault，避免点击候选时 input 先 blur 触发提交
        it.addEventListener('mousedown', function (e) { e.preventDefault(); e.stopPropagation(); acApply(i); });
        acBox.appendChild(it);
      });
      var r = input.getBoundingClientRect();
      acBox.style.minWidth = Math.max(r.width, 120) + 'px';
      acReposition();
      window.addEventListener('scroll', acReposition, true);
      window.addEventListener('resize', acReposition);
    }
    // 输入法组词期间不弹下拉：拼音字母会触发 input/keyup，但此时不是最终文字
    input.addEventListener('compositionstart', function () { composing = true; acClose(); });
    input.addEventListener('compositionend', function () { composing = false; acUpdate(); });
    input.addEventListener('input', function (e) {
      if (composing || e.isComposing) return;
      acUpdate();
    });
    input.addEventListener('keyup', function (e) {
      if (!input.isConnected) return; // Enter 提交后节点已移除，不再重建下拉
      if (composing || e.isComposing || e.keyCode === 229) return;
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') return; // 方向键由 keydown 处理
      acUpdate();
    });
    input.addEventListener('click', function (e) { e.stopPropagation(); acUpdate(); });
    input.addEventListener('mousedown', function (e) { e.stopPropagation(); });
    input.addEventListener('dblclick', function (e) { e.stopPropagation(); });
    input.addEventListener('dragstart', function (e) { e.preventDefault(); e.stopPropagation(); });
    input.addEventListener('keydown', function (e) {
      // 输入法组词中的 Enter 是确认候选词，不当作提交
      if (e.isComposing || e.keyCode === 229) { e.stopPropagation(); return; }
      if (acBox && acItems.length) {
        if (e.key === 'ArrowDown') { e.preventDefault(); e.stopPropagation(); acNavigated = true; acIndex = (acIndex + 1) % acItems.length; acHighlight(); return; }
        if (e.key === 'ArrowUp') { e.preventDefault(); e.stopPropagation(); acNavigated = true; acIndex = (acIndex - 1 + acItems.length) % acItems.length; acHighlight(); return; }
        // Tab 采纳高亮项并继续多选；Enter 在 ↑↓ 选中后采纳并直接提交
        if (e.key === 'Tab') { e.preventDefault(); e.stopPropagation(); acApply(acIndex >= 0 ? acIndex : 0); return; }
        if (e.key === 'Enter' && acNavigated) {
          e.preventDefault(); e.stopPropagation();
          acWrite(acItems[acIndex >= 0 ? acIndex : 0]);
          if (opts.onEnter) opts.onEnter();
          return;
        }
        if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); acClose(); return; }
      }
      if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); if (opts.onEnter) opts.onEnter(); }
      else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); if (opts.onEscape) opts.onEscape(); }
      else e.stopPropagation();
    });
    input.addEventListener('blur', function () {
      acClose();
      if (opts.onBlur) opts.onBlur();
    });
    api = { close: acClose, update: acUpdate };
    acRegistry.push(api);
    acUpdate();
    return api;
  }

  /* ---------- 打标 / 去标：走与改名相同的备份 + 保存链路 ----------
     打标不用弹窗：点 + 后直接在标签行内变成一个小输入框，与 chip 同字号。 */
  function addTag(bm, addBtn) {
    if (!addBtn || !addBtn.isConnected) return;
    // 全局只保留一个输入框，避免多个卡片同时处于编辑态
    document.querySelectorAll('.bm-tag-input').forEach(function (el) { el.blur(); });
    var row = addBtn.parentElement;
    if (!row) return;

    var input = document.createElement('input');
    input.type = 'text';
    input.className = 'bm-tag-input';
    input.placeholder = '多标签空格分隔，不用加#';
    input.spellcheck = false;
    addBtn.style.display = 'none';
    row.insertBefore(input, addBtn);

    // 编辑期临时关闭祖先拖拽，避免拖选文字被卡片拖拽抢走
    var dragOwners = [];
    for (var p = row; p; p = p.parentElement) {
      if (p.draggable) { dragOwners.push(p); p.draggable = false; }
    }

    var ac = null;
    var finished = false;
    async function finish(commit) {
      if (finished) return;
      finished = true;
      if (ac) ac.close();
      try {
        if (commit) {
          var parts = input.value.trim().split(/\s+/).filter(Boolean).map(normalizeTag).filter(Boolean);
          var existing = parseTags(bm.name).map(tagKey);
          var fresh = parts.filter(function (t) { return existing.indexOf(tagKey(t)) < 0; });
          if (fresh.length && await backupBefore('添加标签')) {
            bm.name = (bm.name || '').trim() + ' ' + fresh.map(function (t) { return '#' + t; }).join(' ');
            save();
            renderBookmarks(); // 重渲染后 DOM 已替换，下面的恢复逻辑对旧节点不再生效
            return;
          }
        }
        if (addBtn.isConnected) addBtn.style.display = '';
        input.remove();
      } finally {
        dragOwners.forEach(function (p) { if (p.isConnected) p.draggable = true; });
      }
    }
    ac = attachTagAutocomplete(input, {
      ownKeys: function () { return parseTags(bm.name).map(tagKey); },
      onEnter: function () { finish(true); },
      onEscape: function () { finish(false); },
      onBlur: function () { finish(true); }
    });
    input.focus();
  }

  async function removeTag(bm, tag) {
    if (!await backupBefore('移除标签 #' + tag)) return;
    var before = bm.name || '';
    var after = mapTrailingTags(before, function (tags) {
      return tags.filter(function (t) { return tagKey(t) !== tagKey(tag); });
    });
    if (after === before) return;
    bm.name = after;
    save();
    renderBookmarks();
  }

  /* ---------- 二期：批量 / 全局标签操作 ---------- */
  function selectedBookmarks() {
    var out = [];
    selectedKeys.forEach(function (key) {
      if (key.indexOf('bm:') !== 0) return; // 文件夹不参与打标
      var id = key.slice(3);
      var bm = data.bookmarks.find(function (b) { return b.id === id; });
      if (bm) out.push(bm);
    });
    return out;
  }

  function appendTagsTo(bms, parts) {
    var changed = 0;
    bms.forEach(function (bm) {
      var existing = parseTags(bm.name).map(tagKey);
      var fresh = parts.filter(function (t) { return existing.indexOf(tagKey(t)) < 0; });
      if (fresh.length) {
        bm.name = (bm.name || '').trim() + ' ' + fresh.map(function (t) { return '#' + t; }).join(' ');
        changed++;
      }
    });
    return changed;
  }

  function removeTagsFrom(bms, tags) {
    var keys = tags.map(tagKey);
    var changed = 0;
    bms.forEach(function (bm) {
      var before = bm.name || '';
      var after = mapTrailingTags(before, function (own) {
        return own.filter(function (t) { return keys.indexOf(tagKey(t)) < 0; });
      });
      if (after !== before) { bm.name = after; changed++; }
    });
    return changed;
  }

  function renameTagsIn(bms, oldTag, newTag) {
    var oldKey = tagKey(oldTag);
    var changed = 0;
    bms.forEach(function (bm) {
      var before = bm.name || '';
      var after = mapTrailingTags(before, function (own) {
        var renamed = own.map(function (t) { return tagKey(t) === oldKey ? newTag : t; });
        var seen = {}, out = [];
        renamed.forEach(function (t) {
          var k = tagKey(t);
          if (!seen[k]) { seen[k] = 1; out.push(t); }
        });
        return out;
      });
      if (after !== before) { bm.name = after; changed++; }
    });
    return changed;
  }

  async function commitMutation(opName, fn) {
    if (!await backupBefore(opName)) return false;
    var changed = fn();
    if (!changed) { alert('没有发生变更'); return false; }
    save();
    renderBookmarks();
    // 保留多选与勾选，便于连续批量打标/去标；renderBookmarks 已同步复选框状态
    updateBatchButtons();
    return true;
  }

  /* ---------- 居中弹窗（批量输入 / 确认用，不用原生 prompt） ---------- */
  var modalEl = null, modalKeyHandler = null;
  function closeModal() {
    closeAllAutocomplete();
    if (modalEl && modalEl.isConnected) modalEl.remove();
    modalEl = null;
    if (modalKeyHandler) {
      document.removeEventListener('keydown', modalKeyHandler, true);
      modalKeyHandler = null;
    }
  }
  function openModal(opts) {
    closeModal();
    var wrap = document.createElement('div');
    wrap.className = 'tags-modal';
    var box = document.createElement('div');
    box.className = 'tags-modal-box';
    var h = document.createElement('div');
    h.className = 'tags-modal-title';
    h.textContent = opts.title || '';
    var body = document.createElement('div');
    body.className = 'tags-modal-body';
    if (opts.bodyHtml) body.innerHTML = opts.bodyHtml;
    var actions = document.createElement('div');
    actions.className = 'tags-modal-actions';
    var cancel = document.createElement('button');
    cancel.type = 'button'; cancel.className = 'btn-mini'; cancel.textContent = '取消';
    var ok = document.createElement('button');
    ok.type = 'button'; ok.className = 'btn-mini primary'; ok.textContent = opts.confirmText || '确定';
    actions.appendChild(cancel); actions.appendChild(ok);
    box.appendChild(h); box.appendChild(body); box.appendChild(actions);
    wrap.appendChild(box);
    document.body.appendChild(wrap);
    modalEl = wrap;

    modalKeyHandler = function (e) {
      if (e.key === 'Escape') { e.preventDefault(); closeModal(); }
    };
    document.addEventListener('keydown', modalKeyHandler, true);
    cancel.addEventListener('click', closeModal);
    wrap.addEventListener('click', function (e) { if (e.target === wrap) closeModal(); });
    ok.addEventListener('click', async function () {
      ok.disabled = true;
      try {
        var r = opts.onConfirm ? await opts.onConfirm(body) : true;
        if (r !== false) closeModal();
      } finally {
        if (ok.isConnected) ok.disabled = false;
      }
    });
    var first = body.querySelector('input[type="text"]') || body.querySelector('input[type="checkbox"]');
    if (first) first.focus();
  }

  /* ---------- 二期：多选时的批量按钮 ---------- */
  function ensureBatchButtons() {
    var actions = document.querySelector('.head-actions');
    if (!actions || document.getElementById('tagsBatchTag')) return;
    var before = document.getElementById('btnSelectAll');
    var b1 = document.createElement('button');
    b1.type = 'button'; b1.className = 'btn-mini info'; b1.id = 'tagsBatchTag';
    b1.hidden = true; b1.textContent = '批量打标'; b1.title = '给勾选的收藏追加标签';
    var b2 = document.createElement('button');
    b2.type = 'button'; b2.className = 'btn-mini info'; b2.id = 'tagsBatchUntag';
    b2.hidden = true; b2.textContent = '批量去标'; b2.title = '从勾选的收藏移除标签';
    actions.insertBefore(b1, before);
    actions.insertBefore(b2, before);
    b1.addEventListener('click', openBatchTag);
    b2.addEventListener('click', openBatchUntag);
  }
  function updateBatchButtons() {
    ensureBatchButtons();
    var b1 = document.getElementById('tagsBatchTag');
    var b2 = document.getElementById('tagsBatchUntag');
    var show = isEnabled() && multiSelectMode && selectedKeys.size > 0;
    if (b1) b1.hidden = !show;
    if (b2) b2.hidden = !show;
  }
  function openBatchTag() {
    var bms = selectedBookmarks();
    if (!bms.length) { alert('请先勾选要打标的收藏（文件夹不参与打标）'); return; }
    // 下拉候选排除「所有选中收藏都已有」的标签；只有部分已有的仍可补到其余收藏上
    var shared = null;
    bms.forEach(function (bm) {
      var keys = parseTags(bm.name).map(tagKey);
      shared = shared === null ? keys : shared.filter(function (k) { return keys.indexOf(k) >= 0; });
    });
    var ownKeys = shared || [];
    openModal({
      title: '批量打标（' + bms.length + ' 条）',
      bodyHtml: '<div class="tags-modal-hint">多标签空格分隔，不用加#；输入时可从已有标签补全，已有的同名标签会自动跳过</div>' +
        '<input type="text" id="tagsBatchInput" placeholder="多标签空格分隔，不用加#">',
      confirmText: '添加',
      onConfirm: async function (body) {
        var parts = body.querySelector('#tagsBatchInput').value.trim().split(/\s+/).filter(Boolean).map(normalizeTag).filter(Boolean);
        if (!parts.length) { alert('请输入标签'); return false; }
        return commitMutation('批量打标', function () { return appendTagsTo(bms, parts); });
      }
    });
    // 与单条打标共用同一套自动补全（前缀过滤、↑↓/Tab 采纳、连续多选、输入法保护）
    var input = document.getElementById('tagsBatchInput');
    if (input) attachTagAutocomplete(input, {
      ownKeys: function () { return ownKeys; },
      onEnter: function () {
        var ok = document.querySelector('.tags-modal .btn-mini.primary');
        if (ok) ok.click();
      }
    });
  }
  function openBatchUntag() {
    var bms = selectedBookmarks();
    if (!bms.length) { alert('请先勾选要去标的收藏（文件夹不参与）'); return; }
    var union = [], unionKeys = {};
    bms.forEach(function (bm) {
      parseTags(bm.name).forEach(function (t) {
        var k = tagKey(t);
        if (!unionKeys[k]) { unionKeys[k] = 1; union.push(t); }
      });
    });
    if (!union.length) { alert('选中的收藏没有标签'); return; }
    union.sort(function (a, b) { return a.localeCompare(b, 'zh-CN'); });
    openModal({
      title: '批量去标（' + bms.length + ' 条）',
      bodyHtml: '<div class="tags-modal-hint">勾选要移除的标签</div>' + union.map(function (t) {
        return '<label class="tags-modal-check"><input type="checkbox" value="' + escHtml(t) + '"> #' + escHtml(t) + '</label>';
      }).join(''),
      confirmText: '移除',
      onConfirm: async function (body) {
        var tags = [];
        body.querySelectorAll('input[type="checkbox"]:checked').forEach(function (cb) { tags.push(cb.value); });
        if (!tags.length) { alert('请至少勾选一个标签'); return false; }
        return commitMutation('批量去标', function () { return removeTagsFrom(bms, tags); });
      }
    });
  }

  /* ---------- 标签云右键菜单（仅「忽略」一项） ---------- */
  var ignoreMenuEl = null;
  var ignoreMenuTag = '';
  function hideIgnoreMenu() {
    if (ignoreMenuEl) ignoreMenuEl.classList.remove('show');
  }
  function ensureIgnoreMenu() {
    if (ignoreMenuEl && ignoreMenuEl.isConnected) return ignoreMenuEl;
    ignoreMenuEl = document.createElement('div');
    ignoreMenuEl.className = 'context-menu tags-ignore-menu';
    ignoreMenuEl.id = 'tagsIgnoreMenu';
    var btn = document.createElement('button');
    btn.type = 'button';
    btn.id = 'tagsIgnoreMenuItem';
    btn.addEventListener('click', function (e) {
      e.stopPropagation();
      var tag = ignoreMenuTag;
      hideIgnoreMenu();
      ignoreTag(tag);
    });
    ignoreMenuEl.appendChild(btn);
    document.body.appendChild(ignoreMenuEl);
    return ignoreMenuEl;
  }
  function showIgnoreMenu(e, tag) {
    if (!isEnabled()) return;
    var menu = ensureIgnoreMenu();
    ignoreMenuTag = tag;
    menu.querySelector('button').textContent = '忽略 #' + tag;
    hideFolderMenu(); // 与原有右键菜单互斥，避免两个菜单叠在一起
    menu.classList.add('show');
    // 菜单宽度随标签名自适应，按实际尺寸做边界收拢
    menu.style.left = Math.max(4, Math.min(e.clientX, window.innerWidth - menu.offsetWidth - 8)) + 'px';
    menu.style.top = Math.max(4, Math.min(e.clientY, window.innerHeight - menu.offsetHeight - 8)) + 'px';
  }
  function ignoreTag(tag) {
    if (!addIgnoredTag(tag)) return;
    // 若当前正筛选该标签，先清掉筛选，避免落到普通文本搜索后显示一堆含 #xxx 的标题
    if (isOnlyTagFilter(tag)) {
      var input = document.querySelector('#searchInput');
      if (input) input.value = '';
      var clear = document.querySelector('#searchClear');
      if (clear) clear.hidden = true;
      searchKeyword = '';
    }
    rebuildTagIndex();
    renderBookmarks();
    renderIgnoredSetting();
  }
  // 点击别处 / Esc / 在别处右键：关闭忽略菜单
  document.addEventListener('click', function (e) {
    if (ignoreMenuEl && !ignoreMenuEl.contains(e.target)) hideIgnoreMenu();
  });
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape') hideIgnoreMenu();
  });
  document.addEventListener('contextmenu', function (e) {
    if (ignoreMenuEl && !ignoreMenuEl.contains(e.target)) hideIgnoreMenu();
  }, true);

  /* ---------- 二期：标签云（导航地址下方、网格列数上方，统计全部收藏） ---------- */
  var cloudEl = null;
  var cloudCollapsed = false;
  try { cloudCollapsed = localStorage.getItem(CLOUD_KEY) === '1'; } catch (e) {}

  function ensureCloud() {
    if (cloudEl && cloudEl.isConnected) return cloudEl;
    var head = document.querySelector('#content .content-head');
    var crumb = head && head.querySelector('.path-crumb');
    if (!crumb) return null;
    cloudEl = document.createElement('div');
    cloudEl.className = 'tags-cloud';
    cloudEl.id = 'tagsCloud';
    var h = document.createElement('div');
    h.className = 'tags-cloud-head';
    h.innerHTML = '<span class="tags-cloud-title">标签云</span><span class="tags-cloud-count"></span><span class="tags-cloud-caret">▾</span>';
    var list = document.createElement('div');
    list.className = 'tags-cloud-list';
    cloudEl.appendChild(h); cloudEl.appendChild(list);
    // 导航地址（path-crumb）下方、网格列数（grid-toolbar）上方
    crumb.insertAdjacentElement('afterend', cloudEl);
    h.addEventListener('click', toggleCloud);
    // 标签云内右键：标签上弹「忽略」菜单；其余区域放行浏览器默认菜单（可选中复制文字）
    cloudEl.addEventListener('contextmenu', function (e) {
      if (!isEnabled()) return;
      var item = e.target.closest('.tags-cloud-item');
      if (item && item.dataset.tag) {
        e.preventDefault();
        e.stopPropagation();
        showIgnoreMenu(e, item.dataset.tag);
      } else {
        hideIgnoreMenu();
      }
    });
    return cloudEl;
  }
  function renderTagCloud() {
    if (!isEnabled()) {
      if (cloudEl && cloudEl.isConnected) cloudEl.remove();
      cloudEl = null;
      return;
    }
    var el = ensureCloud();
    if (!el) return;
    el.classList.toggle('collapsed', cloudCollapsed);
    rebuildTagIndex();
    var entries = cloudEntries();
    el.querySelector('.tags-cloud-count').textContent = '共 ' + entries.length + ' 个标签';
    el.querySelector('.tags-cloud-caret').textContent = cloudCollapsed ? '▸' : '▾';
    var headEl = el.querySelector('.tags-cloud-head');
    headEl.title = cloudCollapsed ? '点击展开标签云' : '点击折叠标签云';
    var list = el.querySelector('.tags-cloud-list');
    list.innerHTML = '';
    if (cloudCollapsed) return;
    if (!entries.length) {
      var tip = document.createElement('span');
      tip.className = 'tags-cloud-empty';
      tip.textContent = '还没有标签：在收藏名称里写 #标签，或点卡片上的 +';
      list.appendChild(tip);
      return;
    }
    var searched = parseTags(String(searchKeyword || ''));
    entries.forEach(function (entry) {
      var chip = document.createElement('button');
      chip.type = 'button';
      chip.className = 'tags-cloud-item';
      chip.dataset.tag = entry.name;
      if (searched.some(function (s) { return tagKey(s) === entry.key; })) chip.classList.add('active');
      chip.title = isOnlyTagFilter(entry.name) ? '再次点击取消筛选 #' + entry.name + '，双击重命名' : '单击筛选 #' + entry.name + '，双击重命名';
      var label = document.createElement('span');
      label.textContent = '#' + entry.name;
      chip.appendChild(label);
      var count = document.createElement('b');
      count.textContent = String(entry.count);
      chip.appendChild(count);
      // 删除按钮放在标签圈内：只有点到 × 才删除，点标签其余部分仍是筛选
      var del = document.createElement('span');
      del.className = 'tags-cloud-del'; del.textContent = '×'; del.title = '从所有收藏中删除标签 #' + entry.name;
      del.addEventListener('click', function (e) { e.stopPropagation(); openDeleteTag(entry.name); });
      chip.appendChild(del);

      // 单击延迟执行，连续两次在 400ms 内的点击改为就地重命名。
      // 双击判定不依赖浏览器原生 dblclick（其间隔由操作系统决定，网页无法读取或设置），
      // 使用自定义 400ms 窗口：筛选生效需要 400ms，因此看到筛选结果后再点取消不会落入双击窗口。
      var CLICK_MS = 400;
      var clickTimer = null;
      var lastClickAt = 0;
      chip.addEventListener('click', function (e) {
        e.stopPropagation();
        if (e.target.closest('.tags-cloud-del')) return; // × 自己已处理
        var now = Date.now();
        var isDouble = lastClickAt && now - lastClickAt <= CLICK_MS;
        lastClickAt = now;
        if (isDouble) {
          if (clickTimer) { clearTimeout(clickTimer); clickTimer = null; }
          lastClickAt = 0;
          startCloudTagEdit(entry, chip);
          return;
        }
        if (clickTimer) clearTimeout(clickTimer);
        clickTimer = setTimeout(function () { clickTimer = null; searchByTag(entry.name); }, CLICK_MS);
      });
      chip.addEventListener('dblclick', function (e) {
        // 只阻止原生双击冒泡到卡片/目录树，不在此触发重命名（由上面的短窗口判定）
        e.preventDefault(); e.stopPropagation();
      });
      list.appendChild(chip);
    });
  }

  /* 双击标签：在标签原位变成输入框，不弹窗 */
  function startCloudTagEdit(entry, chip) {
    if (!chip || !chip.isConnected) return;
    document.querySelectorAll('.tags-cloud-input').forEach(function (el) { el.blur(); });
    var input = document.createElement('input');
    input.type = 'text';
    input.className = 'tags-cloud-input';
    input.value = entry.name;
    input.spellcheck = false;
    chip.style.display = 'none';
    chip.parentNode.insertBefore(input, chip);

    var finished = false;
    async function finish(commit) {
      if (finished) return;
      finished = true;
      try {
        if (commit) {
          var nt = normalizeTag(input.value);
          if (!nt) { alert('请输入标签'); }
          else if (/\s/.test(nt)) { alert('标签不能包含空格'); }
          else if (nt !== entry.name) {
            var ok = await commitMutation('重命名标签', function () {
              return renameTagsIn(data.bookmarks.slice(), entry.name, nt);
            });
            if (ok) return; // 重渲染已重建标签云
          }
        }
        if (chip.isConnected) chip.style.display = '';
        input.remove();
      } finally {}
    }
    input.addEventListener('click', function (e) { e.stopPropagation(); });
    input.addEventListener('mousedown', function (e) { e.stopPropagation(); });
    input.addEventListener('dblclick', function (e) { e.stopPropagation(); });
    input.addEventListener('keydown', function (e) {
      if (e.isComposing || e.keyCode === 229) { e.stopPropagation(); return; }
      if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); finish(true); }
      else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); finish(false); }
      else e.stopPropagation();
    });
    input.addEventListener('blur', function () { finish(true); });
    input.focus();
    input.select();
  }
  function toggleCloud() {
    cloudCollapsed = !cloudCollapsed;
    try { localStorage.setItem(CLOUD_KEY, cloudCollapsed ? '1' : '0'); } catch (e) {}
    renderTagCloud();
  }
  function openDeleteTag(tag) {
    openModal({
      title: '删除标签 #' + tag,
      bodyHtml: '<div class="tags-modal-hint">将从全部收藏名称中移除 #' + escHtml(tag) + '，标题正文和其他标签不受影响。</div>',
      confirmText: '确认删除',
      onConfirm: async function () {
        return commitMutation('全局删除标签', function () {
          return removeTagsFrom(data.bookmarks.slice(), [tag]);
        });
      }
    });
  }

  /* ---------- 渲染钩子：由框架统一包装核心函数，可卸载还原 ---------- */
  function installHooks(ctx) {
    ctx.hooks.wrap('buildBookmarkItem', function (origBuild) {
      return function (bm, path) {
    var li = origBuild(bm, path);
    if (!isEnabled()) return li;               // 关闭时原样返回，零注入
    var info = li.querySelector('.bm-info');
    if (!info) return li;
    info.insertBefore(buildTagline(bm), info.firstChild);
    return li;
      };
    });

  /* ---------- 包装：标签感知搜索 ----------
     搜索词若纯粹由一个或多个 #标签 组成（如 "#视频" 或 "#视频 #动漫"），
     则按标签匹配（多标签为 AND）；否则完全走原搜索逻辑。 */
    ctx.hooks.wrap('currentItems', function (origCurrent) {
      return function () {
    if (!isEnabled()) return origCurrent();
    var kw = (typeof searchKeyword !== 'undefined' ? searchKeyword : '').trim();
    var hashParts = kw.match(/#([^\s#]+)/g);
    if (!hashParts) return origCurrent();
    var residue = kw.replace(/#([^\s#]+)/g, '').trim();
    if (residue) return origCurrent();          // 混合文字仍走原逻辑
    var wanted = hashParts.map(function (s) { return tagKey(s.slice(1)); });
    if (!tagIndex) rebuildTagIndex();
    // 搜索词里的 # 项若不属于末尾标签（如标题中间的编号 #1978），退回原文本搜索
    if (wanted.some(function (w) { return !tagIndex.has(w); })) return origCurrent();

    var items = [];
    var allowed = currentFolderId === null ? null : new Set(collectFolderTreeIds(currentFolderId));
    data.bookmarks.forEach(function (b) {
      if (currentFolderId !== null && !allowed.has(b.folderId)) return;
      var tags = parseTags(b.name).map(tagKey);
      var hit = wanted.every(function (w) { return tags.indexOf(w) >= 0; });
      if (!hit) return;
      var f = findFolder(b.folderId);
      items.push({
        kind: 'bm',
        data: b,
        path: f ? f.path.join(' / ') : '收藏夹（根目录）'
      });
    });
    return items;
      };
    });

  /* ---------- 包装：渲染后刷新标签云 / 批量按钮 ---------- */
    ctx.hooks.wrap('renderBookmarks', function (origRender) {
      return function () {
    if (isEnabled()) renderTagCloud();
    else if (cloudEl && cloudEl.isConnected) { cloudEl.remove(); cloudEl = null; }
    updateBatchButtons();
    return origRender.apply(this, arguments);
      };
    });
    ctx.hooks.wrap('syncSelectionUI', function (origSync) {
      return function () {
    var r = origSync.apply(this, arguments);
    updateBatchButtons();
    return r;
      };
    });
  }

  /* ---------- 设置里的「已忽略标签」折叠区 ---------- */
  var ignoredDetails = null;
  var toggleHandler = null;
  function renderIgnoredSetting() {
    if (!ignoredDetails || !ignoredDetails.isConnected) return;
    var cnt = ignoredDetails.querySelector('.tags-ignored-count');
    var list = ignoredDetails.querySelector('.tags-ignored-list');
    if (!cnt || !list) return;
    var items = getIgnored();
    var cb = document.querySelector('[data-plugin-toggle="tags"]');
    var disabled = !!(cb && !cb.checked);
    cnt.textContent = '已忽略标签（' + items.length + '）';
    ignoredDetails.classList.toggle('is-disabled', disabled);
    list.innerHTML = '';

    var add = document.createElement('button');
    add.type = 'button';
    add.className = 'bm-tag-add';
    add.textContent = '+';
    add.title = '添加要忽略的标签';
    add.disabled = disabled;
    add.addEventListener('click', function (e) { e.stopPropagation(); addIgnoredInline(add); });
    list.appendChild(add);

    items.forEach(function (tag) {
      var chip = document.createElement('span');
      chip.className = 'bm-tag';
      var hash = document.createElement('span');
      hash.className = 'bm-tag-hash'; hash.textContent = '#';
      chip.appendChild(hash);
      chip.appendChild(document.createTextNode(tag));
      var x = document.createElement('span');
      x.className = 'bm-tag-x';
      x.textContent = '×';
      x.title = '从忽略名单移除 #' + tag;
      x.addEventListener('click', function (e) {
        e.stopPropagation();
        if (ignoredDetails.classList.contains('is-disabled')) return;
        removeIgnoredTag(tag);
        rebuildTagIndex();
        renderBookmarks();
        renderIgnoredSetting();
      });
      chip.appendChild(x);
      list.appendChild(chip);
    });
    if (!items.length) {
      var tip = document.createElement('span');
      tip.className = 'tags-ignored-empty';
      tip.textContent = '右键标签云中的标签，可加入忽略名单';
      list.appendChild(tip);
    }
  }
  function addIgnoredInline(addBtn) {
    document.querySelectorAll('.bm-tag-input').forEach(function (el) { el.blur(); });
    var list = addBtn.parentElement;
    if (!list) return;
    var input = document.createElement('input');
    input.type = 'text';
    input.className = 'bm-tag-input';
    input.placeholder = '输入要忽略的标签，空格分隔，不用加#';
    input.spellcheck = false;
    addBtn.style.display = 'none';
    list.insertBefore(input, addBtn);
    var ac = null, finished = false;
    function finish(commit) {
      if (finished) return;
      finished = true;
      if (ac) ac.close();
      if (commit) {
        var parts = input.value.trim().split(/\s+/).filter(Boolean).map(normalizeTag).filter(Boolean);
        var added = false;
        parts.forEach(function (t) { if (addIgnoredTag(t)) added = true; });
        if (added) { rebuildTagIndex(); renderBookmarks(); }
      }
      renderIgnoredSetting();
    }
    ac = attachTagAutocomplete(input, {
      ownKeys: function () { return getIgnored().map(tagKey); },
      onEnter: function () { finish(true); },
      onEscape: function () { finish(false); },
      onBlur: function () { finish(true); }
    });
    input.focus();
  }

  /* ---------- 插件子设置：总开关由框架生成，这里只注入自己的参数 ---------- */
  function injectSubSettings(ctx) {
    var box = ctx.ui.addRow('<div class="tags-setting-block">'
      + '<div class="tags-case-row">'
      + '<span class="tags-case-label" title="关闭时 #Work 与 #work 视为同一个标签；开启后视为两个不同标签。">大小写匹配</span>'
      + '<div class="tags-segment" role="group" aria-label="标签大小写匹配">'
      + '<button type="button" class="tags-seg-btn" data-sensitive="0">不区分</button>'
      + '<button type="button" class="tags-seg-btn" data-sensitive="1">区分</button>'
      + '</div></div>'
      + '<details class="tags-ignored-details">'
      + '<summary class="tags-ignored-count"></summary>'
      + '<div class="tags-ignored-list"></div>'
      + '</details></div>');
    if (!box) return;
    var caseRow = box.querySelector('.tags-case-row');
    var caseBtns = box.querySelectorAll('.tags-seg-btn');
    ignoredDetails = box.querySelector('.tags-ignored-details');
    function syncCaseUI() {
      var sensitive = isCaseSensitive();
      for (var i = 0; i < caseBtns.length; i++) {
        var active = caseBtns[i].getAttribute('data-sensitive') === '1';
        caseBtns[i].setAttribute('aria-pressed', active === sensitive ? 'true' : 'false');
      }
    }
    // 插件关闭时，大小写选项与忽略名单置灰，避免误以为还生效
    function syncEnabledUI() {
      var cb = document.querySelector('[data-plugin-toggle="tags"]');
      var off = !!(cb && !cb.checked);
      caseRow.classList.toggle('is-disabled', off);
      for (var i = 0; i < caseBtns.length; i++) caseBtns[i].disabled = off;
      renderIgnoredSetting();
    }
    for (var i = 0; i < caseBtns.length; i++) {
      caseBtns[i].addEventListener('click', function () {
        if (this.disabled) return;
        setCaseSensitive(this.getAttribute('data-sensitive') === '1');
        syncCaseUI();
        rebuildTagIndex();
        renderBookmarks();
        renderIgnoredSetting();
      });
    }
    // 热切换：框架写入设置后派发事件；关闭态由 unmount 统一清理，此处只处理开启
    toggleHandler = function (e) {
      if (!e.detail || e.detail.id !== 'tags' || !isEnabled()) return;
      syncEnabledUI();
      rebuildTagIndex();
      renderBookmarks();
      updateBatchButtons();
    };
    document.addEventListener('fs:plugin-toggle', toggleHandler);
    syncCaseUI();
    syncEnabledUI();
  }

  FS.register('tags', {
    mount: function (ctx) {
      injectSubSettings(ctx);
      installHooks(ctx);
      ensureBatchButtons();
      updateBatchButtons();
      // 框架在全部插件挂载后统一补一次渲染，此处包装已生效
    },
    unmount: function () {
      if (toggleHandler) {
        document.removeEventListener('fs:plugin-toggle', toggleHandler);
        toggleHandler = null;
      }
      tagIndex = null;
      if (cloudEl && cloudEl.isConnected) cloudEl.remove();
      cloudEl = null;
      hideIgnoreMenu();
      var body = document.querySelector('[data-plugin-body="tags"]');
      if (body) body.innerHTML = '';
      ignoredDetails = null;
      // 核心钩子已由框架还原，重绘后卡片自然回到无标签状态
      if (typeof window.renderBookmarks === 'function') window.renderBookmarks();
      ['tagsBatchTag', 'tagsBatchUntag'].forEach(function (id) {
        var el = document.getElementById(id);
        if (el) el.remove();
      });
    }
  });

  // 仅供自动化测试使用的桥接接口（demo 库验证用；不影响功能逻辑）
  window.__tagsTest = {
    parseTags: parseTags,
    tagKey: tagKey,
    isCaseSensitive: isCaseSensitive,
    setCaseSensitive: function (v) {
      setCaseSensitive(v);
      rebuildTagIndex();
      renderBookmarks();
    },
    testData: function () { return typeof data; },
    getData: function () { return data; },
    setSearch: function (v) { searchKeyword = v; },
    currentItems: function () { return currentItems(); },
    render: function () { renderBookmarks(); },
    removeTag: function (bm, t) { return removeTag(bm, t); },
    folderId: function () { return currentFolderId; },
    // 二期
    rebuildTagIndex: rebuildTagIndex,
    cloudEntries: cloudEntries,
    searchByTag: searchByTag,
    selectedBookmarks: selectedBookmarks,
    appendTagsTo: appendTagsTo,
    removeTagsFrom: removeTagsFrom,
    renameTagsIn: renameTagsIn,
    globalRemoveTag: function (tag) { return removeTagsFrom(data.bookmarks.slice(), [tag]); },
    toggleCloud: toggleCloud,
    isCloudCollapsed: function () { return cloudCollapsed; },
    cloudText: function () { return cloudEl ? cloudEl.textContent : ''; },
    batchButtonsVisible: function () {
      var a = document.getElementById('tagsBatchTag');
      var b = document.getElementById('tagsBatchUntag');
      return !!a && !!b && !a.hidden && !b.hidden;
    },
    // 忽略名单
    getIgnored: getIgnored,
    isIgnored: isIgnored,
    addIgnoredTag: addIgnoredTag,
    removeIgnoredTag: removeIgnoredTag,
    ignoreTag: ignoreTag,
    ignoredMenuVisible: function () {
      return !!ignoreMenuEl && ignoreMenuEl.classList.contains('show');
    },
    ignoredMenuText: function () {
      return ignoreMenuEl ? ignoreMenuEl.textContent : '';
    },
    ignoredDetailsText: function () {
      return ignoredDetails ? ignoredDetails.textContent : '';
    }
  };
})();
