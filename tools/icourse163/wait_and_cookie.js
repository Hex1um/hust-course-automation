// 可取消的等待工具 + icourse163 CSRF 提取
// 提炼自 ginnnnnnncc/GinsMooc（extension/src/plugins/tool.ts），原项目未标注许可证，此处仅借鉴算法思路并重写
// 用途：页面异步注入轮询、参数提取；配合 docs/11-ginsmooc-icourse163-quiz.md 使用

/** 可取消的 sleep：signal 取消时立即 reject，避免页面导航后在途操作继续跑 */
export function sleep(ms, signal) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new Error("操作已取消"));
      return;
    }
    const abort = () => {
      clearTimeout(timer);
      reject(new Error("操作已取消"));
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", abort);
      resolve();
    }, ms);
    signal?.addEventListener("abort", abort, { once: true });
  });
}

/** 轮询等待条件成立，带超时与取消；默认 15s 超时、100ms 间隔 */
export async function waitFor(checker, signal, timeoutMs = 15000) {
  const deadline = Date.now() + timeoutMs;
  while (!checker()) {
    if (Date.now() >= deadline) throw new Error("等待页面超时，请重试");
    await sleep(100, signal);
  }
  if (signal?.aborted) throw new Error("操作已取消");
}

/** 从 URL 取参数：icourse163 的 hash 路由会把参数放在 hash 的 query 里，故两处都查 */
export function getUrlParam(key) {
  return (
    new URLSearchParams(location.search).get(key) ||
    new URLSearchParams(location.hash.split("?")[1] || "").get(key)
  );
}

/** 从 cookie 串取 icourse163 同站 CSRF（NTESSTUDYSI），带严格格式校验 */
export function csrfFromCookie(cookie) {
  const token = cookie
    .split(";")
    .map((part) => part.trim())
    .find((part) => part.startsWith("NTESSTUDYSI="))
    ?.slice("NTESSTUDYSI=".length);
  if (!token || !/^[a-zA-Z0-9_-]{1,512}$/.test(token))
    throw new Error("缺少同站 CSRF 信息，请确认已登录；不会发送凭据到第三方");
  return token;
}

// 在 bsk evaluate 里可直接内联下面这段（IIFE 形式，无 import）：
// const getParam = (k) => new URLSearchParams(location.search).get(k) || new URLSearchParams(location.hash.split('?')[1]||'').get(k);
// const csrf = document.cookie.split(';').map(s=>s.trim()).find(s=>s.startsWith('NTESSTUDYSI='))?.slice(12);
