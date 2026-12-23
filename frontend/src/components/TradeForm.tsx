import { useState } from "react";
import { api, ApiError, type Lot } from "../api";
import { cleanInteger, cleanNumber, cleanQuantity, formatQty, splitLabel, today } from "../format";
import { pickedTotal, picksToList, type Picks } from "../picks";
import { LotPicker } from "./LotPicker";

type Side = "BUY" | "SELL" | "SPLIT";
const SIDE_LABEL: Record<Side, string> = { BUY: "매수", SELL: "매도", SPLIT: "분할·병합" };

interface Props {
  assetId: number;
  lots: Lot[];
  onSaved: () => void;
}

/** 거래내역서 한 줄을 그대로 옮겨 적는 폼. 주식 분할·병합도 여기서 직접 넣는다. */
export function TradeForm({ assetId, lots, onSaved }: Props) {
  const [side, setSide] = useState<Side>("BUY");
  const [date, setDate] = useState(today());
  const [qty, setQty] = useState("");
  const [settled, setSettled] = useState("");
  const [fee, setFee] = useState("");
  const [tax, setTax] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [manual, setManual] = useState(false);
  const [picks, setPicks] = useState<Picks>({});
  const [error, setError] = useState("");
  const [saved, setSaved] = useState("");
  const [busy, setBusy] = useState(false);

  const quantity = Number(qty) || 0;
  const picked = pickedTotal(picks);
  const picksMismatch = side === "SELL" && manual && picked !== quantity;
  const splitFrom = Number(from) || 0;
  const splitTo = Number(to) || 0;
  const ready = side === "SPLIT"
    ? splitFrom > 0 && splitTo > 0 && splitFrom !== splitTo
    : quantity > 0 && Number(settled) > 0 && !picksMismatch;

  function reset() {
    setQty(""); setSettled(""); setFee(""); setTax(""); setPicks({}); setFrom(""); setTo("");
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    setSaved("");
    try {
      if (side === "SPLIT") {
        await api.recordTrade(assetId, { side, settle_date: date, split_from: splitFrom, split_to: splitTo });
        setSaved(`${formatQty(splitFrom)} → ${formatQty(splitTo)} ${splitLabel(splitFrom, splitTo)}을 기록했습니다.`);
      } else {
        await api.recordTrade(assetId, {
          side,
          settle_date: date,
          quantity,
          settled_krw: cleanNumber(settled),
          fee_krw: cleanNumber(fee) || "0",
          tax_krw: cleanNumber(tax) || "0",
          lot_picks: side === "SELL" && manual ? picksToList(picks) : null,
        });
        setSaved(`${SIDE_LABEL[side]} ${formatQty(quantity)}를 기록했습니다.`);
      }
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
        {(["BUY", "SELL", "SPLIT"] as const).map((s) => (
          <button
            key={s}
            type="button"
            role="tab"
            aria-selected={side === s}
            onClick={() => { setSide(s); setError(""); }}
          >
            {SIDE_LABEL[s]}
          </button>
        ))}
      </div>

      {side === "SPLIT" ? (
        <>
          <div className="field">
            <label htmlFor="tf-split-date">효력 발생일</label>
            <input id="tf-split-date" type="date" required value={date} onChange={(e) => setDate(e.target.value)} />
            <span className="help">바뀐 수량으로 거래가 시작된 날. 이날까지 결제된 매수분 수량이 바뀝니다.</span>
          </div>
          <div className="row2">
            <div className="field">
              <label htmlFor="tf-split-from">바뀌기 전 (주)</label>
              <input id="tf-split-from" inputMode="numeric" required placeholder="예: 10" value={from} onChange={(e) => setFrom(cleanInteger(e.target.value))} />
            </div>
            <div className="field">
              <label htmlFor="tf-split-to">바뀐 뒤 (주)</label>
              <input id="tf-split-to" inputMode="numeric" required placeholder="예: 1" value={to} onChange={(e) => setTo(cleanInteger(e.target.value))} />
            </div>
          </div>
          <p className="help">
            {ready
              ? `${formatQty(splitFrom)}가 ${formatQty(splitTo)}로 ${splitLabel(splitFrom, splitTo)}됩니다. 원가는 그대로이고 1주당 단가가 바뀝니다.`
              : "10주가 1주로 병합됐으면 10과 1, 1주가 2주로 분할됐으면 1과 2를 넣으세요."}
          </p>
        </>
      ) : (<>
      <div className="row2">
        <div className="field">
          <label htmlFor="tf-date">결제일</label>
          <input id="tf-date" type="date" required value={date} onChange={(e) => setDate(e.target.value)} />
        </div>
        <div className="field">
          <label htmlFor="tf-qty">수량</label>
          <input id="tf-qty" inputMode="decimal" required value={qty} onChange={(e) => setQty(cleanQuantity(e.target.value))} />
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
            <p className="help muted">고른 수량 {formatQty(picked)}를 매도 수량 {formatQty(quantity)}에 맞춰 주세요.</p>
          )}
        </>
      )}
      </>)}

      <button className="btn" type="submit" disabled={busy || !ready}>
        {busy ? "기록 중" : `${SIDE_LABEL[side]} 기록`}
      </button>
      {error && <p className="error" role="alert">{error}</p>}
      {saved && <p className="done" role="status">{saved}</p>}
    </form>
  );
}
