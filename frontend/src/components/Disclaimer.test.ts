import { describe, expect, it } from "vitest";
import { DISCLAIMER } from "./Disclaimer";

// 앱인토스 출시 조건(DECISIONS D18)에 든 내용이 문구에서 빠지지 않게 지킨다.
describe("출시 조건 고지", () => {
  it("결과 화면: 투자 권유·종목 추천 아님, 판단 책임, 현재가는 입력값", () => {
    for (const word of ["투자 권유", "종목 추천", "책임은 본인", "직접 입력한 값"]) {
      expect(DISCLAIMER.invest).toContain(word);
    }
  });
  it("세금 화면: 참고용 예상값, 실제 세액과 다름, 세무 전문가 상담", () => {
    for (const word of ["참고용 예상값", "실제 세액과 다를 수", "세무 전문가"]) {
      expect(DISCLAIMER.tax).toContain(word);
    }
  });
});
