/**
 * 달러 줄 오른쪽 띠 찾기 (2차 읽기, D26).
 *
 * 토스 달러 모드 맨 위는 큰 "$46.47" 바로 오른쪽에 작은 회색 원 금액(현재가)이 있다. 화면 전체나 위쪽 띠를 읽으면
 * 이 작은 금액의 숫자가 빠지거나 "원"을 다른 글자로 읽었다. 1차에서 얻은 글자 위치로 큰 달러 금액의 오른쪽만
 * 잘라 3배로 키우면 실제 캡처 5장 중 4장에서 원 금액을 바르게 읽었다 (2026-12-05).
 *
 * 기준 단어: 띠 안에서 달러로 보이는 단어("$숫자", 소수 둘째 자리, 또는 "$"를 포함한 단어) 중 키가 가장 큰 단어.
 *   "키가 가장 큰 단어"만 보면 종목명 글자나 아이콘을 읽은 글자가 걸린다(실제 캡처에서 높이가 비슷했다).
 *   큰 달러 금액이 "&$" "2" "3"처럼 쪼개져 읽히면 "$" 뒤에 숫자가 없어 달러로 안 보였고, 그 아래 등락 줄의
 *   작은 "+$0.63"이 기준이 돼 엉뚱한 줄을 잘랐다. 그래서 "$"만 있는 단어도 받고, 등락 줄(isChangeLine)은
 *   기준 후보에서 뺀다. 기준을 못 정하면 null을 돌려 위쪽 띠 전체를 읽는다(아래 줄로 내려가지 않는다).
 * 오른쪽 끝: 기준 단어와 같은 줄에서 높이가 기준의 70%(기준이 "$"뿐이면 50%) 이상인 단어들의 오른쪽 끝.
 *   큰 달러 금액이 여러 조각("61 1 05.04")으로 읽혀도 금액 끝에서 자르고, 작은 원 금액은 띠 안에 남긴다.
 *   기준 단어에서 오른쪽으로 이어지는 조각만 센다(간격이 기준 높이 이하). 줄 끝의 큰 아이콘을 글자로 읽은 것까지
 *   세면 띠가 아이콘 뒤에서 시작했다(실제 달러 헤더).
 * 띠: 그 오른쪽 끝부터 화면 오른쪽 끝까지, 위아래로 기준 단어 높이의 20%씩 여유를 둔다.
 *   남은 폭이 기준 높이보다 좁으면 달러 줄이 아니라고 본다(일별 시세 표 오른쪽 끝 열의 달러 금액 등).
 */
import { hasDollar, inBand, isChangeLine, type Band } from "./candidates";
import type { CropRect } from "./image";
import type { OcrLine, OcrWord } from "./lines";

/** 달러 줄 오른쪽 띠를 키우는 배율 */
export const DOLLAR_STRIP_SCALE = 3;
/** 같은 줄에서 이 비율 이상 큰 단어까지 큰 달러 금액의 조각으로 본다 */
const SAME_SIZE = 0.7;
/**
 * 기준 단어가 숫자 없이 "$"뿐일 때의 조각 비율. "$" 글자는 숫자보다 위아래로 길어(실제 캡처에서 숫자의 1.5배)
 * 뒤따르는 큰 숫자 조각이 0.7에 못 미친다(0.67). 작은 원 금액은 "$" 높이의 0.34배라 0.5면 띠 안에 남는다
 */
const SIGN_ONLY_SAME_SIZE = 0.5;
/** 위아래 여유 (기준 단어 높이에 대한 비율) */
const PAD = 0.2;
/** 큰 금액 끝과 띠 사이 간격 (원본 픽셀) */
const GAP = 4;
/** 큰 금액 조각 사이 간격이 기준 높이의 이 배수를 넘으면 다른 것(아이콘 등)으로 본다 */
const MAX_PIECE_GAP = 1;

const height = (w: OcrWord) => w.bbox.y1 - w.bbox.y0;

/** 띠 안 달러 줄의 오른쪽 사각형. 달러 줄이 없으면 null (그때는 위쪽 띠 전체를 읽는다) */
export function findDollarStrip(lines: OcrLine[], band: Band, imageWidth: number, dollarByDecimal = true): CropRect | null {
  let anchor: { word: OcrWord; line: OcrLine } | null = null;
  for (const line of lines) {
    if (!inBand(line, band) || isChangeLine(line.text)) continue;
    for (const word of line.words) {
      if (!word.text.includes("$") && !hasDollar(word.text, dollarByDecimal)) continue;
      if (!anchor || height(word) > height(anchor.word)) anchor = { word, line };
    }
  }
  if (!anchor) return null;

  const { word, line } = anchor;
  const h = height(word);
  const minPiece = h * (/\d/.test(word.text) ? SAME_SIZE : SIGN_ONLY_SAME_SIZE);
  // 기준 단어 오른쪽으로 이어지는 큰 조각까지 (줄의 단어는 왼쪽부터 정렬돼 있다)
  let right = word.bbox.x1;
  for (const w of line.words) {
    if (w.bbox.x0 <= word.bbox.x0 || height(w) < minPiece) continue;
    if (w.bbox.x0 - right > h * MAX_PIECE_GAP) break;
    right = Math.max(right, w.bbox.x1);
  }
  const x0 = right + GAP;
  if (imageWidth - x0 < h) return null; // 오른쪽에 금액이 들어갈 자리가 없다
  return {
    x0,
    y0: Math.max(0, word.bbox.y0 - h * PAD),
    x1: imageWidth,
    y1: word.bbox.y1 + h * PAD,
  };
}
