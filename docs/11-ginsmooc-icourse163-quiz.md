# icourse163 题目查询与互评：GinsMooc 学习笔记

> 来源：[ginnnnnncc/GinsMooc](https://github.com/ginnnnnncc/GinsMooc)（浏览器扩展，Vue3 + TS + Vite）。
> 本文是其 `extension/src/` 与 README 的**提炼笔记**：只记录可复用的平台知识与工程做法，
> 不搬运题库数据、不依赖其第三方服务，也不照搬整套扩展工程。
>
> 与已有文档的关系：`07` 是 SPOC 刷题流程、`08/09` 是参考答案、`10` 是智慧课程 HTTP 协议；
> **本文补的是 icourse163 的「题目查询 / 作业 / 互评」页面结构和一套可借鉴的浏览器扩展安全设计。**

---

## 1. 这个工具解决什么

对**中国大学 MOOC（icourse163.org）**的非在线测评题，做答案查询与互评辅助：

- 题型覆盖：单选、多选、判断、填空、简答；支持测验、作业、考试
- 互评：一键评分、一键点评、合并填写；批量互评需确认，最多 5 份
- **明确不支持 SPOC**（与 `docs/07` 的场景不同，别混用）
- 答案来自第三方题库服务 `ginnnnnn.top`，不是本地算出来的；本仓库只学它的**页面结构与工程方法**

---

## 2. icourse163 页面识别与题型

### 2.1 URL 与页面类型（新版/旧版并存）

支持的页面：`/learn/*`、`/mooc/learn/*`、`/spoc/*`、`/newExam*`，且必须：

- 协议 `https:`、host 精确为 `www.icourse163.org`、无显式端口
- pathname 匹配 `^\/(?:learn|mooc\/learn|spoc|newExam)(?:\/|\.|$)`
- **只在顶层 frame 运行**（`sender.frameId === 0`）

页面类型判定（来自 URL，不靠猜 DOM）：

| kind | 判据 | 对应内容 |
|---|---|---|
| `newExam` | URL 含 `newExam` | 新考试（React 页面） |
| `quiz` | hash 含 `quiz` 或 `examObject` | 测验 / 考试对象 |
| `homework` | hash 含 `hw` 或 `examSubjective` | 作业 / 主观题 |
| 准备页 | `.j-prepare.prepare` 可见、`.j-homework-paper` 存在、或 hash 含 `examlist` | 可点「检查/更新课程」 |

> 参数 `id`（测验 id）与 `tid`（课程 id）**同时存在于 search 和 hash 的 query 里**，
> 取参数要两处都查：`new URLSearchParams(location.search).get(k) || new URLSearchParams(location.hash.split('?')[1]||'').get(k)`。
> 这是 icourse163 的 hash 路由特点，只查 search 会取不到。

### 2.2 题目容器选择器（旧版 UI）

| 用途 | 选择器 / 做法 |
|---|---|
| 选项 id（题目 oid） | `input[id^="op_"]`，id 形如 `op_<qid>_<oid>`，取 `split('_')[2]` 去掉尾部 13 位校验 |
| 填空题 | `.m-FillBlank.examMode.u-questionItem`，题干取 `.j-richTxt` |
| 作业答案节点 | `.f-richEditorText.j-richTxt.f-fl`，按出现顺序 `i` 对应答案表的 `"0"`, `"1"`… |
| 选项高亮 | 给 `input[id*="_<oid>"]` 加 class `gin-answer`（**只加高亮，不改选中状态**） |

填空答案的 `stdAnswer` 用分隔符 `##%_YZPRLFH_%##` 分隔多个空，展示时替换成 ` / `。

> 关键做法：**查询工具只把答案"贴"在页面上，不替用户点选、不自动提交**。
> 这既是合规边界，也避免选错被判异常。与本仓库 `docs/06`「交卷前人工复核」一致。

### 2.3 新版 UI 容器（兼容层）

页面改版后 DOM 不同，需要同时保留旧/新容器：

- 旧版面板：`.learnPageContentLeft`
- 新版面板：`.learn-assessment-shell`、`main#learn-main-content`
- 新考试：`#app form` 的父元素
- 直接打开 quiz 的 UI 初始化后要**主动同步一次**，不能只等 MutationObserver

插入答案前先 `cloneNode` 再清掉自己之前插入的 `[data-gin-result]` 节点，避免重复累积；
写入一律用 `textContent`，**不解析 HTML / URL**（防不可信答案注入）。

### 2.4 新考试（React 页面）的特殊流程

新考试没有旧版 DOM，走「同站 RPC 取试卷 → 第三方查答案 → 高亮选项」：

```
① 从 cookie 取 CSRF：NTESSTUDYSI=<token>（正则 ^[a-zA-Z0-9_-]{1,512}$）
② 同站 POST https://www.icourse163.org/mm-tiku/web/j/mocExamBean.getPaper.rpc
     ?csrfKey=<token>   body: answerformId=<aid>&examId=<eid>
③ 从 result.questions[].optionDtos[].id 收集全部 oid
④ 用 tid + oidList 查第三方答案
⑤ 对 .ant-checkbox-group>div / .ant-radio-group>div 按 oid 顺序高亮
```

**铁律**：CSRF 和 Cookie **只在同站 RPC 用，绝不发给第三方**。
第三方请求用 `credentials: omit`、`redirect: error`、`cache: no-store`、`referrerPolicy: no-referrer`。

---

## 3. 互评（peer review）流程

### 3.1 表单识别

- 题目容器：`.u-analysisQuestion.analysisMode`
- 操作面板：`.u-homework-evaAction`，提交按钮 `.bottombtnwrap .j-submitbtn`，下一份 `.j-gotonext`

可见性判断比 `offsetParent` 更稳：

```
isShown(el) = el.isConnected
  && !el.closest('[hidden], [aria-hidden="true"], .f-dn')
  && 逐级向上 getComputedStyle 的 display/visibility 均正常
canUse(el) = isShown(el) && !el.matches(':disabled, [aria-disabled="true"], .f-disabled, .u-btn-disabled')
```

评分 radio 按 `name` 或 `.s` 父元素分组，**每组只取最后一个**（站方评分表按升序排列，最后即最高档）。
点评 textarea 填预设文本 `"666"`，并派发 `input` + `change` 事件（与 `docs/06` 的 UEditor 填空写入同理，必须派发事件）。

### 3.2 单份 vs 批量

- 单份：一键评分 / 一键点评 / 合并填写，**都只填写、提示用户自行核对提交**
- 批量：弹 `confirm` 明确告知「将真实提交最多 5 次、无法撤回」，确认后才自动点提交
- 批量时每轮都复核表单未变（`anchor`、scores/comments 数量与顺序、值仍为预设），变了就报错停止
- 用 `previousFields` 处理「确认框关闭但下一份还没加载」的竞态：必须等表单真的换了才填下一个

> 这是「不可逆操作」的通用范式：**默认只填不提交；批量提交必须显式确认 + 上限 + 每轮复核 + 已提交部分如实汇报**。
> 与本仓库 `tools/smartcourse/final_exam.py` 的 `submit --yes` 是同一思路。

---

## 4. 浏览器扩展安全架构（最值得学的部分）

这套设计解决的是「内容脚本（页面世界）需要代发第三方请求，但绝不能把 Cookie/CSRF 泄漏出去」。

### 4.1 隔离世界 + 固定 operation 枚举

- 内容脚本跑在**隔离世界**（isolated world），不用 MAIN、不建页面脚本桥、不放宽 CSP
- 内容脚本与后台之间用 **long-lived port**，端口名固定 `ginsmooc-api-v1`
- 请求只能是指定的 5 个 operation：`checkTestExist` / `selectQustion` / `getAnnouncement` / `getNotice` / `refreshCourse`
- `requestPlan()` 是唯一构造 URL 的地方：把 operation 映射成固定 path + 白名单参数，**调用方永远不能传任意 URL / header / cookie**

```
✅ operation="selectQustion", params={tid}, data={oidList, titleList}
❌ url="https://attacker/...", headers={Cookie: ...}
```

参数校验做得很细：`id` 必须 1–32 位数字或安全整数；`oidList` ≤ 5000 项；`titleList` ≤ 200 项且每项 ≤ 4000 字；body ≤ 256 KiB。

### 4.2 sender 校验

后台接到 port 时校验：

```
port.name === PORT_NAME
sender.id === 本扩展 ID
sender.frameId === 0          ← 只认顶层 frame
sender.tab.id 是合法整数
sender.url 通过 supportedPage() 白名单
```

### 4.3 同意门禁（本页同意，导航即失效）

- 默认**零第三方请求**；每页点「同意本页第三方请求」后才放行
- 同意状态只存**隔离世界内存**，绑定同意时的完整 URL；每次请求前同步核对 `location.href`
- 导航 / `pagehide` / `hashchange` / `popstate` → 撤销同意并 abort 在途请求
- pushState 不触发导航事件 → 每秒一次的路由兜底检查（不是每 50/100ms 无界轮询）
- 唯一写 localStorage 的是「公告不再提醒」ID，不存答案、凭据或同意状态

### 4.4 资源与超时上限

| 项 | 上限 |
|---|---|
| 总连接 / 每 tab | 8 / 2 |
| 未开始请求 | 5 秒超时 |
| 普通请求 / SSE | 20s / 120s（SSE 30s 无数据即超时） |
| 响应体 | 2 MiB |
| SSE 事件数 / 残留缓冲 | 1000 / 64 KiB |
| 一个 port | 只允许一项请求，disconnect 即取消 |

SSE 分块解析要处理跨网络块的 `\r\n` 和 `\n\n` 边界（先 `replace(/\r\n/g,'\n')` 再按 `\n\n` 切），不能假设一个 data 事件落在一个 chunk 里。

### 4.5 错误不吞

响应 schema 逐字段校验（`status===200`、各字段类型），失败显示真实原因，不吞成 `{}`；
按钮 `finally` 恢复状态，支持重试/取消。后台被挂起/断开**不当成功**。

---

## 5. 可复用工程做法

| 做法 | 说明 |
|---|---|
| `AbortSignal` 贯穿全流程 | `sleep(ms, signal)`、`waitFor(checker, signal)`、fetch、port 全部可取消；新操作先 abort 旧的 |
| 节流 MutationObserver | 只在 `records` 涉及 wrapper 外部节点时 `setTimeout(sync, 100)`，避免 DOM 变动风暴里反复全页扫描 |
| 路由兜底 | `setInterval` 每秒比对 `location.href`，并处理 wrapper 被框架重建（`!wrapper.isConnected`）|
| 表单变化复核 | 自动填写后到提交前，逐项比对 anchor / 数量 / 顺序 / 值，变了就停，防止填错对象 |
| 状态 key 去重 | `currentStateKey() = href|prepared|examlist`，只在状态真正变化时才重新检查课程，避免重复请求 |
| textContent 插入 | 第三方返回的 HTML/URL 一律当文本，防 XSS |
| 可复现构建 | 锁文件 + 固定 ZIP 时间（1980-01-01）+ 按路径排序；Chromium/Firefox 分目录输出互不覆盖；未签名包如实标注 |

---

## 6. 与本仓库的对照表

| 主题 | 本仓库已有 | 本文新增 |
|---|---|---|
| icourse163 刷题 | `07` SPOC 视频/测验/考试流程 | 新版 UI 容器、新考试 React 流程、`op_` id 解析 |
| 答案 | `08/09` 参考答案（按文本） | 第三方题库作答展示方式（高亮、不改选中、不自动提交） |
| 交卷安全 | `06` 人工复核 + `--yes` | 互评批量确认 + 上限 + 每轮复核范式 |
| 扩展工程 | `tampermonkey/smartcourse.js` | 隔离世界 + 固定 operation broker + 同意门禁 + 资源上限 |
| 陷阱 | `04` 故障速查 | hash 参数双处取值、SSE 跨块边界、表单竞态 |

---

## 7. 边界

- GinsMooc 依赖第三方题库服务，本仓库**不接入、不镜像**该服务；答案文档仍以 `08/09` 为准。
- 扩展的完整工程（Vue3 面板、Vite 构建、Firefox/Chromium 双清单、32 项测试）不搬；
  需要时直接读原仓库 `extension/`。
- 互评自动提交涉及不可逆操作；若将来落地，必须保留「确认 + 上限 + 复核 + 如实汇报」四条。
