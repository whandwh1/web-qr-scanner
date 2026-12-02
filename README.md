# 网页二维码扫描器 · WB QR Scanner

一键扫描网页里的二维码：识别出链接、百度网盘地址，并**自动补齐提取码**。纯本地解码（jsQR），不联网、不上传任何数据。

## 功能

| 能力 | 说明 |
| --- | --- |
| 全页扫描 | 遍历 `<img>`、CSS 背景图、`<canvas>` 画布、`<svg><image>` |
| 右键单图识别 | 任意图片上右键 → “扫描此图片中的二维码” |
| 截屏识别 | 对可见区域截图解码，搞定跨域图片、视频帧、WebGL 画布 |
| 提取码补全 | 优先取链接里的 `?pwd=`，其次从正文抓「提取码：xxxx」 |
| 结果面板 | 页内浮窗可拖动，复制 / 打开 / 复制全部，Esc 关闭 |
| 快捷键 | `Ctrl+Shift+Q`（mac: `⌘+Shift+Q`）直接唤起扫描 |

## 安装

### 方式一：篡改猴（Tampermonkey / Violentmonkey）

单文件脚本 `web-qr-scanner.user.js` 已把解码库、扫描逻辑、面板 UI 全部内联，不需要解压目录，Chrome / Edge / Firefox 通用。

**从地址安装（可自动更新）**

1. 先装 [Tampermonkey](https://www.tampermonkey.net/)
2. 打开这个地址：
   `https://raw.githubusercontent.com/whandwh1/web-qr-scanner/main/web-qr-scanner.user.js`
3. 篡改猴弹出安装页，点 **安装**

> 国内访问 raw 有时不通，可换成 jsDelivr 镜像：
> `https://cdn.jsdelivr.net/gh/whandwh1/web-qr-scanner@main/web-qr-scanner.user.js`

装好后每次发版会自动检查更新（`@updateURL` 指向同一地址）。

**或手动导入**：篡改猴管理面板 → 实用工具 → 从文件导入 → 选 `web-qr-scanner.user.js`。

用法：

| 操作 | 效果 |
| --- | --- |
| 点右下角**悬浮球** | 扫描整页（可拖动位置，菜单里能隐藏） |
| `Alt+Shift+Q` | 扫描整页 |
| **右键图片 → `Tampermonkey` → 扫描此图片中的二维码** | 只识别右键的那张图 |
| 菜单「切换右键图片直接扫描」 | 开启后右键图片**立即扫描**，不再弹原生菜单 |
| `Alt` + 点击某张图片 | 只识别这一张（最快） |
| 菜单其它项 | 点选扫描单张图片 / 显示·隐藏悬浮按钮 |

> **为什么右键菜单里没有直接的「扫描二维码」？**
> Zen / Firefox 的原生右键菜单只能由 WebExtension 的 `menus` API 添加，篡改猴脚本拿不到这个权限，所以入口只能挂在 `Tampermonkey →` 子菜单下。
> 想要「右键即扫」，用菜单里的「切换右键图片直接扫描」——代价是图片上不再有「另存为 / 复制图片」这些原生项，随时可以再关掉。
> Chrome / Edge 扩展版没这个限制，右键菜单是原生的三项。

### 方式二：Chrome / Edge 扩展

1. 打开 `chrome://extensions`（Edge 为 `edge://extensions`），右上角开启 **开发者模式**
2. 点击 **加载已解压的扩展程序**，选择本目录 `web-qr-scanner`
3. 工具栏固定图标，点击即可自动扫描当前页

> 首次安装前已打开的标签页需要刷新一次；也可以直接右键菜单触发（会自动补注入）。

## 使用（扩展）

- **点图标**：弹窗自动扫描，列出结果 + 提取码
- **右键图片**：只识别这一张
- **右键页面**：扫描整页 / 截屏识别可见区域
- **快捷键**：`Ctrl+Shift+Q` 打开页内面板

## 目录结构

```
web-qr-scanner/
├── web-qr-scanner.user.js  篡改猴脚本（由 tools/build-userscript.mjs 生成，勿手改）
├── manifest.json        MV3 清单
├── background.js        Service Worker：跨域取图、截屏解码、右键菜单、快捷键
├── content.js           页内注入：候选收集 + 解码 + Shadow DOM 浮窗面板（扩展 / 油猴共用）
├── src/userscript-main.js  篡改猴入口层：悬浮球、菜单、快捷键、点选扫描
├── popup.html/css/js    工具栏弹窗
├── lib/jsQR.js          jsQR 1.4.0（本地内置，离线可用）
├── lib/qr-core.js       解码核心，content / popup / SW 三端共用
├── icons/               16/32/48/128 图标（脚本生成）
├── demo/index.html      演示页，可直接双击打开看效果
├── test/boot.test.mjs   篡改猴脚本启动测试（jsdom）
├── tools/build-userscript.mjs  打包单文件油猴脚本
└── tools/               其它开发脚本（图标生成、无头浏览器截图验证）
```

## 关键技术点

1. **跨域图片取像素**：跨域 `<img>` 画到 canvas 会 taint，`getImageData` 直接抛错。做法是把 URL 交给 Service Worker，用 `host_permissions: <all_urls>` 的权限 `fetch`，再 `createImageBitmap` → `OffscreenCanvas` 降采样 → dataURL 回传，content script 再解码。
2. **小图 / 大图两手准备**：小图放大 2~3 倍重试（网页里 60px 的二维码很多）；超过 1200px 的长图先降采样，避免 jsQR 卡顿。
3. **截屏分块**：整屏直接扫一次，失败再按 2×2、3×3 带重叠切块扫，解决“二维码只占屏幕一小块”的情况。
4. **提取码识别**：`?pwd=` 参数优先，其次正则 `(提取码|访问密码|网盘密码)\s*[:：]?\s*([0-9a-zA-Z]{4})`；识别到网盘链接时自动拼成 `?pwd=xxxx` 的可直接打开地址。
5. **XSS 安全**：二维码内容一律用 `textContent` 渲染，恶意二维码里的 `<script>` 只会当文本显示。

## 把扫描能力嵌到自己网页

`content.js` 不依赖扩展 API（`chrome.runtime` 不存在时自动降级为同源解码），可以直接当普通 JS 插件用：

```html
<script src="lib/jsQR.js"></script>
<script src="lib/qr-core.js"></script>
<script src="content.js"></script>
<script>
  // 扫描 + 弹出结果面板
  WBQR.scanAndShow().then((r) => console.log(r.results));
  // 只解码某张图
  WBQR.scanSingleURL('https://example.com/qr.png').then((r) => console.log(r.results));
</script>
```

`demo/index.html` 就是这个用法的最小示例（已内联样例二维码，双击即可运行）。

## 已知限制

- jsQR 一张图只返回**一个**二维码；一张图里多个码请逐图识别。
- 跨域 SVG、`<video>` 画面、WebGL `<canvas>` 拿不到像素；扩展版可用「截屏识别」，**油猴版没有截屏能力**（需要扩展的 `captureVisibleTab`），只能靠点选图片或整页扫描。
- `chrome://`、`edge://`、扩展商店等内置页面不允许注入脚本。
- 整页扫描默认最多处理 80 张跨域图片，超大图库页面可调 `content.js` 里的 `MAX_REMOTE`。
- 油猴版在 CSP 极严格（`style-src` 无 `unsafe-inline`）的站点上，面板样式可能被拦；可在篡改猴设置里开「CSP 绕过」。
- 油猴版无法往原生右键菜单加项（Zen / Firefox 限制），只能在 `Tampermonkey →` 子菜单里，或开启「右键图片直接扫描」接管。

## 开发自测

篡改猴脚本是**生成产物**，改完 `content.js` / `src/userscript-main.js` 后要重新打包：

```bash
npm install            # 只装 jsdom，测试用
npm run build          # 生成 web-qr-scanner.user.js（会自动 node --check）
npm test               # jsdom 里跑启动测试：菜单、悬浮球、GM 通道、提取码
```

扩展相关的其它脚本：

```bash
cd tools
npm install                # pngjs / jsqr / puppeteer-core（仅开发用）
node make-icons.js         # 重新生成图标
node shot.js               # 无头 Edge 渲染 demo 并截图到 demo/preview.png
node shot-popup.js         # 渲染弹窗 UI 并截图到 demo/popup-preview.png
node e2e.js                # 真加载扩展 + 跨域无 CORS 图片，端到端扫描验证
node decode-test.js <图片>  # 命令行解码任意图片里的二维码
```
