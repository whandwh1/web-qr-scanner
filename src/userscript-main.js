/*!
 * userscript-main.js — 篡改猴入口层
 * 职责：悬浮球、菜单命令、快捷键、点选扫描、Alt+点击单图
 * 依赖：content.js 暴露的 window.WBQR（扫描 + 面板）
 */
(function () {
  'use strict';

  const ROOT = typeof window !== 'undefined' ? window : self;
  if (ROOT.__WBQR_MAIN__) return;
  ROOT.__WBQR_MAIN__ = true;

  const API = ROOT.WBQR;
  if (!API) return;

  /* ---------------------------- 存储 ---------------------------- */

  function storeGet(key, dflt) {
    try {
      if (typeof GM_getValue === 'function') return GM_getValue(key, dflt);
    } catch (e) {
      /* 退回 localStorage */
    }
    try {
      const raw = localStorage.getItem(key);
      return raw == null ? dflt : JSON.parse(raw);
    } catch (e) {
      return dflt;
    }
  }

  function storeSet(key, value) {
    try {
      if (typeof GM_setValue === 'function') {
        GM_setValue(key, value);
        return;
      }
    } catch (e) {
      /* 退回 localStorage */
    }
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch (e) {
      /* 隐私模式下写失败，忽略 */
    }
  }

  const FAB_KEY = 'wbqr.visible';
  const POS_KEY = 'wbqr.pos';
  const TAKEOVER_KEY = 'wbqr.takeover';

  /* 记住「最近一次右键的那张图」，供篡改猴菜单命令使用 */
  let lastCtx = null; // { url, at }
  const CTX_TTL = 60000; // 一分钟内有效，避免扫到很久以前右键的图

  function rememberContextImage(url) {
    lastCtx = url ? { url, at: Date.now() } : null;
  }

  function takeContextImage() {
    if (!lastCtx) return null;
    if (Date.now() - lastCtx.at > CTX_TTL) return null;
    return lastCtx.url;
  }

  /* ---------------------------- 取图工具 ---------------------------- */

  function imageUrlOf(el) {
    let node = el;
    for (let i = 0; node && i < 4; i++, node = node.parentElement) {
      if (node.tagName === 'IMG') {
        const src = node.currentSrc || node.src;
        if (src) return src;
      }
      if (node.tagName === 'image' || node.tagName === 'SVGIMAGE') {
        const href =
          (node.getAttribute && (node.getAttribute('href') || node.getAttributeNS('http://www.w3.org/1999/xlink', 'href'))) ||
          '';
        if (href) return href;
      }
      let bg = '';
      try {
        bg = getComputedStyle(node).backgroundImage || '';
      } catch (e) {
        bg = '';
      }
      const m = /url\((['"]?)(.*?)\1\)/i.exec(bg);
      if (m && m[2]) return m[2];
    }
    return null;
  }

  async function scanOne(url) {
    API.showPanel({ loading: true, results: [], stats: null, error: null });
    try {
      const r = await API.scanSingleURL(url);
      API.showPanel({
        loading: false,
        results: r.results,
        stats: r.stats,
        error: r.results.length ? null : '这张图片里没有识别到二维码。'
      });
    } catch (e) {
      API.showPanel({
        loading: false,
        results: [],
        stats: null,
        error: '扫描失败：' + ((e && e.message) || e)
      });
    }
  }

  /* ---------------------------- 悬浮球 ---------------------------- */

  const FAB_CSS = `
  :host { all: initial; }
  .ball {
    width: 42px; height: 42px; border-radius: 50%; border: 0; padding: 0;
    display: flex; align-items: center; justify-content: center; cursor: pointer;
    background: linear-gradient(135deg, #4d8dff, #7c5cff);
    box-shadow: 0 6px 18px rgba(0,0,0,.35), inset 0 0 0 1px rgba(255,255,255,.18);
    opacity: .82; transition: opacity .15s, transform .15s;
    -webkit-user-select: none; user-select: none; touch-action: none;
  }
  .ball:hover { opacity: 1; transform: scale(1.06); }
  .ball:active { transform: scale(.96); }
  .ball svg { width: 22px; height: 22px; display: block; pointer-events: none; }
  `;

  let fab = null; // { host, ball }

  function mountFab() {
    if (fab) return fab;

    const host = document.createElement('div');
    host.id = '__wbqr_fab__';
    host.style.cssText = 'all:initial;position:fixed;right:18px;bottom:92px;z-index:2147483646;';

    const shadow = host.attachShadow({ mode: 'open' });
    shadow.innerHTML =
      '<style>' +
      FAB_CSS +
      '</style>' +
      '<button class="ball" title="扫描本页二维码（Alt+Shift+Q）">' +
      '<svg viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round">' +
      '<path d="M4 9V5.5A1.5 1.5 0 0 1 5.5 4H9"/>' +
      '<path d="M15 4h3.5A1.5 1.5 0 0 1 20 5.5V9"/>' +
      '<path d="M20 15v3.5a1.5 1.5 0 0 1-1.5 1.5H15"/>' +
      '<path d="M9 20H5.5A1.5 1.5 0 0 1 4 18.5V15"/>' +
      '<rect x="9" y="9" width="6" height="6" rx="1" fill="#fff" stroke="none"/>' +
      '</svg>' +
      '</button>';

    const ball = shadow.querySelector('.ball');
    document.documentElement.appendChild(host);

    const saved = storeGet(POS_KEY, null);
    if (saved && typeof saved.left === 'number' && typeof saved.top === 'number') {
      host.style.left = saved.left + 'px';
      host.style.top = saved.top + 'px';
      host.style.right = 'auto';
      host.style.bottom = 'auto';
    }

    let dragging = false;
    let moved = false;
    let startX = 0;
    let startY = 0;
    let originX = 0;
    let originY = 0;

    ball.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      const rect = host.getBoundingClientRect();
      dragging = true;
      moved = false;
      startX = e.clientX;
      startY = e.clientY;
      originX = rect.left;
      originY = rect.top;
      ball.setPointerCapture && ball.setPointerCapture(e.pointerId);
    });

    ball.addEventListener('pointermove', (e) => {
      if (!dragging) return;
      const dx = e.clientX - startX;
      const dy = e.clientY - startY;
      if (Math.abs(dx) + Math.abs(dy) > 4) moved = true;
      if (!moved) return;
      const left = Math.max(6, Math.min(window.innerWidth - 48, originX + dx));
      const top = Math.max(6, Math.min(window.innerHeight - 48, originY + dy));
      host.style.left = left + 'px';
      host.style.top = top + 'px';
      host.style.right = 'auto';
      host.style.bottom = 'auto';
    });

    ball.addEventListener('pointerup', () => {
      if (!dragging) return;
      dragging = false;
      if (!moved) {
        API.scanAndShow();
      } else {
        const rect = host.getBoundingClientRect();
        storeSet(POS_KEY, { left: Math.round(rect.left), top: Math.round(rect.top) });
      }
    });

    fab = { host, ball };
    return fab;
  }

  function applyFabVisibility() {
    const visible = storeGet(FAB_KEY, true);
    if (visible) {
      mountFab();
      fab.host.style.display = '';
    } else if (fab) {
      fab.host.style.display = 'none';
    }
  }

  function toggleFab() {
    const visible = storeGet(FAB_KEY, true);
    storeSet(FAB_KEY, !visible);
    applyFabVisibility();
  }

  /* ---------------------------- 点选扫描 ---------------------------- */

  let pickCleanup = null;

  function startPick() {
    if (pickCleanup) {
      pickCleanup();
      return;
    }

    const layer = document.createElement('div');
    layer.setAttribute('data-wbqr-pick', '');
    layer.style.cssText =
      'position:fixed;inset:0;z-index:2147483646;cursor:crosshair;background:rgba(10,20,40,.06);';

    const tip = document.createElement('div');
    tip.textContent = '点击要识别的图片 · Esc 取消';
    tip.style.cssText =
      'position:fixed;left:50%;bottom:32px;transform:translateX(-50%);' +
      'padding:8px 16px;border-radius:9px;font:13px/1.5 -apple-system,"Microsoft YaHei",sans-serif;' +
      'color:#e6edf3;background:rgba(24,30,39,.96);border:1px solid #33414f;' +
      'box-shadow:0 8px 24px rgba(0,0,0,.5);white-space:nowrap;';

    const outline = document.createElement('div');
    outline.style.cssText =
      'position:fixed;pointer-events:none;z-index:2147483645;border:2px solid #4d8dff;' +
      'border-radius:6px;box-shadow:0 0 0 9999px rgba(0,0,0,.16);display:none;';

    layer.appendChild(tip);
    (document.body || document.documentElement).appendChild(layer);
    document.documentElement.appendChild(outline);

    let current = null;

    const paint = (el) => {
      current = el;
      if (!el || !el.getBoundingClientRect) {
        outline.style.display = 'none';
        return;
      }
      const r = el.getBoundingClientRect();
      if (!r.width || !r.height) {
        outline.style.display = 'none';
        return;
      }
      outline.style.display = 'block';
      outline.style.left = r.left + 'px';
      outline.style.top = r.top + 'px';
      outline.style.width = r.width + 'px';
      outline.style.height = r.height + 'px';
    };

    const onMove = (e) => {
      layer.style.pointerEvents = 'none';
      const el = document.elementFromPoint(e.clientX, e.clientY);
      layer.style.pointerEvents = '';
      paint(imageUrlOf(el) ? el : null);
    };

    const onClick = (e) => {
      e.preventDefault();
      e.stopPropagation();
      layer.style.pointerEvents = 'none';
      const el = document.elementFromPoint(e.clientX, e.clientY);
      const url = imageUrlOf(el);
      cleanup();
      if (url) scanOne(url);
      else API.showPanel({ loading: false, results: [], stats: null, error: '这里没有找到图片，换一张试试。' });
    };

    const onKey = (e) => {
      if (e.key === 'Escape') cleanup();
    };

    function cleanup() {
      layer.remove();
      outline.remove();
      document.removeEventListener('keydown', onKey, true);
      pickCleanup = null;
    }

    layer.addEventListener('mousemove', onMove, true);
    layer.addEventListener('click', onClick, true);
    layer.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      cleanup();
    });
    document.addEventListener('keydown', onKey, true);

    pickCleanup = cleanup;
  }

  /* ---------------------------- 菜单 / 快捷键 ---------------------------- */

  /** 扫描「刚才右键的那张图」——篡改猴菜单命令的唯一可用通道 */
  function scanContextImage() {
    const url = takeContextImage();
    if (!url) {
      API.showPanel({
        loading: false,
        results: [],
        stats: null,
        error: '先右键一张图片，再点这个菜单项（超过 1 分钟要重新右键）。'
      });
      return;
    }
    scanOne(url);
  }

  function toggleTakeover() {
    const next = !storeGet(TAKEOVER_KEY, false);
    storeSet(TAKEOVER_KEY, next);
    API.showPanel({
      loading: false,
      results: [],
      stats: null,
      error: next
        ? '已开启：右键图片直接扫描（不再弹原生菜单）。再点一次可关闭。'
        : '已关闭：右键图片恢复原生菜单，「Tampermonkey → 扫描此图片」仍可用。'
    });
  }

  function registerMenus() {
    if (typeof GM_registerMenuCommand !== 'function') return;
    const items = [
      ['扫描此图片中的二维码（先右键图片）', () => scanContextImage()],
      ['扫描本页二维码（Alt+Shift+Q）', () => API.scanAndShow()],
      ['点选扫描单张图片', () => startPick()],
      ['切换「右键图片直接扫描」（开 / 关）', () => toggleTakeover()],
      ['显示 / 隐藏悬浮按钮', () => toggleFab()]
    ];
    items.forEach(([label, fn]) => {
      try {
        GM_registerMenuCommand(label, fn);
      } catch (e) {
        /* 个别版本不支持，忽略 */
      }
    });
  }

  function bindContextMenu() {
    document.addEventListener(
      'contextmenu',
      (e) => {
        const url = imageUrlOf(e.target);
        rememberContextImage(url);
        if (!url) return;
        // 接管模式：右键图片直接扫，压掉原生菜单
        if (storeGet(TAKEOVER_KEY, false)) {
          e.preventDefault();
          e.stopPropagation();
          scanOne(url);
        }
      },
      true
    );
  }

  function bindKeys() {
    document.addEventListener(
      'keydown',
      (e) => {
        if (e.altKey && e.shiftKey && (e.code === 'KeyQ' || e.key === 'Q' || e.key === 'q')) {
          e.preventDefault();
          e.stopPropagation();
          API.scanAndShow();
        }
        if (e.key === 'Escape' && pickCleanup) pickCleanup();
      },
      true
    );

    // Alt + 点击图片：只识别这一张
    document.addEventListener(
      'click',
      (e) => {
        if (!e.altKey) return;
        const url = imageUrlOf(e.target);
        if (!url) return;
        e.preventDefault();
        e.stopPropagation();
        scanOne(url);
      },
      true
    );
  }

  /* ---------------------------- 启动 ---------------------------- */

  function boot() {
    applyFabVisibility();
    registerMenus();
    bindKeys();
    bindContextMenu();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot, { once: true });
  } else {
    boot();
  }
})();
