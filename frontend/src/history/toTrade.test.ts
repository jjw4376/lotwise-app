import { describe, expect, it } from "vitest";
import { approxSettledKrw, CAPTURE_SOURCE, toTradeInput, type ReviewRow } from "./toTrade";

describe("approxSettledKrw", () => {
  it("정수 수량 × 주당 가격", () => {
    expect(approxSettledKrw("3", "12345")).toBe("37035");
  });

  it("소수 수량도 정확히 곱하고 원 미만을 버린다", () => {
    expect(approxSettledKrw("0.5", "12345")).toBe("6172"); // 6172.5 → 6172
    expect(approxSettledKrw("0.000001", "999999")).toBe("0"); // 0.999999 → 0
    expect(approxSettledKrw("1.123456", "10000")).toBe("11234"); // 11234.56 → 11234
  });

  it("float으로 계산하면 틀리는 값도 맞다", () => {
    // 0.1 + 0.2처럼 이진 소수 오차가 나는 수량: 0.29 × 100 = 28.999999999999996 (float)
    expect(approxSettledKrw("0.29", "100")).toBe("29");
    // 큰 값: 123456789012 × 9876543 ÷ 10^6 = 1219326285318.xxx (Number 안전 범위를 넘는 중간값)
    expect(approxSettledKrw("123456.789012", "9876543")).toBe("1219326285318");
  });

  it("형식이 틀리면 null", () => {
    expect(approxSettledKrw("1,000", "100")).toBeNull();
    expect(approxSettledKrw("0.1234567", "100")).toBeNull();
    expect(approxSettledKrw("1", "1,000")).toBeNull();
    expect(approxSettledKrw("1", "10.5")).toBeNull();
  });
});

describe("toTradeInput", () => {
  const row: ReviewRow = { tradeDate: "2026-03-13", ticker: "FAKE", side: "buy", quantity: "3", priceKrw: "12345" };

  it("결제일을 추정하고 정산금액을 근사해 거래 요청을 만든다", () => {
    expect(toTradeInput(row, "FAKE")).toEqual({
      ok: true,
      trade: { side: "BUY", settle_date: "2026-03-16", quantity: 3, settled_krw: "37035", source: CAPTURE_SOURCE },
    });
  });

  it("판매, 소수 수량", () => {
    const r = toTradeInput({ ...row, side: "sell", quantity: "0.5" }, "fake");
    expect(r).toMatchObject({ ok: true, trade: { side: "SELL", quantity: 0.5, settled_krw: "6172" } });
  });

  it("사용자가 고친 정산금액과 결제일을 그대로 쓴다", () => {
    const r = toTradeInput({ ...row, settledKrw: "37100", settleDate: "2026-03-17" }, "FAKE");
    expect(r).toMatchObject({ ok: true, trade: { settled_krw: "37100", settle_date: "2026-03-17" } });
  });

  it("칸마다 무엇이 틀렸는지 알려 준다", () => {
    const r = toTradeInput(
      { tradeDate: "2026-02-30", ticker: null, side: null, quantity: "0", priceKrw: "12,345", settledKrw: "-1" },
      "FAKE",
    );
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(Object.keys(r.errors).sort()).toEqual(["priceKrw", "quantity", "settledKrw", "side", "ticker", "tradeDate"]);
    }
  });

  it("다른 종목 행은 이 종목에 넣지 않는다", () => {
    expect(toTradeInput({ ...row, ticker: "OTHER" }, "FAKE")).toMatchObject({ ok: false, errors: { ticker: expect.any(String) } });
  });

  it("결제일이 체결일보다 앞이거나 없는 날이면 오류", () => {
    expect(toTradeInput({ ...row, settleDate: "2026-03-12" }, "FAKE")).toMatchObject({ ok: false, errors: { settleDate: expect.any(String) } });
    expect(toTradeInput({ ...row, settleDate: "2026-13-01" }, "FAKE")).toMatchObject({ ok: false, errors: { settleDate: expect.any(String) } });
  });

  it("근사 정산금액이 0원이 되면 직접 넣게 한다", () => {
    expect(toTradeInput({ ...row, quantity: "0.000001", priceKrw: "500" }, "FAKE"))
      .toMatchObject({ ok: false, errors: { settledKrw: expect.any(String) } });
  });
});
