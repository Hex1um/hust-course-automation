/*
 * 导出当前 icourse163 测验/考试的题目与选项。
 *
 * bsk evaluate "$(cat tools/icourse163/extract_quiz.js)" --session SID --unverified --json
 *
 * 输出：[{ n, type, stem, opts: [{ text, checked, tag }] }]
 * 后续请按 opts[].text 生成答案，不要按字母 —— 选项顺序每次都会变。
 */
(() => {
  const items = [...document.querySelectorAll('.u-questionItem')];
  return items.map((q, i) => {
    const pos = q.querySelector('.position');
    const cate = q.querySelector('.qaCate');
    const stem = q.querySelector('.j-richTxt');
    const opts = [...q.querySelectorAll('li')].map((li) => {
      const input = li.querySelector('input');
      return {
        text: (li.innerText || '').replace(/\s+/g, ' ').trim(),
        checked: !!(input && input.checked),
        tag: input ? input.type : ''
      };
    });
    return {
      n: Number(pos ? pos.innerText.trim() : i + 1),
      type: cate ? cate.innerText.replace(/\s+/g, ' ').trim() : '',
      stem: stem ? stem.innerText.replace(/\s+/g, ' ').trim() : '',
      opts
    };
  });
})()
