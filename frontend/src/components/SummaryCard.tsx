import type { Summary } from "../api";
import { direction, formatSignedWon, formatWon } from "../format";

/**
 * 종목 화면 맨 위의 핵심 요약.
 * 현재가가 있으면 평균단가 하나로는 보이지 않는 "이익인 매수분"과 "손실인 매수분"을 나눠 보여주고,
 * 현재가가 없으면(또는 다 팔아 보유가 없으면) 현재가 없이도 정해지는 원가와 실현손익을 먼저 보여준다.
 * 값은 모두 서버가 계산한다.
 */
export function SummaryCard({ summary, year }: { summary: Summary; year: number }) {
  const b = summary.lot_breakdown;
  if (!b || summary.held_qty === 0) return <CostCard summary={summary} year={year} />;
  const avgGain = summary.moving_average.unrealized_krw;
  return (
    <section className="summary-card" aria-labelledby="h-card" data-guide="card">
      <h2 id="h-card">현재가 {formatWon(summary.price_krw)} 기준</h2>
      <dl>
        <div>
          <dt>평균단가 기준 평가손익</dt>
          <dd className={`num ${direction(avgGain)}`}>{formatSignedWon(avgGain)}</dd>
        </div>
        <div>
          <dt>이익인 매수분 {b.gain_count}개</dt>
          <dd className={`num ${direction(b.gain_krw)}`}>{formatSignedWon(b.gain_krw)}</dd>
        </div>
        <div>
          <dt>손실인 매수분 {b.loss_count}개</dt>
          <dd className={`num ${direction(b.loss_krw)}`}>{formatSignedWon(b.loss_krw)}</dd>
        </div>
      </dl>
      <p className="note">
        매수분 손익은 매수분마다의 단가로, 평균단가 기준은 토스처럼 평균 원가로 계산해 합계가 서로 다를 수 있습니다.
      </p>
    </section>
  );
}

/** 현재가 없이 정해지는 값: 평균단가 기준 보유 원가와 올해 실현손익. 보유도 실현도 없으면 보이지 않는다. */
function CostCard({ summary, year }: { summary: Summary; year: number }) {
  const ma = summary.moving_average;
  const held = summary.held_qty > 0;
  const realized = ma.realized_by_year[String(year)] ?? null;
  if (!held && realized === null) return null;
  return (
    <section className="summary-card" aria-labelledby="h-card" data-guide="card">
      <h2 id="h-card">{held ? "현재가 없이 계산한 값" : "모두 매도한 종목"}</h2>
      <dl>
        {held && (
          <div>
            <dt>보유 원가 (평균단가 기준)</dt>
            <dd className="num">{formatWon(ma.remaining_cost_krw)}</dd>
          </div>
        )}
        <div>
          <dt>{year}년 실현손익 (평균단가 기준)</dt>
          <dd className={`num ${direction(realized)}`}>{formatSignedWon(realized ?? "0")}</dd>
        </div>
      </dl>
      {held && <p className="note">현재가를 넣으면 이익인 매수분과 손실인 매수분을 나눠 보여줍니다.</p>}
    </section>
  );
}
