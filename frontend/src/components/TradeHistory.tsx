import { useState } from "react";
import { api, ApiError, type Trade } from "../api";
import { direction, formatDate, formatSignedWon, formatWon } from "../format";

interface Props {
  assetId: number;
  trades: Trade[];
  onChanged: () => void;
  readOnly?: boolean;
}

const RECENT = 5;

/** 거래 원장. 취소해도 지우지 않고 줄을 그어 남긴다. */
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
          return (
            <li key={t.id} className={cancelled ? "cancelled" : ""}>
              <span className="when">{formatDate(t.settle_date)}</span>
              <span className="what">
                <span className={t.side === "BUY" ? "side-buy" : "side-sell"}>
                  {t.side === "BUY" ? "매수" : "매도"}
                </span>{" "}
                {t.quantity}주
              </span>
              <span className="amt">{formatWon(t.settled_krw)}</span>
              <span className="sub">
                {cancelled && "취소됨 · "}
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
