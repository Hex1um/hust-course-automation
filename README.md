# HUST 网课自动化实战手册

> 华中科技大学（HUST）校内两类网课平台的**真实实测**自动化经验与可直接复用的脚本：
> **优学习 Ulearning**（`courseweb.ulearning.cn`）与 **智慧课程 SmartCourse**（`smartcourse.hust.edu.cn`）。
>
> 不是"教程搬运"，全部结论来自实际跑通整门课的过程，包含踩过的坑、失效过的方案和最终有效的判据。

---

## 1. 核心结论（先看这个，能省几小时）

### 1.1 三个"看起来是障碍、其实不是"的东西

| 现象 | 真实影响 | 结论 |
|---|---|---|
| 反挂机弹窗「走神太久啦，计时君停止工作」 | 只暂停计时器 + 暂停播放 | **不影响已累计的观看时长**，点掉继续即可 |
| 视频突然归零重载（HLS token 过期 / 播放器重连） | 播放位置回到 0 | **不影响累计时长**，因为平台按 `timeupdate` 增量累加 |
| 课程页进度百分比不更新 | 只是前端缓存 | 刷新页面 / 翻一页触发同步即可看到真实进度 |

### 1.2 每个平台只有两件事要搞清楚

1. **完成判据在哪** —— 不要用"看完没有"的肉眼判断，去读平台自己的数据模型：
   - 优学习：`record().status() === 1`（由 `viewProgress >= 95` 触发）
   - 智慧课程：目录树的 `span.icon_Completed`（由心跳上报的 `playingTime >= duration` 触发）
2. **平台允许什么速度** —— 两家平台规则完全不同：
   - 优学习：**可以倍速**。`video.playbackRate = 6` 实测有效，观看进度按视频位置累计。
   - 智慧课程：**必须 1x**。`playingTime` 只按真实时间累计，2x 永远追不上 duration。

### 1.3 平台对比

| | 优学习 Ulearning | 智慧课程 SmartCourse |
|---|---|---|
| 域名 | `courseweb.ulearning.cn` / `ua.ulearning.cn` | `smartcourse.hust.edu.cn` |
| 技术栈 | Knockout + MediaElement.js + hls.js | iframe 三层嵌套 + video.js |
| 单章结构 | 若干「授课视频」+「章节练习」 | 视频 + 材料 + 选择题（单元测试章只有题） |
| 可倍速 | ✅ 实测 6x 有效 | ❌ 必须 1x 真实播放 |
| 反挂机 | 10 分钟无鼠标动作弹窗 | tab 转后台即暂停 + 心跳停发 |
| 并行 | 单 tab 串行 | 单 tab 串行（且必须前台可见） |
| 完成判据 | `record().status()==1` | 目录树 `icon_Completed` |
| 练习 | 5 题单选，限答 1 次 | 可重复，选中即提交 |

---

## 2. 快速开始

### 2.1 前置条件

- Windows / macOS / Linux 均可，示例以 Windows + Git Bash 为主
- [browser-skill](https://github.com/Tencent/BrowserSkill)（`bsk` CLI + 浏览器扩展），浏览器里**已登录**对应课程平台
- Node.js / Python 非必需，脚本仅依赖 `bsk` + `bash` + `curl`

### 2.2 环境初始化

```bash
# bsk 通常在 ~/.local/bin（Windows 下是 bsk.exe）
export PATH="$HOME/.local/bin:$PATH"
export BSK_AUTO_START=0

# daemon 必须常驻，否则两次 shell 调用之间 session 会丢
bsk daemon start --foreground   # 放到持久后台任务里运行

# 新开一个终端验证
bsk status --json | grep '"pid"'
bsk session start --json        # 记下 session_id
bsk tab list --scope user --session <session_id>
```

> ⚠️ 很多宿主（包括 WorkBuddy）会**在每次 shell 调用后杀掉后台子进程**。此时 daemon 会不断重启、PID 变化，session 在两次命令之间失效。解决办法是让 daemon 跑在宿主认可的持久后台任务里。详见 [`docs/03-bsk-environment.md`](docs/03-bsk-environment.md)。

### 2.3 优学习：跑一章

```bash
cd tools/ulearning
./watch_one.sh <session_id> stay     # 当前页视频：6x 播放 + 轮询 status
./watch_one.sh <session_id> next     # 点「下一页」，然后再跑一遍
```

### 2.4 智慧课程：跑一批

```bash
cd tools/smartcourse
# 1) 从浏览器地址栏复制固定参数，填入 config.sh
cp config.example.sh config.sh && vi config.sh
# 2) 批量跑（chapterId 列表）
bash batch_run.sh <tab_id> 100001 100002 100003
```

### 2.5 整张「结束性考核」试卷

```bash
cd tools/smartcourse
python final_exam.py --session SID read
python final_exam.py --session SID answer e47          # 单选
python final_exam.py --session SID answer e285 e287    # 多选
python final_exam.py --session SID fill 统筹发展和安全  # 填空
python final_exam.py --session SID review              # 第 50 题 → 整卷复查
# 人工复核后（不可逆）：
python final_exam.py --session SID submit --yes
```

填空编辑器是嵌套 iframe 里的 `contenteditable`，`bsk fill` 会假成功，
必须用脚本内置的 `evaluate` 写入。题库答案见
[`docs/05-final-exam-answers.md`](docs/05-final-exam-answers.md)，
踩坑复盘见 [`docs/06-final-exam-experience.md`](docs/06-final-exam-experience.md)。

### 2.6 不想自己动手？把提示词直接丢给 Agent

`prompts/` 下有四份**自包含**的提示词模板，复制粘贴即可让任意具备 bsk 能力的 Agent 独立完成任务：

| 模板 | 适用场景 |
|---|---|
| [`prompts/01-ulearning.md`](prompts/01-ulearning.md) | 优学习 / 思政类网课 |
| [`prompts/02-smartcourse.md`](prompts/02-smartcourse.md) | 智慧课程 / 大学英语词汇课 |
| [`prompts/03-generic-platform.md`](prompts/03-generic-platform.md) | 没见过的平台（教 Agent 自己逆向判据） |
| [`prompts/04-final-exam.md`](prompts/04-final-exam.md) | 智慧课程 / 整张结束性考核试卷 |

模板里已经内置：环境自检、完成判据、防错规则（不许并行 / 不许猜密码 / 练习先校验后提交）、
异常处理表、以及**强制输出逐章验证表**。详见 [`prompts/README.md`](prompts/README.md)。

### 2.7 油猴脚本：整站自动刷课 + 自动答题

来自 guiheng123 的 [`tampermonkey/smartcourse.js`](tampermonkey/smartcourse.js)（本仓库已修改）是另一条路线：
不用 bsk，直接在浏览器里跑，覆盖超星与智慧华科大白标站。已在 PR #1（任务范围 / 全屏翻页 / 面板精简，v1.13.1）之上合并为 **v1.14.0**，保留两项增强：

| 能力 | 行为 |
|---|---|
| 无密钥自动降级 | 答题模式选「AI 直连」但 **API 密钥留空**时，不再打默认 OpenAI 地址，直接走免费 `https://text.pollinations.ai/openai`（`openai-fast`，无 Authorization）。面板徽标会显示 `Pollinations 免费`。本地模型 / 密钥写在 URL 里的网关请切「自定义接口」。 |
| 站点自适应 | 遇到非示例站点（`*.chaoxing.com` / `smartcourse.hust.edu.cn` 之外），先抽取只含结构（iframe path、id/class、元素计数）的页面指纹，调用模型生成 JSON 适配配置，覆盖空间地址、下一节文案、模块路径白名单与 `Q_SELECTORS`，按域名缓存。面板「站点自适应 / 重新识别本站」可手动重跑。 |

> 站点自适应会在首次访问陌生域名时调用一次模型（无密钥则走上面的免费源），只发送结构指纹，不发送正文、Cookie 或 token。
> 模型给的选择器逐条用 `querySelector` 验证，非法项丢弃并沿用内置默认值。

PR #1 同时带来了：任务范围三选（视频 / 文档 / 答题，可全不选 = 停止）、文档先全屏翻到底再退出、
面板长说明收进「帮助 / 功能说明」。合并后 `@version` 为 **1.14.0**。

### 2.8 中国大学 MOOC / icourse163 SPOC

`icourse163.org/spoc/learn/...` 是另一套页面：原生 `<video>` + React 壳 + hash 路由。
实测可行的流程与踩坑见 [`docs/07-icourse163-spoc.md`](docs/07-icourse163-spoc.md)，
SPOC 参考答案见 [`docs/08-icourse163-answers.md`](docs/08-icourse163-answers.md)；
同平台的普通 MOOC《大学体育》（含 4 个单元测试 + 期末考）参考答案见
[`docs/09-icourse163-mooc-pe-answers.md`](docs/09-icourse163-mooc-pe-answers.md)。
可直接执行的片段在 [`tools/icourse163/`](tools/icourse163/)：

| 文件 | 作用 |
|---|---|
| `video_finish.js` | 4x + 跳到结尾，触发 `finished` 上报 |
| `extract_quiz.js` | 导出当前测验的题干与选项文本 |
| `answer_by_text.js` | 按选项**文本**作答（选项顺序每次重排，不能按字母） |
| `clear_concurrency_modals.js` | 清掉提交时叠几十层的「并发限制」弹层 |

### 2.9 另一条路线：纯 HTTP 协议自动化（学习笔记）

整理自 [xcdoge/hust-smartcourse-cli](https://github.com/xcdoge/hust-smartcourse-cli)（MIT）：
不启动浏览器，直接构造上报请求，可挂服务器长跑，与浏览器路线互补。

- 协议逆向笔记（登录链路 / 播放签名 / 交卷字段 / 会话限流）：[`docs/10-smartcourse-http-protocol.md`](docs/10-smartcourse-http-protocol.md)
- 两个通用分析工具（反混淆 / mArg 解析）：[`tools/smartcourse-http/`](tools/smartcourse-http/)

> 浏览器路线受播放器倍速限制；HTTP 路线自己算签名，实测不限速课可 10x 稳定推进，
> 但要自行处理 CAS 登录、三域 cookie、`playTime` 毫秒单位等整套链路。判过点同样在 `duration - 2`。

### 2.10 icourse163 题目查询与互评（学习笔记）

整理自 [ginnnnnncc/GinsMooc](https://github.com/ginnnnnncc/GinsMooc) 的浏览器扩展工程：

- icourse163 新版 UI 选择器、题型映射、新考试 CSRF 流程、互评范式、扩展安全架构：
  [`docs/11-ginsmooc-icourse163-quiz.md`](docs/11-ginsmooc-icourse163-quiz.md)
- 可复用的可取消等待 / hash 参数 / CSRF 提取：`tools/icourse163/wait_and_cookie.js`

> 关键借鉴：答案只**高亮展示**不替用户点选；CSRF/Cookie 只走同站 RPC、绝不发第三方；
> 批量互评必须「确认 + 上限 + 每轮复核 + 如实汇报」。与 `docs/06` 的人工复核是同一原则。

---

## 3. 仓库结构

```
.
├── docs/
│   ├── 01-ulearning.md          # 优学习：页面结构、完成判据、6x 方案、答题流程
│   ├── 02-smartcourse.md        # 智慧课程：三层 iframe、1x 规则、quizdo 脚本详解
│   ├── 03-bsk-environment.md    # bsk 环境、daemon 保活、evaluate/ref 的坑
│   ├── 04-pitfalls.md           # 故障速查总表
│   ├── 05-final-exam-answers.md # 结束性考核：50 题答案与依据
│   ├── 06-final-exam-experience.md # 整卷作答 + 交卷踩坑复盘
│   ├── 07-icourse163-spoc.md    # 中国大学 MOOC SPOC：视频/测验/考试流程
│   ├── 08-icourse163-answers.md # SPOC 各卷参考答案
│   ├── 09-icourse163-mooc-pe-answers.md # 普通 MOOC《大学体育》参考答案
│   ├── 10-smartcourse-http-protocol.md # 纯 HTTP 路线：协议逆向学习笔记
│   └── 11-ginsmooc-icourse163-quiz.md # icourse163 题目查询/互评 + 扩展安全架构
├── prompts/
│   ├── README.md                # 四份模板怎么选、占位符怎么填
│   ├── 01-ulearning.md          # 优学习：可整段粘给 Agent 的任务提示词
│   ├── 02-smartcourse.md        # 智慧课程：同上（含自包含脚本）
│   ├── 03-generic-platform.md   # 陌生平台：逆向方法论提示词
│   └── 04-final-exam.md         # 整张结束性考核试卷提示词
├── tools/
│   ├── env.sh                   # 环境初始化（PATH / BSK_AUTO_START / SESSION）
│   ├── icourse163/
│   │   ├── video_finish.js      # 4x + 跳到结尾
│   │   ├── extract_quiz.js      # 导出题目与选项文本
│   │   ├── answer_by_text.js    # 按文本作答（不按字母）
│   │   ├── clear_concurrency_modals.js # 清「并发限制」弹层
│   │   ├── wait_and_cookie.js   # 可取消等待 / hash 参数 / CSRF 提取
│   │   └── README.md
│   ├── ulearning/
│   │   ├── watch_one.sh         # 单视频：倍速播放 + status 轮询
│   │   ├── probe_status.js      # 读取当前页元素的 status / viewProgress / viewTime
│   │   ├── verify_choices.js    # 提交前校验选项是否真的选中
│   │   └── README.md
│   └── smartcourse/
│       ├── config.example.sh    # 课程参数模板（从 URL 复制）
│       ├── matfin.js            # 材料任务点：一次 XHR 标记完成
│       ├── vidmodplay.js        # 启动视频播放（自动静音、1x）
│       ├── viddiag.js           # 视频状态诊断（供轮询）
│       ├── quizdo.js            # 选择题/单元测试自动作答 + 提交
│       ├── treestat.js          # 读取目录树完成状态（可信判据）
│       ├── run_chapter.sh       # 单章流水线
│       ├── batch_run.sh         # 多章批处理 + 逐章验证
│       ├── finish_video.sh      # 超长视频/中断后续播补完
│       ├── final_exam.py        # 整张结束性考核：读题/作答/填空/复查/交卷
│       ├── final_exam_fill.js   # 填空题 contenteditable 批量写入片段
│       └── README.md
│   └── smartcourse-http/
│       ├── deobf-generic.mjs    # obfuscator.io 字符串表还原（通用）
│       ├── parse-marg.mjs       # 卡片响应 mArg 解析（通用）
│       └── README.md            # 来源与用法（搬运自 xcdoge/hust-smartcourse-cli）
├── tampermonkey/
│   └── smartcourse.js           # 油猴脚本 v1.11.0：无密钥降级 + 陌生站点模型自适应
├── LICENSE
└── README.md
```

---

## 4. 方法论：怎么给一个陌生的网课平台做自动化

这套流程对任何"看视频 + 做题"的课程平台都适用：

1. **摸清判据，别猜 UI**
   打开页面 → 找到 `window` 上的视图模型（Knockout/Vue/React 都能从 DOM 上 `__ko__` / `__vue__` 摸到）→ 直接读"完成"字段。
   优学习就是 `koLearnCourseViewModel.currentPage().pageElements()[i].record().status()`。

2. **确认计时的粒度**
   是"到达过某个位置"还是"累计真实时间"？
   - 试着设 `playbackRate=4`，观察计数字段增长速度。
   - 若按位置增长 → 可以倍速；若按真实时间增长 → 老实用 1x。

3. **识别反挂机机制**
   搜前端源码里的关键词：`NoAction`、`visibilitychange`、`hasFocus`、`playingTime`、`走神`、`暂停`。
   优学习的实现就在 `js/tools/NoAction.js` + `learnCourseViewModel.js` 里，一眼看穿。

4. **提交前做校验**
   答题类操作多半"限答 1 次"，点完必须回读 DOM/模型确认选中，再提交。

5. **验证闭环**
   每章跑完刷新列表页，读分数/百分比。前端展示可能延迟，必要时翻页触发同步。

---

## 5. 免责声明

- 本项目是**个人学习效率工具**与平台机制研究记录，不包含任何账号、密码或 Cookie。
- `docs/05-final-exam-answers.md` 是个人复习用的题库整理，可能随平台抽题/换序失效；
  请遵守所在学校/平台的学术诚信规定，不要用于违规用途。
- 使用前请确认符合所在学校/平台的课程规定；因使用产生的后果由使用者自行承担。
- 平台前端随时可能改版，脚本中的选择器与判据需要按 `docs/04-pitfalls.md` 的思路重新定位。

---

## License

MIT
