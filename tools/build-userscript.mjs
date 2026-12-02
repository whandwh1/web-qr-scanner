#!/usr/bin/env node
/**
 * 把扩展源码打成一个自包含的篡改猴脚本：web-qr-scanner.user.js
 *
 *   node tools/build-userscript.mjs
 *
 * 拼装顺序：lib/jsQR.js → lib/qr-core.js → content.js → src/userscript-main.js
 * 版本号取自 manifest.json，改版本只改那一处。
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';

const ROOT = path.resolve(fileURLToPath(new URL('..', import.meta.url)));
const OUT = path.join(ROOT, 'web-qr-scanner.user.js');

const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

const manifest = JSON.parse(read('manifest.json'));
const version = manifest.version;
// 油猴版没有扩展 API，别照抄扩展的描述（截屏识别不可用）
const description = '一键扫描网页中的二维码：识别链接、百度网盘地址与提取码，纯本地 jsQR 解码，不联网。';

if (!version || !/^\d+\.\d+\.\d+$/.test(version)) {
  console.error(`manifest.json 里的 version 不合法：${version}`);
  process.exit(1);
}

const HEADER = `// ==UserScript==
// @name         网页二维码扫描器 · WB QR Scanner
// @name:en      WB QR Scanner
// @namespace    https://github.com/whandwh1/web-qr-scanner
// @version      ${version}
// @description  ${description}
// @author       whandwh1
// @match        *://*/*
// @grant        GM_xmlhttpRequest
// @grant        GM.xmlHttpRequest
// @grant        GM_registerMenuCommand
// @grant        GM_setValue
// @grant        GM_getValue
// @connect      *
// @run-at       document-idle
// @noframes
// @license      MIT
// @homepageURL  https://github.com/whandwh1/web-qr-scanner
// @supportURL   https://github.com/whandwh1/web-qr-scanner/issues
// @updateURL    https://raw.githubusercontent.com/whandwh1/web-qr-scanner/main/web-qr-scanner.user.js
// @downloadURL  https://raw.githubusercontent.com/whandwh1/web-qr-scanner/main/web-qr-scanner.user.js
// ==/UserScript==

/* 本文件由 tools/build-userscript.mjs 生成，请勿直接编辑。
 * 源码：lib/ + content.js + src/userscript-main.js
 */
`;

function section(title, file) {
  const bar = '='.repeat(60);
  return `\n/* ${bar}\n * ${title}（源文件：${file}）\n * ${bar} */\n\n${read(file)}\n`;
}

const body =
  '(function () {\n' +
  section('jsQR 解码库，原样内联', 'lib/jsQR.js') +
  section('二维码解码核心', 'lib/qr-core.js') +
  section('页面扫描 + 结果面板', 'content.js') +
  section('篡改猴入口层', 'src/userscript-main.js') +
  '})();\n';

const out = HEADER + body;
fs.writeFileSync(OUT, out, 'utf8');

// 语法自检，坏了自己就能发现
try {
  execFileSync(process.execPath, ['--check', OUT], { stdio: 'inherit' });
} catch (e) {
  console.error('生成的文件语法检查失败');
  process.exit(1);
}

const kb = (fs.statSync(OUT).size / 1024).toFixed(1);
console.log(`built: ${path.relative(ROOT, OUT)}  v${version}  ${kb} KB`);
