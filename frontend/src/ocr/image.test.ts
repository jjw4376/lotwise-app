import { describe, expect, it } from "vitest";
import { MAX_LONG_SIDE, targetSize } from "./image";

describe("targetSize", () => {
  it("휴대폰 캡처는 줄이지 않는다", () => {
    expect(targetSize(1080, 2340)).toBeNull();
    expect(targetSize(1170, 2500)).toBeNull();
  });

  it("긴 변이 2500px를 넘으면 비율을 지켜 긴 변을 2500px로", () => {
    expect(targetSize(3000, 4000)).toEqual({ width: 1875, height: MAX_LONG_SIDE });
    expect(targetSize(5000, 1000)).toEqual({ width: MAX_LONG_SIDE, height: 500 });
  });
});
