import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { api, ApiError, type TaxMethod, type TaxPlan, type TaxReport } from "../api";
import { cleanNumber, direction, formatSignedWon, formatWon, toNum, formatQty } from "../format";
import { Disclaimer } from "../components/Disclaimer";
import { useQuotesEnabled } from "../quotes";
import { BROKERS, loadPrice, loadTaxMethod, savePrice, saveTaxMethod } from "../settings";

/** 모든 종목을 합친 올해 해외주식 양도차익과 공제 250만 원까지의 거리. */
export function TaxPage() {
  const thisYear = new Date().getFullYear();
  const [year, setYear] = useState(thisYear);
  const [method, setMethod] = useState<TaxMethod>(loadTaxMethod);
  const [feePct, setFeePct] = useState("");
  const [prices, setPrices] = useState<Record<number, string>>({});
  const [report, setReport] = useState<TaxReport | null>(null);
  const [error, setError] = useState("");

  // 종목 화면에서 입력해 둔 현재가를 가져온다
  useEffect(() => {
    api.listAssets().then((assets) => {
      setPrices(Object.fromEntries(assets.map((a) => [a.id, loadPrice(a.id)]).filter(([, v]) => v)));
    }).catch(() => {});
  }, []);

  const body = useMemo(() => ({
    method,
    prices: Object.fromEntries(Object.entries(prices).filter(([, v]) => v)) as Record<number, string>,
    fee_rate: feePct ? String(toNum(cleanNumber(feePct)) / 100) : "0",
  }), [method, prices, feePct]);

  useEffect(() => {
    const t = window.setTimeout(() => {
      api.taxReport(year, body)
        .then((r) => { setReport(r); setError(""); })
        .catch((e) => setError(e instanceof ApiError ? e.message : "계산하지 못했습니다."));
    }, 300);
    return () => window.clearTimeout(t);
  }, [year, body]);

  function changeMethod(m: TaxMethod) {
    setMethod(m);
    saveTaxMethod(m);
  }
  const quotesOn = useQuotesEnabled();
  const [loadingQuotes, setLoadingQuotes] = useState(false);
  async function loadQuotes() {
    if (!report) return;
    setLoadingQuotes(true);
    setError("");
    try {
      const held = report.rows.filter((r) => r.held_qty > 0);
      const list = await api.quotes(held.map((r) => r.ticker));
      const next = { ...prices };
      for (const r of held) {
        const q = list.find((x) => x.symbol === r.ticker);
        if (q?.ok && q.price_krw) {
          next[r.asset_id] = String(Math.round(Number(q.price_krw)));
          savePrice(r.asset_id, next[r.asset_id]);
        }
      }
      setPrices(next);
      const failed = list.filter((x) => !x.ok).map((x) => x.symbol);
      if (failed.length) setError(`${failed.join(", ")} 시세를 불러오지 못했습니다. 직접 입력하세요.`);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "시세를 불러오지 못했습니다.");
    } finally {
      setLoadingQuotes(false);
    }
  }

  function changePrice(id: number, raw: string) {
    const v = cleanNumber(raw);
    setPrices((p) => ({ ...p, [id]: v }));
    savePrice(id, v);
  }

  return (
    <main className="shell wide first-pad">
      <header className="asset-head">
        <h1>{year}년 해외주식 양도세</h1>
        <p className="name">결제일 기준 모든 종목의 실현손익을 합산합니다. 참고용 계산입니다.</p>
      </header>

      <div className="controls">
        <div className="tabs" role="tablist" aria-label="내 증권사의 계산 방식">
          {(Object.keys(BROKERS) as TaxMethod[]).map((m) => (
            <button key={m} type="button" role="tab" aria-selected={method === m} onClick={() => changeMethod(m)}>
              {BROKERS[m].label}
              <span className="tab-sub">{BROKERS[m].brokers}</span>
            </button>
          ))}
        </div>
        <div className="field">
          <label htmlFor="year">연도</label>
          <select id="year" value={year} onChange={(e) => setYear(Number(e.target.value))}>
            {[thisYear, thisYear - 1, thisYear - 2].map((y) => <option key={y} value={y}>{y}년</option>)}
          </select>
        </div>
      </div>

      {error && <p className="error" role="alert">{error}</p>}
      {report && <Deduction report={report} />}

      {report && (
        <div className="split after-meter">
          <section aria-labelledby="h-rows">
            <h2 id="h-rows">종목별 손익</h2>
            <p className="lead">
              현재가는 공제 한도 계산에 쓰입니다. 종목 화면과 같은 값을 씁니다.{" "}
              {quotesOn && (
                <button type="button" className="linklike" disabled={loadingQuotes} onClick={loadQuotes}>
                  {loadingQuotes ? "불러오는 중" : "실시간 현재가 불러오기"}
                </button>
              )}
            </p>
            {report.rows.length === 0 ? (
              <p className="empty">기록된 거래가 없습니다.</p>
            ) : (
              <table className="tax-table">
                <thead>
                  <tr>
                    <th>종목</th>
                    <th className="r">{year}년 실현</th>
                    <th className="r wide-only">평균단가</th>
                    <th className="r">현재가</th>
                  </tr>
                </thead>
                <tbody>
                  {report.rows.map((r) => (
                    <tr key={r.asset_id}>
                      <td className="tk">
                        <Link to={`/assets/${r.asset_id}`}>{r.ticker}</Link>
                        <small>보유 {formatQty(r.held_qty)}{r.unrealized_krw !== null && (
                          <> · 평가 <span className={direction(r.unrealized_krw)}>{formatSignedWon(r.unrealized_krw)}</span></>
                        )}</small>
                      </td>
                      <td className={`r ${direction(r.realized_krw)}`}>{formatSignedWon(r.realized_krw)}</td>
                      <td className="r wide-only">{r.average_cost_krw ? formatWon(r.average_cost_krw) : "–"}</td>
                      <td className="r">
                        {r.held_qty > 0 && (
                          <input
                            aria-label={`${r.ticker} 현재가`}
                            inputMode="decimal"
                            placeholder="원"
                            value={prices[r.asset_id] ? Number(prices[r.asset_id]).toLocaleString("ko-KR") : ""}
                            onChange={(e) => changePrice(r.asset_id, e.target.value)}
                          />
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
            <p className="note">{report.note}</p>
            <p className="note">
              이 앱에 기록한 종목만 합산합니다. 다른 증권사·계좌의 손익, 국내 과세 주식, 국내시장 복귀계좌(RIA) 감면은 반영하지 않습니다.
            </p>
            <Disclaimer kind="tax" />
          </section>

          <aside className="side">
            <div className="panel">
              <h2>공제 250만 원 기준 계산</h2>
              <p className="lead">
                입력한 현재가로 지금 팔았다고 가정했을 때의 수량과 손익을 계산합니다.
              </p>
              <div className="field">
                <label htmlFor="fee">예상 매도 수수료율 (%)</label>
                <input id="fee" inputMode="decimal" placeholder="예: 0.1" value={feePct} onChange={(e) => setFeePct(e.target.value)} />
              </div>
              <Plans report={report} year={year} thisYear={thisYear} />
              <Disclaimer kind="invest" />
            </div>
          </aside>
        </div>
      )}
    </main>
  );
}

function Deduction({ report }: { report: TaxReport }) {
  const total = toNum(report.total_gain_krw);
  const headroom = toNum(report.headroom_krw);
  const DEDUCTION = toNum(report.deduction_krw); // 공제액은 서버 값 하나만 쓴다
  const scaleMax = Math.max(DEDUCTION * 1.25, total * 1.1);
  const fill = Math.max(0, Math.min(100, (total / scaleMax) * 100));
  const mark = (DEDUCTION / scaleMax) * 100;

  return (
    <section className="deduction" aria-labelledby="h-total">
      <h2 id="h-total" className="sr-only">올해 합계</h2>
      <p className={`big ${direction(total)}`}>{formatSignedWon(total)}</p>
      <p className="sub">
        {total <= 0
          ? `올해 양도차익이 없습니다. 올해 손익 합계가 ${formatWon(DEDUCTION)}이 될 때까지는 예상 세금이 0원입니다. 남은 금액 ${formatWon(DEDUCTION - total)}.`
          : headroom >= 0
            ? `공제까지 ${formatWon(headroom)} 남았습니다. 예상 세금 0원.`
            : `공제를 ${formatWon(-headroom)} 넘었습니다. 예상 세금 ${formatWon(report.estimated_tax_krw)}.`}
      </p>
      <div className="meter" role="img" aria-label={`양도차익 ${formatSignedWon(total)}, 기본공제 250만 원`}>
        <div className={`meter-fill${headroom < 0 ? " over" : ""}`} style={{ width: `${fill}%` }} />
        <div className="meter-line" style={{ left: `${mark}%` }}>
          <span>기본공제 250만 원</span>
        </div>
      </div>
      <div className="meter-scale num"><span>0원</span><span>{formatWon(scaleMax)}</span></div>
    </section>
  );
}

function Plans({ report, year, thisYear }: { report: TaxReport; year: number; thisYear: number }) {
  if (year !== thisYear) return <p className="empty">지난 연도는 이미 확정되어 계산하지 않습니다.</p>;
  const missingPrice = report.rows.some((r) => r.held_qty > 0 && r.price_krw === null);
  if (report.plans.length === 0) {
    return (
      <p className="empty">
        {missingPrice
          ? "보유 종목의 현재가를 입력하면 계산합니다."
          : toNum(report.headroom_krw) < 0
            ? "선택한 방식 기준으로 지금 팔았을 때 손실로 잡히는 종목이 없습니다."
            : "공제 안에서 더 실현할 이익이 있는 종목이 없습니다."}
      </p>
    );
  }
  return (
    <div>
      {report.plans.map((p) => <PlanRow key={p.asset_id} plan={p} />)}
      <p className="note">
        올해 세금에 넣으려면 결제일이 올해여야 합니다. 미국 주식은 체결 후 결제까지 영업일이 걸려 연말에 체결한 거래는 다음 해로 넘어갈 수 있습니다.
        매도 후 다시 사는 경우의 처리는 세무사에게 확인하세요.
      </p>
    </div>
  );
}

function PlanRow({ plan }: { plan: TaxPlan }) {
  const qty = formatQty(plan.quantity);
  return (
    <div className="plan">
      {plan.kind === "loss" ? (
        <p>
          <b>{plan.ticker}</b> · {formatWon(plan.price_krw)}에 <b>{qty}</b>
          {" 팔면"} 손익{" "}
          <span className={direction(plan.sale_gain_krw)}>{formatSignedWon(plan.sale_gain_krw)}</span>이 잡힙니다.
        </p>
      ) : (
        <p>
          <b>{plan.ticker}</b> · {formatWon(plan.price_krw)}에 <b>{qty}</b> 팔면 손익{" "}
          <span className={direction(plan.sale_gain_krw)}>{formatSignedWon(plan.sale_gain_krw)}</span>이고 올해 합계가 공제 안에 있습니다.
        </p>
      )}
      <p className="after num">
        올해 합계 {formatSignedWon(plan.year_total_after_krw)} · 예상 세금 {formatWon(plan.estimated_tax_after_krw)}
        {plan.kind === "loss" && !plan.reaches_deduction && " · 공제 이하로는 내려가지 않습니다"}
      </p>
    </div>
  );
}
