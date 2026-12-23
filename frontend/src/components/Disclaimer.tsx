/**
 * 앱인토스 사전 문의(2026-11-20)에서 출시 조건으로 받은 고지.
 * - invest: 계산 결과가 보이는 화면 (매수분 손익, 매도 시뮬레이션, 공제 한도 계산)
 * - tax: 세금 값이 보이는 화면
 * 문구를 바꾸면 docs/DECISIONS.md D18과 함께 고친다.
 */
export const DISCLAIMER = {
  invest:
    "분할매수 손익 계산기는 투자 권유나 종목 추천을 하지 않습니다. 현재가는 직접 입력한 값 기준이며, 투자 판단과 그 결과의 책임은 본인에게 있습니다.",
  tax:
    "입력한 값으로 계산한 참고용 예상값이며 실제 세액과 다를 수 있습니다. 신고 전 증권사 신고대행 결과를 확인하고, 필요하면 세무 전문가와 상담하세요.",
} as const;

export function Disclaimer({ kind }: { kind: keyof typeof DISCLAIMER }) {
  return <p className="disclaimer" role="note">{DISCLAIMER[kind]}</p>;
}
