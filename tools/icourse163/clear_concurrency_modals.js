/*
 * 清掉 icourse163 提交时的「并发限制，请稍后再试」弹层。
 *
 * 背景：提交接口在并发限制下会快速失败重试，一次叠出几十个 modal，
 * 把真正的「只能提交一次 / 提交后不可修改」确认框压在下面。
 * 反复点「确定」只会让数量继续增加，正确做法是直接删除这些错误弹层。
 *
 * bsk evaluate "$(cat tools/icourse163/clear_concurrency_modals.js)" --session SID --unverified --json
 */
(() => {
  const modals = [...document.querySelectorAll('.ux-modal_content')]
    .filter((m) => /并发限制/.test(m.innerText || ''));
  let removed = 0;
  for (const m of modals) {
    const root = m.closest('.ux-modal') || m.parentElement;
    if (root) { root.remove(); removed++; }
  }
  return {
    removed,
    left: document.querySelectorAll('.ux-modal_content').length,
    confirmLeft: [...document.querySelectorAll('a,button,span')]
      .some((el) => /^(确定|提交)$/.test((el.innerText || '').trim()))
  };
})()
