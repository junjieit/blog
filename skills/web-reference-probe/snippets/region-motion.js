// 用法：把 REGION 改成截图里目标区域的视口坐标，作为 cdp_probe.mjs 的第 4 个参数。
// 返回区域内：带背景色的“条”元素（深度条、进度条等）及其 CSS transition / animation，
// 以及 WATCH_MS 内区域里文字和样式各变化了多少次、按批次算的更新间隔。只读。
(async () => {
  const REGION = { left: 1000, top: 160, right: 1300, bottom: 670 };
  const WATCH_MS = 10000;
  const inside = (el) => {
    const r = el.getBoundingClientRect();
    return r.height > 0 && r.left >= REGION.left && r.right <= REGION.right && r.top >= REGION.top && r.bottom <= REGION.bottom;
  };
  const all = [...document.querySelectorAll('div,span')].filter(inside);
  const bars = all.filter((el) => getComputedStyle(el).backgroundColor !== 'rgba(0, 0, 0, 0)' && el.children.length === 0 && !el.textContent.trim());
  const describe = (el) => {
    const c = getComputedStyle(el), r = el.getBoundingClientRect();
    return { tag: el.tagName, cls: String(el.className).slice(0, 120), style: el.getAttribute('style'),
      transition: c.transition, animation: `${c.animationName} ${c.animationDuration}`,
      transform: c.transform, bg: c.backgroundColor, rect: [r.x, r.y, r.width, r.height].map(Math.round) };
  };
  const watched = new Set(bars);
  let barChanges = 0, textChanges = 0;
  const batches = [];
  const observer = new MutationObserver((records) => {
    let hit = false;
    for (const m of records) {
      if (m.type === 'attributes' && watched.has(m.target)) { barChanges++; hit = true; }
      const node = m.target.nodeType === 3 ? m.target.parentElement : m.target;
      if ((m.type === 'characterData' || m.type === 'childList') && node && inside(node)) { textChanges++; hit = true; }
    }
    if (hit) batches.push(Math.round(performance.now()));
  });
  observer.observe(document.body, { subtree: true, attributes: true, attributeFilter: ['style', 'class'], characterData: true, childList: true });
  await new Promise((resolve) => setTimeout(resolve, WATCH_MS));
  observer.disconnect();
  const gaps = batches.slice(1).map((t, i) => t - batches[i]).filter((g) => g > 20).sort((a, b) => a - b);
  return { bars: bars.length, sample: bars.slice(0, 6).map(describe), barStyleChanges: barChanges,
    textChanges, updateBatches: batches.length, batchGapMedianMs: gaps[gaps.length >> 1] ?? null };
})()
