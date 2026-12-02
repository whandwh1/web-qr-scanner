/**
 * 篡改猴脚本启动测试：在 jsdom 里模拟一个没有 chrome.* 的普通网页，
 * 只桩接篡改猴的 GM_* API，验证脚本能正常初始化、注册菜单、挂上悬浮球，
 * 并且扫描会走 GM 通道而不是页面 fetch。
 *
 * 运行：node test/boot.test.mjs
 */
import fs from 'node:fs';
import { JSDOM } from 'jsdom';

const SCRIPT = new URL('../web-qr-scanner.user.js', import.meta.url);
const code = fs.readFileSync(SCRIPT, 'utf8');

const html = `<!doctype html><html><body>
  <img id="pic" src="https://example.com/qr.png" width="160" height="160">
  <div id="bg" style="width:160px;height:160px;background-image:url(https://example.com/bg.gif)"></div>
  <p>提取码：ab12</p>
</body></html>`;

const dom = new JSDOM(html, {
  url: 'https://example.com/page',
  runScripts: 'outside-only',
  pretendToBeVisual: true
});

const w = dom.window;
const menus = [];
const fetches = [];

// 1x1 透明 PNG，够 trigger 解码流程即可
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
  'base64'
);

const menuStore = new Map();
w.GM_registerMenuCommand = (label, fn) => menus.push({ label, fn });
w.GM_getValue = (k, dflt) => (menuStore.has(k) ? menuStore.get(k) : dflt);
w.GM_setValue = (k, v) => menuStore.set(k, v);
w.GM_xmlhttpRequest = (opts) => {
  fetches.push(opts.url);
  // 必须回调，否则 Promise 永远悬空
  setTimeout(() => {
    try {
      opts.onload({ status: 200, response: new w.Blob([PNG], { type: 'image/png' }) });
    } catch (e) {
      opts.onerror && opts.onerror(e);
    }
  }, 0);
};

// 在 jsdom 上下文里执行脚本（此时没有 chrome.*，只有 GM_*）
w.eval(code);
// jsdom 不会自己发 DOMContentLoaded，手动触发一次，模拟真实页面
w.document.dispatchEvent(new w.Event('DOMContentLoaded'));

// 兜底：扫描里若有未回调的分支，别让 Node 静默退出
const watchdog = setTimeout(() => {
  console.log('FAIL  测试超时（10s），多半是某个 Promise 没被 resolve');
  process.exit(1);
}, 10000);

const checks = [];
const check = (name, actual, expected) => checks.push({ name, actual, expected, ok: actual === expected });

check('入口层已初始化', w.__WBQR_MAIN__, true);
check('扫描接口已暴露', typeof (w.WBQR && w.WBQR.scan), 'function');
check('解码核心已加载', typeof (w.QRCore && w.QRCore.decodeCanvas), 'function');
check('jsQR 已内联', typeof w.jsQR, 'function');
check('菜单注册了 5 项', menus.length, 5);
check('悬浮球已挂载', !!w.document.getElementById('__wbqr_fab__'), true);
check('未被误判为扩展环境', typeof w.chrome, 'undefined');

async function run() {
  // ---- 右键图片 → Tampermonkey 菜单项 → 扫描 ----
  const pic = w.document.getElementById('pic');
  const fireCtx = () => {
    const ev = new w.Event('contextmenu', { bubbles: true, cancelable: true });
    pic.dispatchEvent(ev);
    return ev;
  };

  const first = fireCtx();
  check('默认右键不拦截原生菜单', first.defaultPrevented, false);

  const scanCtxFn = (menus.find((m) => m.label.includes('扫描此图片')) || {}).fn;
  check('存在「扫描此图片」菜单项', typeof scanCtxFn, 'function');
  if (scanCtxFn) scanCtxFn();
  await new Promise((r) => setTimeout(r, 20));
  check('该菜单项能拉起结果面板', !!w.document.getElementById('__wbqr_host__'), true);

  const takeoverFn = (menus.find((m) => m.label.includes('右键图片直接扫描')) || {}).fn;
  check('存在「右键直接扫描」开关', typeof takeoverFn, 'function');
  if (takeoverFn) takeoverFn();
  const second = fireCtx();
  check('开启接管后右键被拦截', second.defaultPrevented, true);

  let err = null;
  try {
    await w.WBQR.scan();
  } catch (e) {
    err = e;
  }
  check('扫描不抛异常', err && err.message ? err.message : null, null);
  check('跨域图片走了 GM 通道', fetches.some((u) => u.includes('example.com')), true);
  check('提取码从正文抓到', w.QRCore.extractPwd(w.document.body.textContent), 'ab12');

  clearTimeout(watchdog);

  let failed = 0;
  for (const c of checks) {
    if (!c.ok) failed += 1;
    console.log(
      `${c.ok ? 'PASS' : 'FAIL'}  ${c.name}${c.ok ? '' : `  实际=${JSON.stringify(c.actual)} 期望=${JSON.stringify(c.expected)}`}`
    );
  }
  console.log(`\n用例：${checks.length}，失败：${failed}`);
  process.exit(failed === 0 ? 0 : 1);
}

run();
