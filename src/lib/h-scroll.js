// =====================================================================
// 마우스로 가로 줄 넘기기 (날짜 줄 · 칩 줄: .overflow-x-auto.no-scrollbar)
//   휠을 돌리면 옆으로, 잡고 끌면 따라옴. 터치는 브라우저 기본 동작 그대로
// =====================================================================
const STRIP = '.overflow-x-auto.no-scrollbar';
const stripOf = (target) => {
  const el = target?.closest?.(STRIP);
  return el && el.scrollWidth > el.clientWidth ? el : null;
};

export function initHScroll() {
  document.addEventListener('wheel', (e) => {
    if (e.defaultPrevented || e.ctrlKey || Math.abs(e.deltaX) > Math.abs(e.deltaY)) return;
    const el = stripOf(e.target);
    if (!el) return;
    const d = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY;
    const max = el.scrollWidth - el.clientWidth;
    if ((d < 0 && el.scrollLeft <= 0) || (d > 0 && el.scrollLeft >= max - 1)) return;   // 끝이면 화면 스크롤에 맡김
    e.preventDefault();
    el.scrollLeft += d;
  }, { passive: false });

  let drag = null;
  document.addEventListener('pointerdown', (e) => {
    if (e.pointerType !== 'mouse' || e.button !== 0 || e.target.closest('input, textarea, select')) return;
    const el = stripOf(e.target);
    if (el) drag = { el, x: e.clientX, left: el.scrollLeft, moved: false };
  });
  document.addEventListener('pointermove', (e) => {
    if (!drag) return;
    const dx = e.clientX - drag.x;
    if (!drag.moved && Math.abs(dx) < 6) return;
    drag.moved = true;
    document.body.style.userSelect = 'none';
    drag.el.scrollLeft = drag.left - dx;
  });
  const end = () => {
    if (drag?.moved) {
      document.body.style.userSelect = '';
      // 끌고 놓은 자리의 칩이 눌리지 않게 이어지는 click 한 번만 막음
      const block = (ev) => { ev.stopPropagation(); ev.preventDefault(); };
      window.addEventListener('click', block, { capture: true, once: true });
      setTimeout(() => window.removeEventListener('click', block, { capture: true }), 0);
    }
    drag = null;
  };
  document.addEventListener('pointerup', end);
  document.addEventListener('pointercancel', end);
  document.addEventListener('dragstart', (e) => { if (e.target.closest?.(STRIP)) e.preventDefault(); });
}
