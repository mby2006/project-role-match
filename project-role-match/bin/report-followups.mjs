// 追问树按「父节点后面紧跟子节点」的顺序展开。
// 输入里 parentFollowup 只保证指向更早的一条追问，数组顺序不一定就是树的顺序；
// 渲染前统一重排成先序遍历，〔n〕仍用输入里的原始序号，和讲稿里的〔追问N〕对得上。

export function orderFollowups(followups = []) {
  if (!followups.length) return [];
  const children = new Map();
  const roots = [];
  followups.forEach((followup, index) => {
    const parent = followup.parentFollowup;
    if (Number.isSafeInteger(parent) && parent >= 0 && parent < index) {
      const list = children.get(parent) ?? [];
      list.push(index);
      children.set(parent, list);
    } else {
      roots.push(index);
    }
  });
  const ordered = [];
  const walk = (index) => {
    ordered.push({ ...followups[index], index, depth: followups[index].depth ?? 1 });
    for (const child of children.get(index) ?? []) walk(child);
  };
  for (const root of roots) walk(root);
  // 数据异常（成环等）时兜底：没被访问到的条目按原顺序补在最后，宁可顺序难看也不丢题。
  if (ordered.length !== followups.length) {
    const seen = new Set(ordered.map(({ index }) => index));
    followups.forEach((followup, index) => {
      if (!seen.has(index)) ordered.push({ ...followup, index, depth: followup.depth ?? 1 });
    });
  }
  return ordered;
}
