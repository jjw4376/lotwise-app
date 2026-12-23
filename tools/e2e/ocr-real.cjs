// 실제 토스 캡처로 글자 인식을 로컬에서 시험한다. 폰으로 오가는 횟수를 줄이려는 도구다.
// 사용: node tools/e2e/ocr-real.cjs <캡처 폴더> [--all] [주소]   (어느 폴더에서 실행해도 된다)
//   준비: frontend에서 VITE_OCR_LAB=1로 개발 서버를 띄운다 (기본 주소 http://localhost:5173)
//         playwright는 저장소 의존성이 아니다: 저장소 맨 위에서 npm i --no-save playwright; npx playwright install chromium
//   캡처 폴더: 상대 경로는 실행 위치가 아니라 저장소 맨 위 기준이다 (_private/ocr → <저장소>/_private/ocr).
//     저장소 밖, 또는 저장소 안이면 _private/ 아래만 받는다 (.gitignore에 있음). 이미지는 절대 커밋하지 않는다.
//   캡처 폴더의 answers.json에 정답을 적는다. 현재가가 없는 화면(달러 헤더, 홈)은 null
//     { "won-header.png": "60000", "dollar-top.png": "61000", "dollar-header.png": null }
//   --all: 기본 설정 외에 1차만, 2차 PSM 7·11도 돌린다
//
// 출력은 파일마다 맞음/틀림, 정답의 후보 순위, 안내가 떴는지, 시간뿐이다.
// 읽은 글자와 금액은 출력하지도 저장하지도 않는다 (화면 캡처도 남기지 않는다).
const fs = require("fs");
const path = require("path");

const REPO = path.resolve(__dirname, "..", "..");
const PRIVATE = path.join(REPO, "_private");

let chromium;
try {
  ({ chromium } = require("playwright"));
} catch (e) {
  // playwright 자체가 없을 때만 안내한다. 다른 모듈 오류는 그대로 보여 준다
  if (e.code !== "MODULE_NOT_FOUND" || !String(e.message).includes("'playwright'")) throw e;
  console.error(
    "playwright가 설치돼 있지 않습니다 (저장소 의존성에 넣지 않았습니다).\n" +
      "저장소 맨 위에서 설치한 뒤 다시 실행하세요:\n" +
      `  cd ${REPO}; npm i --no-save playwright; npx playwright install chromium`,
  );
  process.exit(2);
}

const args = process.argv.slice(2);
const all = args.includes("--all");
const [dir, origin = "http://localhost:5173"] = args.filter((a) => a !== "--all");
const SETTINGS = [
  ["기본(1차, 후보 없을 때만 2차: 달러 줄 오른쪽 3배·없으면 띠 2배, PSM 6)", true, "한 덩어리(PSM 6)", "2배"],
  ...(all ? [
    ["1차만", false, null, null],
    ["2차 PSM 7", true, "한 줄(PSM 7)", "2배"],
    ["2차 PSM 11", true, "흩어진 글자(PSM 11)", "2배"],
  ] : []),
];

function fail(msg) {
  console.error(msg);
  process.exit(2);
}

function inside(child, parent) {
  const rel = path.relative(parent, child);
  return rel === "" || (!rel.startsWith("..") && !path.isAbsolute(rel));
}

if (!dir) fail("사용: node tools/e2e/ocr-real.cjs <캡처 폴더> [--all] [주소]");
// 상대 경로는 저장소 맨 위 기준 (frontend 등 다른 폴더에서 실행해도 같은 폴더를 가리키게)
const folder = path.resolve(REPO, dir);
if (inside(folder, REPO) && !inside(folder, PRIVATE)) {
  fail(`캡처 폴더가 저장소 안에 있습니다: ${folder}\n저장소 밖이나 _private/ 아래에 두세요 (커밋되지 않게).`);
}
const answersFile = path.join(folder, "answers.json");
if (!fs.existsSync(answersFile)) fail(`정답 파일이 없습니다: ${answersFile}`);
let answers;
try {
  answers = JSON.parse(fs.readFileSync(answersFile, "utf8"));
} catch (e) {
  fail(`answers.json을 읽지 못했습니다: ${e.message}`);
}
const entries = Object.entries(answers);
if (entries.length === 0) fail("answers.json에 파일이 하나도 없습니다.");
for (const [name, price] of entries) {
  if (!fs.existsSync(path.join(folder, name))) fail(`answers.json에 적힌 파일이 없습니다: ${name}`);
  if (price !== null && !/^\d+(\.\d+)?$/.test(String(price))) fail(`${name}: 정답은 쉼표 없는 숫자 문자열이거나 null이어야 합니다.`);
}

async function apply(page, [, second, seg, scale]) {
  const box = page.getByTestId("ocr-second");
  if (second) await box.check(); else await box.uncheck();
  if (seg) await page.getByRole("button", { name: seg }).click();
  if (scale) await page.getByRole("button", { name: scale }).click();
}

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  let external = 0;
  page.on("request", (r) => {
    const u = new URL(r.url());
    if (u.origin !== new URL(origin).origin && !u.protocol.startsWith("blob") && u.pathname !== "/health") external += 1;
  });
  await page.goto(`${origin}/#/lab/ocr`);
  let wrong = 0;
  for (const setting of SETTINGS) {
    await apply(page, setting);
    console.log(`\n## ${setting[0]}`);
    for (const [name, price] of entries) {
      await page.getByTestId("ocr-file").setInputFiles(path.join(folder, name));
      // 고른 이미지가 화면에 반영된 뒤에 읽는다. 바로 누르면 앞 이미지를 읽을 수 있다
      // (2026-12-05 기본 설정에서 won-daily 자리에 앞 파일 dollar-header 결과가 나왔다)
      await page.locator(`[data-testid="ocr-source"][data-name="${name.replace(/"/g, '\\"')}"]`).waitFor({ timeout: 30000 });
      await page.getByRole("button", { name: "이 이미지 읽기" }).click();
      await page.getByTestId("ocr-result").or(page.getByRole("alert")).waitFor({ timeout: 180000 });
      // 화면에서 값만 꺼내 여기서 비교한다. 글자·금액은 출력하지 않는다
      const r = await page.evaluate(() => ({
        failed: Boolean(document.querySelector('[role="alert"]')),
        values: [...document.querySelectorAll(".lab-candidate")].map((b) => b.dataset.value),
        notice: Boolean(document.querySelector('[data-testid="ocr-notice"]')),
        hint: Boolean(document.querySelector('[data-testid="ocr-hint"]')),
        time: (document.querySelector('[data-testid="ocr-time"]')?.textContent ?? "").replace(/\s+/g, " ").trim(),
      }));
      if (r.failed) {
        wrong += 1;
        console.log(`${name}: 읽기 실패`);
        continue;
      }
      const extra = `후보 ${r.values.length}개${r.notice ? " · 안내 있음" : ""}${r.hint ? " · 탭 줄 없음 안내" : ""} · ${r.time}`;
      if (price === null) {
        // 현재가가 없는 화면은 후보 없이 안내가 나오거나, 탭 줄 없음 안내와 함께 주의 표시 후보가 나와야 한다
        const ok = r.notice || r.hint;
        if (!ok) wrong += 1;
        console.log(`${name}: ${ok ? "맞음" : "틀림"} (현재가 없는 화면) · ${extra}`);
        continue;
      }
      const rank = r.values.indexOf(String(price)) + 1;
      if (rank !== 1) wrong += 1;
      const verdict = rank === 1 ? "맞음 (1위)" : rank > 1 ? `틀림 (정답 ${rank}위)` : "틀림 (후보에 없음)";
      console.log(`${name}: ${verdict} · ${extra}`);
    }
  }
  await browser.close();
  if (external) console.log(`\n앱 밖 요청 ${external}건 (있으면 안 됨)`);
  console.log(wrong || external ? `\n틀림 ${wrong}건` : "\n모두 맞음");
  process.exit(wrong || external ? 1 : 0);
})();
