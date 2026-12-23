import { describe, expect, it } from "vitest";
import { ocrPaths, wordsOf } from "./engine";
import { OCR_FILES } from "./files";

// 경로 하나라도 비거나 앱 밖을 가리키면 tesseract.js가 jsdelivr CDN에서 받는다. 세 경로가 늘 앱 안 ocr/이어야 한다.
describe("ocrPaths", () => {
  for (const base of ["http://localhost:5173/", "https://lotwise.apps.tossmini.com/", "https://example.test/sub/"]) {
    it(`${base} 기준으로 세 경로가 모두 같은 출처의 ocr/ 폴더`, () => {
      const p = ocrPaths(base);
      const origin = new URL(base).origin;
      for (const url of [p.workerPath, p.corePath, p.langPath]) {
        expect(url).toBeTruthy();
        expect(new URL(url).origin).toBe(origin);
        expect(url.startsWith(new URL("ocr/", base).href.replace(/\/$/, ""))).toBe(true);
      }
      expect(p.workerPath.endsWith(`/ocr/${OCR_FILES.worker}`)).toBe(true);
      // 라이브러리는 corePath·langPath 뒤에 "/파일 이름"을 붙인다
      expect(p.corePath.endsWith("/ocr")).toBe(true);
      expect(p.langPath.endsWith("/ocr")).toBe(true);
    });
  }

  it("엔진은 LSTM 전용 세 가지, 데이터는 한국어 하나만", () => {
    expect(OCR_FILES.cores).toEqual([
      "tesseract-core-relaxedsimd-lstm.wasm.js",
      "tesseract-core-simd-lstm.wasm.js",
      "tesseract-core-lstm.wasm.js",
    ]);
    expect(OCR_FILES.lang).toBe("kor.traineddata.gz");
  });
});

describe("wordsOf", () => {
  const word = (text: string) => ({ text, bbox: { x0: 0, y0: 0, x1: 1, y1: 1 } });
  it("블록 → 문단 → 줄 → 단어를 차례대로 펼친다", () => {
    const page = {
      blocks: [
        { paragraphs: [{ lines: [{ words: [word("SOXL"), word("53,240원")] }, { words: [word("+0.12%")] }] }] },
        { paragraphs: [{ lines: [{ words: [word("차트")] }] }] },
      ],
    } as unknown as Parameters<typeof wordsOf>[0];
    expect(wordsOf(page).map((w) => w.text)).toEqual(["SOXL", "53,240원", "+0.12%", "차트"]);
  });

  it("블록이 없으면 빈 목록", () => {
    expect(wordsOf({ blocks: null })).toEqual([]);
  });
});
