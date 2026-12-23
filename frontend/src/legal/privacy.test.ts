import { describe, expect, it } from "vitest";
import { parse, PRIVACY } from "./privacy";

describe("개인정보 처리 안내", () => {
  it("서버 공개 페이지와 같은 원문의 항목을 모두 담는다", () => {
    const headings = PRIVACY.filter((b) => b.kind === "h2").map((b) => (b as { text: string }).text);
    expect(headings).toEqual(["다루는 정보", "다루지 않는 정보", "쓰는 목적", "저장 위치와 보관 기간",
      "처리를 맡긴 곳 (국외)", "다른 곳에 제공하는 정보", "문의"]);
  });

  it("서버와 같은 규칙으로 해석한다", () => {
    expect(parse("# 제목\n\n문단 한 줄\n이어지는 줄\n\n- 가\n- 나\n## 소제목")).toEqual([
      { kind: "h1", text: "제목" }, { kind: "p", text: "문단 한 줄 이어지는 줄" },
      { kind: "ul", items: ["가", "나"] }, { kind: "h2", text: "소제목" },
    ]);
  });
});
