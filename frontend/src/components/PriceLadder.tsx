import type { Lot } from "../api";
import {
  direction, formatDate, formatSignedPct, formatSignedWon, formatWon, ladderRange, position,
  formatQty, toNum,
} from "../format";
import type { Picks } from "../picks";
import type { LadderSort } from "../settings";

interface Props {
  lots: Lot[];
  price: number | null;
  picks: Picks;
  onToggle: (lotId: number) => void;
  sort?: LadderSort;
}

// 막대 칸의 너비 = 전체 - 숫자 칸(104px) - 간격(12px)
const at = (pct: number) => `calc((100% - var(--nums) - var(--gap)) * ${pct / 100})`;

/**
 * 매수분마다 "내 단가 → 현재가" 막대를 그린다.
 * 같은 종목 안에서 어떤 매수분은 양전(빨강), 어떤 매수분은 음전(파랑)인지 한눈에 보인다.
 */
export function PriceLadder({ lots, price, picks, onToggle, sort = "cost" }: Props) {
  if (lots.length === 0) {
    return <p className="empty">보유 중인 매수분이 없습니다. '거래' 탭에서 거래내역서를 올리거나 매수를 직접 기록하세요.</p>;
  }
  // 정렬은 보여주는 순서만 바꾼다 (계산 아님)
  const sorted = [...lots].sort((a, b) =>
    sort === "date"
      ? a.acquired.localeCompare(b.acquired) || a.id - b.id
      : toNum(b.unit_cost_krw) - toNum(a.unit_cost_krw));
  const range = ladderRange(sorted.map((l) => toNum(l.unit_cost_krw)), price);
  const pricePos = price ? position(price, range) : null;
  const rising = sorted.filter((l) => l.state === "양전").length;
  const falling = sorted.filter((l) => l.state === "음전").length;
  const edge = pricePos === null ? "" : pricePos > 75 ? " near-right" : pricePos < 25 ? " near-left" : "";

  return (
    <>
      <div className="ladder" role="group" aria-label="매수분별 단가와 현재가">
        {pricePos !== null && (
          <div className={`ladder-axis${edge}`} style={{ left: at(pricePos) }} aria-hidden>
            <span className="num">현재가 {formatWon(price)}</span>
          </div>
        )}
        {sorted.map((lot) => {
          const cost = toNum(lot.unit_cost_krw);
          const costPos = position(cost, range);
          const dir = price ? direction(lot.unrealized_krw) : "flat";
          const left = pricePos === null ? costPos : Math.min(costPos, pricePos);
          const width = pricePos === null ? 0 : Math.abs(pricePos - costPos);
          const picked = picks[lot.id] ?? 0;
          return (
            <button
              type="button"
              key={lot.id}
              className={`rung ${dir}${picked ? " selected" : ""}`}
              aria-pressed={picked > 0}
              onClick={() => onToggle(lot.id)}
              title="눌러서 미리 계산에 담기"
            >
              <span className="rung-head">
                <b>{formatDate(lot.acquired)}</b> 매수 · {formatQty(lot.remaining_qty)}
                {lot.remaining_qty !== lot.original_qty && ` (처음 ${formatQty(lot.original_qty)})`}
                {" · "}<span className="num">단가 {formatWon(cost)}</span>
                {picked > 0 && <span className="picked">{formatQty(picked)} 담음</span>}
              </span>
              <span className="rung-track" aria-hidden>
                <span className="rung-bar" style={{ left: `${left}%`, width: `${width}%` }} />
                <span className="rung-cost" style={{ left: `${costPos}%` }} />
                {pricePos !== null && <span className="rung-now" style={{ left: `${pricePos}%` }} />}
              </span>
              <span className="rung-nums num">
                {price !== null ? (
                  <>
                    <span className={`pct ${dir}`}>{formatSignedPct(lot.return_pct)}</span>
                    <span className={`won ${dir}`}>{formatSignedWon(lot.unrealized_krw)}</span>
                  </>
                ) : (
                  <span className="won muted">현재가 필요</span>
                )}
              </span>
            </button>
          );
        })}
      </div>
      <p className="ladder-legend">
        {price !== null ? (
          <>
            <span><i style={{ background: "var(--rise)" }} />이익 {rising}개</span>
            <span><i style={{ background: "var(--fall)" }} />손실 {falling}개</span>
            <span>가는 세로선은 현재가, 굵은 눈금은 내 단가</span>
          </>
        ) : (
          <span>현재가를 입력하면 매수분마다 이익·손실이 표시됩니다.</span>
        )}
      </p>
    </>
  );
}
