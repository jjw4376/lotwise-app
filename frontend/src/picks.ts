// 매도할 매수분 선택 상태: { lot_id: 수량 }
export type Picks = Record<number, number>;

export function picksToList(picks: Picks) {
  return Object.entries(picks)
    .filter(([, q]) => q > 0)
    .map(([id, q]) => ({ lot_id: Number(id), quantity: q }));
}

export function pickedTotal(picks: Picks): number {
  return Object.values(picks).reduce((a, b) => a + b, 0);
}
