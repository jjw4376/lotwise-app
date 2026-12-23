// 실행: node docs/brand/make-logo.cjs docs/brand  (Playwright 필요). 앱인토스 콘솔 로고 600×600
// 앱 로고: 가로로 늘어선 매수 회차 4개를 캔들로. 가운데 선이 현재가.
// 앞 두 회차는 손실(파랑, 선 아래), 뒤 두 회차는 이익(빨강, 선 위). 몸통·위아래 꼬리 길이를 제각각으로 해 실제 차트처럼
const { chromium } = require('playwright');
const W = 64, XS = [96, 211, 325, 440], BASE = 300, HALF = 5, WICK = 6;
// [몸통 위, 몸통 아래, 위 꼬리 끝, 아래 꼬리 끝, 색]
const CANDLES = (rise, fall) => [
  [326, 468, 312, 512, fall],
  [338, 396, 322, 452, fall],
  [226, 282, 168, 292, rise],
  [104, 254, 84, 280, rise],
];
const svg = ({ bg, grid, line, rise, fall }) => {
  let body = "";
  CANDLES(rise, fall).forEach(([top, bottom, hi, lo, c], i) => {
    const x = XS[i], cx = x + W / 2 - WICK / 2;
    body += `<rect x="${cx}" y="${hi}" width="${WICK}" height="${lo - hi}" fill="${c}"/>`;
    body += `<rect x="${x}" y="${top}" width="${W}" height="${bottom - top}" rx="3" fill="${c}"/>`;
  });
  return `<svg xmlns="http://www.w3.org/2000/svg" width="600" height="600" viewBox="0 0 600 600">
  <rect width="600" height="600" fill="${bg}"/>
  <rect x="72" y="150" width="456" height="3" fill="${grid}"/>
  <rect x="72" y="447" width="456" height="3" fill="${grid}"/>
  <rect x="72" y="${BASE - HALF}" width="456" height="${HALF * 2}" fill="${line}"/>
  ${body}
</svg>`;
};
const LIGHT = { bg: "#ffffff", grid: "#e8ebef", line: "#1a1e26", rise: "#e0393e", fall: "#2e6bdb" };
const DARK = { bg: "#1a1e26", grid: "#2c3340", line: "#ffffff", rise: "#ff5a5f", fall: "#4d8af0" };
(async () => {
  const b = await chromium.launch(); const p = await b.newPage({ viewport: { width: 600, height: 600 } });
  for (const [m, c] of [["light", LIGHT], ["dark", DARK]]) {
    await p.setContent(`<html><body style="margin:0">${svg(c)}</body></html>`);
    await p.screenshot({ path: `${process.argv[2]}/logo-${m}.png` });
  }
  const img = (c, s, r, sh = true) => `<img src="data:image/svg+xml;base64,${Buffer.from(svg(c)).toString("base64")}" style="width:${s}px;height:${s}px;border-radius:${r}px;${sh ? "box-shadow:0 0 0 1px #e5e8eb" : ""}">`;
  await p.setViewportSize({ width: 480, height: 150 });
  await p.setContent(`<html><body style="margin:0;padding:16px;background:#f2f4f6;display:flex;gap:14px;align-items:center">
    ${img(LIGHT, 112, 28)}${img(LIGHT, 48, 12)}${img(LIGHT, 28, 7)}${img(DARK, 112, 28, false)}</body></html>`);
  await p.screenshot({ path: `${process.argv[2]}/preview.png` });
  await b.close();
})();
