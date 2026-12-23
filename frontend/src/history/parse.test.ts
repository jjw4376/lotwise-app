import { describe, expect, it } from "vitest";
import {
  isPlausibleName, parseDateCell,
  CHECK_FRACTIONAL, CHECK_PRICE_FORMAT, CHECK_QTY_FORMAT, isConditional, isDollarPriceText, isStatusText,
  parseMonthDay, parsePrice, parseQuantity, parseSide,
} from "./parse";

describe("parseMonthDay", () => {
  it("M.D 모양만 받는다", () => {
    expect(parseMonthDay("4.17")).toEqual({ month: 4, day: 17 });
    expect(parseMonthDay(" 10.2 ")).toEqual({ month: 10, day: 2 });
    expect(parseMonthDay("2.29")).toEqual({ month: 2, day: 29 });
  });

  it("없는 날짜나 다른 모양은 null", () => {
    for (const t of ["13.1", "2.30", "4.31", "0.5", "4.17.", "4 .17", "4,17", "주문내역", ""]) {
      expect(parseMonthDay(t)).toBeNull();
    }
  });
});

describe("isStatusText / parseSide", () => {
  it("전체 목록은 'N주 구매 완료', 종목 탭은 '구매 N주'", () => {
    expect(isStatusText("3주 구매 완료", "list-all")).toBe(true);
    expect(isStatusText("3주 판매 완료 · 조건 주문", "list-all")).toBe(true);
    expect(isStatusText("구매 3주", "list-all")).toBe(false);
    expect(isStatusText("구매 3주", "list-stock")).toBe(true);
    expect(isStatusText("판매 0.5주", "list-stock")).toBe(true);
    expect(isStatusText("구매하기", "list-stock")).toBe(false);
    expect(isStatusText("주당 1,000원", "list-stock")).toBe(false);
  });

  it("구매/판매는 글자로 정하고, 둘 다 있거나 없으면 null", () => {
    expect(parseSide("3주 구매 완료")).toBe("buy");
    expect(parseSide("판매 2주")).toBe("sell");
    expect(parseSide("3주 완료")).toBeNull();
    expect(parseSide("구매 판매")).toBeNull();
  });
});

describe("parseQuantity", () => {
  it("정수 수량", () => {
    expect(parseQuantity("12주 구매 완료")).toEqual({ value: "12", fractional: false, check: null, readAs: "12" });
    expect(parseQuantity("구매 3 주")).toMatchObject({ value: "3", check: null });
  });

  it("소수 수량은 받되 확인 표시를 붙인다", () => {
    expect(parseQuantity("0.5주 판매 완료")).toEqual({ value: "0.5", fractional: true, check: CHECK_FRACTIONAL, readAs: "0.5" });
    expect(parseQuantity("구매 1.250000주")).toMatchObject({ value: "1.25", fractional: true });
  });

  it("쉼표, 점 여러 개, 소수 일곱째 자리 이상, 0은 값 없이 확인 필요", () => {
    for (const t of ["1,000주 구매 완료", "1.2.3주", "0.1234567주", "0주 구매 완료"]) {
      expect(parseQuantity(t)).toMatchObject({ value: null, check: CHECK_QTY_FORMAT });
    }
  });

  it("'주당'은 수량으로 읽지 않는다", () => {
    expect(parseQuantity("주당 1,000원")).toBeNull();
  });
});

describe("parsePrice", () => {
  it("엄격한 '주당 N원' 모양", () => {
    expect(parsePrice("주당 12,345원")).toEqual({ won: "12345", check: null, readAs: "주당 12,345원" });
    expect(parsePrice("주당 1,234,567 원")).toMatchObject({ won: "1234567", check: null });
    expect(parsePrice("주당987원")).toMatchObject({ won: "987", check: null });
  });

  it("구분 기호가 깨지면 값 없이 확인 필요, 읽은 글자를 남긴다", () => {
    for (const t of ["주당 12.345원", "주당 12,34원", "주당 12345원", "주당 1,.234원", "주당 12,345", "주당 0원", "주당 12,345원 · 7"]) {
      expect(parsePrice(t)).toEqual({ won: null, check: CHECK_PRICE_FORMAT, readAs: t });
    }
  });

  it("'주당'이 없으면 null, 달러 가격은 따로 알아본다", () => {
    expect(parsePrice("12,345원")).toBeNull();
    expect(isDollarPriceText("주당 $12.34")).toBe(true);
    expect(isDollarPriceText("주당 12,345원")).toBe(false);
  });
});

describe("isConditional", () => {
  it("'조건 주문'과 '조건주문'", () => {
    expect(isConditional("3주 구매 완료 · 조건 주문")).toBe(true);
    expect(isConditional("조건주문")).toBe(true);
    expect(isConditional("3주 구매 완료")).toBe(false);
  });
});

describe("parseDateCell", () => {
  it("장식 기호를 지우고, 점이 빠진 날짜는 나누는 방법이 하나일 때만 받는다", () => {
    expect(parseDateCell("4.17 。")).toEqual({ month: 4, day: 17 });
    expect(parseDateCell("417")).toEqual({ month: 4, day: 17 });
    expect(parseDateCell("1125")).toEqual({ month: 11, day: 25 });
    expect(parseDateCell("_、")).toBe("empty");
    expect(parseDateCell("111")).toBeNull(); // 1.11 또는 11.1
    expect(parseDateCell("4.1S")).toBeNull(); // 글자가 남으면 못 읽음
    expect(parseDateCell("1399")).toBeNull();
  });
});

describe("isPlausibleName", () => {
  it("한글 이름, 영문 티커는 이름답다", () => {
    for (const t of ["가짜 종목", "가짜 레버리지 3배 ETF", "FAKE", "ABC 2X"]) expect(isPlausibleName(t)).toBe(true);
  });

  it("낱자모·기호, 숫자만, 한글·영문이 한 단어에 섞이거나 한 글자 한글과 영문이 함께면 아니다", () => {
    for (const t of ["가ＬＬ", "가 ＬＬ", "가 Lㄴ", "1234", "가0[1)", "12|3", "가 나 다", ""]) expect(isPlausibleName(t)).toBe(false);
  });
});
