import { describe, expect, it } from "vitest";
import { findWon } from "./candidates";
import { FAR_GAP, FAR_SEPARATOR, groupLines, type OcrWord } from "./lines";

const w = (text: string, x0: number, y0: number, x1: number, y1: number): OcrWord => ({ text, bbox: { x0, y0, x1, y1 } });

describe("groupLines", () => {
  it("크기가 다른 글자도 세로 위치가 겹치면 한 줄, 왼쪽부터 잇는다", () => {
    const lines = groupLines([
      w("56,100원", 400, 140, 560, 175), // 작은 회색 글자
      w("$42.32", 60, 100, 360, 180), // 큰 글자
      w("프리마켓", 60, 210, 200, 240),
    ]);
    expect(lines.map((l) => l.text)).toEqual(["$42.32 56,100원", "프리마켓"]);
  });

  it("붙어 있는 단어는 빈칸 없이 잇는다", () => {
    expect(groupLines([w("원", 165, 100, 200, 140), w("56,100", 40, 100, 160, 140)])[0].text).toBe("56,100원");
  });

  it("반 넘게 겹치지 않으면 다른 줄, 위에서부터", () => {
    const lines = groupLines([w("아래", 0, 130, 50, 170), w("위", 0, 100, 50, 140)]);
    expect(lines.map((l) => l.text)).toEqual(["위", "아래"]);
  });

  // 실제 원 모드 헤더 캡처의 위치 상자 모양을 본뜬 지어낸 값 (D26, 2026-12-05).
  // 오른쪽 큰 아이콘을 글자 인식이 키 큰 글자("오")로 읽어 줄의 세로 범위가 위로 넓어진다.
  // 가격 위 작은 티커는 그 범위와는 겹치지만 바로 옆 숫자와는 겹치지 않는다.
  const tallIconHeader = [
    w("SOXL", 500, 129, 580, 152), // 가격 위 작은 회색 티커
    w("ㅡ", 50, 145, 110, 195), // 뒤로 가기
    w("57,410", 400, 170, 550, 205),
    w("원", 525, 160, 560, 212), // 숫자 상자와 가로로 겹친다
    w("+0.04%", 560, 172, 685, 202),
    w("오", 950, 136, 1010, 223), // 큰 아이콘을 글자로 읽음
  ];

  it("키 큰 아이콘이 줄 범위를 넓혀도 가격 위 작은 티커는 가격 줄에 끼어들지 않는다", () => {
    expect(groupLines(tallIconHeader).map((l) => l.text)).toEqual(["SOXL", "ㅡ · 57,410원+0.04% · 오"]);
  });

  it("그 가격 줄에서 원 금액을 읽을 수 있다", () => {
    const priceLine = groupLines(tallIconHeader)[1].text;
    expect(findWon(priceLine).map((m) => m.value)).toEqual(["57410"]);
  });

  it("같은 줄 판정은 가로로 가장 가까운 단어와 비교한다 (멀리 있는 키 큰 단어가 아니라)", () => {
    // 키 큰 단어(0~100)와는 겹치지만 바로 옆 작은 단어(70~90)와는 겹치지 않는 단어는 다른 줄
    const lines = groupLines([w("큰", 0, 0, 100, 100), w("작은", 120, 70, 200, 90), w("위", 205, 10, 260, 30)]);
    // 줄 순서는 줄 위쪽 기준: "큰" 줄이 y 0부터라 먼저 온다
    expect(lines.map((l) => l.text)).toEqual(["큰 작은", "위"]);
  });

  // 실제 원 모드 맨 위 캡처(화질 낮춘 변형)의 위치 상자 모양을 본뜬 지어낸 값 (2026-12-06).
  // 가격 오른쪽 요소를 "1"로, 오른쪽 끝 요소를 "원"으로 읽었다. 둘은 글자 높이의 10배쯤 떨어져 있다
  const farRight = [
    w("52,468", 71, 453, 406, 530),
    w("|", 347, 452, 356, 491), // 숫자와 "원" 사이에 낀 잡음
    w("원", 353, 449, 429, 534),
    w("*<6<1", 424, 471, 552, 508),
    w("원", 942, 467, 980, 509),
  ];

  it(`글자 높이의 ${FAR_GAP}배 이상 떨어진 단어는 빈칸이 아니라 '${FAR_SEPARATOR.trim()}'로 잇는다`, () => {
    expect(groupLines(farRight)[0].text).toBe(`52,468|원*<6<1${FAR_SEPARATOR}원`);
  });

  it("멀리 떨어진 숫자와 '원'은 원 금액이 되지 않는다", () => {
    expect(findWon(groupLines(farRight)[0].text)).toEqual([]);
  });

  it("보통 띄어 쓴 숫자와 '원'(높이의 0.5배쯤)은 그대로 빈칸 한 칸", () => {
    const line = groupLines([w("52,468", 71, 453, 406, 530), w("원", 424, 471, 439, 508)])[0].text;
    expect(line).toBe("52,468 원");
    expect(findWon(line).map((m) => m.value)).toEqual(["52468"]);
  });

  it(`간격이 ${FAR_GAP}배 바로 아래면 빈칸, ${FAR_GAP}배부터 '${FAR_SEPARATOR.trim()}'`, () => {
    // 높이 40: 간격 79는 빈칸, 80은 떨어진 요소
    expect(groupLines([w("a", 0, 0, 10, 40), w("b", 89, 0, 99, 40)])[0].text).toBe("a b");
    expect(groupLines([w("a", 0, 0, 10, 40), w("b", 90, 0, 100, 40)])[0].text).toBe(`a${FAR_SEPARATOR}b`);
  });

  it("빈 글자와 높이 없는 단어는 버린다", () => {
    expect(groupLines([w(" ", 0, 0, 10, 10), w("a", 0, 5, 10, 5)])).toEqual([]);
  });
});
