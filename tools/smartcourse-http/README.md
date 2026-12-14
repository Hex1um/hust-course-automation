# smartcourse-http：协议分析工具

从 [xcdoge/hust-smartcourse-cli](https://github.com/xcdoge/hust-smartcourse-cli)（MIT）搬运的两个**通用协议分析工具**，
配合 [`docs/10-smartcourse-http-protocol.md`](../../docs/10-smartcourse-http-protocol.md) 使用。

> 原项目是纯 HTTP 路线的完整 CLI（Go + Node）；这里只保留与平台无关、可复用的分析工具。
> 工具本身不登录、不上报，仅用于逆向分析。

| 文件 | 用途 | 命令 |
|---|---|---|
| `deobf-generic.mjs` | 还原 obfuscator.io 混淆的字符串表（字符串感知括号匹配 + 执行文件自带旋转 IIFE，失败时按标识符密度暴力试旋转） | `node deobf-generic.mjs <in.js> [out.js]`，可设 `ROT=<n>` 强制旋转量 |
| `parse-marg.mjs` | 从章节卡片的 JS 响应里抽出 `mArg = {...}`（含 attachments 任务点），宽松处理未转义控制字符 | `node parse-marg.mjs <cards.html>` |

## 为什么要这两个

- **反混淆**：播放签名、上报端点都藏在混淆后的播放器 JS 里；直读 `md5(...)` 那行需要先把 `_0xNN(0x…)` 还原成明文。
- **mArg 解析**：卡片接口返回的是 JS 片段而非纯 JSON，且前面有一句 `mArg = "";`，正则必须匹配带 `{` 的那句；字符串里还可能有未转义控制字符。

## 依赖

Node ≥ 18，无第三方依赖。
