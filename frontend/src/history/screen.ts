/**
 * 캡처가 어떤 화면인지 가른다: 전체 주문내역 목록 / 종목별 "내 주식" 탭 / 그 외.
 * 원/$ 표시는 토글 글자가 아니라(원과 $가 둘 다 찍혀 있다) 행의 가격 글자로 정한다.
 * 판별이 불확실하면 행을 내지 않도록 kind를 "other"로 두거나 notice를 단다 (틀린 행보다 안내가 낫다).
 *
 * 현재가 읽기 코드(ocr/candidates.ts 등)는 가져오지 않는다. 출시 번들에서 따로 뺄 수 있게 하기 위해서다.
 */
import type { OcrLine, OcrWord } from "../ocr/lines";
import { isDollarPriceText, isPriceText, isStatusText, type ListKind } from "./parse";

export type ScreenKind = ListKind | "other";
export type Unit = "won" | "usd" | "mixed" | "none";

/** 아래 비율 상수는 가짜 화면으로 정한 임시 값이다. 3단계에서 정답 파일로 조정한다 */
/** 머리글("주문내역")을 찾는 위쪽 범위: 이미지 높이의 이 비율 안 */
export const HEADER_ZONE = 0.2;
/** 날짜 칸: 오른쪽 끝이 이미지 폭의 이 비율 안에 있는 맨 앞 단어 */
export const DATE_COLUMN_END = 0.18; // 3단계: 이름·수량 칸이 폭의 0.2 바로 뒤에서 시작해 여유를 둔다
/** 탭 줄: 탭 이름이 이 개수 이상 든 줄 */
export const TAB_MIN_HITS = 3;
/** 원/$ 토글 글자: 머리글 띠 안에서 왼쪽 끝이 폭의 이 비율보다 오른쪽 */
export const TOGGLE_X = 0.8;
/** 머리글 글자 없이(토글만으로) 전체 목록으로 볼 때 필요한 표시줄 수 */
export const MIN_ROWS_WITHOUT_TITLE = 2;
/** 상태 표시줄(시각·통신사): 이미지 위쪽 이 비율 띠는 티커 후보에서 뺀다 */
export const STATUS_BAR_ZONE = 0.05;

const TAB_NAMES = ["차트", "호가", "내주식", "종목정보", "커뮤니티"];
/** 머리글 티커: 영문 대문자 1~5자 */
const TICKER = /^[A-Z]{1,5}$/;

export const NOT_LIST_NOTICE = "주문내역 목록을 찾지 못했어요. 주문내역이나 종목의 내 주식 탭을 캡처해 주세요.";
export const DOLLAR_NOTICE = "$ 표시 목록은 읽지 않아요. 오른쪽 위에서 원 표시로 바꿔 다시 찍어 주세요.";
export const MIXED_NOTICE = "원과 $ 가격이 섞여 있어 읽지 않았어요. 원 표시로 바꿔 다시 찍어 주세요.";

const compact = (text: string) => text.replace(/\s/g, "");

/** 한 줄을 날짜 칸 · 가운데(종목·표시줄) · 가격 칸("주당"부터 끝까지)으로 나눈 글자 */
export interface Columns {
  date: string;
  middle: string;
  price: string;
}

export function splitColumns(line: OcrLine, imageWidth: number): Columns {
  const words = line.words;
  let i = 0;
  const date: OcrWord[] = [];
  while (i < words.length && words[i].bbox.x1 <= imageWidth * DATE_COLUMN_END) date.push(words[i++]);
  const rest = words.slice(i);
  const p = rest.findIndex((w) => isPriceText(w.text));
  const middle = p < 0 ? rest : rest.slice(0, p);
  const price = p < 0 ? [] : rest.slice(p);
  const join = (ws: OcrWord[]) => ws.map((w) => w.text.trim()).filter(Boolean).join(" ");
  return { date: join(date), middle: join(middle), price: join(price) };
}

export function isTabLine(text: string): boolean {
  const c = compact(text);
  return TAB_NAMES.filter((n) => c.includes(n)).length >= TAB_MIN_HITS;
}

export interface Screen {
  kind: ScreenKind;
  unit: Unit;
  /** 행을 읽어도 되는가. false면 notice를 보여 주고 행을 내지 않는다 */
  readable: boolean;
  notice: string | null;
  headerLine: OcrLine | null;
  tabLine: OcrLine | null;
  /** 종목 탭의 머리글 티커. 하나로 정해지지 않으면 null */
  ticker: string | null;
}

export function priceUnit(lines: OcrLine[]): Unit {
  const prices = lines.filter((l) => isPriceText(l.text));
  const usd = prices.filter((l) => isDollarPriceText(l.text)).length;
  const won = prices.filter((l) => !isDollarPriceText(l.text) && l.text.includes("원")).length;
  return usd && won ? "mixed" : usd ? "usd" : won ? "won" : "none";
}

export function classifyScreen(lines: OcrLine[], size: { width: number; height: number }): Screen {
  const inHeader = (l: OcrLine) => l.top < size.height * HEADER_ZONE;
  const titleLine = lines.find((l) => inHeader(l) && compact(l.text).includes("주문내역")) ?? null;
  // 원 표시 목록은 머리글 오른쪽에 "원" 토글 글자가 읽힌다. $ 표시에서는 "$"가 읽히지 않았다 (3단계 조정용 묶음)
  const toggleLine = lines.find((l) => inHeader(l)
    && l.words.some((w) => w.text.trim() === "원" && w.bbox.x0 > size.width * TOGGLE_X)) ?? null;
  const tabLine = lines.find((l) => isTabLine(l.text)) ?? null;
  const middles = lines.map((l) => splitColumns(l, size.width).middle);
  const allRows = middles.filter((m) => isStatusText(m, "list-all")).length;
  const stockRows = tabLine
    ? middles.filter((m, i) => lines[i].top > tabLine.bottom && isStatusText(m, "list-stock")).length
    : 0;

  // 머리글 글자("주문내역")가 밝은 화면에서 안 읽히는 일이 있어, 원 토글과 표시줄 여럿으로도 전체 목록으로 본다
  const headerLine = titleLine ?? (allRows >= MIN_ROWS_WITHOUT_TITLE ? toggleLine : null);
  const isAll = headerLine !== null && allRows > 0 && tabLine === null;
  const isStock = tabLine !== null && stockRows > 0 && headerLine === null;
  const kind: ScreenKind = isAll && !isStock ? "list-all" : isStock && !isAll ? "list-stock" : "other";
  let unit = priceUnit(lines);
  // $ 표시 목록은 가격 글자를 거의 못 읽는다. 목록인데 가격이 하나도 없고 원 토글도 없으면 $ 표시로 본다 (행은 어차피 내지 않는다)
  if (kind !== "other" && unit === "none" && toggleLine === null) unit = "usd";

  let ticker: string | null = null;
  if (kind === "list-stock" && tabLine) {
    const found = new Set(lines.filter((l) => l.bottom <= tabLine.top && l.top >= size.height * STATUS_BAR_ZONE)
      .flatMap((l) => l.words.map((w) => w.text.trim()))
      .filter((t) => TICKER.test(t)));
    ticker = found.size === 1 ? [...found][0] : null;
  }

  const notice = kind === "other" || unit === "none" ? NOT_LIST_NOTICE
    : unit === "usd" ? DOLLAR_NOTICE
      : unit === "mixed" ? MIXED_NOTICE
        : null;
  return { kind, unit, readable: notice === null, notice, headerLine, tabLine, ticker };
}
