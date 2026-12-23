// 기기에만 기억하는 설정. 저장이 막힌 환경(시크릿 창 등)에서도 화면은 동작해야 한다.
import type { TaxMethod } from "./api";

function read(key: string): string | null {
  try { return localStorage.getItem(key); } catch { return null; }
}
function write(key: string, value: string) {
  try { localStorage.setItem(key, value); } catch { /* 무시 */ }
}

const priceKey = (assetId: number) => `lotwise:price:${assetId}`;
export const loadPrice = (assetId: number) => read(priceKey(assetId)) ?? "";
export const savePrice = (assetId: number, v: string) => write(priceKey(assetId), v);

const METHOD_KEY = "lotwise:taxMethod";
export function loadTaxMethod(): TaxMethod {
  return read(METHOD_KEY) === "fifo" ? "fifo" : "moving_average";
}
export const saveTaxMethod = (m: TaxMethod) => write(METHOD_KEY, m);

export const BROKERS: Record<TaxMethod, { label: string; brokers: string }> = {
  moving_average: { label: "평균단가", brokers: "토스·삼성·한국투자·대신" },
  fifo: { label: "먼저 산 것부터", brokers: "미래에셋·키움·신한 등" },
};

// 가이드를 이미 봤는지
export const guideSeen = (name: string) => read(`lotwise:guide:${name}`) === "1";
export const markGuideSeen = (name: string) => write(`lotwise:guide:${name}`, "1");

// 현재가를 실시간 시세로 채울지 (기본: 켬)
export const loadLive = () => read("lotwise:livePrice") !== "0";
export const saveLive = (on: boolean) => write("lotwise:livePrice", on ? "1" : "0");

// 매수분 막대 정렬: 단가 높은 순(기본) 또는 산 날짜 순
export type LadderSort = "cost" | "date";
export const loadLadderSort = (): LadderSort => (read("lotwise:ladderSort") === "date" ? "date" : "cost");
export const saveLadderSort = (v: LadderSort) => write("lotwise:ladderSort", v);

export const APP_NAME = "분할매수 손익 계산기";
export const TAX_RULES_CHECKED = "2026-11-17";

/** 이 기기에 기억한 LotWise 값(현재가, 설정, 안내 본 기록)을 모두 지운다. */
export function clearLocal() {
  try {
    Object.keys(localStorage).filter((k) => k.startsWith("lotwise:")).forEach((k) => localStorage.removeItem(k));
  } catch { /* 저장소를 쓸 수 없는 환경이면 지울 것도 없다 */ }
}
