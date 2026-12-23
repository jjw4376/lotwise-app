/**
 * 토스 종목 화면 캡처에서 읽은 줄들에서 현재가 후보(원 금액)를 고르고 순서를 정한다.
 * 무엇이 현재가인지 확정하지 않는다. 후보와 그 줄의 글자를 보여주고 사용자가 눌러 고른다.
 *
 * 토스 종목 화면의 모양 (숫자는 예시)
 * - 맨 위, 달러 모드: "$42.32  56,100원"  큰 달러 옆 작은 원 금액이 현재가
 * - 스크롤한 헤더, 원 모드: "SOXL 55,800원 +0.04%"  /  달러 모드: "SOXL $42.33 +0.5%" (원 금액 없음)
 * - 탭 줄("차트 호가 내 주식 종목정보 …") 아래 "1주 평균 / $39.69 / 52,900원"은 평균 단가. 모양이 현재가와 같다
 *
 * 규칙
 * 1. 현재가는 늘 탭 줄 위에 있다. 탭 6개 중 3개 이상이 한 줄에 있으면 탭 줄이다. 탭 줄을 찾으면 그 위,
 *    못 찾으면 화면 위쪽 35%를 띠로 삼는다. 1차 후보가 없을 때만 띠를 잘라 키워 다시 읽는다(2차 읽기, secondPass.ts).
 * 2. 띠 안 순서: (a) 같은 줄에 달러와 원 금액 (b) 같은 줄에 원 금액과 등락률(%) (c) 나머지.
 * 3. 탭 줄을 찾았으면 띠 안 금액만 후보다. 띠에서 원 금액을 못 읽으면 아래쪽(평균·거래·합계)을 보이지 않고
 *    "현재가를 읽지 못했어요" 안내만 낸다.
 * 4. 탭 줄을 못 찾은 화면(홈 화면, 스크롤한 헤더)은 띠 안 → 띠 아래 순으로 보이고, 평균·거래·합계 근처
 *    금액에는 주의 표시를 달아 뒤로 보낸다. 종목 화면 맨 위를 캡처하라는 안내를 함께 보인다.
 * 5. 달러는 "$숫자" 또는 소수 둘째 자리 숫자(42.32). 글자 인식이 $를 못 읽는 때가 있어서다.
 * 6. 원 금액은 숫자 뒤 "원" (사이 빈칸 한 칸까지). "원" 바로 뒤에 "금"·"화"가 오면 낱말이라 뺀다(원금·원화).
 *    부호가 붙은 금액(+1,250원, −510원)은 등락·손익이라 뺀다. 부호를 바꿔 읽은 * ~ – — 도 부호로 본다.
 *    0원, 쉼표 자리가 틀린 숫자도 뺀다.
 *    등락 줄("지난 정규장보다", "애프터마켓", "프리마켓", 또는 괄호 안 등락률 "(0.8%)")의 금액은 뺀다 (isChangeLine).
 *    10원 미만 금액은 빼지 않고 "아주 작은 금액" 주의 표시를 달아 뒤로 보낸다 (TINY_WON).
 * 7. 띠에 원 금액이 없고 달러 금액만 있으면 원으로 바꿔 다시 캡처하라고 안내한다.
 * 8. 안내가 있으면 후보 카드는 보이지 않는다.
 * 9. 달러 줄 오른쪽을 잘라 읽은 결과(2차, dollarStrip.ts)에서만 "점·쉼표 뒤 빈칸 한 칸 + 세 자리"도 천 단위로 본다
 *    ("4. 826원" → 4,826). 구분 기호를 바꿔 읽은 후보("57.340원", "4. 826원")는 읽은 원문(readAs)을 함께 보인다.
 */
import type { OcrLine } from "./lines";

export type CandidateKind = "dollar-pair" | "with-change" | "other";

export interface PriceCandidate {
  /** 입력칸에 넣을 값: 쉼표 없는 숫자 문자열 ("75000", "1234.5") */
  value: string;
  /** 캡처에서 읽은 모양 그대로 ("75,000원") */
  text: string;
  /** 구분 기호를 바꿔 읽었을 때만: 읽은 원문 그대로 ("4. 826원"). 사용자가 확인할 수 있게 후보 옆에 보인다 */
  readAs?: string;
  /** 같은 줄 글자와 바로 아래 줄 글자. 아래 줄이 "9주"면 평가금인 것을 사용자가 알 수 있다 */
  line: string;
  nextLine: string;
  kind: CandidateKind;
  /** 후보 띠(탭 줄 위, 또는 화면 위쪽 35%) 안인지 */
  inRegion: boolean;
  /** 현재가가 아닐 수 있다는 표시 ("평균일 수 있음" 등) */
  caution: string | null;
}

export interface PriceReading {
  candidates: PriceCandidate[];
  /** 후보를 못 찾은 이유 등 사용자 안내. 있으면 후보는 비어 있다 */
  notice: string | null;
  /** 탭 줄을 못 찾은 화면(홈 화면 등)에서 후보 목록 위에 보일 안내. 탭 줄을 찾았으면 null */
  hint: string | null;
  tabLineFound: boolean;
}

export interface PickOptions {
  /** 소수 둘째 자리 숫자(42.32)도 달러로 본다. 끄면 $ 기호가 있을 때만 달러 (비교 시험용) */
  dollarByDecimal?: boolean;
  max?: number;
  /** 점·쉼표 뒤 빈칸 한 칸도 천 단위로 본다 ("4. 826원"). 달러 줄 오른쪽만 잘라 읽은 결과에만 쓴다 */
  looseThousands?: boolean;
}

export const CAPTURE_GUIDE = "종목 화면 맨 위(종목명과 현재가가 보이는 곳)가 나오게 캡처해 주세요. 달러로 보여도 옆에 원 금액이 같이 있으면 읽을 수 있어요.";
export const DOLLAR_ONLY_NOTICE = "원 금액이 보이지 않아요. 종목 화면을 맨 위로 올리거나 $ 를 원으로 바꿔서 다시 캡처해 주세요.";
export const NO_TAB_HINT = "종목 화면 맨 위가 보이는 캡처가 가장 정확해요. 이 화면에는 평가금이나 합계가 보일 수 있어요.";
export const CANNOT_READ_NOTICE = "현재가를 읽지 못했어요. 직접 입력하거나 맨 위가 선명하게 보이게 다시 캡처해 주세요";
export const NOTHING_FOUND_NOTICE = "원 금액을 찾지 못했어요. 종목 화면 맨 위가 나오게 다시 캡처하거나 현재가를 직접 입력해 주세요.";

export const MAX_CANDIDATES = 5;
/** 탭 줄을 못 찾았을 때 후보 띠: 화면 위쪽 35% */
export const FALLBACK_BAND = 0.35;
/** 종목 화면 탭 6개 (띄어쓰기를 빼고 읽힌 경우도 같은 탭) */
const TABS: string[][] = [["차트"], ["호가"], ["내 주식", "내주식"], ["종목정보", "종목 정보"], ["옵션"], ["커뮤니티"]];
/** 탭 6개 중 이만큼이 한 줄에 있으면 탭 줄. 2개면 거래 줄 글자와 우연히 겹칠 수 있다 */
const TAB_MIN_HITS = 3;
/** 주의 표시를 볼 범위: 같은 줄과 위 두 줄 ("1주 평균" / "$39.69" / "52,900원") */
const CAUTION_LOOKBACK = 2;
const NOT_PRICE = "현재가가 아닐 수 있음";
const CAUTIONS: { words: string[]; label: string }[] = [
  { words: ["평균", "수수료"], label: "평균일 수 있음" },
  { words: ["주당", "구매", "판매"], label: "거래 가격일 수 있음" },
  // 홈 화면 합계·종목 화면 총액 라벨, 평가금·손익
  {
    words: ["내 투자", "내투자", "투자 합계", "투자합계", "총 금액", "총금액", "투자 원금", "투자원금",
      "평가", "수익", "손익", "수량"],
    label: NOT_PRICE,
  },
];
const DATE = /\d{4}\s?[.\-/]\s?\d{1,2}\s?[.\-/]\s?\d{1,2}|\d{1,2}월\s?\d{1,2}일/;
/**
 * 이보다 작은 원 금액은 빼지 않고 주의 표시를 달아 뒤로 보낸다. 10원 미만은 미국 주식이면 약 0.007달러로
 * 현재가일 일이 거의 없고, 실제 변형 캡처에서는 가격 옆 아이콘·버튼을 읽은 "6 원"·"1 원"이 이렇게 나왔다.
 * 아주 싼 종목일 수도 있어 빼지는 않는다
 */
export const TINY_WON = 10;
export const TINY_CAUTION = "아주 작은 금액이라 잘못 읽었을 수 있음";

// 앞에 숫자·쉼표·소수점·부호처럼 보이는 글자·$가 붙지 않은 금액 + (빈칸 한 칸) + "원". "원" 바로 뒤 "금"·"화"는 낱말(원금·원화)이라 뺀다.
// 세 자리 묶음 구분은 쉼표, 그리고 점 뒤에 꼭 세 자리가 오는 경우("57.340원": 글자 인식이 쉼표를 점으로 읽음)만 받는다.
// 부호·$와 숫자 사이 빈칸 하나는 글자 인식이 흔히 넣으므로 함께 거른다.
// ("$50.10 72,000원"처럼 앞 숫자와 빈칸으로 떨어진 금액은 받는다)
// 부호처럼 보이는 글자: + - − 와 글자 인식이 부호를 바꿔 읽는 – — * ~ ("+3,333원"을 "*3,333원"으로 읽었다)
const NOT_BEFORE = String.raw`(?<![\d.,]|[+\-−–—*~$]\s?)`;
const WON = new RegExp(String.raw`${NOT_BEFORE}(\d{1,3}(?:[,.]\d{3})+|\d+)(\.\d+)?\s?원(?![금화])`, "g");
// 느슨한 판: 숫자 묶음 구조(첫 묶음 1~3자리, 뒤 묶음 정확히 3자리)만 맞으면 묶음 사이 구분 기호가 1~2글자로 겹쳐도 받는다.
// 구분 기호는 쉼표·점·빈칸이고 쉼표나 점이 하나는 있어야 한다: "4. 826원", "2,.345,678원"(쉼표 뒤 점을 하나 더 읽음).
// 화면 전체에 쓰면 떨어진 숫자가 이어 붙을 수 있어 달러 줄 오른쪽을 잘라 읽은 띠에만 쓴다
const LOOSE_SEP = String.raw`(?:[,.][,.\s]?|\s[,.])`;
const WON_LOOSE = new RegExp(String.raw`${NOT_BEFORE}(\d{1,3}(?:${LOOSE_SEP}\d{3})+|\d+)(\.\d+)?\s?원(?![금화])`, "g");
/** 쉼표로 바르게 나뉜 숫자 (구분 기호를 바꿔 읽지 않은 경우) */
const PLAIN_DIGITS = /^(?:\d{1,3}(?:,\d{3})+|\d+)$/;
const DOLLAR_SIGN = /\$\s?\d/;
// 소수 둘째 자리까지인 숫자 (뒤에 숫자·%·원이 붙지 않음). "$"를 "6"으로 읽어 "6541.90"이 돼도 달러로 본다
const DOLLAR_DECIMAL = /(?<![\d.,])(?:\d{1,3}(?:,\d{3})+|\d+)\.\d{2}(?![\d%원])/;
const PERCENT = /\d(?:\.\d+)?\s?%/;
/**
 * 등락 줄: 토스 종목 화면 맨 위에서 현재가 아래 "지난 정규장보다 +1,250원 (2.0%)", "애프터마켓에서 -2,222원 (16.6%)",
 * "프리마켓 +$0.22 (0.5%)". 이 줄의 금액은 등락 금액이라 현재가가 아니다. 글자 인식이 "애 프 터 마 켓"처럼
 * 띄어 읽으므로 빈칸을 빼고 비교한다. 낱말을 못 읽어도 괄호 안 등락률("(0.8%)", 점을 ":"로 읽은 "(0:1%)")로 안다.
 * 스크롤한 헤더 "SOXL 52,468원 +12.3%"는 등락률이 괄호 밖이라 등락 줄이 아니다.
 */
const CHANGE_LINE_WORDS = ["정규장보다", "애프터마켓", "프리마켓"];
const PAREN_PERCENT = /\(\s?[+\-−]?\d+(?:[.,:]\d+)?\s?%\s?\)/;

export function isChangeLine(text: string): boolean {
  const compact = text.normalize("NFC").replace(/\s/g, "");
  return CHANGE_LINE_WORDS.some((w) => compact.includes(w)) || PAREN_PERCENT.test(text);
}

interface WonAmount {
  value: string;
  text: string;
  readAs?: string;
}

/** 한 줄에서 원 금액을 찾는다. loose면 구분 기호 뒤 빈칸 한 칸도 받는다 (looseThousands) */
export function findWon(text: string, loose = false): WonAmount[] {
  const out: WonAmount[] = [];
  for (const m of text.normalize("NFC").matchAll(loose ? WON_LOOSE : WON)) {
    const value = m[1].replace(/[,.\s]/g, "") + (m[2] ?? "");
    if (Number(value) <= 0) continue;
    // 점을 쉼표로 보거나 구분 기호 뒤 빈칸·겹친 기호를 뺐으면, 보이는 금액은 쉼표로 바로 쓰고 읽은 원문을 따로 남긴다
    // ("4.826원"이라고 보이면 소수점으로 오해한다)
    const changed = !PLAIN_DIGITS.test(m[1]);
    out.push(changed
      ? { value, text: `${withCommas(m[1].replace(/[,.\s]/g, ""))}${m[2] ?? ""}원`, readAs: m[0] }
      : { value, text: m[0].replace(/\s/g, "") });
  }
  return out;
}

function withCommas(digits: string): string {
  return digits.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
}

export function hasDollar(text: string, byDecimal = true): boolean {
  return DOLLAR_SIGN.test(text) || (byDecimal && DOLLAR_DECIMAL.test(text));
}

export function isTabLine(text: string): boolean {
  return TABS.filter((names) => names.some((n) => text.includes(n))).length >= TAB_MIN_HITS;
}

/** 현재가를 찾을 띠: 탭 줄을 찾으면 그 위, 못 찾으면 화면 위쪽 35% (1차 읽기 결과로 정한다) */
export interface Band {
  top: number;
  bottom: number;
  tabLineFound: boolean;
}

export function bandFor(lines: OcrLine[], imageHeight: number): Band {
  const tab = lines.find((l) => isTabLine(l.text));
  return tab
    ? { top: 0, bottom: tab.top, tabLineFound: true }
    : { top: 0, bottom: Math.round(imageHeight * FALLBACK_BAND), tabLineFound: false };
}

/** 줄의 가운데가 띠 안에 있는지 */
export function inBand(line: OcrLine, band: Band): boolean {
  const mid = (line.top + line.bottom) / 2;
  return mid >= band.top && mid < band.bottom;
}

export interface BandLines {
  /** 띠 안의 줄 (2차 읽기 결과, 2차를 안 했으면 1차 결과에서 띠 안의 줄) */
  band: OcrLine[];
  /** 띠 아래 줄 (1차 읽기 결과). 탭 줄을 못 찾은 화면에서만 쓴다 */
  below: OcrLine[];
  tabLineFound: boolean;
}

/** 한 번만 읽은 결과를 띠 안과 아래로 나눈다 (1차만 읽는 비교 시험과 단위 테스트용) */
export function splitByBand(lines: OcrLine[], imageHeight: number): BandLines {
  const band = bandFor(lines, imageHeight);
  return {
    band: lines.filter((l) => inBand(l, band)),
    below: band.tabLineFound ? [] : lines.filter((l) => !inBand(l, band) && l.top >= band.bottom),
    tabLineFound: band.tabLineFound,
  };
}

/**
 * 후보를 고른다. 안내(notice)가 있으면 후보는 늘 비어 있다 (안내와 후보 카드를 함께 보이지 않는다).
 * - 탭 줄을 찾았으면 띠 안의 원 금액만 후보. 없으면 "현재가를 읽지 못했어요" (아래쪽 평균·합계는 보이지 않는다)
 * - 탭 줄을 못 찾았으면(홈 화면, 스크롤한 헤더) 띠 안 → 띠 아래 순, 주의 표시가 붙은 금액은 뒤로
 */
export function pickPriceCandidates({ band, below, tabLineFound }: BandLines, opts: PickOptions = {}): PriceReading {
  const { dollarByDecimal = true, max = MAX_CANDIDATES, looseThousands = false } = opts;
  const empty = (notice: string): PriceReading => ({ candidates: [], notice, hint: null, tabLineFound });

  const inside = collect(band, true, dollarByDecimal, looseThousands);
  const bandDollar = band.some((l) => hasDollar(l.text, dollarByDecimal));
  // 정렬은 순서를 지킨다(stable). 순위가 같으면 화면 위쪽이 먼저다
  const kindRank: Record<CandidateKind, number> = { "dollar-pair": 0, "with-change": 1, other: 2 };
  inside.sort((a, b) => kindRank[a.kind] - kindRank[b.kind]);

  let ordered: PriceCandidate[];
  if (tabLineFound) {
    if (inside.length === 0) return empty(CANNOT_READ_NOTICE);
    ordered = inside;
  } else {
    const outside = collect(below, false, dollarByDecimal, false);
    // 위쪽(현재가 자리)에 달러만 있고 원이 없으면, 아래에 원 금액이 있어도 현재가가 아니다
    const anyDollar = bandDollar || below.some((l) => hasDollar(l.text, dollarByDecimal));
    if (inside.length === 0 && (bandDollar || (outside.length === 0 && anyDollar))) return empty(DOLLAR_ONLY_NOTICE);
    ordered = [...inside, ...outside];
  }
  // 주의 표시가 붙은 금액은 띠 안이라도 표시 없는 금액 뒤로 보낸다 (홈 화면 맨 위의 투자 합계 등)
  ordered.sort((a, b) => Number(!!a.caution) - Number(!!b.caution));

  const seen = new Set<string>();
  const candidates: PriceCandidate[] = [];
  for (const c of ordered) {
    if (seen.has(c.value)) continue;
    seen.add(c.value);
    candidates.push(c);
    if (candidates.length >= max) break;
  }
  if (candidates.length === 0) return empty(NOTHING_FOUND_NOTICE);
  return { candidates, notice: null, hint: tabLineFound ? null : NO_TAB_HINT, tabLineFound };
}

/** 줄들에서 원 금액을 위에서 아래, 왼쪽에서 오른쪽 순서로 모은다. 등락 줄(isChangeLine)의 금액은 모으지 않는다 */
function collect(lines: OcrLine[], inRegion: boolean, dollarByDecimal: boolean, loose: boolean): PriceCandidate[] {
  return lines.flatMap((line, i) => {
    if (isChangeLine(line.text)) return [];
    const dollar = hasDollar(line.text, dollarByDecimal);
    return findWon(line.text, loose).map((won) => ({
      ...won,
      line: line.text,
      nextLine: lines[i + 1]?.text ?? "",
      kind: dollar ? "dollar-pair" as const : PERCENT.test(line.text) ? "with-change" as const : "other" as const,
      inRegion,
      caution: cautionFor(lines, i) ?? (Number(won.value) < TINY_WON ? TINY_CAUTION : null),
    }));
  });
}

/** 같은 줄을 먼저 보고, 없으면 위 줄로 올라가며 처음 걸린 표시를 쓴다 */
function cautionFor(lines: OcrLine[], i: number): string | null {
  for (let j = i; j >= Math.max(0, i - CAUTION_LOOKBACK); j--) {
    const text = lines[j].text;
    const hit = CAUTIONS.find(({ words }) => words.some((w) => text.includes(w)));
    if (hit) return hit.label;
  }
  return DATE.test(lines[i].text) ? "거래 가격일 수 있음" : null;
}
