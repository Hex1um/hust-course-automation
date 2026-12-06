/*
 * 结束性考核 · 填空题批量写入（整卷复查页使用）
 *
 * 用法：
 *   1) 修改 ANSWERS 数组，顺序 = 试卷填空题第 1 空、第 2 空、...（共 15 空）
 *   2) bsk evaluate "$(cat tools/smartcourse/final_exam_fill.js)" \
 *        --session SID --context CTX --unverified --json
 *
 * 为什么不用 bsk fill：
 *   UEditor 的答案框是嵌套 iframe 里 contenteditable=true 的 <body>，
 *   bsk fill 会返回 formatted:true 但 value_length:0，实际没写进去。
 *
 * 写完必须回读返回值并截图确认，15 个值都非空才算成功。
 */
(() => {
  const ANSWERS = [
    "统筹发展和安全",                 // 33
    "完善社会治理体系",               // 34
    "政治安全",                       // 35
    "人民安全",                       // 36-1
    "政治安全",                       // 36-2
    "经济安全",                       // 36-3
    "经济安全",                       // 37
    "安全性主动权",                   // 38
    "风险评估",                       // 39-1
    "监测预警",                       // 39-2
    "应急处置",                       // 39-3
    "建军之本",                       // 40-1
    "强军之魂",                       // 40-2
    "中华人民共和国军事设施保护法",   // 41
    "习近平新时代中国特色社会主义思想" // 42
  ];

  const top = document.querySelector('iframe');
  if (!top || !top.contentDocument) throw new Error('NO_COURSE_FRAME');

  const boxes = [...top.contentDocument.querySelectorAll('iframe')]
    .map(f => f.contentDocument && f.contentDocument.querySelector('[contenteditable=true]'))
    .filter(Boolean);

  if (boxes.length !== ANSWERS.length) {
    throw new Error('BOX_COUNT=' + boxes.length + ' EXPECTED=' + ANSWERS.length);
  }

  boxes.forEach((b, i) => {
    b.innerHTML = '<p>' + ANSWERS[i] + '</p>';
    b.classList.remove('empty'); // 去掉「请输入答案」占位符样式
    ['input', 'change', 'blur'].forEach(t =>
      b.dispatchEvent(new Event(t, { bubbles: true }))
    );
  });

  return boxes.map(b => b.textContent);
})()
