import { describe, expect, it } from "vitest";
import { enhanceForOcr } from "./enhance";

/** [r,g,b] 픽셀을 count개씩 이어 RGBA 배열로 만든다 */
function image(...parts: [[number, number, number], number][]): Uint8ClampedArray {
  const out: number[] = [];
  for (const [[r, g, b], count] of parts) for (let i = 0; i < count; i++) out.push(r, g, b, 255);
  return new Uint8ClampedArray(out);
}
const grayAt = (rgba: Uint8ClampedArray, pixel: number) => rgba[pixel * 4];

describe("enhanceForOcr", () => {
  it("어두운 배경은 뒤집어 배경을 흰색, 흰·회색·빨간 글자를 어둡게", () => {
    // 배경 #17171c 90칸, 흰 글자 4칸, 회색 #6b7684 3칸, 빨강 #f04452 3칸
    const rgba = image([[23, 23, 28], 90], [[242, 244, 246], 4], [[107, 118, 132], 3], [[240, 68, 82], 3]);
    expect(enhanceForOcr(rgba)).toEqual({ inverted: true });
    const bg = grayAt(rgba, 0), white = grayAt(rgba, 90), gray = grayAt(rgba, 94), red = grayAt(rgba, 97);
    expect(bg).toBe(255);
    expect(white).toBe(0);
    expect(red).toBeLessThan(30); // 빨간 글자도 흰 글자만큼 진하다
    expect(gray).toBeLessThan(160); // 대비 낮은 회색 글자도 배경과 충분히 떨어진다
    expect(bg - gray).toBeGreaterThan(100);
  });

  it("밝은 배경은 뒤집지 않고 색 글자를 어둡게", () => {
    const rgba = image([[255, 255, 255], 90], [[25, 31, 40], 5], [[240, 68, 82], 5]);
    expect(enhanceForOcr(rgba)).toEqual({ inverted: false });
    expect(grayAt(rgba, 0)).toBe(255);
    expect(grayAt(rgba, 95)).toBeLessThan(80);
  });

  it("결과는 회색조, 투명도 없음", () => {
    const rgba = image([[23, 23, 28], 5], [[240, 68, 82], 5]);
    rgba[3] = 0;
    enhanceForOcr(rgba);
    for (let i = 0; i < rgba.length; i += 4) {
      expect(rgba[i]).toBe(rgba[i + 1]);
      expect(rgba[i]).toBe(rgba[i + 2]);
      expect(rgba[i + 3]).toBe(255);
    }
  });

  it("빈 이미지와 한 가지 색만 있는 이미지도 멈추지 않는다", () => {
    expect(enhanceForOcr(new Uint8ClampedArray())).toEqual({ inverted: false });
    const flat = image([[23, 23, 28], 10]);
    enhanceForOcr(flat);
    expect(Number.isFinite(flat[0])).toBe(true);
  });
});
