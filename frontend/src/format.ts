// 숫자 표시 규칙. 한국 증권 앱 관례: 상승 빨강, 하락 파랑.

const won = new Intl.NumberFormat("ko-KR", { maximumFractionDigits: 0 });
const pct = new Intl.NumberFormat("ko-KR", { minimumFractionDigits: 1, maximumFractionDigits: 1 });

export function toNum(v: string | number | null | undefined): number {
  if (v === null || v === undefined || v === "") return 0;
  return typeof v === "number" ? v : Number(v);
}

/** 1234567.8 → "1,234,568원" */
export function formatWon(v: string | number | null | undefined): string {
  return `${won.format(Math.round(toNum(v)))}원`;
}

/** 부호를 붙인 금액: +29,420원 / −47,601원 */
export function formatSignedWon(v: string | number | null | undefined): string {
  const n = Math.round(toNum(v));
  if (n === 0) return "0원";
  return `${n > 0 ? "+" : "−"}${won.format(Math.abs(n))}원`;
}

/** 부호를 붙인 퍼센트: +12.4% / −15.8% */
export function formatSignedPct(v: string | number | null | undefined): string {
  const n = toNum(v);
  if (Math.abs(n) < 0.05) return "0.0%";
  return `${n > 0 ? "+" : "−"}${pct.format(Math.abs(n))}%`;
}

export type Direction = "rise" | "fall" | "flat";

export function direction(v: string | number | null | undefined): Direction {
  const n = Math.round(toNum(v));
  return n > 0 ? "rise" : n < 0 ? "fall" : "flat";
}

/** "2026-05-11" → "5월 11일" (올해) / "2025년 5월 11일" */
export function formatDate(iso: string, thisYear = new Date().getFullYear()): string {
  const [y, m, d] = iso.split("-").map(Number);
  return y === thisYear ? `${m}월 ${d}일` : `${y}년 ${m}월 ${d}일`;
}

export function today(): string {
  const d = new Date();
  const off = d.getTimezoneOffset() * 60000;
  return new Date(d.getTime() - off).toISOString().slice(0, 10);
}

/** 입력창의 "81,600" 같은 값을 숫자 문자열로 */
export function cleanNumber(input: string): string {
  // 숫자와 첫 소수점만 남긴다. "1.2.3"처럼 서버가 읽지 못하는 값이 나가지 않게
  const s = input.replace(/[^\d.]/g, "");
  const dot = s.indexOf(".");
  return dot < 0 ? s : s.slice(0, dot + 1) + s.slice(dot + 1).replace(/\./g, "");
}

const qty = new Intl.NumberFormat("ko-KR", { maximumFractionDigits: 6 });

/** 수량은 소수 6자리까지 쓴다 (소수점 거래, 병합 뒤 자투리). 더하고 뺀 뒤 0.1+0.2 같은 오차를 없앤다. */
export function roundQty(n: number): number {
  return Math.round(n * 1e6) / 1e6;
}

/** 3 → "3주", 2.5 → "2.5주", 1234.333333 → "1,234.333333주" */
export function formatQty(v: string | number | null | undefined): string {
  return `${qty.format(roundQty(toNum(v)))}주`;
}

/** 분할·병합 이름: 1주 → 2주는 분할, 10주 → 1주는 병합 */
export function splitLabel(from: number, to: number): string {
  return to > from ? "분할" : "병합";
}

/** 수량 칸: 숫자와 소수점 하나, 소수 여섯째 자리까지만 남긴다. */
export function cleanQuantity(input: string): string {
  const s = cleanNumber(input);
  const dot = s.indexOf(".");
  return dot < 0 ? s : s.slice(0, dot + 7);
}

/** 주식 수처럼 정수만 받는 칸. 소수점 뒤는 버리고 숫자만 남긴다 ("1.5" → "1", 15가 되지 않게). */
export function cleanInteger(input: string): string {
  return input.split(".")[0].replace(/\D/g, "");
}

/** 0보다 큰 금액이면 그대로, 아니면 빈 값 (현재가 0은 '입력 안 함'으로 본다). */
export function positiveOrEmpty(v: string | null | undefined): string {
  return v && Number(v) > 0 ? v : "";
}

/**
 * 가격 사다리의 가로 범위: 모든 LOT 단가와 현재가를 담고 양쪽에 여유를 둔다.
 */
export function ladderRange(costs: number[], price: number | null): [number, number] {
  const values = price ? [...costs, price] : costs;
  if (values.length === 0) return [0, 1];
  const lo = Math.min(...values);
  const hi = Math.max(...values);
  const pad = Math.max((hi - lo) * 0.08, hi * 0.02, 1);
  return [lo - pad, hi + pad];
}

export function position(value: number, [lo, hi]: [number, number]): number {
  return ((value - lo) / (hi - lo)) * 100;
}
