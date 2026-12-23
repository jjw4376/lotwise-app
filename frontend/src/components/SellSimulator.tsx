import { Disclaimer } from "./Disclaimer";
import { useState } from "react";
import { api, ApiError, type Lot, type SimulateResult } from "../api";
import {
  cleanNumber, direction, formatQty, formatSignedWon, formatWon, today, toNum, cleanQuantity, positiveOrEmpty,
} from "../format";
import { pickedTotal, picksToList, type Picks } from "../picks";
import { LotPicker } from "./LotPicker";

interface Props {
  assetId: number;
  lots: Lot[];
  price: number | null;
  picks: Picks;
  onPicksChange: (p: Picks) => void;
}

/** 원장에 기록하지 않고, 팔았을 때 세 관점 손익과 올해 세금 변화를 계산한다. */
export function SellSimulator({ assetId, lots, price, picks, onPicksChange }: Props) {
  const [priceInput, setPriceInput] = useState("");
  const [fee, setFee] = useState("");
  const [autoQty, setAutoQty] = useState("1");
  const [date, setDate] = useState(today());
  const [result, setResult] = useState<SimulateResult | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const chosen = pickedTotal(picks);
  const sellPrice = positiveOrEmpty(priceInput ? cleanNumber(priceInput) : price ? String(price) : "");
  const quantity = chosen > 0 ? chosen : Number(autoQty) || 0;

  async function run() {
    setBusy(true);
    setError("");
    try {
      setResult(
        await api.simulate(assetId, {
          quantity,
          price_krw: sellPrice,
          fee_krw: cleanNumber(fee) || "0",
          settle_date: date,
          lot_picks: chosen > 0 ? picksToList(picks) : null,
        }),
      );
    } catch (e) {
      setResult(null);
      setError(e instanceof ApiError ? e.message : "계산하지 못했습니다.");
    } finally {
      setBusy(false);
    }
  }

  const year = Number(date.slice(0, 4));

  return (
    <div className="panel">
      <h2>미리 계산</h2>
      <p className="lead">
        매수분과 수량, 1주당 가격을 넣으면 그 가격에 팔았다고 가정했을 때의 손익을 계산합니다. 기록은 남지 않습니다.
      </p>

      <LotPicker lots={lots} picks={picks} onChange={(p) => { onPicksChange(p); setResult(null); }} />
      {chosen === 0 ? (
        <div className="field">
          <label htmlFor="sim-qty">매도 수량 (먼저 산 매수분부터 자동 배분)</label>
          <input id="sim-qty" inputMode="decimal" value={autoQty} onChange={(e) => setAutoQty(cleanQuantity(e.target.value))} />
        </div>
      ) : (
        <p className="done">
          {formatQty(chosen)} 선택됨 · <button type="button" className="linklike" onClick={() => onPicksChange({})}>선택 지우기</button>
        </p>
      )}

      <div className="row2">
        <div className="field">
          <label htmlFor="sim-price">1주당 매도가</label>
          <input
            id="sim-price"
            inputMode="decimal"
            placeholder={price ? formatWon(price) : "예: 81,600"}
            value={priceInput}
            onChange={(e) => setPriceInput(e.target.value)}
          />
        </div>
        <div className="field">
          <label htmlFor="sim-fee">예상 수수료·제세금</label>
          <input id="sim-fee" inputMode="decimal" placeholder="0" value={fee} onChange={(e) => setFee(cleanNumber(e.target.value))} />
        </div>
      </div>
      <div className="field">
        <label htmlFor="sim-date">결제일 (세금 연도 기준)</label>
        <input id="sim-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
      </div>

      <button className="btn" type="button" disabled={busy || !sellPrice || quantity <= 0} onClick={run}>
        {busy ? "계산 중" : `${formatQty(quantity)} 매도 결과 보기`}
      </button>
      {error && <p className="error" role="alert">{error}</p>}

      {result && <SimResult result={result} year={year} />}
    </div>
  );
}

function SimResult({ result, year }: { result: SimulateResult; year: number }) {
  const specific = toNum(result.specific_gain_krw);
  const ma = toNum(result.moving_average.sale_gain_krw);
  const rows = [
    { label: "고른 매수분 기준", hint: "이 매도로 실제로 남는 손익", v: result.specific_gain_krw },
    { label: "평균단가 기준", hint: "토스 판매수익에 표시될 값", v: result.moving_average.sale_gain_krw },
    { label: "먼저 산 것부터", hint: "양도세 원칙(선입선출)으로 잡히는 값", v: result.fifo.sale_gain_krw },
  ];
  const showsGap = Math.sign(Math.round(specific)) !== Math.sign(Math.round(ma));

  return (
    <div className="result" aria-live="polite">
      <div className="views">
        {rows.map((r) => (
          <div className="view-row" key={r.label}>
            <span className="label">{r.label}</span>
            <span className="hint">{r.hint}</span>
            <span className={`value ${direction(r.v)}`}>{formatSignedWon(r.v)}</span>
          </div>
        ))}
      </div>

      {showsGap && (
        <p className="gap-callout">
          이 매수분만 보면 <b className={direction(specific)}>{formatSignedWon(specific)}</b>이지만,
          토스 화면에는 <b className={direction(ma)}>{formatSignedWon(ma)}</b>으로 표시됩니다.
        </p>
      )}

      <div className="gap-callout">
        <b>{year}년 해외주식 양도차익</b>
        <TaxLine label="평균단가 기준" before={result.moving_average.year_gain_before_krw} after={result.moving_average.year_gain_after_krw} />
        <TaxLine label="선입선출 기준" before={result.fifo.year_gain_before_krw} after={result.fifo.year_gain_after_krw} />
        <TaxLine
          label="예상 세금 (평균단가)"
          before={result.moving_average.estimated_tax_before_krw}
          after={result.moving_average.estimated_tax_after_krw}
          plain
        />
        <p className="note">이 종목만 반영한 값입니다. 다른 해외주식 손익과 합산해 250만 원 공제 후 22%로 계산됩니다.</p>
      </div>
      <p className="note">
        매도 후 보유 {formatQty(result.held_qty_after)} · 예상 정산금액 {formatWon(result.proceeds_krw)} · 미리 계산한 결과는 기록되지 않습니다.
      </p>
      <Disclaimer kind="invest" />
      <Disclaimer kind="tax" />
    </div>
  );
}

function TaxLine({ label, before, after, plain }: { label: string; before: string; after: string; plain?: boolean }) {
  const fmt = plain ? formatWon : formatSignedWon;
  return (
    <div className="tax-line">
      <span className="muted">{label}</span>
      <span className="num">
        {fmt(before)} → <b className={plain ? "" : direction(after)}>{fmt(after)}</b>
      </span>
    </div>
  );
}
