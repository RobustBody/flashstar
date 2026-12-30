/* ============================================================
   FlashStar 插件框架：注册表读取、开关判定、条件加载、生命周期
   ------------------------------------------------------------
   - 注册表来自 plugins.js 的 window.FS_PLUGINS
   - 只加载包内、注册表中列明的文件；不执行字符串代码、不加载远程资源
   - 未启用的插件不插入任何 CSS/JS，因此不会渲染 UI 或挂载事件
  - 开关切换：声明 hotToggle 的插件走 mount/unmount 热切换，不重载页面、设置弹窗保持打开；
    其余插件重载页面，避免已执行脚本留下不可回收的监听
  - 插件脚本通过 FS.register(id, { mount, unmount, remount }) 声明生命周期
   ============================================================ */
(function () {
  'use strict';

  var REG = Array.isArray(window.FS_PLUGINS) ? window.FS_PLUGINS.slice() : [];
  var VERSION = (function () {
    try { return chrome.runtime.getManifest().version; } catch (e) { return 'dev'; }
  })();

  function keyOf(p) {
    return p.settingKey || 'bookmarkManager:plugin:' + p.id + ':enabled';
  }
  function byId(id) {
    for (var i = 0; i < REG.length; i++) if (REG[i].id === id) return REG[i];
    return null;
  }
  function isEnabled(p) {
    try { return localStorage.getItem(keyOf(p)) === '1'; } catch (e) { return false; }
  }
  function setEnabled(p, on) {
    try { localStorage.setItem(keyOf(p), on ? '1' : '0'); } catch (e) { /* 忽略存储不可用 */ }
  }
  function sorted(list) {
    return list.slice().sort(function (a, b) { return (a.order || 0) - (b.order || 0); });
  }

  var FS = window.FS = {
    version: VERSION,
    registry: REG,
    ready: false,
    modules: {},
    enabled: {},
    _undos: [],
    _ownerUndos: {}
  };

  /* 插件脚本调用：登记生命周期模块 */
  FS.register = function (id, mod) {
    FS.modules[id] = mod || {};
    return FS.modules[id];
  };
  FS.isEnabled = function (id) {
    var p = byId(id);
    return !!p && isEnabled(p);
  };
  FS.setEnabled = function (id, on) {
    var p = byId(id);
    if (!p) return;
    /* 策略槽同一时间只由一个插件占用：开启某个策略插件时，先关闭同槽的其他
       已启用插件并同步其设置开关，避免两套拖拽监听同时挂载（便于插件间切换对比）。 */
    if (on && p.strategy) {
      sorted(REG).forEach(function (other) {
        if (other.id === id || other.strategy !== p.strategy || !isEnabled(other)) return;
        setEnabled(other, false);
        applyToggle(other, false);
        var cb = document.querySelector('[data-plugin-toggle="' + other.id + '"]');
        if (cb) cb.checked = false;
      });
    }
    setEnabled(p, on);
    var ownCb = document.querySelector('[data-plugin-toggle="' + id + '"]');
    if (ownCb) ownCb.checked = !!on;
    applyToggle(p, on);
  };

  /* 策略槽：核心只调用一次，由框架回答当前由哪个插件接管 */
  FS.strategy = function (name) {
    var list = sorted(REG);
    for (var i = 0; i < list.length; i++) {
      if (list[i].strategy === name && isEnabled(list[i])) return list[i].id;
    }
    return null;
  };

  /* 渲染钩子：包装核心的全局函数，返回可还原的撤销函数；
     owner 传插件 id 时，卸载该插件可一次性撤销它包装过的全部钩子 */
  FS.hooks = {
    wrap: function (name, factory, owner) {
      var orig = window[name];
      if (typeof orig !== 'function') return function () {};
      var wrapped = factory(orig);
      if (typeof wrapped !== 'function') return function () {};
      window[name] = wrapped;
      var undo = function () {
        if (window[name] === wrapped) window[name] = orig;
      };
      if (owner) {
        if (!FS._ownerUndos[owner]) FS._ownerUndos[owner] = [];
        FS._ownerUndos[owner].push(undo);
      } else {
        FS._undos.push(undo);
      }
      return undo;
    }
  };

  FS.settings = {
    get: function (id, key, def) {
      try {
        var v = localStorage.getItem('bookmarkManager:plugin:' + id + ':' + key);
        return v === null ? def : v;
      } catch (e) { return def; }
    },
    set: function (id, key, val) {
      try { localStorage.setItem('bookmarkManager:plugin:' + id + ':' + key, String(val)); }
      catch (e) { /* 忽略存储不可用 */ }
    }
  };

  /* ---------- 设置弹窗：统一生成插件开关与子项容器 ---------- */
  function injectSettings() {
    var body = document.querySelector('#settingsModal .modal-body');
    if (!body || document.getElementById('fsPluginBox') || REG.length === 0) return;

    var box = document.createElement('div');
    box.className = 'fs-plugin-box';
    box.id = 'fsPluginBox';
    var title = document.createElement('div');
    title.className = 'fs-plugin-title';
    title.textContent = '功能插件';
    box.appendChild(title);

    sorted(REG).forEach(function (p) {
      var group = document.createElement('div');
      group.className = 'fs-plugin-group';
      group.setAttribute('data-plugin', p.id);

      var label = document.createElement('label');
      label.className = 'setting-item';
      var cb = document.createElement('input');
      cb.type = 'checkbox';
      cb.checked = isEnabled(p);
      cb.setAttribute('data-plugin-toggle', p.id);
      if (p.toggleId) cb.id = p.toggleId;
      var wrap = document.createElement('span');
      wrap.className = 'setting-text-wrap';
      var name = document.createElement('span');
      name.className = 'setting-text';
      name.textContent = p.name || p.id;
      var sub = document.createElement('span');
      sub.className = 'setting-sub';
      sub.textContent = p.description || '';
      wrap.appendChild(name);
      wrap.appendChild(sub);
      label.appendChild(cb);
      label.appendChild(wrap);
      cb.addEventListener('change', function () {
        FS.setEnabled(p.id, cb.checked);
      });

      var subBody = document.createElement('div');
      subBody.className = 'fs-plugin-body';
      subBody.setAttribute('data-plugin-body', p.id);

      group.appendChild(label);
      group.appendChild(subBody);
      box.appendChild(group);
    });

    var update = body.querySelector('.update-check');
    if (update) body.insertBefore(box, update);
    else {
      var cheat = body.querySelector('.usage-cheatsheet');
      if (cheat) body.insertBefore(box, cheat); else body.appendChild(box);
    }
    var divider = document.createElement('div');
    divider.style.cssText = 'border-top:1px solid var(--border);margin:4px 0 16px;';
    box.insertAdjacentElement('afterend', divider);
  }

  /* ---------- 资源加载 ---------- */
  function url(p, file) {
    // file:// 演示模式下资源 URL 不接受查询参数，直接按文件名加载
    if (location.protocol === 'file:') return file;
    return file + '?v=' + encodeURIComponent(p.ver || VERSION);
  }
  function addCss(p) {
    if (!p.css) return;
    var link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = url(p, p.css);
    link.setAttribute('data-fs-plugin', p.id);
    document.head.appendChild(link);
  }
  function addScript(p) {
    return new Promise(function (resolve) {
      if (!p.js) { resolve(); return; }
      var s = document.createElement('script');
      s.src = url(p, p.js);
      s.setAttribute('data-fs-plugin', p.id);
      s.onload = function () { resolve(); };
      s.onerror = function () { resolve(); };
      document.head.appendChild(s);
    });
  }

  function makeCtx(p) {
    var body = document.querySelector('[data-plugin-body="' + p.id + '"]');
    return {
      id: p.id,
      name: p.name || p.id,
      ui: {
        body: body,
        addRow: function (html) {
          if (!body) return null;
          if (typeof html === 'string') {
            var t = document.createElement('div');
            t.innerHTML = html;
            var node = t.firstElementChild;
            if (node) { body.appendChild(node); return node; }
            return null;
          }
          if (html && html.nodeType) { body.appendChild(html); return html; }
          return null;
        }
      },
      hooks: {
        wrap: function (name, factory) { return FS.hooks.wrap(name, factory, p.id); }
      },
      settings: {
        get: function (k, d) { return FS.settings.get(p.id, k, d); },
        set: function (k, v) { FS.settings.set(p.id, k, v); }
      }
    };
  }

  /* ---------- 热切换：不重载页面，按插件生命周期挂载/卸载 ---------- */
  var toggleSeq = {};
  function mountIfAny(p) {
    var mod = FS.modules[p.id];
    if (mod && typeof mod.mount === 'function') {
      try { mod.mount(makeCtx(p)); }
      catch (e) { console.error('[FS] 插件挂载失败: ' + p.id, e); }
    }
    FS.enabled[p.id] = true;
  }
  function removeCss(p) {
    document.querySelectorAll('link[data-fs-plugin="' + p.id + '"]').forEach(function (el) { el.remove(); });
  }
  async function activate(p) {
    var seq = (toggleSeq[p.id] || 0) + 1;
    toggleSeq[p.id] = seq;
    var hadModule = !!FS.modules[p.id];
    addCss(p);
    if (!hadModule) await addScript(p);
    // 加载脚本期间若开关又被关闭，放弃本次挂载
    if (toggleSeq[p.id] !== seq || !isEnabled(p)) return;
    if (!hadModule || p.remount) mountIfAny(p);
    else FS.enabled[p.id] = true;
    document.dispatchEvent(new CustomEvent('fs:plugin-toggle', { detail: { id: p.id, on: true } }));
  }
  function deactivate(p) {
    toggleSeq[p.id] = (toggleSeq[p.id] || 0) + 1;
    FS.enabled[p.id] = false;
    // 先还原核心函数，再让插件清理自己的 UI（此时重绘走的是纯净核心）
    var undos = FS._ownerUndos[p.id] || [];
    while (undos.length) {
      try { undos.pop()(); } catch (e) { /* 忽略已还原的钩子 */ }
    }
    var mod = FS.modules[p.id];
    if (mod && typeof mod.unmount === 'function') {
      try { mod.unmount(); }
      catch (e) { console.error('[FS] 插件卸载失败: ' + p.id, e); }
    }
    removeCss(p);
    document.dispatchEvent(new CustomEvent('fs:plugin-toggle', { detail: { id: p.id, on: false } }));
  }
  function applyToggle(p, on) {
    if (!p || !p.hotToggle) { location.reload(); return; }
    if (on) activate(p); else deactivate(p);
  }

  function boot() {
    injectSettings();
    var active = sorted(REG.filter(isEnabled));
    active.forEach(function (p) { FS.enabled[p.id] = true; });
    active.forEach(addCss);

    (async function () {
      for (var i = 0; i < active.length; i++) {
        var p = active[i];
        await addScript(p);
        var mod = FS.modules[p.id];
        if (mod && typeof mod.mount === 'function') {
          try { mod.mount(makeCtx(p)); }
          catch (e) { console.error('[FS] 插件挂载失败: ' + p.id, e); }
        }
      }
      FS.ready = true;
      // 核心 init() 的首次渲染可能早于插件挂载；仅当有插件时补一次渲染
      if (active.length > 0 && typeof window.renderBookmarks === 'function') {
        try { window.renderBookmarks(); } catch (e) { /* 忽略首次渲染尚未就绪 */ }
      }
      document.dispatchEvent(new CustomEvent('fs:plugins-ready', { detail: { active: active.map(function (p) { return p.id; }) } }));
    })();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();
