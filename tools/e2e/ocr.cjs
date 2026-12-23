// 글자 인식 시험판 확인. 사용: node tools/e2e/ocr.cjs <출력 폴더> [주소]
// 준비: frontend에서 VITE_OCR_LAB=1로 개발 서버를 띄운다 (기본 주소 http://localhost:5173)
// 가짜 토스 화면 5종을 설정별(1차만 / 2차 PSM 6·7·11 / 3배)로 읽고, 기본 설정에서 첫 후보·평균과 거래 금액 제외·
// 달러 안내·탭 줄 없음 안내·안내와 후보가 함께 나오지 않는지 확인한다.
// 갤러리 고르기(파일 선택), 후보를 눌러야 칸이 채워지는지, 앱 밖 요청이 없는지, 390px·1280px 화면도 본다.
const { chromium } = require("playwright");
const fs = require("fs");
const OUT = process.argv[2] || "out";
const ORIGIN = process.argv[3] || "http://localhost:5173";
const SCREENS = [
  // [버튼 이름, 탭 줄 없음 안내가 나와야 하는지]
  ["D 맨 위 · 달러", false],
  ["E 헤더 · 달러", false], // 달러 안내가 나오고 후보가 없어 탭 줄 안내는 없다
  ["E 헤더 · 원", true],
  ["E2 헤더 · 원(위 티커)", true], // 가격 위 작은 티커가 가격 줄에 끼어들지 않는지
  ["B 홈", true],
];
// [이름, 2차 읽기, 페이지 나누기 버튼, 배율 버튼]. 첫 줄이 기본 설정이다
const SETTINGS = [
  ["2차 PSM 6, 띠 2배 (기본)", true, "한 덩어리(PSM 6)", "2배"],
  ["1차만", false, null, null],
  ["2차 PSM 7", true, "한 줄(PSM 7)", "2배"],
  ["2차 PSM 11", true, "흩어진 글자(PSM 11)", "2배"],
  ["2차 PSM 6, 띠 3배", true, "한 덩어리(PSM 6)", "3배"],
];
const problems = [];

async function apply(page, [, second, seg, scale]) {
  const box = page.getByTestId("ocr-second");
  if (second) await box.check(); else await box.uncheck();
  if (seg) await page.getByRole("button", { name: seg }).click();
  if (scale) await page.getByRole("button", { name: scale }).click();
}

async function read(page) {
  await page.getByRole("button", { name: "이 이미지 읽기" }).click();
  await page.getByTestId("ocr-result").or(page.getByRole("alert")).waitFor({ timeout: 120000 });
  return page.evaluate(() => {
    const text = (id) => document.querySelector(`[data-testid="${id}"]`)?.textContent ?? "";
    return {
      time: text("ocr-time"),
      check: text("ocr-check"),
      notice: text("ocr-notice"),
      hint: text("ocr-hint"),
      cands: [...document.querySelectorAll(".lab-candidate")].map((b) => {
        const caution = b.querySelector(".lab-caution")?.textContent;
        return b.dataset.value + (caution ? `(${caution})` : "");
      }),
    };
  });
}

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  page.on("request", (r) => {
    const u = new URL(r.url());
    // 계산 서버 연결 확인(/health)은 글자 인식과 상관없다
    if (u.origin !== ORIGIN && !u.protocol.startsWith("blob") && u.pathname !== "/health") problems.push(`앱 밖 요청: ${r.url()}`);
  });
  page.on("pageerror", (e) => problems.push(`페이지 오류: ${e.message}`));
  await page.goto(`${ORIGIN}/#/lab/ocr`);

  for (const setting of SETTINGS) {
    await apply(page, setting);
    console.log(`\n## ${setting[0]}`);
    for (const [i, [s, wantHint]] of SCREENS.entries()) {
      await page.getByRole("button", { name: s, exact: true }).click();
      await page.waitForTimeout(300);
      if (setting === SETTINGS[0]) {
        const png = await page.getByTestId("ocr-canvas").evaluate((c) => c.toDataURL("image/png"));
        fs.writeFileSync(`${OUT}/ocr-screen${i}.png`, Buffer.from(png.split(",")[1], "base64"));
      }
      const r = await read(page);
      console.log(`${s}\n  ${r.time}\n  ${r.check}${r.notice ? `\n  안내: ${r.notice}` : ""}\n  후보: ${r.cands.join(", ") || "없음"}`);
      if (setting !== SETTINGS[0]) continue;
      if (/틀림|후보에 있음/.test(r.check)) problems.push(`${s}: ${r.check}`);
      if (r.notice && r.cands.length) problems.push(`${s}: 안내와 후보가 함께 나옴`);
      if (Boolean(r.hint) !== wantHint) problems.push(`${s}: 탭 줄 없음 안내 ${r.hint ? "있음" : "없음"}`);
    }
  }

  // 갤러리 고르기: 저장한 D 화면을 파일로 고른다. 후보를 누르기 전에는 칸이 비어 있어야 한다
  await apply(page, SETTINGS[0]);
  await page.getByTestId("ocr-file").setInputFiles(`${OUT}/ocr-screen0.png`);
  const r = await read(page);
  console.log(`\n파일로 고른 D\n  ${r.time}\n  후보: ${r.cands.join(", ")}`);
  if (await page.getByTestId("ocr-picked").inputValue() !== "") problems.push("후보를 누르기 전에 칸이 채워짐");
  if (!(await page.getByTestId("ocr-crop").isVisible())) problems.push("2차 읽기 이미지가 보이지 않음");
  await page.locator(".lab-candidate").first().click();
  const picked = await page.getByTestId("ocr-picked").inputValue();
  if (picked !== "57340") problems.push(`첫 후보를 눌렀는데 칸이 ${picked}`);

  for (const width of [390, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
    if (overflow) problems.push(`${width}px에서 가로 넘침`);
    await page.screenshot({ path: `${OUT}/ocr-${width}.png`, fullPage: true });
  }
  await browser.close();
  console.log(problems.length ? `\n문제 ${problems.length}건\n- ${problems.join("\n- ")}` : "\n문제 없음");
  process.exit(problems.length ? 1 : 0);
})();
