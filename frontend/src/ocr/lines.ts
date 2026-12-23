/**
 * 글자 인식이 돌려준 단어(글자와 위치)를 화면의 "한 줄"로 묶는다.
 *
 * 글자 인식이 나눈 줄을 그대로 쓰지 않는 이유: 토스 화면은 한 줄에 크기가 다른 글자가 섞여 있고
 * ("$42.32" 큰 글자 옆에 "56,100원" 작은 회색 글자), 흩어진 글자 모드(PSM 11)는 이것을 다른 줄로 나눈다.
 * 그래서 단어의 세로 위치(y)가 겹치면 같은 줄로 본다.
 *
 * 겹침은 줄 전체의 세로 범위가 아니라 그 줄에서 **가로로 가장 가까운 단어**와 비교한다.
 * 실제 원 모드 헤더(D26)에서 글자 인식이 오른쪽 큰 아이콘을 키 큰 글자로 읽어 줄의 세로 범위가 넓어지자,
 * 가격 바로 위 작은 티커가 가격 줄에 들어가 숫자와 "원" 사이에 끼었다("52,468" + 티커 + "원").
 * 가격 옆 단어(숫자)와 티커는 세로로 겹치지 않으므로 이 방식이면 다른 줄이 된다.
 */
export interface Bbox {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

export interface OcrWord {
  text: string;
  bbox: Bbox;
}

export interface OcrLine {
  /**
   * 왼쪽부터 이은 글자. 붙어 있는 단어(간격이 글자 높이의 1/4 미만)는 빈칸 없이, 멀리 떨어진 단어
   * (글자 높이의 FAR_GAP배 이상)는 FAR_SEPARATOR로, 나머지는 빈칸 한 칸으로 잇는다
   */
  text: string;
  words: OcrWord[];
  top: number;
  bottom: number;
}

/** 두 단어의 세로 범위가 작은 쪽 높이의 절반 넘게 겹치면 같은 줄 */
const SAME_LINE_OVERLAP = 0.5;
/** 단어 사이 간격이 줄 높이의 이 비율보다 작으면 붙은 글자로 본다 ("56,100" + "원" → "56,100원") */
const JOIN_GAP = 0.25;
/**
 * 단어 사이 간격이 글자 높이의 이 배수 이상이면 같은 줄이라도 다른 화면 요소로 보고 FAR_SEPARATOR로 잇는다.
 * 근거: 실제 캡처 30장(2026-12-06)에서 금액 안(숫자–숫자, 숫자–"원") 간격은 글자 높이의 0.55배를 넘지 않았다.
 * 가격 오른쪽의 다른 요소("~", 원/$ 전환 버튼)를 읽은 "1"과 오른쪽 끝 "원"은 10배 넘게 떨어져 있었는데
 * 빈칸 한 칸으로 이어져 "1 원"이 되고 원 금액 1원으로 읽혔다. 2배는 글자 두 개쯤 들어갈 간격이다.
 */
export const FAR_GAP = 2;
/** 멀리 떨어진 단어 사이에 넣는 글자. 원 금액·천 단위 규칙(빈칸 한 칸까지)이 이 글자를 넘지 못한다 */
export const FAR_SEPARATOR = " · ";

export function groupLines(words: OcrWord[]): OcrLine[] {
  const usable = words.filter((w) => w.text.trim() !== "" && w.bbox.y1 > w.bbox.y0);
  // 큰 글자부터 줄을 만들면 작은 글자가 큰 글자 줄에 붙는다 (작은 글자끼리 먼저 묶여 큰 글자를 놓치지 않게)
  const byHeight = [...usable].sort((a, b) => (b.bbox.y1 - b.bbox.y0) - (a.bbox.y1 - a.bbox.y0));
  const lines: { words: OcrWord[]; top: number; bottom: number }[] = [];
  for (const w of byHeight) {
    const line = lines.find((l) => {
      const near = nearest(l.words, w.bbox);
      return overlapRatio(near.y0, near.y1, w.bbox.y0, w.bbox.y1) > SAME_LINE_OVERLAP;
    });
    if (line) {
      line.words.push(w);
    } else {
      lines.push({ words: [w], top: w.bbox.y0, bottom: w.bbox.y1 });
    }
  }
  return lines
    .map((l) => {
      const sorted = [...l.words].sort((a, b) => a.bbox.x0 - b.bbox.x0);
      return { words: sorted, top: l.top, bottom: l.bottom, text: joinWords(sorted) };
    })
    .sort((a, b) => a.top - b.top);
}

/** 줄의 단어 중 가로로 가장 가까운 단어의 위치. 가로 간격(겹치면 0)이 같으면 가운데가 가까운 쪽 */
function nearest(words: OcrWord[], box: Bbox): Bbox {
  const gap = (b: Bbox) => Math.max(0, Math.max(b.x0, box.x0) - Math.min(b.x1, box.x1));
  const center = (b: Bbox) => Math.abs((b.x0 + b.x1) / 2 - (box.x0 + box.x1) / 2);
  return words.map((w) => w.bbox).reduce((best, b) =>
    gap(b) < gap(best) || (gap(b) === gap(best) && center(b) < center(best)) ? b : best);
}

function overlapRatio(aTop: number, aBottom: number, bTop: number, bBottom: number): number {
  const overlap = Math.min(aBottom, bBottom) - Math.max(aTop, bTop);
  const smaller = Math.min(aBottom - aTop, bBottom - bTop);
  return smaller > 0 ? overlap / smaller : 0;
}

function joinWords(words: OcrWord[]): string {
  let out = "";
  words.forEach((w, i) => {
    const text = w.text.trim();
    if (i === 0) {
      out = text;
      return;
    }
    const prev = words[i - 1].bbox;
    const height = Math.min(prev.y1 - prev.y0, w.bbox.y1 - w.bbox.y0);
    const gap = w.bbox.x0 - prev.x1;
    out += (gap < height * JOIN_GAP ? "" : gap >= height * FAR_GAP ? FAR_SEPARATOR : " ") + text;
  });
  return out;
}
