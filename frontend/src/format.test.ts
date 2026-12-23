import { describe, expect, it } from "vitest";
import {
  cleanNumber, direction, formatDate, formatSignedPct, formatSignedWon, formatWon,
  ladderRange, position,
} from "./format";

describe("금액 표시", () => {
  it("원 단위로 반올림하고 천 단위 구분", () => {
    expect(formatWon("636699.4")).toBe("636,699원");
  });
  it("부호를 붙인다", () => {
    expect(formatSignedWon("29420")).toBe("+29,420원");
    expect(formatSignedWon("-47600.6")).toBe("−47,601원");
    expect(formatSignedWon("0.4")).toBe("0원");
  });
  it("퍼센트에 부호", () => {
    expect(formatSignedPct("12.44")).toBe("+12.4%");
    expect(formatSignedPct("-15.79")).toBe("−15.8%");
  });
  it("방향: 양전 rise, 음전 fall", () => {
    expect(direction("100")).toBe("rise");
    expect(direction("-1")).toBe("fall");
    expect(direction("0.3")).toBe("flat");
  });
});

describe("날짜와 입력", () => {
  it("올해 날짜는 연도를 생략", () => {
    expect(formatDate("2026-05-11", 2026)).toBe("5월 11일");
    expect(formatDate("2025-03-03", 2026)).toBe("2025년 3월 3일");
  });
  it("콤마·문자를 걷어낸다", () => {
    expect(cleanNumber("60,000원")).toBe("60000");
  });
});

describe("가격 사다리 범위", () => {
  it("현재가와 모든 단가가 0~100% 안에 들어온다", () => {
    const range = ladderRange([45045, 80080, 60060], 60000);
    for (const v of [45045, 80080, 60060, 60000]) {
      const p = position(v, range);
      expect(p).toBeGreaterThan(0);
      expect(p).toBeLessThan(100);
    }
  });
});
