/**
 * 주문내역 목록의 줄 글자에서 값 하나씩을 읽는다 (원 표시 목록만).
 * 확실한 모양만 값으로 받고, 모양이 깨지면 값을 비운 채 확인 필요 문구를 단다 (틀린 값을 확정 가능하게 내지 않는다).
 */
import type { MonthDay } from "./dates";

export type Side = "buy" | "sell";
export type ListKind = "list-all" | "list-stock";

export const CHECK_FRACTIONAL = "소수 수량이에요. 수량을 확인해 주세요";
export const CHECK_QTY_FORMAT = "수량을 읽지 못했어요. 직접 입력해 주세요";
export const CHECK_PRICE_FORMAT = "주당 가격을 읽지 못했어요. 직접 입력해 주세요";
export const CHECK_SIDE = "구매인지 판매인지 읽지 못했어요. 골라 주세요";

/** 날짜 칸: "4.17", "11.25" 모양만 (빈칸·다른 글자가 섞이면 날짜로 보지 않는다) */
const MONTH_DAY = /^(\d{1,2})\.(\d{1,2})$/;

const monthDay = (month: number, day: number): MonthDay | null => {
  const max = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1];
  return max && day >= 1 && day <= max ? { month, day } : null;
};

/** 날짜 칸 글자 → 월.일. 2월 29일까지는 연도 없이 받고, 없는 날은 연도를 붙일 때 다시 거른다 */
export function parseMonthDay(text: string): MonthDay | null {
  const m = MONTH_DAY.exec(text.trim());
  return m ? monthDay(Number(m[1]), Number(m[2])) : null;
}

/** 날짜 칸 옆 장식(구분 선)을 글자 인식이 읽은 기호와 빈칸. 이것만 지운다 (글자가 남으면 못 읽은 날짜) */
const DATE_NOISE = /[\s_、。,'`~\-|·ㆍ:;"]/g;

/**
 * 날짜 칸 글자(장식이 섞여 있을 수 있다) → 월.일.
 * - 장식 기호를 지운 뒤 비면 날짜 칸이 빈 것이다 ("empty")
 * - "4.17"은 그대로, 점이 빠진 "417"·"1125"는 월.일로 나누는 방법이 하나뿐일 때만 받는다 ("111"은 1.11과 11.1 둘이라 못 읽음)
 * 실제 캡처에서 점이 빠진 날짜가 자주 나왔다 (3단계 조정용 묶음).
 */
export function parseDateCell(text: string): MonthDay | "empty" | null {
  const t = text.normalize("NFKC").replace(DATE_NOISE, "");
  if (t === "") return "empty";
  if (!/^[\d.]+$/.test(t)) return null;
  if (t.includes(".")) return parseMonthDay(t);
  if (!/^\d{3,4}$/.test(t)) return null;
  const ways = [1, 2]
    .filter((k) => t.length - k >= 1 && t.length - k <= 2)
    .map((k) => monthDay(Number(t.slice(0, k)), Number(t.slice(k))))
    .filter((x): x is MonthDay => x !== null);
  return ways.length === 1 ? ways[0] : null;
}

/** 표시줄인가: 전체 목록은 "N주 구매 완료", 종목 탭은 "구매 N주"로 시작한다 */
const STATUS: Record<ListKind, RegExp> = {
  "list-all": /주\s?(구매|판매)\s?완료/,
  "list-stock": /^(구매|판매)\s?\S*\s?주(?!당)/,
};

export function isStatusText(text: string, kind: ListKind): boolean {
  return STATUS[kind].test(text.trim());
}

export function parseSide(text: string): Side | null {
  const buy = text.includes("구매");
  const sell = text.includes("판매");
  return buy === sell ? null : buy ? "buy" : "sell";
}

export interface Quantity {
  /** 쉼표 없는 수량 ("3", "0.5"). 모양이 깨지면 null */
  value: string | null;
  fractional: boolean;
  check: string | null;
  /** 읽은 글자 그대로 */
  readAs: string;
}

/** 수량: "N주"의 N. 소수 6자리까지 받되 소수면 확인 표시. 쉼표, 점 여러 개, 소수 7자리 이상은 값 없이 확인 필요 */
export function parseQuantity(text: string): Quantity | null {
  const m = /(\d[\d.,]*)\s?주(?!당)/.exec(text);
  if (!m) return null;
  const readAs = m[1];
  const ok = /^(\d+)(?:\.(\d{1,6}))?$/.exec(readAs);
  if (!ok) return { value: null, fractional: false, check: CHECK_QTY_FORMAT, readAs };
  const whole = ok[1].replace(/^0+(?=\d)/, "");
  const frac = (ok[2] ?? "").replace(/0+$/, "");
  const value = frac ? `${whole}.${frac}` : whole;
  if (!/[1-9]/.test(value)) return { value: null, fractional: false, check: CHECK_QTY_FORMAT, readAs };
  return frac
    ? { value, fractional: true, check: CHECK_FRACTIONAL, readAs }
    : { value, fractional: false, check: null, readAs };
}

export interface Price {
  /** 쉼표 없는 원 금액 ("12345"). 모양이 깨지면 null */
  won: string | null;
  check: string | null;
  readAs: string;
}

/** 엄격한 모양: "주당" + 1~3자리 숫자(쉼표로 3자리씩) + "원". 4자리 이상인데 쉼표가 없으면 깨진 것으로 본다 */
const PRICE_STRICT = /^주당\s?((?:\d{1,3}(?:,\d{3})+)|\d{1,3})\s?원$/;

export function isPriceText(text: string): boolean {
  return text.replace(/\s/g, "").includes("주당");
}

export function isDollarPriceText(text: string): boolean {
  return /주당\s?\$/.test(text);
}

/** 가격 칸 글자 → 주당 가격(원). "주당"이 없으면 null */
export function parsePrice(text: string): Price | null {
  const t = text.trim();
  if (!isPriceText(t)) return null;
  const m = PRICE_STRICT.exec(t);
  if (!m) return { won: null, check: CHECK_PRICE_FORMAT, readAs: t };
  const won = m[1].replace(/,/g, "");
  return Number(won) > 0 ? { won, check: null, readAs: t } : { won: null, check: CHECK_PRICE_FORMAT, readAs: t };
}

/** 이름에 나오면 잘못 읽은 것으로 보는 글자: 낱자모, 괄호·역슬래시 같은 기호 */
// NFKC는 낱자모(ㄱ-ㅣ)를 U+1100대 자모로 바꾸므로 둘 다 본다
const NAME_NOISE = /[ㄱ-ㅣᄀ-ᇿ\\|[\]{}^×<>_~、。@#*=]/;
const HANGUL = /[가-힣]/;
const LATIN = /[A-Za-z]/;

/**
 * 읽은 종목 이름이 이름다운가. 아니면 확인 필요로 둔다 (틀린 이름이 확정 가능하게 나오지 않게).
 * 한국어 데이터만 써서 영문 티커를 엉뚱한 한글·숫자·기호로 읽는 일이 많다 (3단계 조정용 묶음).
 * - 낱자모나 기호가 있으면 아니다
 * - 숫자만이면 아니다
 * - 한 단어 안에 한글과 영문이 섞이면 아니다 ("가LL"처럼 영문을 한글로 잘못 읽은 것)
 * - 한 글자짜리 한글 단어가 둘 이상이거나, 영문 단어와 함께 있으면 아니다 (글자가 흩어진 오독)
 */
export function isPlausibleName(text: string): boolean {
  const t = text.normalize("NFKC").trim();
  if (!t || NAME_NOISE.test(t) || /^[\d\s.,]+$/.test(t)) return false;
  const tokens = t.split(/\s+/);
  if (tokens.some((k) => HANGUL.test(k) && LATIN.test(k))) return false;
  const single = tokens.filter((k) => /^[가-힣]$/.test(k)).length;
  // 한 글자 한글 단어 옆에 영문 단어가 있으면 영문 티커를 쪼개 읽은 것 ("가 LL" 모양)
  if (single > 0 && tokens.some((k) => LATIN.test(k))) return false;
  return single < 2;
}

export function isConditional(text: string): boolean {
  return /조건\s?주문/.test(text);
}
