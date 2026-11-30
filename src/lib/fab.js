// 따라오는 [+] 버튼을 보일지: 상단 버튼 줄이 헤더 위로 다 올라갔을 때 (순수 함수)
export function fabVisible({ barBottom, top = 0 }) {
  if (barBottom == null) return false;
  return barBottom <= top;
}
