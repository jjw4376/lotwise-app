import { describe, expect, it } from "vitest";
import type { Band } from "./candidates";
import { findDollarStrip } from "./dollarStrip";
import { groupLines, type OcrWord } from "./lines";

// 실제 달러 모드 맨 위 캡처의 위치 상자 모양을 본뜬 지어낸 값 (1080 폭, D26)
const w = (text: string, x0: number, y0: number, x1: number, y1: number): OcrWord => ({ text, bbox: { x0, y0, x1, y1 } });
const band: Band = { top: 0, bottom: 750, tabLineFound: true };
const WIDTH = 1080;

describe("findDollarStrip: 큰 달러 금액 오른쪽 띠", () => {
  it("큰 달러 금액의 오른쪽 끝부터 화면 끝까지, 위아래로 높이의 20% 여유", () => {
    const lines = groupLines([
      w("디렉시온", 72, 288, 251, 358), // 종목명. 키는 비슷하지만 달러가 아니다
      w("$38.25", 70, 450, 325, 525), // 높이 75
      w("512", 354, 471, 524, 512), // 작은 회색 원 금액이 깨진 것
      w("+$5.25", 343, 571, 478, 608), // 등락. 달러지만 작다
      w("차트", 70, 750, 140, 810), w("호가", 200, 750, 270, 810), w("커뮤니티", 600, 750, 800, 810),
    ]);
    expect(findDollarStrip(lines, band, WIDTH)).toEqual({ x0: 329, y0: 435, x1: WIDTH, y1: 540 });
  });

  it("큰 금액이 여러 조각으로 읽혀도 같은 줄에서 높이 70% 이상인 조각의 오른쪽 끝에서 자른다", () => {
    const lines = groupLines([
      w("61", 70, 380, 160, 440), // "$1,705.18"의 "$1"을 "61"로 읽음 (높이 60)
      w("7", 175, 380, 205, 440),
      w("05.18", 215, 382, 465, 440), // 소수 둘째 자리라 달러로 본다 (높이 58)
      w("2,345,678원", 500, 395, 760, 430), // 작은 원 금액 (높이 35, 70% 미만)은 띠 안에 남는다
    ]);
    expect(findDollarStrip(lines, band, WIDTH)?.x0).toBe(469);
  });

  it("$를 6으로 읽어도 소수 둘째 자리면 달러 줄로 본다", () => {
    const lines = groupLines([w("6118.50", 70, 370, 387, 445), w("10370", 400, 390, 600, 430)]);
    expect(findDollarStrip(lines, band, WIDTH)?.x0).toBe(391);
  });

  it("띠 아래(탭 줄 아래 1주 평균 등)의 달러는 보지 않는다", () => {
    const lines = groupLines([w("$518.40", 70, 924, 400, 986)]);
    expect(findDollarStrip(lines, band, WIDTH)).toBeNull();
  });

  it("줄 끝의 큰 아이콘(글자로 읽힘)은 금액 조각으로 세지 않는다", () => {
    // 달러 헤더: "$37.60" 다음 작은 등락률, 한참 오른쪽에 아이콘을 읽은 키 큰 "오"
    const lines = groupLines([w("$37.60", 130, 165, 300, 210), w("+0.5%", 310, 172, 420, 202), w("오", 950, 136, 1010, 223)]);
    expect(findDollarStrip(lines, band, WIDTH)?.x0).toBe(304);
  });

  // 실제 달러 모드 맨 위 캡처(JPEG 70 변형)의 위치 상자를 본뜬 지어낸 값 (2026-12-06).
  // 큰 "$3.91"이 "&$" "2" "용" "3"으로 쪼개졌고, 아래 등락 줄의 "+$0.47"만 "$숫자" 모양이었다
  const splitDollar = [
    w("&$", 66, 368, 115, 458), // 높이 90: "$" 글자는 숫자보다 위아래로 길다
    w("3", 122, 379, 164, 439),
    w("용", 194, 378, 237, 440),
    w("1", 244, 379, 287, 440),
    w("4.826", 305, 394, 412, 425), // 작은 원 금액 (원을 "운"으로 읽음)
    w("운", 422, 394, 439, 427),
    w("지난", 70, 492, 139, 529),
    w("정규장보다", 168, 492, 331, 529),
    w("+$0.47", 344, 492, 478, 529),
    w("(13.7%)", 490, 493, 631, 530),
  ];

  it("큰 달러 금액이 쪼개져도 '$'를 포함한 단어를 기준으로 가격 줄을 자른다", () => {
    const strip = findDollarStrip(groupLines(splitDollar), band, WIDTH);
    expect(strip?.y0).toBe(350); // 368 − 90×0.2
  });

  it("기준이 '$'뿐이면 그보다 작은 숫자 조각(높이 0.67배)까지 큰 금액으로 보고, 작은 원 금액(0.34배)은 띠 안에 남긴다", () => {
    // "1"의 오른쪽 끝 287 + 4
    expect(findDollarStrip(groupLines(splitDollar), band, WIDTH)?.x0).toBe(291);
  });

  it("기준에 숫자가 있으면 조각 비율은 그대로 70%", () => {
    // "$3"(높이 90) 뒤 높이 60 조각은 큰 금액으로 보지 않는다
    const lines = groupLines([w("$3", 66, 368, 164, 458), w("91", 175, 379, 287, 439), w("4,826원", 305, 394, 439, 427)]);
    expect(findDollarStrip(lines, band, WIDTH)?.x0).toBe(168);
  });

  it("등락 줄(지난 정규장보다·애프터마켓·괄호 안 등락률)의 달러는 기준이 되지 않는다", () => {
    const changeOnly = splitDollar.filter((x) => x.bbox.y0 >= 490);
    expect(findDollarStrip(groupLines(changeOnly), band, WIDTH)).toBeNull();
    // 낱말을 못 읽어도 괄호 안 등락률이 있으면 등락 줄
    expect(findDollarStrip(groupLines([w("+$0.47", 344, 492, 478, 529), w("(13.7%)", 490, 493, 631, 530)]), band, WIDTH)).toBeNull();
  });

  it("오른쪽에 금액이 들어갈 자리가 없으면 null (일별 시세 표 오른쪽 끝 열의 달러)", () => {
    const lines = groupLines([w("$38.25", 900, 600, 1075, 640)]);
    expect(findDollarStrip(lines, band, WIDTH)).toBeNull();
  });

  it("띠 안에 달러가 없으면(원 모드) null: 위쪽 띠 전체를 읽는다", () => {
    const lines = groupLines([w("52,468", 396, 171, 548, 207), w("원", 524, 160, 558, 213)]);
    expect(findDollarStrip(lines, band, WIDTH)).toBeNull();
  });
});
