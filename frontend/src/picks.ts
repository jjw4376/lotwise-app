import { roundQty } from "./format";

// 매도할 매수분 선택 상태: { lot_id: 수량 }
export type Picks = Record<number, number>;

export function picksToList(picks: Picks) {
  return Object.entries(picks)
    .filter(([, q]) => q > 0)
    .map(([id, q]) => ({ lot_id: Number(id), quantity: q }));
}

export function pickedTotal(picks: Picks): number {
  return roundQty(Object.values(picks).reduce((a, b) => a + b, 0));
}

/** 1주 더하기: 남은 수량이 1주보다 적게 남았으면 남은 만큼만 (예: 2 → 2.5). */
export function stepUp(q: number, remaining: number): number {
  return roundQty(Math.min(q + 1, remaining));
}

/** 1주 빼기: 자투리가 있으면 자투리를 먼저 뺀다 (예: 2.5 → 2 → 1). */
export function stepDown(q: number): number {
  const whole = Math.floor(roundQty(q));
  return Math.max(0, roundQty(q) > whole ? whole : whole - 1);
}
