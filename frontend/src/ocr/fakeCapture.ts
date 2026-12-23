/**
 * 글자 인식 시험용 가짜 토스 화면 캡처. 실제 계좌 화면이 아니라 코드로 그린 지어낸 숫자다.
 * 실제 캡처처럼 360×772 화면을 3배로 그린다 (1080×2316). 글씨 높이는 28~40px,
 * 어두운 배경에 대비 낮은 작은 회색 원 금액, 빨간 헤더 글자와 하트·알림 아이콘을 넣었다.
 * 실제 캡처에서 한 번에 읽으면 깨지던 모양을 가짜 화면에서 먼저 재현하려고 이렇게 그린다 (D26).
 *
 * 화면 정의(FAKE_SCREENS)는 그리기와 단위 테스트가 함께 쓴다. 테스트는 글자 인식 없이
 * 정의의 글자와 위치로 단어를 만들어 줄 묶기·후보 순서를 확인한다 (fakeWords). 아이콘은 글자가 아니라 빠진다.
 */
import type { OcrWord } from "./lines";

export type Tone = "main" | "sub" | "dim" | "rise" | "fall";

export interface FakeItem {
  text: string;
  /** 글자 왼쪽(align이 right면 오른쪽) x, 글자 기준선 y (논리 픽셀) */
  x: number;
  y: number;
  size: number;
  weight?: number;
  tone?: Tone;
  align?: "left" | "right";
}

/** 글자가 아닌 그림. 글자 인식을 헷갈리게 하는 헤더 아이콘들 */
export interface FakeIcon {
  kind: "back" | "heart" | "bell" | "pill" | "logo";
  /** 가운데 x, y와 크기 (논리 픽셀) */
  x: number;
  y: number;
  size: number;
}

export interface FakeScreen {
  label: string;
  items: FakeItem[];
  icons: FakeIcon[];
  /** 첫 후보가 되어야 하는 값. 현재가가 화면에 없으면 null */
  price: string | null;
  /** 후보에 나오면 안 되는 값 (평균 단가, 거래 가격 등) */
  excluded: string[];
  /** 달러만 있어 안내가 나와야 하면 true */
  dollarNotice: boolean;
}

export const FAKE_WIDTH = 360;
export const FAKE_HEIGHT = 772;
export const FAKE_SCALE = 3;
const R = FAKE_WIDTH - 20; // 오른쪽 맞춤 x

const tabs: FakeItem[] = ["차트", "호가", "내 주식", "종목정보", "옵션", "커뮤니티"].reduce<{ x: number; items: FakeItem[] }>(
  (acc, t) => ({ x: acc.x + t.length * 14 + 12, items: [...acc.items, { text: t, x: acc.x, y: 0, size: 14, weight: 600, tone: t === "내 주식" ? "main" : "sub" }] }),
  { x: 20, items: [] },
).items;
const tabRow = (y: number): FakeItem[] => tabs.map((t) => ({ ...t, y }));

/** 스크롤한 헤더: 뒤로 가기, 티커, 가격, 등락률, 오른쪽 하트·알림 */
const header = (price: string, change: string): { items: FakeItem[]; icons: FakeIcon[] } => ({
  items: [
    { text: "SOXL", x: 44, y: 62, size: 14, weight: 700 },
    { text: price, x: 86, y: 62, size: 13, weight: 500, tone: "rise" },
    { text: change, x: 89 + price.length * 7.4, y: 62, size: 12, weight: 400, tone: "rise" },
  ],
  icons: [
    { kind: "back", x: 24, y: 57, size: 18 },
    { kind: "heart", x: 104 + price.length * 7.4 + change.length * 6.6, y: 57, size: 18 },
    { kind: "bell", x: 128 + price.length * 7.4 + change.length * 6.6, y: 57, size: 18 },
  ],
});

/** 스크롤한 종목 화면의 거래: 날짜 줄, 그 아래 "구매 n주"와 "주당 금액" */
const tradeRows = (startY: number, rows: [string, string, string][]): FakeItem[] =>
  rows.flatMap(([date, qty, each], i) => {
    const y = startY + i * 64;
    return [
      { text: date, x: 20, y, size: 12, tone: "sub" as Tone },
      { text: qty, x: 20, y: y + 24, size: 14 },
      { text: each, x: R, y: y + 24, size: 14, align: "right" as const },
    ];
  });

const dollarHeader = header("$41.90", "+0.5%");
const wonHeader = header("57,410원", "+0.04%");

/**
 * 실제 토스 원 모드 헤더 모양(2026-12-05 실제 캡처): 작은 회색 티커가 가격 바로 위에 있고 오른쪽에 큰 아이콘 두 개.
 * 글자 인식이 큰 아이콘을 키 큰 글자로 읽으면 줄의 세로 범위가 넓어져, 예전 줄 묶기는 위의 티커를
 * 가격 줄에 넣어 "57,410SOXL원"처럼 숫자와 "원" 사이에 끼웠다 (lines.ts).
 */
const wonHeaderTall: { items: FakeItem[]; icons: FakeIcon[] } = {
  items: [
    { text: "SOXL", x: 160, y: 50, size: 10, tone: "sub" },
    { text: "57,410원", x: 132, y: 69, size: 14, weight: 600, tone: "rise" },
    { text: "+0.04%", x: 190, y: 69, size: 12, tone: "rise" },
  ],
  icons: [
    { kind: "back", x: 24, y: 60, size: 18 },
    { kind: "heart", x: 290, y: 60, size: 28 },
    { kind: "bell", x: 326, y: 60, size: 28 },
  ],
};

export const FAKE_SCREENS = {
  // D: 종목 화면 맨 위, 달러 모드. 큰 달러 옆 작은 회색 원 금액이 현재가, 탭 줄 아래 평균 단가는 금액이 비슷하다
  dollarTop: {
    label: "D 맨 위 · 달러",
    price: "57340",
    excluded: ["56860"],
    dollarNotice: false,
    icons: [
      { kind: "back", x: 24, y: 57, size: 18 },
      { kind: "heart", x: 300, y: 57, size: 20 },
      { kind: "bell", x: 334, y: 57, size: 20 },
      { kind: "pill", x: 318, y: 177, size: 22 },
    ],
    items: [
      { text: "9:41", x: 24, y: 24, size: 14, weight: 600 },
      { text: "디렉시온 미국 반도체 3배 ETF", x: 20, y: 112, size: 15, weight: 600 },
      { text: "SOXL", x: 20, y: 134, size: 13, tone: "sub" },
      { text: "$41.87", x: 20, y: 182, size: 26, weight: 700 },
      { text: "57,340원", x: 118, y: 182, size: 13, tone: "dim" },
      { text: "$ | 원", x: 318, y: 181, size: 11, tone: "sub", align: "right" },
      { text: "프리마켓 +$0.22 (0.5%)", x: 20, y: 210, size: 13, tone: "rise" },
      ...tabRow(262),
      { text: "1주 평균", x: 20, y: 318, size: 13, tone: "sub" },
      { text: "$41.52", x: 20, y: 350, size: 22, weight: 700 },
      { text: "56,860원", x: 20, y: 376, size: 13, tone: "dim" },
      { text: "보유 수량", x: 20, y: 426, size: 13, tone: "sub" },
      { text: "14주", x: R, y: 426, size: 14, align: "right" },
      { text: "총 금액", x: 20, y: 462, size: 13, tone: "sub" },
      { text: "$586.18 +4.90 (0.8%)", x: R, y: 462, size: 14, tone: "rise", align: "right" },
      { text: "투자 원금", x: 20, y: 498, size: 13, tone: "sub" },
      { text: "$581.28", x: R, y: 498, size: 14, align: "right" },
    ],
  },
  // E 달러: 스크롤해서 헤더만 남은 달러 모드. 원 금액이 없다
  dollarHeader: {
    label: "E 헤더 · 달러",
    price: null,
    excluded: [],
    dollarNotice: true,
    icons: dollarHeader.icons,
    items: [
      { text: "9:41", x: 24, y: 24, size: 14, weight: 600 },
      ...dollarHeader.items,
      ...tradeRows(110, [
        ["2026.06.24", "구매 2주", "주당 $41.62"],
        ["2026.06.06", "구매 1주", "주당 $40.15"],
        ["2026.05.21", "구매 3주", "주당 $38.94"],
        ["2026.05.03", "판매 1주", "주당 $39.80"],
        ["2026.04.18", "구매 2주", "주당 $36.47"],
        ["2026.04.02", "구매 1주", "주당 $34.20"],
        ["2026.03.19", "구매 2주", "주당 $35.11"],
        ["2026.03.05", "구매 1주", "주당 $33.08"],
      ]),
    ],
  },
  // E 원 (A 모양): 빨간 헤더 "SOXL 57,410원 +0.04%" 아래 거래 줄. 맨 위 거래의 주당 금액이 현재가와 비슷하다
  wonHeader: {
    label: "E 헤더 · 원",
    price: "57410",
    excluded: [],
    dollarNotice: false,
    icons: wonHeader.icons,
    items: [
      { text: "9:41", x: 24, y: 24, size: 14, weight: 600 },
      ...wonHeader.items,
      ...tradeRows(110, [
        ["2026.06.24", "구매 2주", "주당 57,180원"],
        ["2026.06.06", "구매 1주", "주당 55,240원"],
        ["2026.05.21", "구매 3주", "주당 53,880원"],
        ["2026.05.03", "판매 1주", "주당 54,960원"],
        ["2026.04.18", "구매 2주", "주당 50,370원"],
        ["2026.04.02", "구매 1주", "주당 47,250원"],
        ["2026.03.19", "구매 2주", "주당 48,610원"],
        ["2026.03.05", "구매 1주", "주당 45,820원"],
        ["2026.02.22", "구매 1주", "주당 44,930원"],
        ["2026.02.08", "구매 2주", "주당 42,560원"],
      ]),
    ],
  },
  // E2 원: 실제 헤더처럼 가격 위에 작은 티커, 오른쪽에 큰 아이콘. 티커가 가격 줄에 끼어들면 안 된다
  wonHeaderTall: {
    label: "E2 헤더 · 원(위 티커)",
    price: "57410",
    excluded: [],
    dollarNotice: false,
    icons: wonHeaderTall.icons,
    items: [
      { text: "9:41", x: 24, y: 24, size: 14, weight: 600 },
      ...wonHeaderTall.items,
      ...tradeRows(120, [
        ["2026.06.24", "구매 2주", "주당 57,180원"],
        ["2026.06.06", "구매 1주", "주당 55,240원"],
        ["2026.05.21", "구매 3주", "주당 53,880원"],
        ["2026.05.03", "판매 1주", "주당 54,960원"],
        ["2026.04.18", "구매 2주", "주당 50,370원"],
        ["2026.04.02", "구매 1주", "주당 47,250원"],
        ["2026.03.19", "구매 2주", "주당 48,610원"],
        ["2026.03.05", "구매 1주", "주당 45,820원"],
      ]),
    ],
  },
  // B: 홈 화면. 종목 줄 금액은 평가금(아래 줄 "11주"), 가장 큰 글자는 내 투자 합계. 현재가는 화면에 없다
  home: {
    label: "B 홈",
    price: null,
    excluded: [],
    dollarNotice: false,
    icons: [
      { kind: "logo", x: 36, y: 240, size: 28 },
      { kind: "logo", x: 36, y: 306, size: 28 },
      { kind: "logo", x: 36, y: 372, size: 28 },
    ],
    items: [
      { text: "9:41", x: 24, y: 24, size: 14, weight: 600 },
      { text: "내 투자", x: 20, y: 110, size: 14, tone: "sub" },
      { text: "1,284,500원", x: 20, y: 146, size: 26, weight: 700 },
      { text: "+52,300원 (4.2%)", x: 20, y: 172, size: 13, tone: "rise" },
      { text: "SOXL", x: 64, y: 236, size: 15, weight: 600 },
      { text: "603,000원", x: R, y: 236, size: 15, weight: 600, align: "right" },
      { text: "11주", x: R, y: 258, size: 13, tone: "dim", align: "right" },
      { text: "TQQQ", x: 64, y: 302, size: 15, weight: 600 },
      { text: "418,200원", x: R, y: 302, size: 15, weight: 600, align: "right" },
      { text: "6주", x: R, y: 324, size: 13, tone: "dim", align: "right" },
      { text: "엔비디아", x: 64, y: 368, size: 15, weight: 600 },
      { text: "263,300원", x: R, y: 368, size: 15, weight: 600, align: "right" },
      { text: "1주", x: R, y: 390, size: 13, tone: "dim", align: "right" },
    ],
  },
} satisfies Record<string, FakeScreen>;

export type FakeScreenId = keyof typeof FAKE_SCREENS;

const FONT = '"Pretendard Variable", Pretendard, "Apple SD Gothic Neo", "Malgun Gothic", sans-serif';
// 토스 어두운 화면 색. dim은 큰 달러 옆 작은 원 금액처럼 대비가 낮은 회색. 등락 색은 앱과 같은 CSS 변수에서 읽는다
const DARK = { bg: "#17171c", main: "#f2f4f6", sub: "#8b929b", dim: "#5f6670", pill: "#2c2c35" };

export async function drawFakeScreen(canvas: HTMLCanvasElement, screen: FakeScreen, scale = FAKE_SCALE): Promise<void> {
  await document.fonts?.load(`700 26px ${FONT}`).catch(() => undefined);
  // 크기와 배율은 글꼴을 기다린 뒤 한 번에 정한다. 그리기가 겹쳐 불려도(개발 모드의 두 번 실행)
  // setTransform은 배율을 덮어쓰므로 3배가 9배로 쌓이지 않는다.
  canvas.width = FAKE_WIDTH * scale;
  canvas.height = FAKE_HEIGHT * scale;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("이 기기에서 그림판(canvas)을 쓸 수 없습니다.");
  ctx.setTransform(scale, 0, 0, scale, 0, 0);
  ctx.fillStyle = DARK.bg;
  ctx.fillRect(0, 0, FAKE_WIDTH, FAKE_HEIGHT);
  for (const icon of screen.icons) drawIcon(ctx, icon);
  const color: Record<Tone, string> = { main: DARK.main, sub: DARK.sub, dim: DARK.dim, rise: cssVar("--rise"), fall: cssVar("--fall") };
  for (const it of screen.items) {
    ctx.font = `${it.weight ?? 400} ${it.size}px ${FONT}`;
    ctx.fillStyle = color[it.tone ?? "main"];
    ctx.textAlign = it.align ?? "left";
    ctx.fillText(it.text, it.x, it.y);
  }
}

function drawIcon(ctx: CanvasRenderingContext2D, { kind, x, y, size }: FakeIcon): void {
  const h = size / 2;
  ctx.save();
  ctx.strokeStyle = DARK.main;
  ctx.lineWidth = 1.8;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.beginPath();
  if (kind === "back") {
    ctx.moveTo(x + h * 0.4, y - h * 0.8);
    ctx.lineTo(x - h * 0.4, y);
    ctx.lineTo(x + h * 0.4, y + h * 0.8);
    ctx.stroke();
  } else if (kind === "heart") {
    ctx.moveTo(x, y + h * 0.8);
    ctx.bezierCurveTo(x - h * 1.2, y - h * 0.1, x - h * 0.6, y - h * 1.1, x, y - h * 0.4);
    ctx.bezierCurveTo(x + h * 0.6, y - h * 1.1, x + h * 1.2, y - h * 0.1, x, y + h * 0.8);
    ctx.stroke();
  } else if (kind === "bell") {
    ctx.moveTo(x - h * 0.8, y + h * 0.5);
    ctx.lineTo(x - h * 0.6, y - h * 0.2);
    ctx.quadraticCurveTo(x - h * 0.6, y - h * 0.9, x, y - h * 0.9);
    ctx.quadraticCurveTo(x + h * 0.6, y - h * 0.9, x + h * 0.6, y - h * 0.2);
    ctx.lineTo(x + h * 0.8, y + h * 0.5);
    ctx.closePath();
    ctx.moveTo(x - h * 0.25, y + h * 0.8);
    ctx.lineTo(x + h * 0.25, y + h * 0.8);
    ctx.stroke();
  } else if (kind === "pill") {
    ctx.fillStyle = DARK.pill;
    ctx.roundRect(x - size * 1.3, y - h, size * 2.6, size, h);
    ctx.fill();
  } else {
    ctx.fillStyle = "#3a3f4a";
    ctx.arc(x, y, h, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

/**
 * 글자 인식 없이 화면 정의에서 단어를 만든다 (단위 테스트용). 빈칸으로 나눈 낱말마다 위치를 어림한다.
 * 글자 폭은 크기의 0.6배, 높이는 기준선 위 0.75배·아래 0.2배로 잡는다.
 */
export function fakeWords(screen: FakeScreen, scale = FAKE_SCALE): OcrWord[] {
  return screen.items.flatMap((it) => {
    const charW = it.size * 0.6;
    const total = it.text.length * charW;
    let x = it.align === "right" ? it.x - total : it.x;
    const words: OcrWord[] = [];
    for (const part of it.text.split(" ")) {
      if (part) {
        words.push({
          text: part,
          bbox: {
            x0: x * scale, x1: (x + part.length * charW) * scale,
            y0: (it.y - it.size * 0.75) * scale, y1: (it.y + it.size * 0.2) * scale,
          },
        });
      }
      x += (part.length + 1) * charW;
    }
    return words;
  });
}

function cssVar(name: string): string {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
}

export function canvasToBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("캡처 이미지를 만들지 못했습니다."))), "image/png"),
  );
}
