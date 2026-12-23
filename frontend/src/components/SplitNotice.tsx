import { useState } from "react";
import { api, ApiError, type PendingAction } from "../api";
import { formatDate, formatQty, splitLabel } from "../format";

interface Props {
  assetId: number;
  actions: PendingAction[];
  onChanged: () => void;
}

/**
 * 운영자가 확인한 분할·병합 중 이 종목 원장에 아직 넣지 않은 것을 알린다.
 * 반영은 사용자가 고른다. 반영하지 않기로 하면 취소 상태 기록으로 남겨 다시 묻지 않는다.
 */
export function SplitNotice({ assetId, actions, onChanged }: Props) {
  const [busy, setBusy] = useState<string | null>(null);
  const [declining, setDeclining] = useState<string | null>(null);
  const [error, setError] = useState("");

  async function record(a: PendingAction, apply: boolean) {
    setBusy(a.id);
    setError("");
    try {
      await api.recordTrade(assetId, {
        side: "SPLIT", settle_date: a.effective_date, split_from: a.split_from, split_to: a.split_to,
        action_id: a.id, status: apply ? "active" : "cancelled",
      });
      setDeclining(null);
      onChanged();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "기록하지 못했습니다. 잠시 뒤 다시 시도하세요.");
    } finally {
      setBusy(null);
    }
  }

  if (actions.length === 0) return null;
  return (
    <>
      {actions.map((a) => {
        const kind = splitLabel(a.split_from, a.split_to);
        const fraction = a.held_after % 1 !== 0;
        return (
          <section key={a.id} className="panel split-notice" aria-label={`주식 ${kind} 안내`}>
            <h2>주식 {kind} 반영이 필요합니다</h2>
            <p>
              {a.ticker} 종목은 {formatDate(a.effective_date)}부터 {formatQty(a.split_from)}가{" "}
              {formatQty(a.split_to)}로 {kind}됐습니다. 반영하면 보유 수량이{" "}
              <b className="num">{formatQty(a.held_before)} → {formatQty(a.held_after)}</b>로 바뀝니다.
            </p>
            <p className="help">
              매수분 원가는 그대로이고 1주당 단가만 바뀝니다.
              {fraction && " 1주가 안 되는 자투리도 그대로 남깁니다. 증권사가 자투리를 돈으로 정산했다면 그 수량을 매도로 기록하세요."}
            </p>
            <p className="help muted">확인한 곳: {a.source}</p>
            {declining === a.id ? (
              <p className="confirm-line">
                반영하지 않으면 이 안내를 다시 보여주지 않습니다. 나중에 '직접 입력'의 분할·병합에서 넣을 수 있습니다.{" "}
                <button type="button" className="linklike" disabled={busy !== null} onClick={() => record(a, false)}>반영하지 않기</button>{" "}
                <button type="button" className="linklike" onClick={() => setDeclining(null)}>돌아가기</button>
              </p>
            ) : (
              <div className="btn-row">
                <button type="button" className="btn" disabled={busy !== null} onClick={() => record(a, true)}>
                  {busy === a.id ? "반영 중" : `${kind} 반영하기`}
                </button>
                <button type="button" className="btn ghost" disabled={busy !== null} onClick={() => setDeclining(a.id)}>
                  반영하지 않기
                </button>
              </div>
            )}
          </section>
        );
      })}
      {error && <p className="error" role="alert">{error}</p>}
    </>
  );
}
