// 목록(sort_order 순)에서 i 번째를 dir(-1 위 · 1 아래)로 한 칸 → 바뀌는 [id, sort_order] 목록, 못 옮기면 null
export function reorder(list, i, dir) {
  const j = i + dir;
  if (i < 0 || j < 0 || j >= list.length) return null;
  const next = [...list];
  [next[i], next[j]] = [next[j], next[i]];
  // 순서 값이 겹쳐 있어도 확실히 바뀌도록 필요한 줄만 다시 매김
  const out = [];
  let prev = -Infinity;
  next.forEach((r, k) => {
    let v = k === i ? list[i].sort_order ?? 0 : k === j ? list[j].sort_order ?? 0 : r.sort_order ?? 0;
    if (v <= prev) v = prev + 1;
    prev = v;
    if (v !== r.sort_order) out.push([r.id, v]);
  });
  return out;
}
