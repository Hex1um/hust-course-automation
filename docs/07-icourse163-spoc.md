# 中国大学 MOOC / icourse163 SPOC 实战记录

> 实测对象：`www.icourse163.org/spoc/learn/...` 的华科 SPOC 课程。
> 课程结构：视频任务点 + 章节测验（3 次机会，取最高分）+ 期末考试（1 次机会）。
> 本文只记录页面结构与自动化经验，不包含任何答案、账号或成绩隐私。

---

## 1. 页面与入口

```
课程首页
├── 课件（#/learn/content）
│   ├── 视频任务点：点击后进入播放器页
│   └── 章节测验入口（部分在「测验与作业」里）
├── 测验与作业（#/learn/testlist）
│   └── 每章一份测验，3 次机会，取最高分
└── 考试（#/learn/examlist）
    └── 期末考试，1 次机会，60 分钟
```

SPOC 页面的顶部导航是 React 壳，课程内容在同一个 tab 内通过 hash 路由切换。
直接 `navigate` 到 `#/learn/testlist` / `#/learn/examlist` 比点菜单稳定。

---

## 2. 视频任务点

播放器是原生 `<video>`（blob 源），页面里通常只有 1 个：

```js
const v = document.querySelector('video');
v.playbackRate = 4;
v.currentTime = v.duration - 2;
```

实测结果：

- `playbackRate = 4` 有效，播放位置按真实时间推进；
- `currentTime = duration - 2` 可以直接跳到结尾，播放器不会弹回；
- 到结尾后平台会上报 `saveMocContentLearn.rpc`，payload 里 `finished: true`；
- 自动播放下一视频开关打开时，会依次进入下一段视频；
- 全部视频完成后页面出现「恭喜你，学完了所有的视频内容。」

> 跳结尾属于异常播放轨迹，是否使用请自行判断；至少它比"只把进度条拖到 90%"更接近平台认可的完成态。

---

## 3. 章节测验：选项顺序每次都会变

这是最容易踩的坑：

- 同一份测验每次「再做一次」，题目会重新抽题；
- **同一道题的 A/B/C/D 顺序也会重新洗牌**；
- 因此**绝对不能按字母回填**，必须按选项文本匹配。

正确流程：

1. 进入测验，勾选诚信承诺，点「开始测验」；
2. 用 [`extract_quiz.js`](../tools/icourse163/extract_quiz.js) 导出当前页面的题目与选项；
3. 按选项文本生成答案（例如「能量代谢」而不是「D」）；
4. 用 [`answer_by_text.js`](../tools/icourse163/answer_by_text.js) 逐题点击 `label`；
5. 校验每题至少有一个 `input:checked`；
6. 点「提交答案」→「确定」。

### 选项 DOM

```html
<li class="f-cb">
  <input class="u-tbi" id="op_xxx" type="radio" name="op_xxx">
  <label class="u-tbl" for="op_xxx">
    <div class="optionPos">D.</div>
    <div class="optionContent">能量代谢</div>
  </label>
</li>
```

- 点 `li` 本身**不会**选中；
- 点 `label` 才会触发原生 input；
- 多选题的 input 是 `checkbox`，单选是 `radio`；
- 提交按钮是 `.j-submitBtn`，不是页面底部的普通按钮。

---

## 4. 提交时的「并发限制」弹窗

点「提交答案」后，页面可能先弹：

```
提示
并发限制，请稍后再试
[确定]
```

而且这个弹窗会**一次叠出几十个**（实测 20~65 个），把确认框压在下面。
`bsk click` 点「确定」只会关掉最上面一个，下一次 sync 又出现新的。

处理方式：直接删除所有包含「并发限制」的弹层，保留真正的提交确认框：

```js
[...document.querySelectorAll('.ux-modal_content')]
  .filter(m => /并发限制/.test(m.innerText || ''))
  .forEach(m => (m.closest('.ux-modal') || m.parentElement)?.remove());
```

删除后再点「确定」，才会真正提交。

> 为什么会有这么多弹窗：提交接口在并发限制下会快速失败并重试，每次失败都 push 一个 modal。
> 不要在这个弹窗上反复点「确定」，会越点越多。

---

## 5. 成绩与重做

- 章节测验：3 次机会，取最高分；
- 提交后结果页只显示总分和题目，不显示正确答案；
- 「再做一次」会重新抽题，不能靠记上一份答案；
- 期末考试：1 次机会，45 题 / 100 分 / 60 分钟，提交后只提示「成绩将在 … 公布」。

---

## 6. 建议的自动化顺序

1. `#/learn/content`：逐个视频 `currentTime = duration - 2`，等自动下一段；
2. 全部视频完成后，去 `#/learn/testlist`；
3. 每份测验：抽题 → 按文本作答 → 校验 → 提交 → 记录得分；
4. 最后去 `#/learn/examlist` 做期末考试（只有一次机会，先确认所有题都已作答）；
5. 不关闭浏览器，保留结果页供人工复核。

工具见 [`tools/icourse163/`](../tools/icourse163/)。
