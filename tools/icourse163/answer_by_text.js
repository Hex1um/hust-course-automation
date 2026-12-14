/*
 * 按选项文本作答（不按字母，避免选项顺序打乱）。
 *
 * 用法：
 *   1) 先在页面里设置 window.__ICOURSE_ANS：
 *      window.__ICOURSE_ANS = {
 *        1: ["能量代谢"],
 *        21: ["调节体温", "润滑滋润功能", "载体运输功能"]
 *      };
 *   2) bsk evaluate "$(cat tools/icourse163/answer_by_text.js)" --session SID --unverified --json
 *
 * 说明：
 *  - 点 li 不会选中，必须点 label；
 *  - 单选是 radio，多选是 checkbox；
 *  - 找不到关键词会记入 missing，不会静默跳过。
 */
(() => {
  const ANS = window.__ICOURSE_ANS || {};
  const items = [...document.querySelectorAll('.u-questionItem')];
  const result = [];

  for (const q of items) {
    const pos = q.querySelector('.position');
    const n = Number(pos ? pos.innerText.trim() : 0);
    const lis = [...q.querySelectorAll('li')];
    const wanted = ANS[n] || [];
    const picked = [];
    const missing = [];

    for (const kw of wanted) {
      const li = lis.find((x) => ((x.innerText || '').replace(/\s+/g, ' ')).includes(kw));
      if (!li) { missing.push(kw); continue; }
      const input = li.querySelector('input');
      const label = li.querySelector('label');
      if (input && !input.checked && label) label.click();
      picked.push(kw);
    }

    result.push({
      n,
      picked,
      missing,
      checked: lis.map((li) => {
        const input = li.querySelector('input');
        return !!(input && input.checked);
      })
    });
  }

  return { total: items.length, result };
})()
