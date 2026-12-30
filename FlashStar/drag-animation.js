/* ============================================================
   卡片挤压动画（正式插件）
   ------------------------------------------------------------
   动画算法取自 frame/移入文件夹影子反馈对比.html 中 cfg.id === 'merge' 的实现：
     · 拖起时快照恒定槽位 rects / slots，整个拖动过程不改 DOM，只写视觉位移
     · hitCard 按恒定槽位命中，文件夹四边 24% 为排序带、中间 52% 为移入
     · applySqueeze 用 finalOrder.splice 重算所有卡片的槽位差
     · releaseSqueeze 让其余卡片归位，源卡影子从插入位平滑汇入目标文件夹并缩小淡出
   收藏卡与文件夹均按四边 24% 边缘带四向触发，并提供「卡片拖拽原位影子」三档、
   0–500ms 速度滑杆与不限上限的 ms 手动输入速度。
   核心保留经典拖动（上/下 30%、左/右 25% 四向边缘指示线，中央区移入文件夹）；
   本插件默认关闭，未启用时不加载 CSS/JS，核心行为不受影响。
   ============================================================ */
(function () {
  'use strict';

  const HIT_PAD = 10;
  const EASE = 'cubic-bezier(.2,.8,.25,1)';
  const SHADOW_DEFAULT = 'outline';
  const SPEED_DEFAULT = 200;
  const SPEED_SLIDER_MAX = 500;  // 滑杆与刻度只到 0.5s；手动输入不设上限
  const SPEED_TICK_MS = 50;
  const SPEED_MARKS = [0, 150, 200, 250, 300, 350, 400, SPEED_SLIDER_MAX];
  const SPEED_TICKS = SPEED_SLIDER_MAX / SPEED_TICK_MS;
  const SPEED_SNAP = 5;

  /* 对比页的 B 对象：squeeze 为拖起快照，plan 由核心 listDropPlan 承载，ghost 为跟手卡片 */
  const B = { squeeze: null, ghost: null, grab: { x: 0, y: 0 } };
  let settingsCtx = null;
  let pluginAbort = null;
  let keepMerge = false; // drop 已判为移入：飞入淡出态保留到 performDrop 完成重绘

  const cardsEl = () => $("#bookmarkList");

  function readMs() {
    const v = settingsCtx ? settingsCtx.settings.get('ms', String(SPEED_DEFAULT)) : String(SPEED_DEFAULT);
    const n = Number(v);
    if (!isFinite(n)) return SPEED_DEFAULT;
    return Math.max(0, Math.round(n));
  }
  function readShadow() {
    const v = settingsCtx ? settingsCtx.settings.get('shadow', SHADOW_DEFAULT) : SHADOW_DEFAULT;
    return (v === 'content' || v === 'outline' || v === 'none') ? v : SHADOW_DEFAULT;
  }
  function formatSec(ms) {
    return (ms % 10 === 0 ? (ms / 1000).toFixed(2) : (ms / 1000).toFixed(3)) + 's';
  }
  function describeSpeed(ms) {
    return ms === 0 ? '无动画' : ms <= 120 ? '利落' : ms <= 220 ? '均衡'
      : ms <= 320 ? '柔和' : ms <= 420 ? '舒缓' : ms <= 600 ? '从容' : '慢放观察';
  }
  function transitionCSS() {
    const ms = readMs();
    return ms === 0 ? 'none' : `transform ${formatSec(ms)} ${EASE}, opacity ${formatSec(ms)} ease`;
  }
  function applyShadow() { document.body.dataset.fsDragShadow = readShadow(); }
  function clearHighlights(el) {
    el.querySelectorAll('.drop-target,.edge-left,.edge-right,.edge-top,.edge-bottom')
      .forEach(n => n.classList.remove('drop-target', 'edge-left', 'edge-right', 'edge-top', 'edge-bottom'));
  }
  function edgeClass(axis, before) {
    return axis === 'y' ? (before ? 'edge-top' : 'edge-bottom')
      : (before ? 'edge-left' : 'edge-right');
  }

  /* 恒定槽位命中：多个命中取中心最近者，源卡不参与 */
  function hitCard(x, y, pad) {
    const st = B.squeeze;
    if (!st) return null;
    const hits = st.nodes.filter(el => {
      if (el === st.dragEl) return false;
      const r = st.rects.get(el);
      return r && x >= r.left - pad && x <= r.right + pad && y >= r.top - pad && y <= r.bottom + pad;
    });
    if (!hits.length) return null;
    return hits.sort((a, b) => {
      const ra = st.rects.get(a), rb = st.rects.get(b);
      return Math.hypot(x - (ra.left + ra.width / 2), y - (ra.top + ra.height / 2))
        - Math.hypot(x - (rb.left + rb.width / 2), y - (rb.top + rb.height / 2));
    })[0];
  }

  /* 排序挤压：按最终顺序把每张卡写回对应槽位的位移 */
  function applySqueeze(insertAt) {
    const st = B.squeeze;
    if (!st || !st.dragEl) return false;
    st.releasing = false;
    const at = Math.max(0, Math.min(insertAt, st.nodes.length - 1));
    if (at === st.index) return true;
    const finalOrder = st.nodes.filter(el => el !== st.dragEl);
    finalOrder.splice(at, 0, st.dragEl);
    const targetIdx = new Map(finalOrder.map((el, k) => [el, k]));
    const trans = transitionCSS();
    st.nodes.forEach((el, m) => {
      const from = st.slots[m], to = st.slots[targetIdx.get(el)];
      const dx = to.left - from.left, dy = to.top - from.top;
      el.style.transition = trans;
      el.style.transform = (Math.abs(dx) > 0.5 || Math.abs(dy) > 0.5) ? `translate3d(${dx}px,${dy}px,0)` : '';
    });
    st.dragEl.classList.remove('into-merge');
    st.dragEl.classList.add('drag-gap');
    st.index = at;
    return true;
  }

  /* 移入文件夹（候选 B）：其余卡片归位，源卡影子汇入目标文件夹并缩小淡出 */
  function releaseSqueeze(targetEl) {
    const st = B.squeeze;
    if (!st || st.releasing) return;
    const src = st.dragEl;
    const trans = transitionCSS();
    st.index = -1;
    st.releasing = true;
    const fromSlot = st.slots[st.originIndex];
    const toSlot = st.slots[st.nodes.indexOf(targetEl)];
    if (fromSlot && toSlot) {
      src.style.transition = trans;
      src.style.transform = `translate3d(${toSlot.left - fromSlot.left + 12}px,${toSlot.top - fromSlot.top + 10}px,0) scale(.86)`;
    }
    src.classList.add('into-merge');
    st.nodes.forEach(el => { if (el !== src) { el.style.transition = trans; el.style.transform = ''; } });
  }

  /* 跟手实体卡片：clone 源卡，1×1 透明图屏蔽浏览器默认幽灵图 */
  function beginGhost(sourceEl, e, rect) {
    const ghost = sourceEl.cloneNode(true);
    ghost.classList.remove('drag-gap', 'drag-source-hidden', 'into-merge', 'dragging', 'selected',
      'focused', 'drop-target', 'drop-before', 'drop-after',
      'edge-left', 'edge-right', 'edge-top', 'edge-bottom');
    ghost.classList.add('drag-ghost-follow');
    ghost.style.cssText = `left:${rect.left}px;top:${rect.top}px;width:${rect.width}px;height:${rect.height}px;`;
    document.body.appendChild(ghost);
    B.ghost = ghost;
    B.grab = { x: e.clientX - rect.left, y: e.clientY - rect.top };
    try {
      const blank = document.createElement('canvas');
      blank.width = blank.height = 1;
      blank.style.cssText = 'position:fixed;left:-9999px;top:0;pointer-events:none;';
      document.body.appendChild(blank);
      if (typeof e.dataTransfer.setDragImage === 'function') e.dataTransfer.setDragImage(blank, 0, 0);
      setTimeout(() => blank.remove(), 0);
    } catch (err) { /* 不支持时保留原生拖拽图 */ }
  }
  function moveGhost(x, y) {
    if (!B.ghost) return;
    B.ghost.style.left = (x - B.grab.x) + 'px';
    B.ghost.style.top = (y - B.grab.y) + 'px';
  }

  /* 对比页的 cleanup：每轮拖拽后重绘 grid，这里等价地清掉上一轮的视觉状态 */
  function cleanup() {
    if (B.ghost) { B.ghost.remove(); B.ghost = null; }
    const list = cardsEl();
    clearHighlights(list);
    list.querySelectorAll('.bookmark-item').forEach(el => {
      el.classList.remove('drag-gap', 'drag-source-hidden', 'into-merge', 'dragging',
        'drop-before', 'drop-after', 'drop-target', 'edge-left', 'edge-right', 'edge-top', 'edge-bottom');
      el.style.transition = '';
      el.style.transform = '';
    });
    B.squeeze = null;
  }

  /* ---------- 监听注册：全部挂在插件自己的 AbortController 上，卸载时整体撤销 ---------- */
  function bindEvents() {
    pluginAbort = new AbortController();
    const signal = pluginAbort.signal;
    const on = (el, type, fn) => el.addEventListener(type, fn, { signal });

    on(document, 'dragover', e => moveGhost(e.clientX, e.clientY));
    on(document, 'drag', e => { if (e.clientX || e.clientY) moveGhost(e.clientX, e.clientY); });

    // 右侧展示区：拖起收藏卡片或文件夹卡片
    on(cardsEl(), 'dragstart', e => {
      const card = e.target.closest('.bookmark-item');
      if (!card || e.target.closest('.inline-input')) return;
      cleanup();                       // 等价对比页每轮 B.render()：不带入上一轮残留
      const folderCard = card.closest('.folder-card');
      dragData = folderCard
        ? { type: 'folder', id: folderCard.dataset.folderId }
        : { type: 'bookmark', id: card.dataset.id };
      const key = dragKey(dragData);
      dragBatch = (multiSelectMode && selectedKeys.size > 1 && selectedKeys.has(key))
        ? Array.from(selectedKeys) : null;
      if (dragBatch) markBatchDragging(dragBatch);
      card.classList.add('drag-gap', 'drag-source-hidden');
      const nodes = Array.from(cardsEl().querySelectorAll('.bookmark-item'));
      const rects = new Map(nodes.map(n => [n, n.getBoundingClientRect()]));
      B.squeeze = {
        dragEl: card, nodes, rects,
        slots: nodes.map(n => rects.get(n)),
        originIndex: nodes.indexOf(card), index: -1, releasing: false
      };
      listDropPlan = null;
      beginGhost(card, e, rects.get(card));
      e.dataTransfer.effectAllowed = 'move';
      // 不写 text/plain：部分内核会把拖拽文本 drop 进搜索框触发以 id 为关键词的误搜索
      e.dataTransfer.setData('application/x-flashstar-drag', dragData.id);
    });

    // 左侧目录树：只有文件夹名称可拖起（三角、图标、行空白都不触发）
    on($("#treeRoot"), 'dragstart', e => {
      const nameEl = e.target.closest('.node-name');
      if (!nameEl || e.target.closest('.inline-input')) return;
      const row = nameEl.closest('.tree-row');
      if (!row || row.dataset.id === ROOT_ID) return;
      cleanup();
      dragData = { type: 'folder', id: row.dataset.id };
      const key = itemKey('folder', row.dataset.id);
      dragBatch = (multiSelectMode && selectedKeys.size > 1 && selectedKeys.has(key))
        ? Array.from(selectedKeys) : null;
      if (dragBatch) markBatchDragging(dragBatch);
      row.classList.add('dragging');
      nameEl.classList.add('dragging');
      const rect = row.getBoundingClientRect();
      beginGhost(row, e, rect);
      e.dataTransfer.effectAllowed = 'move';
      e.dataTransfer.setData('application/x-flashstar-drag', dragData.id);
    });

    // 右侧展示区：恒定槽位命中 + 每卡双落点 + 边缘线 / 移入高亮
    on(cardsEl(), 'dragover', e => {
      if (!dragData) return;
      const x = e.clientX, y = e.clientY;
      const st = B.squeeze;
      const nodes = st ? st.nodes : Array.from(cardsEl().querySelectorAll('.bookmark-item'));
      const itemEl = st ? hitCard(x, y, HIT_PAD) : (e.target.closest('.bookmark-item') || null);
      if (!itemEl || (st && itemEl === st.dragEl)) {
        if (st && st.index >= 0) { e.preventDefault(); e.dataTransfer.dropEffect = 'move'; }
        return;
      }
      const isFolder = itemEl.classList.contains('folder-card');
      const rect = st ? st.rects.get(itemEl) : itemEl.getBoundingClientRect();
      const relX = (x - rect.left) / rect.width;
      const relY = (y - rect.top) / rect.height;
      const rest = st ? st.nodes.filter(n => n !== st.dragEl) : nodes;
      const idx = rest.indexOf(itemEl);
      const targetId = isFolder ? itemEl.dataset.folderId : itemEl.dataset.id;
      let plan = null, insertAt = null, before = null, axis = null;
      if (!dragBatch && targetId && targetId !== dragData.id) {
        if (isFolder) {
          if (relY < 0.24 || relX < 0.24 || relY > 0.76 || relX > 0.76) {
            axis = (relY < 0.24 || relY > 0.76) ? 'y' : 'x';
            before = axis === 'y' ? relY < 0.24 : relX < 0.24;
            insertAt = idx + (before ? 0 : 1);
            plan = { mode: 'reorder', targetId, before };
          }
        } else {
          axis = (relY < 0.24 || relY > 0.76) ? 'y' : 'x';
          before = axis === 'y' ? relY < 0.24 : relX < 0.5;
          insertAt = idx + (before ? 0 : 1);
          plan = { mode: 'reorder', targetId, before };
        }
      }
      if (!plan) plan = { mode: 'into', targetId };
      if (!isValidDropTarget(plan.targetId)) {
        listDropPlan = null; clearDropHighlights(); return;
      }
      listDropPlan = plan;
      e.preventDefault();
      e.dataTransfer.dropEffect = 'move';
      clearDropHighlights();
      if (plan.mode === 'reorder') {
        itemEl.classList.add(edgeClass(axis, plan.before));
        if (insertAt === null || !applySqueeze(insertAt)) {
          itemEl.classList.add(plan.before ? 'drop-before' : 'drop-after');
        }
      } else {
        releaseSqueeze(itemEl);
        itemEl.classList.add('drop-target');
      }
    });

    // 落位写回：核心数据模型负责排序与移入，动画状态由 clearDragState 钩子清理
    on(cardsEl(), 'drop', e => {
      if (!dragData) return;
      e.preventDefault();
      const plan = listDropPlan;
      if (plan && plan.mode === 'reorder') {
        reorderInList(dragData.id, dragData.type, plan.targetId, plan.before)
          .then(ok => { if (ok === false) renderBookmarks(); });
      } else {
        keepMerge = true;
        performDrop(plan ? plan.targetId : currentFolderId).then(() => {
          keepMerge = false;
          cleanup();
          if (typeof window.renderBookmarks === 'function') window.renderBookmarks();
        });
      }
      clearDragState();
    });
  }

  /* ---------- 核心函数扩展：清理高亮与拖拽状态时一并处理动画类 ---------- */
  function installHooks(ctx) {
    ctx.hooks.wrap('clearDropHighlights', function (orig) {
      return function () {
        orig();
        clearHighlights(cardsEl());
      };
    });
    ctx.hooks.wrap('clearDragState', function (orig) {
      return function () {
        orig();
        if (keepMerge) return; // 飞入淡出保留到 performDrop 完成重绘
        cleanup();
      };
    });
  }

  function buildTicks() {
    const box = document.getElementById('fsDragSpeedTicks');
    if (!box) return;
    for (let i = 0; i <= SPEED_TICKS; i++) {
      const ms = i * SPEED_TICK_MS, isMark = SPEED_MARKS.indexOf(ms) >= 0;
      const el = document.createElement('div');
      el.className = 'setting-speed-tick' + (isMark ? ' major' : '') + (ms === SPEED_DEFAULT ? ' rec' : '');
      el.style.left = `calc(8px + (100% - 16px) * ${i / SPEED_TICKS})`;
      el.dataset.ms = String(ms);
      if (isMark) {
        const label = document.createElement('span');
        label.textContent = (ms / 1000).toFixed(2);
        el.appendChild(label);
        el.addEventListener('click', () => commitSpeed(ms), { signal: pluginAbort.signal });
      }
      box.appendChild(el);
    }
  }
  function syncSpeedUI() {
    const ms = readMs();
    const range = document.getElementById('fsDragSpeed');
    const num = document.getElementById('fsDragSpeedMs');
    const val = document.getElementById('fsDragSpeedValue');
    if (range) range.value = String(Math.min(ms, SPEED_SLIDER_MAX)); // 超出滑杆范围时停在末端
    if (num) num.value = String(ms);
    if (val) val.textContent = formatSec(ms) + ' ' + describeSpeed(ms) + (ms === SPEED_DEFAULT ? ' · 推荐' : '');
    const ticks = document.getElementById('fsDragSpeedTicks');
    if (ticks) {
      const nearest = Math.round(ms / SPEED_TICK_MS) * SPEED_TICK_MS;
      Array.from(ticks.children).forEach(el => el.classList.toggle('on', Number(el.dataset.ms) === nearest));
    }
  }
  function commitSpeed(ms) {
    const raw = Number(ms);
    const n = !isFinite(raw) ? SPEED_DEFAULT : Math.max(0, Math.round(raw));
    if (settingsCtx) settingsCtx.settings.set('ms', String(n));
    syncSpeedUI();
    const st = B.squeeze;
    if (st && st.index >= 0) {
      const trans = transitionCSS();
      st.nodes.forEach(el => { el.style.transition = trans; });
    }
  }

  FS.register('drag-animation', {
    remount: true,
    mount: function (ctx) {
      settingsCtx = ctx;
      ctx.ui.addRow('<div class="setting-row">'
        + '<span class="setting-text-wrap">'
        + '<span class="setting-text">卡片拖拽原位影子</span>'
        + '<span class="setting-sub">拖动卡片时原位空位的显示样式；「空白轮廓」能看清落点，推荐。</span>'
        + '</span>'
        + '<select class="setting-select" id="fsDragShadow" aria-label="卡片拖拽原位影子">'
        + '<option value="content">显示内容</option>'
        + '<option value="outline" selected>空白轮廓（推荐）</option>'
        + '<option value="none">完全无影子</option>'
        + '</select></div>');
      ctx.ui.addRow('<div class="setting-speed-control">'
        + '<div class="setting-speed-head">'
        + '<span class="setting-text">卡片让位动画速度</span>'
        + '<span class="setting-speed-value" id="fsDragSpeedValue"></span>'
        + '</div>'
        + '<div class="setting-sub" style="margin-bottom:8px">滑块范围 0–500 ms，可停在任意值；点标记点直达、靠近自动吸附；0 ms 无动画，更慢的速度在下方手动输入。</div>'
        + '<div class="setting-slider-area">'
        + '<input type="range" class="setting-speed-range" id="fsDragSpeed" min="0" max="500" step="1" value="200" aria-label="卡片让位动画速度">'
        + '<div class="setting-speed-ticks" id="fsDragSpeedTicks"></div>'
        + '</div></div>');
      ctx.ui.addRow('<div class="setting-row">'
        + '<span class="setting-text-wrap">'
        + '<span class="setting-text">手动输入速度</span>'
        + '<span class="setting-sub">单位 ms，不设上限；回车或点「应用」生效，超过 500 ms 时滑块停在末端、实际速度按输入值。</span>'
        + '</span>'
        + '<span class="fs-drag-ms">'
        + '<input type="number" id="fsDragSpeedMs" min="0" step="1" value="200" aria-label="手动输入速度（毫秒）">'
        + '<span class="fs-drag-ms-unit">ms</span>'
        + '<button type="button" id="fsDragSpeedApply">应用</button>'
        + '</span></div>');
      bindEvents();
      installHooks(ctx);
      applyShadow();
      document.getElementById('fsDragShadow').value = readShadow();
      buildTicks();
      syncSpeedUI();
      const signal = pluginAbort.signal;
      document.getElementById('fsDragShadow').addEventListener('change', e => {
        ctx.settings.set('shadow', e.target.value);
        applyShadow();
      }, { signal });
      document.getElementById('fsDragSpeed').addEventListener('input', e => {
        const raw = Number(e.target.value);
        const near = SPEED_MARKS.find(m => Math.abs(raw - m) <= SPEED_SNAP);
        commitSpeed(near !== undefined ? near : raw);
      }, { signal });
      const msInput = document.getElementById('fsDragSpeedMs');
      const applyMs = () => commitSpeed(msInput.value);
      document.getElementById('fsDragSpeedApply').addEventListener('click', applyMs, { signal });
      msInput.addEventListener('change', applyMs, { signal });
      msInput.addEventListener('keydown', e => {
        if (e.key === 'Enter') { e.preventDefault(); applyMs(); }
      }, { signal });
      document.getElementById('btnSettings').addEventListener('click', () => {
        document.getElementById('fsDragShadow').value = readShadow();
        syncSpeedUI();
      }, { signal });
    },
    unmount: function () {
      if (pluginAbort) { pluginAbort.abort(); pluginAbort = null; }
      keepMerge = false;
      try { clearDragState(); } catch (e) { /* 忽略清理异常 */ }
      cleanup();
      settingsCtx = null;
      delete document.body.dataset.fsDragShadow;
      const body = document.querySelector('[data-plugin-body="drag-animation"]');
      if (body) body.innerHTML = '';
    }
  });
})();
