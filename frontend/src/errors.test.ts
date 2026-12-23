import { describe, expect, it } from "vitest";
import { describeError } from "./api";
import { cleanInteger, cleanNumber, positiveOrEmpty } from "./format";

describe("서버 입력 오류를 한국어로", () => {
  it("필드 이름과 종류를 한국어 문장으로 바꾼다", () => {
    expect(describeError([{ type: "greater_than", loc: ["body", "trade", "settled_krw"], msg: "Input should be greater than 0" }]))
      .toBe("정산금액: 0보다 큰 값을 입력하세요.");
    expect(describeError([{ type: "int_from_float", loc: ["body", "simulate", "quantity"] }]))
      .toBe("수량: 소수점 없는 정수로 입력하세요.");
    expect(describeError([{ type: "date_from_datetime_parsing", loc: ["body", "trade", "settle_date"] }]))
      .toBe("결제일: 날짜를 골라 주세요.");
  });
  it("영어 원문이 화면에 나가지 않는다", () => {
    const m = describeError([{ type: "something_new", loc: ["body", "x"], msg: "Input should be weird" }]);
    expect(m).not.toMatch(/[A-Za-z]{3,}/);
  });
  it("서버가 준 한국어 문장은 그대로 쓴다", () => {
    expect(describeError("보유 수량보다 많이 팔 수 없습니다.")).toBe("보유 수량보다 많이 팔 수 없습니다.");
  });
});

describe("숫자 입력 정리", () => {
  it("숫자와 첫 소수점만 남긴다", () => {
    expect(cleanNumber("75,000원")).toBe("75000");
    expect(cleanNumber("1.2.3")).toBe("1.23");
    expect(cleanNumber("-100")).toBe("100");
  });
  it("주식 수는 정수만", () => {
    expect(cleanInteger("1.5주")).toBe("1");
    expect(cleanInteger("1,000")).toBe("1000");
    expect(cleanInteger("3")).toBe("3");
  });
  it("0 이하 현재가는 입력 안 함으로 본다", () => {
    expect(positiveOrEmpty("0")).toBe("");
    expect(positiveOrEmpty("")).toBe("");
    expect(positiveOrEmpty("75000")).toBe("75000");
  });
  it("서버가 한국어로 쓴 검사 문구는 그대로 보여준다", () => {
    expect(describeError([{ type: "value_error", loc: ["body", "trade"], msg: "Value error, 수량은 0보다 커야 합니다" }]))
      .toBe("수량은 0보다 커야 합니다");
    expect(describeError([{ type: "less_than_equal", loc: ["body", "trade", "split_from"] }]))
      .toBe("바뀌기 전 주식 수: 값이 너무 큽니다.");
  });
});
