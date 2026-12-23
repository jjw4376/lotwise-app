/**
 * 확인 화면에서 사용자가 확정한 행 → 거래 생성 요청(TradeInput).
 *
 * 입력 값 준비이며 손익 계산이 아니다. 정산금액(원)은 거래내역서에 있는 값이지만 캡처에는 없어서,
 * 주당 가격(원) × 수량으로 근사해 입력 칸을 미리 채울 뿐이다. 손익·세금은 서버가 이 값으로 계산한다(절대 규칙 1).
 * 금액은 float을 쓰지 않고 BigInt로 정확히 곱한 뒤 원 미만을 버린다 (토스 원화 환산과 같은 버림).
 */
import type { TradeInput } from "../api";
import { estimateSettleDate, parseYmd } from "./dates";
import type { Side } from "./parse";

export const CAPTURE_SOURCE = "toss_capture";

/** 수량 소수 자릿수 (서버와 같다: 소수 여섯째 자리까지) */
const QTY_DECIMALS = 6;
const QTY_SCALE = 10n ** BigInt(QTY_DECIMALS);

const QTY = /^(\d+)(?:\.(\d{1,6}))?$/;
const WON = /^\d+$/;

export interface ReviewRow {
  /** 체결일 "YYYY-MM-DD" (연도는 추정했거나 사용자가 고친 값) */
  tradeDate: string;
  /** 이 행의 종목 티커. 확인 화면을 연 종목과 같아야 한다 */
  ticker: string | null;
  side: Side | null;
  /** 쉼표 없는 수량 ("3", "0.5") */
  quantity: string;
  /** 주당 가격(원), 쉼표 없는 정수 */
  priceKrw: string;
  /** 사용자가 고친 정산금액(원). 비우면 근사값을 쓴다 */
  settledKrw?: string;
  /** 사용자가 고친 결제일. 비우면 체결일에서 추정한다 */
  settleDate?: string;
}

export type TradeField = "tradeDate" | "ticker" | "side" | "quantity" | "priceKrw" | "settledKrw" | "settleDate";
export type TradeResult =
  | { ok: true; trade: TradeInput }
  | { ok: false; errors: Partial<Record<TradeField, string>> };

/** 정산금액 근사: 주당 가격(원) × 수량, 원 미만 버림. 형식이 틀리면 null */
export function approxSettledKrw(quantity: string, priceKrw: string): string | null {
  const q = QTY.exec(quantity);
  if (!q || !WON.test(priceKrw)) return null;
  const scaled = BigInt(q[1]) * QTY_SCALE + BigInt((q[2] ?? "").padEnd(QTY_DECIMALS, "0") || "0");
  return ((scaled * BigInt(priceKrw)) / QTY_SCALE).toString(); // BigInt 나눗셈은 0 쪽으로 버린다 (양수만 온다)
}

function positive(text: string, pattern: RegExp): boolean {
  return pattern.test(text) && /[1-9]/.test(text);
}

export function toTradeInput(row: ReviewRow, assetTicker: string): TradeResult {
  const errors: Partial<Record<TradeField, string>> = {};
  if (!parseYmd(row.tradeDate)) errors.tradeDate = "체결일을 YYYY-MM-DD 모양의 있는 날짜로 넣어 주세요.";
  if (!row.ticker) errors.ticker = "종목을 골라 주세요.";
  else if (row.ticker.toUpperCase() !== assetTicker.toUpperCase()) {
    errors.ticker = `${assetTicker} 종목 화면에서는 ${assetTicker} 종목 거래만 추가할 수 있어요.`;
  }
  if (!row.side) errors.side = "구매인지 판매인지 골라 주세요.";
  if (!positive(row.quantity, QTY)) errors.quantity = "수량을 0보다 크게, 소수 여섯째 자리까지 넣어 주세요.";
  if (!positive(row.priceKrw, WON)) errors.priceKrw = "주당 가격(원)을 0보다 큰 정수로 넣어 주세요.";
  const settledText = row.settledKrw?.trim() ?? "";
  if (settledText && !positive(settledText, WON)) errors.settledKrw = "정산금액(원)을 0보다 큰 정수로 넣어 주세요.";

  let settleDate = row.settleDate?.trim() ?? "";
  if (settleDate) {
    if (!parseYmd(settleDate)) errors.settleDate = "결제일을 YYYY-MM-DD 모양의 있는 날짜로 넣어 주세요.";
    else if (!errors.tradeDate && settleDate < row.tradeDate) errors.settleDate = "결제일이 체결일보다 앞이에요. 날짜를 확인해 주세요.";
  } else if (!errors.tradeDate) {
    settleDate = estimateSettleDate(row.tradeDate);
  }

  if (Object.keys(errors).length > 0) return { ok: false, errors };
  const settled = settledText || approxSettledKrw(row.quantity, row.priceKrw);
  if (!settled || !/[1-9]/.test(settled)) {
    return { ok: false, errors: { settledKrw: "정산금액이 0원이 돼요. 수량과 가격을 확인하거나 정산금액을 직접 넣어 주세요." } };
  }
  return {
    ok: true,
    trade: {
      side: row.side === "buy" ? "BUY" : "SELL",
      settle_date: settleDate,
      quantity: Number(row.quantity), // 소수 6자리 이하라 숫자로 바꿔도 같은 값이다 (서버 Qty와 같은 약속)
      settled_krw: settled,
      source: CAPTURE_SOURCE,
    },
  };
}
