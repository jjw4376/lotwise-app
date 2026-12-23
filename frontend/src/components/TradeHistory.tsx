import { useState } from "react";
import { api, ApiError, type Trade } from "../api";
import { direction, formatDate, formatQty, formatSignedWon, formatWon, splitLabel } from "../format";

interface Props {
  assetId: number;
  trades: Trade[];
  onChanged: () => void;
  readOnly?: boolean;
}

const RECENT = 5;

/** 거래 원장. 취소해도 지우지 않고 줄을 그어 남긴다. 분할·병합도 한 줄로 보여준다. */
export function TradeHistory({ assetId, trades, onChanged, readOnly = false }: Props) {
  const [confirming, setConfirming] = useState<number | null>(null);
  const [error, setError] = useState("");
  const [showAll, setShowAll] = useState(false);
  const ordered = [...trades].sort((a, b) =>
    b.settle_date.localeCompare(a.settle_date) || b.id - a.id,
  );

  async function cancel(id: number) {
    setError("");
    try {
      await api.cancelTrade(assetId, id);
      setConfirming(null);
      onChanged();
    } catch (e) {
      setConfirming(null);
      setError(e instanceof ApiError ? e.message : "취소하지 못했습니다.");
    }
  }

  if (trades.length === 0) {
    return <p className="empty">아직 기록된 거래가 없습니다.</p>;
  }

  return (
    <>
      {error && <p className="error" role="alert">{error}</p>}
      <ul className="ledger">
        {(showAll ? ordered : ordered.slice(0, RECENT)).map((t) => {
          const cancelled = t.status === "cancelled";
          const split = t.side === "SPLIT" && t.split_from && t.split_to;
          return (
            <li key={t.id} className={cancelled ? "cancelled" : ""}>
              <span className="when">{formatDate(t.settle_date)}</span>
              {split ? (
                <>
                  <span className="what">
                    <span className="side-split">{splitLabel(t.split_from!, t.split_to!)}</span>{" "}
                    {formatQty(t.split_from)} → {formatQty(t.split_to)}
                  </span>
                  <span className="amt num">
                    {!cancelled && t.held_before != null && t.held_after != null
                      ? `${formatQty(t.held_before)} → ${formatQty(t.held_after)}` : ""}
                  </span>
                </>
              ) : (
                <>
                  <span className="what">
                    <span className={t.side === "BUY" ? "side-buy" : "side-sell"}>
                      {t.side === "BUY" ? "매수" : "매도"}
                    </span>{" "}
                    {formatQty(t.quantity)}
                  </span>
                  <span className="amt">{formatWon(t.settled_krw)}</span>
                </>
              )}
              <span className="sub">
                {cancelled && (split && t.action_id ? "반영 안 함" : "취소됨")}
                {cancelled && t.side === "SELL" && t.realized_krw !== null && " · "}
                {split && !cancelled && "보유 수량만 바뀌고 원가는 그대로 · "}
                {t.side === "SELL" && t.realized_krw !== null && (
                  <>
                    고른 매수분 기준{" "}
                    <span className={direction(t.realized_krw)}>{formatSignedWon(t.realized_krw)}</span>
                    {!cancelled && !readOnly && " · "}
                  </>
                )}
                {!cancelled && !readOnly &&
                  (confirming === t.id ? (
                    <>
                      정말 취소할까요?{" "}
                      <button type="button" className="linklike" onClick={() => cancel(t.id)}>거래 취소</button>{" "}
                      <button type="button" className="linklike" onClick={() => setConfirming(null)}>그대로 두기</button>
                    </>
                  ) : (
                    <button type="button" className="linklike" onClick={() => setConfirming(t.id)}>취소</button>
                  ))}
              </span>
            </li>
          );
        })}
      </ul>
      {ordered.length > RECENT && (
        <button type="button" className="btn ghost more" onClick={() => setShowAll((v) => !v)}>
          {showAll ? "최근 거래만 보기" : `전체 ${ordered.length}건 보기`}
        </button>
      )}
    </>
  );
}
