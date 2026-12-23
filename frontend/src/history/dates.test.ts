import { describe, expect, it } from "vitest";
import { estimateSettleDate, inferYears, todayKst, weekday } from "./dates";

describe("todayKst", () => {
  it("UTC로는 전날이어도 한국 날짜를 돌려준다", () => {
    // 2025-12-31 15:30 UTC = 2026-01-01 00:30 KST
    expect(todayKst(Date.UTC(2025, 11, 31, 15, 30))).toBe("2026-01-01");
    expect(todayKst(Date.UTC(2025, 11, 31, 14, 59))).toBe("2025-12-31");
  });
});

describe("weekday", () => {
  it("알려진 요일과 같다", () => {
    expect(weekday(1970, 1, 1)).toBe(4); // 목
    expect(weekday(2024, 5, 28)).toBe(2); // 화
    expect(weekday(2026, 1, 3)).toBe(6); // 토
  });
});

describe("estimateSettleDate", () => {
  it("평일 체결은 다음 영업일", () => {
    expect(estimateSettleDate("2026-03-10")).toBe("2026-03-11"); // 화 → 수
  });

  it("금요일 체결은 주말을 건너뛰어 월요일", () => {
    expect(estimateSettleDate("2026-03-13")).toBe("2026-03-16");
  });

  it("주말 체결(한국 날짜 토요일)도 다음 월요일", () => {
    expect(estimateSettleDate("2026-03-14")).toBe("2026-03-16");
    expect(estimateSettleDate("2026-03-15")).toBe("2026-03-16");
  });

  it("2024-05-28부터 1영업일, 그 전날은 2영업일", () => {
    expect(estimateSettleDate("2024-05-27")).toBe("2024-05-29"); // 월 → 수 (휴일은 보지 않는다)
    expect(estimateSettleDate("2024-05-28")).toBe("2024-05-29");
    expect(estimateSettleDate("2024-05-24")).toBe("2024-05-28"); // 금, 2영업일 → 화
  });

  it("연말을 넘어간다", () => {
    expect(estimateSettleDate("2026-12-31")).toBe("2027-01-01"); // 목 → 금 (휴일은 보지 않는다)
    expect(estimateSettleDate("2027-12-31")).toBe("2028-01-03"); // 금 → 월
  });

  it("형식이 틀리거나 없는 날이면 오류", () => {
    expect(() => estimateSettleDate("2026-2-3")).toThrow();
    expect(() => estimateSettleDate("2026-02-30")).toThrow();
    expect(() => estimateSettleDate("")).toThrow();
  });
});

describe("inferYears", () => {
  const md = (month: number, day: number) => ({ month, day });

  it("오늘 이전 날짜는 올해, 아래로 내려가며 작아지면 같은 해", () => {
    expect(inferYears([md(3, 5), md(3, 5), md(2, 1)], "2026-03-10")).toEqual([
      { year: 2026, rolled: false }, { year: 2026, rolled: false }, { year: 2026, rolled: false },
    ]);
  });

  it("오늘보다 뒤 날짜는 작년", () => {
    expect(inferYears([md(12, 20)], "2026-03-10")).toEqual([{ year: 2025, rolled: true }]);
  });

  it("오늘과 같은 날은 올해", () => {
    expect(inferYears([md(3, 10)], "2026-03-10")).toEqual([{ year: 2026, rolled: false }]);
  });

  it("아래로 내려가며 월이 갑자기 커지면 해가 바뀐 것으로 본다", () => {
    expect(inferYears([md(1, 5), md(12, 28), md(12, 1), md(11, 30)], "2026-01-20")).toEqual([
      { year: 2026, rolled: false }, { year: 2025, rolled: true },
      { year: 2025, rolled: false }, { year: 2025, rolled: false },
    ]);
  });

  it("날짜를 모르는 줄은 null로 두고 비교에서 건너뛴다", () => {
    expect(inferYears([null, md(2, 1), null, md(3, 1)], "2026-02-10")).toEqual([
      null, { year: 2026, rolled: false }, null, { year: 2025, rolled: true },
    ]);
  });

  it("오늘 날짜 형식이 틀리면 오류", () => {
    expect(() => inferYears([], "2026/03/10")).toThrow();
  });
});
