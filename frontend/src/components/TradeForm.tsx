import { useState } from "react";
import { api, ApiError, type Lot } from "../api";
import { cleanInteger, cleanNumber, today } from "../format";
import { pickedTotal, picksToList, type Picks } from "../picks";
import { LotPicker } from "./LotPicker";

interface Props {
  assetId: number;
  lots: Lot[];
  onSaved: () => void;
}

/** 거래내역서 한 줄을 그대로 옮겨 적는 폼. */
export function TradeForm({ assetId, lots, onSaved }: Props) {
  const [side, setSide] = useState<"BUY" | "SELL">("BUY");
  const [date, setDate] = useState(today());
  const [qty, setQty] = useState("");
  const [settled, setSettled] = useState("");
  const [fee, setFee] = useState("");
  const [tax, setTax] = useState("");
  const [manual, setManual] = useState(false);
  const [picks, setPicks] = useState<Picks>({});
  const [error, setError] = useState("");
  const [saved, setSaved] = useState("");
  const [busy, setBusy] = useState(false);

  const quantity = Number(qty) || 0;
  const picked = pickedTotal(picks);
  const picksMismatch = side === "SELL" && manual && picked !== quantity;

  function reset() {
    setQty(""); setSettled(""); setFee(""); setTax(""); setPicks({});
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    setSaved("");
    try {
      await api.recordTrade(assetId, {
        side,
        settle_date: date,
        quantity,
        settled_krw: cleanNumber(settled),
        fee_krw: cleanNumber(fee) || "0",
        tax_krw: cleanNumber(tax) || "0",
        lot_picks: side === "SELL" && manual ? picksToList(picks) : null,
      });
      setSaved(`${side === "BUY" ? "매수" : "매도"} ${quantity}주를 기록했습니다.`);
      reset();
      onSaved();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "기록하지 못했습니다.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="panel" onSubmit={submit}>
      <h2>거래 기록</h2>
      <p className="lead">거래내역서의 결제일·수량·정산금액을 그대로 옮겨 적으세요.</p>

      <div className="tabs" role="tablist" aria-label="거래 종류">
        {(["BUY", "SELL"] as const).map((s) => (
          <button
            key={s}
            type="button"
            role="tab"
            aria-selected={side === s}
            onClick={() => { setSide(s); setError(""); }}
          >
            {s === "BUY" ? "매수" : "매도"}
          </button>
        ))}
      </div>

      <div className="row2">
        <div className="field">
          <label htmlFor="tf-date">결제일</label>
          <input id="tf-date" type="date" required value={date} onChange={(e) => setDate(e.target.value)} />
        </div>
        <div className="field">
          <label htmlFor="tf-qty">수량</label>
          <input id="tf-qty" inputMode="numeric" required value={qty} onChange={(e) => setQty(cleanInteger(e.target.value))} />
        </div>
      </div>
      <div className="field">
        <label htmlFor="tf-settled">정산금액 (원)</label>
        <input id="tf-settled" inputMode="decimal" required value={settled} onChange={(e) => setSettled(cleanNumber(e.target.value))} />
        <span className="help">
          {side === "BUY" ? "매수: 거래대금 + 수수료" : "매도: 거래대금 − 수수료 − 제세금"}
        </span>
      </div>
      <div className="row2">
        <div className="field">
          <label htmlFor="tf-fee">수수료</label>
          <input id="tf-fee" inputMode="decimal" placeholder="0" value={fee} onChange={(e) => setFee(cleanNumber(e.target.value))} />
        </div>
        <div className="field">
          <label htmlFor="tf-tax">제세금</label>
          <input id="tf-tax" inputMode="decimal" placeholder="0" value={tax} onChange={(e) => setTax(cleanNumber(e.target.value))} />
        </div>
      </div>

      {side === "SELL" && (
        <>
          <div className="tabs" role="tablist" aria-label="매도할 매수분">
            <button type="button" role="tab" aria-selected={!manual} onClick={() => setManual(false)}>먼저 산 것부터</button>
            <button type="button" role="tab" aria-selected={manual} onClick={() => setManual(true)}>직접 고르기</button>
          </div>
          {manual && <LotPicker lots={lots} picks={picks} onChange={setPicks} />}
          {picksMismatch && quantity > 0 && (
            <p className="help muted">고른 수량 {picked}주를 매도 수량 {quantity}주에 맞춰 주세요.</p>
          )}
        </>
      )}

      <button className="btn" type="submit" disabled={busy || quantity <= 0 || !(Number(settled) > 0) || picksMismatch}>
        {busy ? "기록 중" : side === "BUY" ? "매수 기록" : "매도 기록"}
      </button>
      {error && <p className="error" role="alert">{error}</p>}
      {saved && <p className="done" role="status">{saved}</p>}
    </form>
  );
}
