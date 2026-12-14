/*
 * 当前 icourse163 视频：4x + 跳到结尾，触发 finished 上报。
 *
 * bsk evaluate "$(cat tools/icourse163/video_finish.js)" --session SID --unverified --json
 *
 * 说明：
 *  - 播放器是原生 <video>，blob 源；
 *  - 实测 currentTime = duration - 2 不会被弹回，到结尾后
 *    saveMocContentLearn.rpc 会带 finished:true；
 *  - 这是异常播放轨迹，是否使用自行判断。
 */
(() => {
  const v = document.querySelector('video');
  if (!v) return { ok: false, reason: 'NO_VIDEO' };
  v.muted = true;
  v.playbackRate = 4;
  v.currentTime = Math.max(0, v.duration - 2);
  const p = v.play();
  if (p && p.catch) p.catch(() => {});
  return {
    ok: true,
    duration: v.duration,
    currentTime: v.currentTime,
    rate: v.playbackRate,
    paused: v.paused
  };
})()
