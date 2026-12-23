import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { api, ApiError, type Asset } from "../api";

interface Props {
  asset: Asset;
  tradeCount: number;
  onSaved: () => void;
}

/** 종목 이름·티커 수정과 종목 삭제. 삭제는 티커를 직접 입력해야 진행된다. */
export function AssetSettings({ asset, tradeCount, onSaved }: Props) {
  const navigate = useNavigate();
  const [ticker, setTicker] = useState(asset.ticker);
  const [name, setName] = useState(asset.name);
  const [confirmText, setConfirmText] = useState("");
  const [deleting, setDeleting] = useState(false);
  const [msg, setMsg] = useState("");
  const [error, setError] = useState("");

  const changed = ticker.trim().toUpperCase() !== asset.ticker || name.trim() !== asset.name;

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setMsg("");
    try {
      await api.updateAsset(asset.id, { ticker: ticker.trim(), name: name.trim() });
      setMsg("저장했습니다.");
      onSaved();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "저장하지 못했습니다.");
    }
  }

  async function remove() {
    setError("");
    try {
      await api.deleteAsset(asset.id);
      navigate("/");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "삭제하지 못했습니다.");
    }
  }

  return (
    <div className="settings">
      <form onSubmit={save}>
        <div className="row2">
          <div className="field">
            <label htmlFor="set-ticker">티커</label>
            <input id="set-ticker" value={ticker} onChange={(e) => setTicker(e.target.value)} />
          </div>
          <div className="field">
            <label htmlFor="set-name">이름</label>
            <input id="set-name" value={name} onChange={(e) => setName(e.target.value)} />
          </div>
        </div>
        <button className="btn ghost" type="submit" disabled={!changed || !ticker.trim() || !name.trim()}>
          변경 저장
        </button>
        {msg && <span className="done" role="status"> {msg}</span>}
      </form>

      <div className="danger">
        {!deleting ? (
          <button type="button" className="btn ghost danger-btn" onClick={() => setDeleting(true)}>
            종목 삭제
          </button>
        ) : (
          <>
            <p>
              <b>{asset.ticker}</b> 종목과 거래 기록 {tradeCount}건을 모두 지웁니다. 되돌릴 수 없습니다.
              계속하려면 아래 칸에 티커(<b>{asset.ticker}</b>)를 그대로 입력하세요.
            </p>
            <div className="field">
              <label htmlFor="confirm-del" className="sr-only">삭제할 티커 입력</label>
              <input
                id="confirm-del"
                autoComplete="off"
                value={confirmText}
                placeholder={asset.ticker}
                onChange={(e) => setConfirmText(e.target.value)}
              />
            </div>
            <span className="danger-actions">
              <button
                type="button"
                className="btn danger-solid"
                disabled={confirmText.trim().toUpperCase() !== asset.ticker}
                onClick={remove}
              >
                삭제
              </button>
              <button type="button" className="btn ghost" onClick={() => { setDeleting(false); setConfirmText(""); }}>
                그대로 두기
              </button>
            </span>
          </>
        )}
      </div>
      {error && <p className="error" role="alert">{error}</p>}
    </div>
  );
}
