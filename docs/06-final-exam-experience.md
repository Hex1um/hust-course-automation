# 结束性考核（期末试卷）自动化经验

> 实测对象：SmartCourse 移动端「国家安全教育 → 作业/考试 → 结束性考核」。
> 与已有的「单章视频 + 测验」流程完全不同：**这是一张 50 题、90 分钟、一次性交卷的完整试卷**。
> 本文记录从进入考试到交卷成功踩过的坑，以及对应代码 [`../tools/smartcourse/final_exam.py`](../tools/smartcourse/final_exam.py) 的设计取舍。

---

## 1. 入口路径与页面结构

```
/fyportal-smartcourse/fyportal/hzkj/toiframe?navIndex=1
  └─ iframe /mobile/app/course?fid=<课程ID>
     ├─ 课程列表 → 点「国家安全教育」
     ├─ 课程页 tab「任务」→ 内嵌 iframeActiveList
     ├─ 「作业 / 考试」→「考试」
     │    └─「结束性考核 待做 剩余 N 小时」
     └─ 考试说明页（姓名/学号/考试名称/时长/题目构成/「我已阅读并同意」）
          └─ 答题页：一次只显示 1 题，底部「上一题 / 下一题」
             └─ 第 50 题按钮是「下一步」→ 进入整卷复查页（50 题全部平铺 +「交卷」）
```

关键 URL（答题/复查页）特征：

```
/mooc-ans/exam/phone/preview?courseId=...&examRelationId=...&examRelationAnswerId=...
```

> 这个 URL 带 `enc` / `start` / `remainTimeParam` 等时效参数，**不要硬编码复用**；
> 从当前 tab 现场取，或者全程不重新 navigate。

---

## 2. 六个真实的坑

### 2.1 daemon 被宿主杀掉 → session 直接蒸发

中途用户打断了一轮工具调用，后台 daemon 随之退出：

```
BSK_AUTO_START=0 bsk status --json
→ ensure daemon is running: automatic daemon startup is disabled
→ browsers: [] / sessions: []
```

**处理**：用宿主的持久后台能力重新跑 `bsk daemon start --foreground`，
然后重新 `bsk open`。不要试图复用旧 `session_id`。
详见 [`03-bsk-environment.md`](03-bsk-environment.md)。

### 2.2 用户已经进入考试界面 → 不要 replay 点击

用户手动点进了考试并说「已经进入考试界面了」。此时旧的 control context 失效：

```
permission_denied / control_context_invalid
```

**处理**：先 `bsk sync`，从新 observation 重新拿 `context_id` 和 refs，
**绝不重放刚才那次点击**（考试界面一次误点可能真的交卷）。

### 2.3 点「下一题」后 VOM 仍然显示旧题

实测连续两次出现：

```
click @e50 → sync → VOM 仍是「当前第 1 题」
screenshot → 实际已经是第 2 题
再 sync → VOM 才更新
```

**原因**：iframe 文档身份替换比 VOM 快照慢半拍；第一次 sync 拿到的是旧文档。

**处理**：不要按固定 sleep，轮询到题号真的变化为止：

```python
for _ in range(6):
    vom = sync().get("vom", "")
    new_num, _, _ = parse(vom)
    if new_num != old_num:
        break
```

`final_exam.py` 的 `answer` / `fill` 命令都内置了这个轮询。

### 2.4 填空题：`bsk fill` 成功但根本没写进去 —— 最大的坑

UEditor 的答案框是嵌套 iframe 里的 `contenteditable=true` 的 `<body>`：

```html
<body class="ans-cc empty" contenteditable="true" placeholder-attr="请输入答案"></body>
```

`bsk fill e737 --value "统筹发展和安全"` 返回：

```json
{"used_ref": "e737", "value_length": 0, "actual_value": "", "formatted": true}
```

看起来成功，实际 `textContent` 仍为空。**交卷复查页上 15 个填空全是空的。**

**正确做法**：用 `bsk evaluate` 逐层进入 iframe，直接改 DOM 并派发事件（见 `final_exam.py` 的 `fill` 命令）。
关键三点：

1. 顶层只有 1 个 iframe（课程页），填空编辑器在它的**下一层** 15 个 iframe 里；
2. 用 `classList.remove("empty")` 去掉占位符样式；
3. 派发 `input` / `change` / `blur` 三个事件，让平台脚本有机会同步。

填完后必须回读 `textContent` 验证，再截图确认，**不能只看 CLI 的 `formatted: true`**。

### 2.5 多选题选项数会超出 VOM 初始暴露范围

第 27 题初次 VOM 只给出 A–D 四个按钮，实际有 A–G 七个。
如果按当时的 observation 直接点，E/F/G 会漏掉。

**处理**：作答前检查题干中出现的所有字母（`A `…`G `），
或滚动到底部重新同步，确认选项总数与页面一致。
复查页截图复核发现漏选后，可在复查页直接点击对应 ref 补选。

### 2.6 交卷：`cdp_failed / effect_state: unknown` 不等于失败

点「确定」后 CLI 返回：

```
cdp_failed: Detached while handling command.
effect_state: unknown
hint: Never replay an uncertain submission.
```

**原因**：页面导航/文档替换时 CDP 会话被拆掉，点击其实已经生效。

**处理**：**绝不重放**。先 `bsk sync`，本次实测得到：

```
heading "交卷成功"
姓名：贺一杰 / 学号：U202614777
领取时间：2026-12-06 10:12 / 提交时间：2026-12-06 10:24
考试用时：12 分钟 / 提交方式：学生交卷
本试卷考后不允许查看
```

---

## 3. observation / control 的两个细节

| 场景 | 现象 | 正确参数 |
|---|---|---|
| `wheel` / `window resize` / 无目标的 `evaluate` | `permission_denied: observation_required` | 传 `--observation <sync 回复的顶层 observation_id>`，不是 `observation.observation_id` |
| 编辑了搜索框之后立刻 `click` | `control_context_invalid` | 重新 `sync` 拿新 context；编辑/点击会交出控制权 |
| `--scope <自定义名>` 用于 `screenshot` | `invalid value ... possible values: follow, current` | 截图改用 `--session <SID>`，那是另一个 scope 参数 |

---

## 4. 复查页必须做的三件事

交卷不可撤销，交卷前在整卷复查页做一次「三查」：

1. **查填空**：15 个 `contenteditable` 逐个回读 `textContent`，确认非空；
2. **查多选**：尤其选项数 > 4 的题（本次第 27 题），截图确认蓝色高亮数量；
3. **查提交确认框**：`sync` 后再找「确定 / 取消」按钮的 ref —— 弹窗常因
   `geometry incomplete` 在第一次 observation 里不出现。

---

## 5. 与既有脚本的关系

| 场景 | 用哪个 |
|---|---|
| 单章视频 / 材料 / 单元测试 | `tools/smartcourse/run_chapter.sh` + `quizdo.js` |
| 整张期末试卷（逐题 + 复查 + 交卷） | `tools/smartcourse/final_exam.py` |
| 填空编辑器批量写入 | `final_exam.py fill` 或 `tools/smartcourse/final_exam.js` |

`final_exam.py` 刻意**不自动交卷**：`submit` 只把用户带到复查页并提示确认，
真正的「交卷 → 确定」建议人工或显式二次确认，避免误提交。
