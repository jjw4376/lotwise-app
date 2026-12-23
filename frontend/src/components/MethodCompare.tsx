import { Disclaimer } from "./Disclaimer";
import type { Summary } from "../api";
import { direction, formatSignedWon } from "../format";
import { loadTaxMethod } from "../settings";

interface Props {
  summary: Summary;
  year: number;
}

const ROWS = [
  { key: "specific", label: "내가 고른 매수분 기준", hint: "매도할 때 지정한 매수분의 단가로 계산" },
  { key: "moving_average", label: "평균단가 기준", hint: "토스 판매수익에 표시되는 방식 (이동평균)" },
  { key: "fifo", label: "먼저 산 것부터", hint: "해외주식 양도세 계산의 원칙 (선입선출)" },
] as const;

/** 같은 거래를 세 가지 원가 방식으로 본 올해 실현손익. */
export function MethodCompare({ summary, year }: Props) {
  const taxMethod = loadTaxMethod();
  return (
    <>
      <div className="views">
        {ROWS.map(({ key, label, hint }) => {
          const v = summary[key].realized_by_year[String(year)] ?? "0";
          return (
            <div className="view-row" key={key}>
              <span className="label">
                {label}
                {key === taxMethod && <span className="tag">내 세금 기준</span>}
              </span>
              <span className="hint">{hint}</span>
              <span className={`value ${direction(v)}`}>{formatSignedWon(v)}</span>
            </div>
          );
        })}
      </div>
      <Disclaimer kind="invest" />
      <Disclaimer kind="tax" />
    </>
  );
}
