import type { Lot } from "../api";
import { formatDate, formatWon } from "../format";
import type { Picks } from "../picks";

interface Props {
  lots: Lot[];
  picks: Picks;
  onChange: (next: Picks) => void;
}

/** 매수분마다 팔 수량을 고른다. */
export function LotPicker({ lots, picks, onChange }: Props) {
  const set = (id: number, q: number) => onChange({ ...picks, [id]: q });
  return (
    <div className="pick-list">
      {lots.map((lot) => {
        const q = picks[lot.id] ?? 0;
        return (
          <div key={lot.id} className={`pick${q > 0 ? " on" : ""}`}>
            <span>
              {formatDate(lot.acquired)} 매수 · 단가 <span className="num">{formatWon(lot.unit_cost_krw)}</span>
              <br />
              <span className="muted">보유 {lot.remaining_qty}주</span>
            </span>
            <span className="stepper">
              <button type="button" aria-label="1주 빼기" disabled={q === 0} onClick={() => set(lot.id, q - 1)}>−</button>
              <output className="num" aria-label="팔 수량">{q}</output>
              <button type="button" aria-label="1주 더하기" disabled={q >= lot.remaining_qty} onClick={() => set(lot.id, q + 1)}>+</button>
            </span>
          </div>
        );
      })}
    </div>
  );
}
