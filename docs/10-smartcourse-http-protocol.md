# 智慧课程：纯 HTTP 协议路线（学习笔记）

> 来源：[xcdoge/hust-smartcourse-cli](https://github.com/xcdoge/hust-smartcourse-cli)（MIT，Copyright (c) 2026 xcdoge）。
> 本文是其 `README.md`、`docs/PROTOCOL.md`、`docs/FAQ.md`、`AGENTS.md` 的**脱敏提炼**，
> 只保留本协议层知识；完整实现（Go + Node 双版本）请读原仓库。
>
> 本仓库主线是 **bsk / 油猴的浏览器自动化**；本文记录的是**另一条互补路线**：
> 不启动浏览器，直接构造 HTTP 请求，可挂服务器长跑。两者判据不同，别混用。

---

## 1. 两条路线对比

| | 浏览器自动化（本仓库主线） | 纯 HTTP（本文） |
|---|---|---|
| 运行位置 | 已登录的浏览器页面内 | 独立进程，可无界面运行 |
| 登录 | 复用浏览器会话 | 扫码、账密、验证码识别、二次验证、导入 cookie |
| 倍速 | 受播放器限制，通常最高 2–4x | 直接构造上报请求，不限播放器；实测 10x 稳定 |
| 任务点 | 视频为主 | 视频、文档与图片、章节测验、练习题 |
| 运行方式 | 电脑与浏览器一直开着 | 可挂服务器 / 定时任务，会话失效自动续登 |
| 风险点 | 元素失效、iframe 嵌套、VOM 滞后 | 签名算法、参数单位、WAF 头、会话 12h 过期 |

**何时用哪条**：需要看页面 / 交互式答题 → 浏览器路线；纯挂机刷进度、需要长期无人值守 → HTTP 路线。

---

## 2. 登录链路（CAS 定制版 Apereo）

重定向链：

```
/mooc-smartcourse/mooc2-ans/...  → /passport-smartcourse/login
  → /fyportal-smartcourse/sso/hust
    → https://pass.hust.edu.cn/cas/login?service=...
```

### 2.1 账密登录（强验证码）

```
① GET  /cas/login        ← 不带 service！从页面抠 lt / execution
② GET  /cas/code         ← 多帧动图验证码
③ POST /cas/rsa          ← 512 位 RSA 公钥（base64 SPKI）
④ POST /cas/login        ← ua=<JSON> visitorId=<32hex> ul pl code phoneCode lt execution _eventId=submit
                            成功判据：302 → http://one.hust.edu.cn/
⑤ GET  /cas/login?service=<超星 SSO 地址>  → 302 带 ticket → 进站
```

- `ul` / `pl` 用 **RSA PKCS#1 v1.5 + base64** 加密账号与密码。
- Go 1.24+ 拒绝 512 位密钥，需手写填充（原仓库 `go/rsa512.go`）。
- 开启两步验证时响应为 200 且页面含 `id="phoneCode"`，须带企业微信验证码再提交一次；程序此时应停下，不要重复发码。
- 连续 5 次失败锁 1 分钟，不封号。

### 2.2 扫码登录：两步走（关键）

扫码**不发 service ticket**，只给 `pass.hust.edu.cn` 的 CAS 会话：

```
① 二维码内容：https://pass.hust.edu.cn/cas/qyQrLogin?uuid=<32hex>&service=
                                                                    ↑ 必须留空
② 轮询：GET /cas/checkQRCodeScan?random=<float>&uuid=<uuid>
        headers: X-Requested-With: XMLHttpRequest, Referer: /cas/login
        每 3 秒一次，最多 60 次
        成功响应：{"redirect_url":"http://one.hust.edu.cn/"}
        同时 Set-Cookie: CASTGC=…   ← 真正的登录凭证
③ GET redirect_url（同一个 cookie jar）
④ 换票：GET /cas/login?service=<超星 SSO> → 302 ?ticket=ST-…
⑤ 跟随 ticket 进站拿业务 cookie
```

| 坑 | 后果 |
|---|---|
| `service` 填了 | 拿不到会话，`redirect_url` 变成裸 service 地址 |
| 轮询没保存 Set-Cookie | `CASTGC` 丢失，换票失败 |
| 以为扫码即登录 | 漏掉单独的换票请求 |

超星 SSO service 是 `http://smartcourse.hust.edu.cn/fyportal-smartcourse/sso/hust`（**http** 不是 https）。

### 2.3 验证码识别（多帧 GIF）

1. GIF 多帧解码后取**交集**去噪（静止数字在多帧都黑 → `cnt > 1` 才算墨迹）
2. 按**列投影**切出 4 个数字块（比写死 x 偏移稳健）
3. 每块裁紧包围盒、居中补到 24×24（**不缩放**）
4. 与标注样本做 1-NN（汉明距离），允许 **±1 像素平移**取最小距离，用 top1/top2 距离差作置信度

实测 80 张样本留一验证：1-NN 单字 95.9% / 整图 84.7%；**1-NN + ±1 平移** 单字 97.8% / 整图 91.5%。

### 2.4 cookie 分三个域名

| 域名 | 主要内容 |
|---|---|
| `hust.edu.cn` | 用户标识与登录态（`_uid`、`1731UID`、`fid`、`p_auth_token`） |
| `pass.hust.edu.cn` | 认证票据（`CASTGC`） |
| `smartcourse.hust.edu.cn` | 课程会话（`JSESSIONID`、`cdmhsession`、`jrose-mooc-ans`） |

- 播放签名里的 `userid` 取 **`_uid`（在 hust.edu.cn 域）**，不是 URL 里的 `cpi`。
- `document.cookie` 拿不到 HttpOnly 的 `jrose-mooc-ans`、`_d`、`1731enc`；手工导入必须从**网络面板请求头整行复制**。
- 全部塞到 smartcourse 域会导致主域请求不带用户标识，会话校验失败。

---

## 3. 课程与章节抓取

### 3.1 课程列表

```http
POST /mooc-smartcourse/mooc2-ans/visit/courselistdata?courseType=1
```

`courseType=0` 返回空。卡片以 `<div class="course clearfix">` 起，含 `id="c_<courseId>"`、`input.clazzId`、`input.curPersonId`。

**同一门课可有多个教学班**：`courseId` 相同而 `clazzId` 不同；去重键必须是 `courseId + clazzId`，只按 `courseId` 去重会丢掉录播班（常见线下班章节页为空、录播班有内容）。

### 3.2 章节列表与空壳识别

```http
GET /mooc-smartcourse/mooc2-ans/mycourse/studentcourse?courseid=…&clazzid=…
```

章节以 `toOld('<courseid>','<knowledgeid>')` 内联在 HTML 中，统计出现次数即章节数。

**没有线上内容的课程**返回约 16 KB 空壳，可见文本只有：

```
已完成任务点: 0 /0  目录  状态  暂无章节内容
```

识别这句话即可判定「无线上任务点」，不必猜页面结构是否变化。会话是否有效**用章节列表页判断**——课程首页只是 JS 壳，只有几百字节。

### 3.3 章节卡片：`num` 是 tab 序号，不是分页

```http
GET /mooc-ans/knowledge/cards?clazzid=…&courseid=…&knowledgeid=…&num=<tab>
    &ut=s&cpi=…&v=2025-0424-…&mooc2=1&isMicroCourse=false&editorPreview=0&crossId=
```

- `num=0` 学习材料、`num=1` 练习题。**只抓 0 会漏掉全部练习题。**
- 响应正文里有一段 `mArg = {...}`，前面还有一句 `mArg = "";`；解析要按 `mArg\s*=\s*\{` 定位（见 `tools/smartcourse-http/parse-marg.mjs`）。
- 并发请求偶发返回不含 `mArg` 的页面，**需要重试**（原实现重试 3 次，失败超 30% 报错）。

---

## 4. 视频播放上报签名

播放器 JS 经 obfuscator.io 混淆（字符串数组 + 旋转 + 索引），还原方法见 `tools/smartcourse-http/deobf-generic.mjs`。

### 4.1 状态接口

```http
GET /ananas/status/{objectid}?k={fid}&flag=normal&ro=0
```

可能带 `var d=` 前缀。返回含 `duration`、`dtoken`、`reportUrl`、`rt`。`reportUrl` 缺失时从卡片的 `mArg.defaults` 取。

### 4.2 上报请求与签名

```http
GET {reportUrl}/{dtoken}?clazzId=…&playingTime=…&duration=…&clipTime=…
    &objectId=…&otherInfo=…&jobid=…&userid=…&isdrag=0&view=pc&enc=…
    &rt=…&videoFaceCaptureEnc=…&dtype=Video&_t=…&attDuration=…
    &attDurationEnc=…&courseEngineInfo=false
```

签名公式：

```
enc = md5([clazzId][userid][jobid][objectId][playingTime_ms][d_yHJ!$pdA~5][duration_ms][clipTime])
clipTime = "0_" + duration
```

### 4.3 实测不变量（每一条都踩过坑）

| 细节 | 结论 |
|---|---|
| `userid` | 取 cookie 的 `_uid`，不是 URL 的 `cpi`；用错**静默失败**（200 但 `isPassed=false`） |
| 单位 | `playTime` 是**毫秒**，`attDuration` 是**秒**；混用会从 349000 起报，被判非法跳转 |
| `otherInfo` | `-enc_xxx` 是访问口令，原样透传；含 `rt_d`(→0.9) / `rt_1`(→1) |
| `rt` 传错 | 直接 `403 code=6` |
| 判过点 | 在 `duration - 2` 附近，**报满 100% 反而无效** |
| 进度覆盖 | 服务端取**最后一次上报值**，不是最大值（`headOffset` 才是历史最大） |
| 上报节奏 | 必须按 `tick` 间隔 sleep，步长 `speed*tick`；一口气推到底会被判非法跳转 |
| 限速课 | `rt_1` 校验「进度 ≈ 真实流逝时间」，1.5x 都过不了，自动降 1x |
| 倍速上限 | 不限速课实测 10x 稳定，再高未验证；`--speed` 只能下调 |
| 同 token 限流 | 同一 `dtoken` 连续大跳被忽略，换新 `dtoken` 隔几秒再报 |

### 4.4 文档 / 图片任务点

```http
GET /mooc-ans/job/document?jobid=&knowledgeid=&courseid=&clazzid=
    &jtoken=&checkMicroTopic=true&microTopicId=&courseEngineInfo=false
→ {"msg":"添加考核点成功","status":true}
```

`jtoken` 就在附件对象里。重复调用返回「考核点已经完成」。

---

## 5. 章节测验：抓题与交卷

### 5.1 抓题接口的 WAF 头

```http
GET /mooc-ans/api/work?api=1&workId=…&jobid=…&originJobId=…&needRedirect=true
    &skipHeader=true&knowledgeid=…&ktoken=…&cpi=…&ut=s&clazzId=…&enc=…&utenc=…
    &mooc2=1&courseid=…
```

**必须补齐** `Sec-Fetch-*`，否则 403：

```
sec-fetch-dest: iframe
sec-fetch-mode: navigate
sec-fetch-site: same-origin
upgrade-insecure-requests: 1
```

页面标题区分状态：`做作业` 可作答、`查看作业` 已提交、`查看已批阅作业` 已出分、`500` 平台自身异常。抓题和交卷前都按标题过滤，避免往已批阅的卷子重复提交。

### 5.2 交卷

1. `GET /mooc-ans/work/validate?classId=&courseId=&knowledgeId=&cpi=`（时间校验）
2. `POST /mooc-ans/work/addStudentWorkNewWeb?…&ua=pc&formType=post&saveStatus=1&version=1`

表单字段：

- 隐藏域原样带上（`enc`、`workTimesEnc`、`totalQuestionNum`…）
- `answerwqbid` = 所有 qid 逗号拼接 + 末尾逗号
- 单选 `answer<qid>` = `A`；多选 = 字母连写 `ABD`（不是逗号）；判断 = `true`/`false`
- **填空（`answertype=2`）** = `[{"content":"每空内容","name":"1"},…]` 的 JSON

两个血泪坑：

> **交卷地址不能用相对路径 resolve。** 页面 action 是 `addStudentWorkNewWeb?...`，按 `/mooc-ans/api/work` 解析会得到 `/mooc-ans/api/addStudentWorkNewWeb`（404，表现为交卷返回一堆 HTML）。正确端点是 `/mooc-ans/work/addStudentWorkNewWeb`。单元检测题给的是带 `/api/` 的完整路径，同样要替换成 `/work/`。三种形态分别处理。

> `answertype<qid>` 必须**沿用页面隐藏域原值**（填空=2 / 单选=0 / 多选=1 / 判断=3），不要用自己推断的题型码覆盖。覆盖成 4（简答）后服务端仍返回 `success`，但批阅页「我的答案」为空、**得 0 分**——提交成功不等于填进去了。

### 5.3 判分状态

- 标题 `查看已批阅作业` + 有「本次成绩」= 已批阅
- 标题 `查看作业` = 未批，此时填空/简答显示 0 分是**占位符**，不是真 0
- 含简答题的测验要等人工批改，整份会一直挂着

### 5.4 题库缓存原则（与本仓库 icourse163 的经验一致）

键用 qid，值里存**题干指纹**（防 qid 复用）和**选项文本**。复用时按文本反查当前字母，**不能直接回放字母**——老师可以开选项乱序，字母只是位置标签。这与 `docs/07-icourse163-spoc.md` 的结论完全相同，是跨平台通用规律。

---

## 6. 作业模块（与章节测验是两套东西）

作业挂在「全部任务」列表，与章节无关；存在章节为空但作业照常布置的课程。

```http
GET /mooc-smartcourse/mooc-ans/mooc2/work/all-task
```

无需参数，返回全部课程作业（跨课程混合）。`<li data="完整URL">` 的 `data` 已含 `courseId`、`classId`、`cpi`、`workId`、`answerId`、`enc`，直接请求即可。状态：`未提交` / `待重做`（可作答）、`已完成`。

作业作答页题目容器是 `div.questionLi`（测验页是 `div.quesDetail`），题型看 `typeName` 属性与隐藏域，**两套解析器不能通用**。`answertype` 隐藏域后缀与 `question` 的 id 可能不一致，按 qid 精确匹配会漏。作业提交接口原仓库未实现（多为手写拍照上传）。

---

## 7. 会话与限流速查

| 现象 | 原因 |
|---|---|
| 302 到 `/mh-smartcourse/logout` | cookie 残缺或会话过期（约 12h） |
| 302 到 `passport-smartcourse/login` 再跳 CAS | 登录态失效，重新登录 |
| 403 `【9011】…code=6` | `rt` 参数与课程不符 |
| 课程首页只有几百字节 | 它是 JS 壳，校验会话要用**章节列表页** |
| 章节页约 16 KB 含「暂无章节内容」 | 课程没有线上任务点，不是会话问题 |
| 上报全 200 但 `isPassed=false` | 会话中途失效（不一定报错）|

会话有效性判据：最终 URL 是否落在 `/logout`、`passport`、`pass.hust.edu.cn`、`/cas/login`。长任务在运行中检测失效并**自动续登一次**（每次运行最多一次；无加密凭据不尝试；遇动态验证码立即停）。

---

## 8. 工程规范（值得借用到任何自动化项目）

来自原仓库 `AGENTS.md` 的几条通用约定：

- **文档随代码同步**：协议、报错原文、状态文件路径必须在代码里真实存在；改代码同一次提交里改文档。
- **脱敏**：课程/班级 ID、学号用占位符；题目 ID 用虚构值；真实课程名、教师名、账号 cookie 一律不出现；提交前 grep 一遍真实值。
- **提交前检查**：代码围栏数量必须偶数、不可见字符（软连字符 0xad / 零宽空格 0x200b）必须为 0、换行统一 LF。
- **状态文件不入库**：`state/` 整目录 gitignore；加密凭据绑机器（密钥由主机名 + 用户名 scrypt 派生），换机无法解密。
- **答案按文本存不按字母存**：题库缓存键是 qid + 题干指纹，值存**选项文本**；复用时按文本反查当前字母，因为老师可开选项乱序（与本仓库 `docs/08` 的结论一致）。
- **危险的"成功"**：服务端返回 `success` 不等于填进去了——`answertype` 被覆盖后批阅页「我的答案」为空、0 分。判据要落到最终数据模型。

---

## 9. 待办：原仓库未实现的部分

- **作业模块**（与章节测验是两套东西）：作业挂在「全部任务」列表，接口 `GET /mooc-smartcourse/mooc-ans/mooc2/work/all-task`，`data` 属性是含全部参数的完整 URL。状态取值 `未提交` / `待重做` / `已完成`。原项目 `hsc work` 未实现，提交接口未探明。
- 作业页解析器与测验页**不通用**：题目容器是 `div.questionLi`（测验是 `div.quesDetail`），题型来自 `typeName` 属性；`answertype` 后缀数字与 question id **可能不一致**。
- 作业多为手写拍照上传，自动化提交意义有限。
