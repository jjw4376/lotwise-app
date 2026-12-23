/**
 * 시험용 가짜 주문내역 화면의 단어 상자. 값과 위치는 모두 지어낸 것이다 (실제 캡처·거래 숫자 아님).
 * 폭 1000, 높이 2000 화면. 글자 인식이 돌려주는 단어(글자와 위치) 모양을 흉내 낸다.
 */
import type { OcrWord } from "../ocr/lines";

export const SIZE = { width: 1000, height: 2000 };

export const w = (text: string, x0: number, y0: number, x1: number, y1: number): OcrWord => ({ text, bbox: { x0, y0, x1, y1 } });

/** 띄어 쓴 글자를 단어 상자 여러 개로 (한 글자 폭 30) */
export function words(text: string, x0: number, y0: number, h = 40): OcrWord[] {
  const out: OcrWord[] = [];
  let x = x0;
  for (const t of text.split(" ")) {
    out.push(w(t, x, y0, x + t.length * 30, y0 + h));
    x += t.length * 30 + 15;
  }
  return out;
}

export interface FakeAllRow {
  date?: string;
  name: string[];
  status: string;
  price?: string | string[];
}

/** 전체 주문내역 머리글 + 원/$ 토글. title=false면 머리글 글자를 못 읽은 화면, toggle=false면 토글 글자를 못 읽은 화면 */
export function allHeader({ title = true, toggle = true } = {}): OcrWord[] {
  return [...(title ? words("주문내역", 40, 100, 50) : [w("ㅡ", 40, 100, 90, 150)]), ...(toggle ? [w("원", 820, 105, 860, 145)] : [])];
}

/** 전체 목록 행: 날짜·이름 첫 줄·가격이 같은 높이, 이름 둘째 줄, 그 아래 표시줄. 반환은 단어와 다음 행 y */
export function allRow(y: number, r: FakeAllRow): { words: OcrWord[]; next: number } {
  const out: OcrWord[] = [];
  if (r.date) out.push(w(r.date, 30, y, 30 + r.date.length * 25, y + 40));
  r.name.forEach((n, i) => out.push(...words(n, 230, y + i * 55)));
  const statusY = y + r.name.length * 55 + 5;
  out.push(...words(r.status, 230, statusY, 34));
  const prices = r.price === undefined ? [] : Array.isArray(r.price) ? r.price : [r.price];
  prices.forEach((p, i) => out.push(...words(p, 640, y + i * 55)));
  return { words: out, next: statusY + 34 + 70 };
}

export function allScreen(rows: FakeAllRow[], startY = 260, header: Parameters<typeof allHeader>[0] = {}): OcrWord[] {
  const out = allHeader(header);
  let y = startY;
  for (const r of rows) {
    const made = allRow(y, r);
    out.push(...made.words);
    y = made.next;
  }
  return out;
}

export interface FakeStockRow {
  date?: string;
  status: string;
  price?: string;
  conditional?: boolean;
}

/** 종목 탭 머리글: 티커, 현재가(읽으면 안 된다), 탭 줄 */
export function stockHeader(ticker = "FAKE"): OcrWord[] {
  return [
    ...words(ticker, 40, 110, 34),
    ...words("12,345원", 40, 160, 70),
    ...words("차트 호가 내 주식 종목정보 커뮤니티", 40, 260, 40),
  ];
}

export function stockScreen(rows: FakeStockRow[], opts: { ticker?: string; startY?: number; button?: number } = {}): OcrWord[] {
  const out = stockHeader(opts.ticker);
  let y = opts.startY ?? 360;
  for (const r of rows) {
    if (r.date) out.push(w(r.date, 30, y, 30 + r.date.length * 25, y + 40));
    out.push(...words(r.status, 230, y));
    if (r.price) out.push(...words(r.price, 640, y));
    if (r.conditional) out.push(...words("조건 주문", 230, y + 50, 28));
    y += 130;
  }
  if (opts.button !== undefined) out.push(...words("구매하기", 400, opts.button, 60));
  return out;
}
