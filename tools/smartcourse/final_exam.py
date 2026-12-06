#!/usr/bin/env python3
"""SmartCourse 结束性考核（整卷）辅助脚本。

只依赖 bsk CLI + Python 标准库。典型流程：

    python final_exam.py --session SID read
    python final_exam.py --session SID answer e47          # 单选
    python final_exam.py --session SID answer e285 e287    # 多选
    python final_exam.py --session SID fill 统筹发展和安全  # 填空（1 个空）
    python final_exam.py --session SID fill 人民安全 政治安全 经济安全
    python final_exam.py --session SID review              # 第 50 题 → 整卷复查页
    python final_exam.py --session SID submit --yes        # 显式确认交卷

设计取舍：
  * 不自动交卷。submit 必须带 --yes。
  * 点「下一题」后轮询题号变化，不用固定 sleep。
  * 填空走 evaluate 改 contenteditable，因为 bsk fill 对 UEditor 无效。
"""

import argparse
import json
import os
import re
import subprocess
import sys

BSK = os.environ.get("BSK_BIN") or os.path.expanduser("~/.local/bin/bsk.exe")
ENV = dict(os.environ, BSK_AUTO_START="0")


def bsk(args):
    p = subprocess.run(
        [BSK] + args, env=ENV, capture_output=True, text=True, encoding="utf-8"
    )
    out = (p.stdout or "").strip()
    try:
        return json.loads(out)
    except Exception:
        return {"_raw": out[:4000], "_err": (p.stderr or "")[:2000], "_rc": p.returncode}


def sync(scope):
    return bsk(["sync", "--scope", scope, "--json"])


def parse(vom):
    """从 VOM 里抽出题号、题干、可交互元素。"""
    m = re.search(r"当前第\s*(\d+)\s*题", vom)
    num = m.group(1) if m else "?"

    q = re.search(r"\d+\.\s*（[\d.]+分）\s*(.+?)(?=\s+[A-G]\s|\s*$)", vom, re.M)
    text = q.group(1).strip().rstrip('"') if q else ""

    opts = re.findall(
        r'@(e\d+) button "([A-G] [^"]+)"'
        r'|@(e\d+) link "([^"]+)"'
        r'|@(e\d+) textbox "[^"]*"',
        vom,
    )
    items = [
        (ref or lref or tref, label or llabel or "TEXTBOX")
        for ref, label, lref, llabel, tref in opts
    ]
    return num, text, items


def show(vom):
    num, text, items = parse(vom)
    print(f"Q{num}: {text}")
    for ref, label in items:
        print(f"  {ref} {label}")


def fail(action, result):
    print(f"{action} FAILED: {json.dumps(result, ensure_ascii=False)}", file=sys.stderr)
    return 1


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("command", choices=["read", "answer", "fill", "review", "submit"])
    ap.add_argument("values", nargs="*", help="选项 ref 列表，或填空答案文本列表")
    ap.add_argument("--session", help="bsk session id（写操作必需）")
    ap.add_argument("--scope", default="hust-safety")
    ap.add_argument("--yes", action="store_true", help="submit 的二次确认")
    args = ap.parse_args()

    if args.command in ("answer", "fill", "review", "submit") and not args.session:
        print("ERROR: 写操作需要 --session SID", file=sys.stderr)
        return 2

    d = sync(args.scope)
    ctx = d.get("context_id")
    vom = d.get("vom", "")
    if not ctx:
        return fail("sync", d)

    sid = args.session
    base = ["--session", sid, "--context", ctx]

    if args.command == "read":
        show(vom)
        return 0

    if args.command == "answer":
        if not args.values:
            print("ERROR: answer 需要至少一个 @eN / eN", file=sys.stderr)
            return 2
        old_num, _, items = parse(vom)
        next_ref = next((r for r, lab in items if "下一题" in lab or "下一步" in lab), None)
        if not next_ref:
            print("找不到下一题按钮；当前页面：", file=sys.stderr)
            show(vom)
            return 1
        for ref in args.values:
            r = bsk(["click", ref] + base + ["--json"])
            if "code" in r:
                return fail(f"click {ref}", r)
        r = bsk(["click", next_ref] + base + ["--json"])
        if "code" in r:
            return fail(f"click {next_ref}", r)

        # VOM 比 iframe 文档替换慢半拍：轮询到题号真的变化
        for _ in range(6):
            vom = sync(args.scope).get("vom", "")
            new_num, _, _ = parse(vom)
            if new_num != old_num or "交卷" in vom:
                break
        show(vom)
        return 0

    if args.command == "fill":
        if not args.values:
            print("ERROR: fill 需要至少一个答案文本", file=sys.stderr)
            return 2
        _, _, items = parse(vom)
        boxes = [r for r, lab in items if lab == "TEXTBOX"]
        if not boxes or len(boxes) != len(args.values):
            print(
                f"ERROR: 填空框数量 {len(boxes)} 与答案数量 {len(args.values)} 不一致",
                file=sys.stderr,
            )
            show(vom)
            return 1

        answers = json.dumps(args.values, ensure_ascii=False)
        js = (
            "(() => {"
            "const a = " + answers + ";"
            "const top = document.querySelector('iframe');"
            "if (!top || !top.contentDocument) throw new Error('NO_COURSE_FRAME');"
            "const boxes = [...top.contentDocument.querySelectorAll('iframe')]"
            ".map(f => f.contentDocument && f.contentDocument.querySelector('[contenteditable=true]'))"
            ".filter(Boolean);"
            "if (boxes.length !== a.length) throw new Error('BOX_COUNT=' + boxes.length);"
            "boxes.forEach((b, i) => {"
            "b.innerHTML = '<p>' + a[i] + '</p>';"
            "b.classList.remove('empty');"
            "['input','change','blur'].forEach(t => b.dispatchEvent(new Event(t,{bubbles:true})));"
            "});"
            "return boxes.map(b => b.textContent);"
            "})()"
        )
        expect = json.dumps(
            [{"target": boxes[0], "field": "exists", "equals": True}], ensure_ascii=False
        )
        r = bsk(
            ["evaluate", js] + base + ["--expect", expect, "--json"]
        )
        if "code" in r or not r.get("ok"):
            return fail("evaluate fill", r)
        print("已写入：", json.dumps(r.get("value"), ensure_ascii=False))
        return 0

    if args.command == "review":
        _, _, items = parse(vom)
        nxt = next((r for r, lab in items if "下一步" in lab or "下一题" in lab), None)
        if not nxt:
            print("当前页没有下一步按钮（可能已在复查页）：", file=sys.stderr)
            show(vom)
            return 1
        r = bsk(["click", nxt] + base + ["--json"])
        if "code" in r:
            return fail("review", r)
        for _ in range(6):
            vom = sync(args.scope).get("vom", "")
            if "交卷" in vom:
                break
        print("已进入整卷复查页。交卷前请用 docs/06-final-exam-experience.md 的「三查」复核。")
        print("找到的提交入口：")
        for line in vom.splitlines():
            if "交卷" in line:
                print(line)
        return 0

    if args.command == "submit":
        if "交卷" not in vom:
            print("当前不在复查页；先运行 review。", file=sys.stderr)
            return 1
        if not args.yes:
            print("这是不可逆操作。确认复查无误后重跑并加 --yes。")
            return 0
        _, _, items = parse(vom)
        submit_ref = next((r for r, lab in items if "交卷" in lab), None)
        if not submit_ref:
            return fail("submit", {"reason": "no submit ref"})
        r = bsk(["click", submit_ref] + base + ["--json"])
        if "code" in r:
            return fail("click 交卷", r)

        # 确认弹窗可能晚一个 observation 才出现
        for _ in range(5):
            vom = sync(args.scope).get("vom", "")
            _, _, items = parse(vom)
            ok_ref = next((r for r, lab in items if lab == "确定"), None)
            if ok_ref:
                break
        if not ok_ref:
            return fail("submit", {"reason": "no confirm ref", "vom": vom[:2000]})
        r = bsk(["click", ok_ref] + base + ["--json"])
        # 文档替换常导致 cdp_failed / effect_state=unknown —— 不要重放
        if "code" in r:
            print(f"注意：确认点击返回 {r.get('code')}（可能已生效），不重放。", file=sys.stderr)
        for _ in range(5):
            vom = sync(args.scope).get("vom", "")
            if "交卷成功" in vom:
                break
        print("交卷结果：")
        for line in vom.splitlines():
            if any(k in line for k in ("交卷成功", "提交时间", "考试用时", "提交方式", "姓名", "学号")):
                print(line)
        return 0 if "交卷成功" in vom else 1


if __name__ == "__main__":
    sys.exit(main())
