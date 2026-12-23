import { useRef, useState } from "react";
import { api, ApiError, type Allocation, type ImportPreview } from "../api";
import { formatDate, formatWon, formatQty } from "../format";

interface Props {
  assetId: number;
  onSaved: () => void;
}

/** 토스 거래내역서 PDF를 올려 미리 확인한 뒤, 새 거래만 한 번에 기록한다. */
export function ImportPanel({ assetId, onSaved }: Props) {
  const input = useRef<HTMLInputElement>(null);
  const [fileName, setFileName] = useState("");
  const [preview, setPreview] = useState<ImportPreview | null>(null);
  const [allocation, setAllocation] = useState<Allocation>("fifo");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState("");

  async function choose(file: File | undefined) {
    if (!file) return;
    setFileName(file.name);
    setPreview(null);
    setError("");
    setDone("");
    setBusy(true);
    try {
      setPreview(await api.importPreview(assetId, file));
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "파일을 읽지 못했습니다.");
    } finally {
      setBusy(false);
      if (input.current) input.current.value = ""; // 같은 파일을 다시 골라도 동작하게
    }
  }

  async function apply() {
    if (!preview) return;
    setBusy(true);
    setError("");
    try {
      const r = await api.importApply(assetId, {
        rows: preview.rows.filter((row) => row.status === "new"),
        allocation,
        isin: preview.isin,
      });
      setDone(
        `${r.added}건을 기록했습니다.` +
          (r.skipped_duplicates ? ` 이미 있던 ${r.skipped_duplicates}건은 건너뛰었습니다.` : "") +
          ` 현재 보유 ${formatQty(r.held_qty)}.`,
      );
      setPreview(null);
      setFileName("");
      onSaved();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "기록하지 못했습니다.");
    } finally {
      setBusy(false);
    }
  }

  const hasNewSell = preview?.rows.some((r) => r.status === "new" && r.side === "SELL");

  return (
    <div className="panel">
      <h2>거래내역서 올리기</h2>
      <p className="lead">
        토스증권 앱의 거래내역서(해외주식, 종목 하나 선택) PDF를 올리면 거래가 한 번에 들어갑니다.
        파일은 저장하지 않고 거래 줄만 읽습니다.
      </p>

      <input
        ref={input}
        id="statement"
        type="file"
        accept="application/pdf,.pdf"
        className="sr-only"
        onChange={(e) => choose(e.target.files?.[0])}
      />
      <label htmlFor="statement" className={`btn file-btn${busy ? " disabled" : ""}`}>
        {busy && !preview ? "읽는 중" : fileName ? "다른 파일 고르기" : "PDF 파일 고르기"}
      </label>
      {fileName && <p className="done">{fileName}</p>}
      {error && <p className="error" role="alert">{error}</p>}
      {done && <p className="done" role="status">{done}</p>}

      {preview && (
        <div className="result" aria-live="polite">
          <p className="import-sum">
            <b>{preview.name}</b>
            <br />
            <span className="muted">
              {preview.period_start && preview.period_end &&
                `${formatDate(preview.period_start, 0)} ~ ${formatDate(preview.period_end, 0)} · `}
              새 거래 {preview.new_count}건 · 이미 있는 거래 {preview.duplicate_count}건
            </span>
          </p>

          {preview.warnings.map((w) => <p key={w} className="gap-callout">{w}</p>)}
          {preview.problem && <p className="error" role="alert">{preview.problem}</p>}

          <ul className="import-rows">
            {preview.rows.map((r, i) => (
              <li key={i} className={r.status === "duplicate" ? "dup" : ""}>
                <span className="when">{formatDate(r.settle_date)}</span>
                <span>
                  <span className={r.side === "BUY" ? "side-buy" : "side-sell"}>
                    {r.side === "BUY" ? "매수" : "매도"}
                  </span>{" "}
                  {formatQty(r.quantity)}
                </span>
                <span className="amt num">{formatWon(r.settled_krw)}</span>
                <span className="tag">{r.status === "new" ? "새 거래" : "이미 있음"}</span>
              </li>
            ))}
          </ul>

          {hasNewSell && (
            <>
              <p className="help muted" style={{ margin: "14px 0 8px" }}>
                거래내역서에는 매도할 때 어느 매수분을 팔았는지 나오지 않습니다. 물타기로 산 분량만 판
                경우라면 '최근 산 것부터'를 고르세요. 세금 계산에는 영향이 없습니다.
              </p>
              <div className="tabs" role="tablist" aria-label="매도를 배분할 매수분">
                <button type="button" role="tab" aria-selected={allocation === "fifo"} onClick={() => setAllocation("fifo")}>
                  먼저 산 것부터
                </button>
                <button type="button" role="tab" aria-selected={allocation === "latest_first"} onClick={() => setAllocation("latest_first")}>
                  최근 산 것부터
                </button>
              </div>
            </>
          )}

          <button className="btn" type="button" disabled={busy || !preview.can_import} onClick={apply}>
            {busy ? "기록 중" : preview.new_count ? `새 거래 ${preview.new_count}건 기록` : "새로 기록할 거래가 없습니다"}
          </button>
        </div>
      )}
    </div>
  );
}
