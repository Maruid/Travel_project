// 숫자 키패드 규칙: + − 계산식 · 계산 이력 (화면 코드와 분리해 테스트)

const MAX_DIGITS = 12;
const MAX_EXPR = 120;      // 계산식 전체 길이
export const HISTORY_MAX = 30;

export const fmtNum = (v) => Number(v).toLocaleString('ko-KR', { maximumFractionDigits: 2 });

// 키 입력 → 새 문자열 (숫자 문자열, 소수점 최대 2자리)
export function pressKey(cur, key, { dec = false } = {}) {
  let s = cur === '0' ? '' : cur;
  if (key === 'back') return s.slice(0, -1);
  if (key === '.') {
    if (!dec || s.includes('.')) return cur;
    return (s || '0') + '.';
  }
  if (!/^0+$/.test(key) && !/^\d$/.test(key)) return cur;
  if (!s && /^0+$/.test(key)) return '0';
  const [i, f] = (s + key).split('.');
  if (f != null && f.length > 2) return cur;
  if (i.length > MAX_DIGITS) return cur;
  return s + key;
}

// ---------- + − 계산식 ----------
//  식은 "1200+350-100" 같은 문자열. 맨 앞 "-"는 결과가 음수일 때만 생김
const OP_END = /[+-]$/;
const splitLast = (e) => {
  const i = Math.max(e.lastIndexOf('+'), e.lastIndexOf('-'));
  return i < 0 ? ['', e] : [e.slice(0, i + 1), e.slice(i + 1)];
};
export const trimExpr = (e) => String(e).replace(/[+-]+$/, '').replace(/\.(?=$|[+-])/g, '');
export const hasOp = (e) => /\d\.?[+-]/.test(e);
export const numToExpr = (n) => (Number(n) ? String(Math.round(Number(n) * 100) / 100) : '');

// 합계 (소수 오차가 없도록 1/100 단위 정수로 더함)
export function evalExpr(expr) {
  let sum = 0;
  for (const t of trimExpr(expr).match(/[+-]?[\d.]+/g) || []) sum += Math.round((Number(t) || 0) * 100);
  return sum / 100;
}

// 키 입력 → 새 식. "=" 은 합계 하나로 바꿈
export function pressExpr(expr, key, opts) {
  if (key === 'back') {
    const s = expr.slice(0, -1);
    return s === '-' ? '' : s;
  }
  if (key === '=') return numToExpr(evalExpr(expr));
  if (key === '+' || key === '-') {
    const base = trimExpr(expr);
    return base && base.length < MAX_EXPR ? base + key : expr;
  }
  if (expr.length >= MAX_EXPR) return expr;
  const [head, term] = splitLast(expr);
  return head + pressKey(term, key, opts);
}

// 지폐 칩: 연산자 뒤면 그 항으로 (− 뒤면 빼기), 아니면 더하기
export function addAmount(expr, v) {
  if (OP_END.test(expr)) return expr + v;
  if (!expr || expr === '0') return String(v);
  return `${trimExpr(expr)}+${v}`;
}

// 직접 치거나 붙여넣은 글 → 식 (쉼표 · 공백 · 다른 글자는 버림)
export function cleanExpr(text) {
  let e = '';
  for (const c of String(text).replace(/[−–]/g, '-')) if (/[\d.+-]/.test(c)) e = pressExpr(e, c, { dec: true });
  return e;
}

// 식 → 보여줄 글. spaced: "1,200 + 350 − 100", 아니면 입력 칸용 "1,200+350−100"
export function exprText(expr, spaced = true) {
  return (String(expr).match(/[+-]|[\d.]+/g) || []).map((t, i) => {
    if (t === '+' || t === '-') {
      const op = t === '-' ? '−' : '+';
      return spaced && i ? ` ${op} ` : op;
    }
    const [int, frac] = t.split('.');
    return `${Number(int || 0).toLocaleString('ko-KR')}${frac != null ? `.${frac}` : ''}`;
  }).join('');
}

// ---------- 계산 이력 ----------
//  entry: { expr, from, to, result, out, at }  — out 은 그때 환율로 환산한 값
export function addHistory(list, entry) {
  const expr = trimExpr(entry.expr);
  if (!expr || !evalExpr(expr)) return list;
  const top = list[0];
  if (top && top.expr === expr && top.from === entry.from && top.to === entry.to && top.out === entry.out) return list;
  return [{ ...entry, expr }, ...list].slice(0, HISTORY_MAX);
}
