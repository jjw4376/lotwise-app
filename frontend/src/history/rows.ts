/**
 * 주문내역 목록 캡처의 줄(OcrLine)을 체결 기록 행으로 묶는다 (원 표시 목록만).
 *
 * 행의 기준은 표시줄이다.
 * - 전체 목록: 종목 이름 1~2줄 + 표시줄("N주 구매 완료")이 한 행. 앞 표시줄 다음 줄부터 이 표시줄까지
 * - 종목 탭: 표시줄("구매 N주") + 그 아래 작은 "조건 주문"이 한 행. 이 표시줄부터 다음 표시줄 앞까지. 종목은 머리글 티커
 * 날짜는 그날 첫 줄에만 있으므로 날짜가 없는 행은 위 행의 날짜를 이어받는다. 맨 위에서 첫 날짜 전 행은 날짜를 모른다.
 * 반쯤 잘린 행은 cut으로 표시해 확정할 수 없게 한다. 값이 애매하면 비워 두고 checks에 이유를 적는다.
 */
import type { OcrLine } from "../ocr/lines";
import type { MonthDay } from "./dates";
import {
  CHECK_QTY_FORMAT, CHECK_SIDE, isConditional, isPlausibleName, isStatusText, parseDateCell, parsePrice, parseQuantity, parseSide,
  type ListKind, type Price, type Quantity, type Side,
} from "./parse";
import { classifyScreen, splitColumns, type Columns, type Screen } from "./screen";

/** 아래 상수는 가짜 화면으로 정한 임시 값이다. 3단계에서 정답 파일로 조정한다 */
/** 행이 이미지 위·아래 끝에서 표시줄 높이의 이 배수 안에 닿으면 잘린 행으로 본다 */
export const EDGE_MARGIN = 0.5;
/** 종목 탭: 표시줄 아래가 "구매하기" 버튼 위쪽에서 표시줄 높이의 이 배수 안이면 버튼에 가린 행으로 본다 */
export const BUTTON_CLEARANCE = 1;
/** 전체 목록 종목 이름은 이 줄 수까지 (넘으면 확인 필요) */
export const MAX_NAME_LINES = 2;

export const CHECK_PRICE_COUNT = "주당 가격을 하나로 정하지 못했어요. 직접 입력해 주세요";
export const CHECK_DATE_MANY = "날짜가 여러 개 보여요. 날짜를 확인해 주세요";
export const CHECK_DATE_FORMAT = "날짜를 읽지 못했어요. 날짜를 확인해 주세요";
export const CHECK_DATE_MISSING = "날짜를 알 수 없어요. 날짜를 넣어 주세요";
export const CHECK_NAME = "종목 이름을 읽지 못했어요. 종목을 골라 주세요";
export const CHECK_TICKER = "머리글에서 티커를 읽지 못했어요. 종목을 골라 주세요";

/** own: 이 행에 날짜가 있음, inherited: 위 행에서 이어받음, missing: 모름(맨 위에서 첫 날짜 전, 또는 날짜를 읽지 못한 행과 그 아래) */
export type DateSource = "own" | "inherited" | "missing";

export interface ReadRow {
  /** 이 행의 날짜(자기 것이거나 위 행에서 이어받은 것). 모르면 null */
  monthDay: MonthDay | null;
  dateSource: DateSource;
  /** 화면에 보인 종목 이름(전체 목록) 또는 머리글 티커(종목 탭) */
  name: string | null;
  side: Side | null;
  quantity: Quantity | null;
  price: Price | null;
  conditional: boolean;
  /** 반쯤 잘린 행. 확정할 수 없다 */
  cut: boolean;
  /** 사용자가 확인해야 하는 이유 */
  checks: string[];
  /** 읽은 원문 줄 */
  raw: string[];
}

/**
 * 확정 가능: 사용자가 칸을 고치지 않고 "확인"만 눌러도 거래가 되는 행. 아래를 모두 만족할 때다.
 * - 잘린 행이 아니다 (cut=false)
 * - 확인 필요 표시가 하나도 없다 (checks가 비어 있다)
 * - 날짜를 안다 (자기 날짜이거나 위 행에서 이어받음. missing이 아님)
 * - 이름(전체 목록) 또는 티커(종목 탭), 구매/판매, 수량, 주당 가격이 모두 채워져 있다
 * 이어받은 날짜도 확정 가능에 들어간다. 그래서 이어받기가 틀리면 위험으로 센다.
 */
export function isConfirmable(row: ReadRow): boolean {
  return !row.cut && row.checks.length === 0 && row.dateSource !== "missing" && row.monthDay !== null
    && row.name !== null && row.side !== null && row.quantity?.value != null && row.price?.won != null;
}

export interface HistoryReading {
  screen: Screen;
  rows: ReadRow[];
}

interface Cell {
  line: OcrLine;
  cols: Columns;
}

const height = (l: OcrLine) => l.bottom - l.top;
const hasText = (c: Cell) => Boolean(c.cols.date || c.cols.middle || c.cols.price);

export function readRows(lines: OcrLine[], size: { width: number; height: number }): HistoryReading {
  const screen = classifyScreen(lines, size);
  if (!screen.readable || screen.kind === "other") return { screen, rows: [] };
  const kind: ListKind = screen.kind;

  // 머리글·탭 줄 아래만 읽는다 (종목 탭 머리글의 현재가는 읽지 않는다)
  const start = kind === "list-all" ? screen.headerLine!.bottom : screen.tabLine!.bottom;
  let region = lines.filter((l) => l.top >= start);
  const button = kind === "list-stock" ? region.find((l) => l.text.replace(/\s/g, "").includes("구매하기")) : undefined;
  if (button) region = region.filter((l) => l.top < button.top);
  const cells: Cell[] = region.map((line) => ({ line, cols: splitColumns(line, size.width) })).filter(hasText);

  const status = cells.flatMap((c, i) => (isStatusText(c.cols.middle, kind) ? [i] : []));
  const rows: ReadRow[] = [];
  if (status.length === 0) return { screen, rows };

  const leftover = (part: Cell[]) => {
    if (part.length) rows.push(cutRow(part));
  };
  if (kind === "list-all") {
    let from = 0;
    status.forEach((s, n) => {
      rows.push(blockRow(cells.slice(from, s + 1), cells[s], kind, screen, size, button, n === 0));
      from = s + 1;
    });
    leftover(cells.slice(from)); // 마지막 표시줄 아래: 표시줄이 잘린 행
  } else {
    leftover(cells.slice(0, status[0])); // 첫 표시줄 위: 위로 잘린 행의 나머지
    status.forEach((s, n) => {
      rows.push(blockRow(cells.slice(s, status[n + 1] ?? cells.length), cells[s], kind, screen, size, button, false));
    });
  }
  return { screen, rows: inheritDates(rows) };
}

function blockRow(
  block: Cell[], statusCell: Cell, kind: ListKind, screen: Screen,
  size: { width: number; height: number }, button: OcrLine | undefined, first: boolean,
): ReadRow {
  const checks: string[] = [];
  const statusText = statusCell.cols.middle;

  let name: string | null;
  let nameMissing = false;
  if (kind === "list-all") {
    const names = block.filter((c) => c !== statusCell && c.cols.middle && !isConditional(c.cols.middle) && c.line.top < statusCell.line.top);
    name = names.length ? names.map((c) => c.cols.middle).join(" ").normalize("NFKC") : null;
    nameMissing = names.length === 0;
    if (names.length > MAX_NAME_LINES || (name !== null && !isPlausibleName(name))) checks.push(CHECK_NAME);
    else if (nameMissing && !first) checks.push(CHECK_NAME);
  } else {
    name = screen.ticker;
    if (!name) checks.push(CHECK_TICKER);
  }

  const { texts: dateTexts, dates } = dateCells(block);
  let monthDay: MonthDay | null = null;
  let dateUnreadable = false;
  if (dateTexts.length > 1) {
    checks.push(CHECK_DATE_MANY);
    dateUnreadable = true;
  } else if (dateTexts.length === 1) {
    if (dates[0]) monthDay = dates[0];
    else {
      checks.push(CHECK_DATE_FORMAT);
      dateUnreadable = true;
    }
  }

  const prices = block.filter((c) => c.cols.price);
  let price: Price | null = null;
  if (prices.length === 1) {
    price = parsePrice(prices[0].cols.price);
    if (price?.check) checks.push(price.check);
  } else {
    checks.push(CHECK_PRICE_COUNT);
  }

  const side = parseSide(statusText);
  if (!side) checks.push(CHECK_SIDE);
  const quantity = parseQuantity(statusText);
  if (!quantity) checks.push(CHECK_QTY_FORMAT);
  else if (quantity.check) checks.push(quantity.check);

  const top = Math.min(...block.map((c) => c.line.top));
  const bottom = Math.max(...block.map((c) => c.line.bottom));
  const margin = height(statusCell.line) * EDGE_MARGIN;
  const atEdge = top < margin || bottom > size.height - margin;
  const underButton = button !== undefined
    && statusCell.line.bottom > button.top - height(statusCell.line) * BUTTON_CLEARANCE;
  const cut = atEdge || underButton || (kind === "list-all" && first && nameMissing);

  return {
    monthDay,
    dateSource: monthDay || dateUnreadable ? "own" : "missing",
    name,
    side,
    quantity: quantity ?? { value: null, fractional: false, check: CHECK_QTY_FORMAT, readAs: "" },
    price,
    conditional: block.some((c) => isConditional(c.cols.middle)),
    cut,
    checks,
    raw: block.map((c) => c.line.text),
  };
}

function cutRow(part: Cell[]): ReadRow {
  const { texts, dates } = dateCells(part);
  const monthDay = texts.length === 1 ? dates[0] : null;
  return {
    monthDay,
    dateSource: texts.length ? "own" : "missing", // 날짜 글자가 있는데 못 읽었으면 own + null (아래로 이어주지 않는다)
    name: null, side: null, quantity: null, price: null,
    conditional: part.some((c) => isConditional(c.cols.middle)),
    cut: true,
    checks: [],
    raw: part.map((c) => c.line.text),
  };
}

/** 묶음 안 날짜 칸 글자들 (장식만 있는 칸은 뺀다)과 읽은 월.일 (못 읽으면 null) */
function dateCells(cells: Cell[]): { texts: string[]; dates: (MonthDay | null)[] } {
  const texts: string[] = [];
  const dates: (MonthDay | null)[] = [];
  for (const t of new Set(cells.map((c) => c.cols.date).filter(Boolean))) {
    const d = parseDateCell(t);
    if (d === "empty") continue;
    texts.push(t);
    dates.push(d);
  }
  return { texts, dates };
}

/**
 * 날짜가 없는 행은 바로 위 행의 날짜를 이어받는다. 맨 위에서 첫 날짜 전 행은 날짜 없음.
 * 날짜 글자가 있는데 읽지 못한 행(own인데 monthDay null)은 새 날의 시작이므로, 그 행과 아래 행은 날짜를 모른다.
 */
export function inheritDates(rows: ReadRow[]): ReadRow[] {
  let current: MonthDay | null = null;
  return rows.map((r) => {
    if (r.dateSource === "own") {
      current = r.monthDay;
      return r.monthDay ? r : { ...r, dateSource: "missing" };
    }
    if (current) return { ...r, monthDay: current, dateSource: "inherited" };
    return { ...r, monthDay: null, dateSource: "missing", checks: r.cut ? r.checks : [...r.checks, CHECK_DATE_MISSING] };
  });
}
