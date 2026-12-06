# 提示词：SmartCourse 结束性考核（整卷）

> 把下面整段粘给具备 bsk/browser-skill 能力的 Agent。
> 与 `02-smartcourse.md` 不同：这次是**一次性交卷的完整试卷**，不是逐章测验。

---

```
目标：在 smartcourse.hust.edu.cn 完成《<课程名称>》的「结束性考核」整卷作答并交卷。

环境规则（必须遵守）：
1. bsk CLI 在 ~/.local/bin/bsk.exe；所有命令带 BSK_AUTO_START=0。
2. daemon 必须在持久后台任务里跑 bsk daemon start --foreground；
   若 status 显示无 daemon/session，重新启动 daemon 并 bsk open，不要复用旧 session。
3. 浏览器扩展已连接且已登录；不要猜密码。若跳 CAS 登录页，用 bsk request-help 请求人工登录。
4. 用户可能已经手动点进了考试界面。此时先 bsk sync 重新取 context 和 refs，
   绝不重放上一次点击（考试界面误点可能导致交卷）。

操作路径：
首页 → 课程 → 目标课程 → 任务 → 作业/考试 → 考试 → 结束性考核 → 阅读并同意 → 答题页。

答题循环（1~50 题）：
1. bsk sync，解析 VOM 的「当前第 N 题 / 共 50 题」、题干和选项。
2. 根据题干作答；不确定的先跳到复查页再回头改。
3. 多选题必须确认选项总数：VOM 可能只暴露 A~D，实际有 A~G。
   滚动到底部再 sync，确认全部选项后再点。
4. 点选项后点「下一题」（第 50 题是「下一步」）。
5. 点完不要信第一次 sync：VOM 比 iframe 文档替换慢。
   轮询到题号真的变化，最多 6 次，不要固定 sleep。

填空题（第 33~42 题，共 15 空）：
- 答案框是嵌套 iframe 里 contenteditable=true 的 <body>。
- bsk fill 会假成功（formatted:true 但 value_length:0），禁止使用。
- 用 bsk evaluate 批量写入：见 tools/smartcourse/final_exam.py 的 fill 命令
  或 tools/smartcourse/final_exam_fill.js；必须改 innerHTML、移除 empty class、
  派发 input/change/blur 三个事件，最后回读 textContent 验证。

复查页（第 50 题点「下一步」后）：
1. 三查后再交卷：
   - 15 个填空框逐个回读 textContent，必须全部非空；
   - 选项数 > 4 的多选题（尤其第 27 题）截图确认蓝色高亮数量；
   - bsk sync 后再找确认弹窗的「确定 / 取消」ref（第一眼可能因 geometry incomplete 看不到）。
2. 用户说「完成作答后不要立刻关闭浏览器」，所以不要 bsk close。
3. 交卷是不可逆操作：先把用户带到复查页并报告状态，等用户明确确认后才点
   「交卷 → 确定」。若用户已授权直接交卷，点完遇到 cdp_failed / effect_state=unknown
   绝不重放，先 bsk sync 看是否出现「交卷成功」。

最终报告必须包含：
- 总题数、各题型数量；
- 交卷状态（交卷成功 / 未交卷）；
- 提交时间、考试用时、提交方式（从成功页读取）；
- 若考后不允许查看，明确说明无法确认得分，不要编造分数；
- 浏览器是否保持打开。
```
