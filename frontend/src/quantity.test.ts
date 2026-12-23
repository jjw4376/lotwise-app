import { describe, expect, it } from "vitest";
import { cleanQuantity, formatQty, roundQty, splitLabel } from "./format";
import { pickedTotal, stepDown, stepUp } from "./picks";

describe("수량 (소수 6자리까지)", () => {
  it("정수는 그대로, 소수는 필요한 자리까지 보여준다", () => {
    expect(formatQty(3)).toBe("3주");
    expect(formatQty(2.5)).toBe("2.5주");
    expect(formatQty(1234.333333)).toBe("1,234.333333주");
    expect(formatQty(0.1 + 0.2)).toBe("0.3주");
  });
  it("입력칸은 숫자·소수점 하나·여섯째 자리까지만 남긴다", () => {
    expect(cleanQuantity("1.5")).toBe("1.5");
    expect(cleanQuantity("1.2.3")).toBe("1.23");
    expect(cleanQuantity("0.12345678")).toBe("0.123456");
    expect(cleanQuantity("-3주")).toBe("3");
  });
  it("고른 수량 합계에 소수 오차가 없다", () => {
    expect(pickedTotal({ 1: 0.1, 2: 0.2 })).toBe(0.3);
    expect(roundQty(1.3333330000000001)).toBe(1.333333);
  });
  it("1주씩 더하고 빼되 자투리를 맞춘다", () => {
    expect(stepUp(0, 2.5)).toBe(1);
    expect(stepUp(2, 2.5)).toBe(2.5);
    expect(stepUp(0, 0.5)).toBe(0.5);
    expect(stepDown(2.5)).toBe(2);
    expect(stepDown(2)).toBe(1);
    expect(stepDown(0.5)).toBe(0);
  });
  it("분할과 병합 이름", () => {
    expect(splitLabel(1, 2)).toBe("분할");
    expect(splitLabel(10, 1)).toBe("병합");
  });
});
