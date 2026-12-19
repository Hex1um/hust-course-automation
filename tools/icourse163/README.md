# icourse163 / 中国大学 MOOC SPOC 工具

配合 [`docs/07-icourse163-spoc.md`](../../docs/07-icourse163-spoc.md) 使用。
全部是 `bsk evaluate` 可直接执行的表达式，不依赖构建、不写 Cookie、不上传答案。

| 文件 | 作用 |
|---|---|
| `video_finish.js` | 当前视频 4x + 跳到结尾（触发平台完成上报） |
| `extract_quiz.js` | 导出当前测验的题号/题型/题干/选项文本 |
| `answer_by_text.js` | 按 `window.__ICOURSE_ANS` 的文本关键词逐题点击 |
| `clear_concurrency_modals.js` | 清掉「并发限制」弹层，保留提交确认框 |
| `wait_and_cookie.js` | 可取消的 `sleep`/`waitFor`、hash 路由参数提取、CSRF（`NTESSTUDYSI`）读取；提炼自 GinsMooc，见 `docs/11` |

## 典型流程

```bash
# 1) 视频页
bsk evaluate "$(cat tools/icourse163/video_finish.js)" --session SID --unverified --json

# 2) 测验页：先导出题目
bsk evaluate "$(cat tools/icourse163/extract_quiz.js)" --session SID --unverified --json > quiz.json

# 3) 按题目文本生成答案（不要按字母，选项顺序每次都会变）
#    在页面里先设置：
#    window.__ICOURSE_ANS = {1:["能量代谢"], 2:["无氧代谢"], ...}
bsk evaluate "window.__ICOURSE_ANS={1:['能量代谢'],2:['无氧代谢']}" --session SID --unverified --json
bsk evaluate "$(cat tools/icourse163/answer_by_text.js)" --session SID --unverified --json

# 4) 提交前清并发弹层（如果出现）
bsk evaluate "$(cat tools/icourse163/clear_concurrency_modals.js)" --session SID --unverified --json
```

## 注意

- **不要按 A/B/C/D 回填**：同一份测验每次重做都会重新抽题并打乱选项。
- 点 `li` 不会选中，要点 `label`；`answer_by_text.js` 已经处理。
- 提交按钮是 `.j-submitBtn`。
- 「并发限制」弹层一次可能叠几十个，直接删除，不要反复点确定。
- 期末考试只有一次机会，提交前先用 `extract_quiz.js` 确认 45 题全部有选项被选中。
