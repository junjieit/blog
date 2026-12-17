// 用法：作为 cdp_probe.mjs 的第 4 个参数。列出页面上所有带 CSS transition（时长不为 0）
// 或正在运行 animation 的可见元素，按时长分组，方便对照参考站点的动效参数。只读。
(() => {
  const rows = [];
  for (const el of document.querySelectorAll('*')) {
    const c = getComputedStyle(el);
    const r = el.getBoundingClientRect();
    if (r.width === 0 || r.height === 0) continue;
    const hasTransition = c.transitionDuration.split(',').some((d) => parseFloat(d) > 0);
    const hasAnimation = c.animationName !== 'none';
    if (!hasTransition && !hasAnimation) continue;
    rows.push({ tag: el.tagName, cls: String(el.className).slice(0, 100),
      transition: hasTransition ? `${c.transitionProperty} ${c.transitionDuration} ${c.transitionTimingFunction}` : null,
      animation: hasAnimation ? `${c.animationName} ${c.animationDuration} ${c.animationIterationCount}` : null,
      rect: [r.x, r.y, r.width, r.height].map(Math.round) });
  }
  return { count: rows.length, rows: rows.slice(0, 80) };
})()
