/**
 * 2차 읽기 전에 잘라 낸 띠를 글자 인식이 읽기 쉬운 회색조로 바꾼다. 캔버스 없이 RGBA 픽셀 배열만 다룬다.
 *
 * - 배경 밝기는 픽셀 밝기의 가운데값으로 정한다.
 * - 어두운 배경: 255 − max(R,G,B). 흰 글자·회색 글자·빨간 글자가 모두 어둡게, 배경은 밝게 된다.
 *   (밝기 평균을 쓰면 빨간 글자(#f04452)가 회색 배경과 비슷해진다. 가장 밝은 채널을 쓰면 빨강도 밝은 글자로 본다)
 * - 밝은 배경: min(R,G,B). 빨간·파란 글자도 어둡게 된다.
 * - 끝으로 배경(가운데값)과의 차이를 "잉크 농도"로 보고 INK_GAIN배 키운다. 배경은 흰색, 배경보다 조금만 어두워도
 *   진하게 된다. 단순히 대비를 늘리면 대비 낮은 작은 회색 원 금액이 옅은 회색(약 150)으로 남아, 글자 인식이
 *   흑백으로 나눌 때 배경으로 버려졌다 (가짜 화면 D에서 재현).
 */
export interface EnhanceResult {
  /** 어두운 배경이라 뒤집었는지 */
  inverted: boolean;
}

/** 배경과 가장 진한 글자 사이의 1/INK_GAIN만큼 어두우면 완전한 검정. 가짜 화면 D에서 2는 작은 "원"을 놓치고 3은 획이 뭉개져 3을 5로 읽었다 */
const INK_GAIN = 1.5;
const DARKEST = 0.01;

export function enhanceForOcr(rgba: Uint8ClampedArray): EnhanceResult {
  const pixels = rgba.length / 4;
  if (pixels === 0) return { inverted: false };

  const luma = new Uint32Array(256);
  for (let i = 0; i < rgba.length; i += 4) {
    luma[Math.round(0.299 * rgba[i] + 0.587 * rgba[i + 1] + 0.114 * rgba[i + 2])] += 1;
  }
  const inverted = percentile(luma, pixels, 0.5) < 128;

  const gray = new Uint8Array(pixels);
  const hist = new Uint32Array(256);
  for (let p = 0, i = 0; p < pixels; p++, i += 4) {
    const r = rgba[i], g = rgba[i + 1], b = rgba[i + 2];
    const v = inverted ? 255 - Math.max(r, g, b) : Math.min(r, g, b);
    gray[p] = v;
    hist[v] += 1;
  }

  // 이제 배경은 밝고 글자는 어둡다. 배경 = 가운데값, 가장 진한 글자 = 하위 1%
  const background = percentile(hist, pixels, 0.5);
  const darkest = percentile(hist, pixels, DARKEST);
  const span = Math.max(1, background - darkest);
  for (let p = 0, i = 0; p < pixels; p++, i += 4) {
    const ink = Math.min(1, Math.max(0, (background - gray[p]) / span) * INK_GAIN);
    const out = Math.round(255 * (1 - ink));
    rgba[i] = rgba[i + 1] = rgba[i + 2] = out;
    rgba[i + 3] = 255;
  }
  return { inverted };
}

/** 히스토그램에서 비율 q 위치의 값 */
function percentile(hist: Uint32Array, total: number, q: number): number {
  const target = total * q;
  let seen = 0;
  for (let v = 0; v < 256; v++) {
    seen += hist[v];
    if (seen > target) return v;
  }
  return 255;
}
