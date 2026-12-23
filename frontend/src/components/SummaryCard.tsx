import type { Summary } from "../api";
import { direction, formatSignedWon, formatWon } from "../format";

/**
 * 종목 화면 맨 위의 핵심 요약.
 * 평균단가 하나로는 보이지 않는 "이익인 매수분"과 "손실인 매수분"을 나눠 보여준다. 값은 모두 서버가 계산한다.
 */
export function SummaryCard({ summary }: { summary: Summary }) {
  const b = summary.lot_breakdown;
  const avgGain = summary.moving_average.unrealized_krw;
  if (!b || summary.held_qty === 0) return null;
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
