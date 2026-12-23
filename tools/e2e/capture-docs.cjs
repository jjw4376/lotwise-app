// README에 넣을 화면(PNG)과 짧은 동작 영상(GIF)을 찍는다.
// 사용: node tools/e2e/capture-docs.cjs [출력 폴더] [--gif]   (기본: docs/screenshots, 어느 폴더에서 실행해도 된다)
//   --gif: 정지 화면은 건너뛰고 영상만 다시 찍는다
//   준비: 계산 서버(uvicorn)와 frontend 개발 서버(npm run dev)를 띄운다.
//         저장소 맨 위에서 npm i --no-save playwright ffmpeg-static; node node_modules/ffmpeg-static/install.js; npx playwright install chromium
//   환경변수: LOTWISE_WEB  화면 주소 (기본 http://localhost:5173/#)
//             LOTWISE_API  계산 서버 주소. 화면의 VITE_API_URL과 같아야 한다 (기본 http://127.0.0.1:8000)
//             PYTHON       가짜 PDF를 만들 파이썬 (기본 python, requirements-dev.txt가 설치된 것)
//
// 데이터는 가짜만 쓴다: 예시 원장(frontend/src/demo/soxl-ledger.json)과 backend/tests/sample_pdf.py의 PDF.
// 다른 파일은 받지 않는다. 예시 모드는 읽기 전용이라, 거래를 넣는 화면은 같은 예시 원장을 '내 기록'에 넣고 찍는다.
const { execFileSync } = require("child_process");
const fs = require("fs");
const os = require("os");
const path = require("path");

const REPO = path.resolve(__dirname, "..", "..");
const args = process.argv.slice(2);
const GIF_ONLY = args.includes("--gif");
const OUT = path.resolve(args.find((a) => !a.startsWith("--")) || path.join(REPO, "docs", "screenshots"));
const BASE = process.env.LOTWISE_WEB || "http://localhost:5173/#";
const API = (process.env.LOTWISE_API || "http://127.0.0.1:8000").replace(/\/+$/, "");
const PYTHON = process.env.PYTHON || "python";

const PHONE = { viewport: { width: 390, height: 844 }, locale: "ko-KR", timezoneId: "Asia/Seoul" };
const PNG_LIMIT = 400_000;
const GIF_LIMIT = 2_000_000;
const WAKE_EVERY_MS = 5_000;
const WAKE_LIMIT_MS = 90_000;

function requireTool(name) {
  try {
    return require(name);
  } catch (e) {
    if (e.code !== "MODULE_NOT_FOUND" || !String(e.message).includes(`'${name}'`)) throw e;
    console.error(
      `${name}이(가) 설치돼 있지 않습니다 (저장소 의존성에 넣지 않았습니다).\n` +
        `  cd ${REPO}; npm i --no-save playwright ffmpeg-static; node node_modules/ffmpeg-static/install.js; npx playwright install chromium`,
    );
    process.exit(2);
  }
}
const { chromium } = requireTool("playwright");
const ffmpegPath = requireTool("ffmpeg-static");

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const ffmpeg = (...args) => execFileSync(ffmpegPath, ["-y", "-loglevel", "error", ...args]);

// ── 준비 ──

async function healthy(timeoutMs) {
  try {
    return (await fetch(`${API}/health`, { signal: AbortSignal.timeout(timeoutMs) })).ok;
  } catch {
    return false; // 아직 닿지 않음. 부르는 쪽이 다시 시도하거나 멈춘다
  }
}

/** 무료 서버(onrender.com)는 잠들어 있을 수 있어 깨어날 때까지 기다린다. 로컬 서버는 한 번만 확인한다. */
async function waitForServer() {
  if (!new URL(API).hostname.endsWith("onrender.com")) {
    if (await healthy(WAKE_EVERY_MS)) return;
    throw new Error(`계산 서버가 답하지 않습니다: ${API} (backend에서 uvicorn lotwise.api:app)`);
  }
  const start = Date.now();
  while (Date.now() - start < WAKE_LIMIT_MS) {
    const asked = Date.now();
    if (await healthy(WAKE_EVERY_MS)) return;
    console.log(`계산 서버를 깨우는 중 (${Math.round((Date.now() - start) / 1000)}초)`);
    await sleep(Math.max(0, WAKE_EVERY_MS - (Date.now() - asked)));
  }
  throw new Error(`계산 서버가 ${WAKE_LIMIT_MS / 1000}초 안에 깨어나지 않았습니다: ${API}`);
}

function makeFakePdf(dir) {
  const file = path.join(dir, "sample-statement.pdf");
  const code = "import sys; from tests.sample_pdf import SOXL_ROWS, make_pdf; open(sys.argv[1], 'wb').write(make_pdf(SOXL_ROWS))";
  execFileSync(PYTHON, ["-c", code, file], { cwd: path.join(REPO, "backend") });
  return file;
}

// ── 화면 조작 ──

async function settle(p, ms = 500) {
  await p.waitForLoadState("networkidle");
  await p.waitForTimeout(ms);
}

/** 선택한 곳이 위쪽 안내 띠와 붙박이 탭(.asset-tabs)에 가리지 않게 화면 위쪽으로 내린다. */
async function scrollTo(p, selector, { gap = 16, smooth = false } = {}) {
  await p.locator(selector).first().evaluate((el, o) => {
    const banner = document.querySelector(".top-banners")?.getBoundingClientRect().height ?? 0;
    const tabs = document.querySelector(".asset-tabs");
    const sticky = tabs && tabs !== el ? tabs.getBoundingClientRect().height + 8 : 0; // 8: styles.css의 top
    const top = el.getBoundingClientRect().top + window.scrollY - banner - sticky - o.gap;
    window.scrollTo({ top, behavior: o.smooth ? "smooth" : "instant" });
  }, { gap, smooth });
  await p.waitForTimeout(smooth ? 700 : 150);
}

const tab = (p, name) => p.getByRole("tab", { name, exact: true }).click();

/** 예시 모드(읽기 전용)를 켠다. */
async function openDemo(p) {
  await p.goto(`${BASE}/`);
  await p.getByRole("button", { name: "예시로 둘러보기" }).click();
  await p.getByText("건너뛰기").click();
  await settle(p);
}

/** 가짜 예시 원장을 '내 기록'으로 넣은 새 창. */
async function newPageWithLedger(browser, options) {
  const ctx = await browser.newContext(options);
  const ledger = JSON.parse(fs.readFileSync(path.join(REPO, "frontend/src/demo/soxl-ledger.json"), "utf8"));
  ledger.asset.id = 1;
  await ctx.addInitScript((l) => {
    if (localStorage.getItem("lotwise:ledgers")) return;
    localStorage.setItem("lotwise:ledgers", JSON.stringify({ version: 1, ledgers: [l] }));
    localStorage.setItem("lotwise:price:1", "60000");
  }, ledger);
  return ctx.newPage();
}

// ── 저장 ──

/** PNG로 찍고 무손실로 다시 압축한다. */
async function shot(p, name) {
  const file = path.join(OUT, `${name}.png`);
  await p.evaluate(() => { if (document.activeElement instanceof HTMLElement) document.activeElement.blur(); });
  await p.mouse.move(0, 0); // 마우스가 올라간 줄이 회색으로 찍히지 않게
  await p.screenshot({ path: file, animations: "disabled" });
  const small = path.join(OUT, `${name}.tmp.png`);
  ffmpeg("-i", file, "-pix_fmt", "rgb24", "-compression_level", "9", "-pred", "mixed", small);
  if (fs.statSync(small).size < fs.statSync(file).size) fs.renameSync(small, file);
  else fs.rmSync(small);
  report(file, PNG_LIMIT);
}

function report(file, limit) {
  const { size } = fs.statSync(file);
  console.log(`${path.basename(file)}  ${Math.round(size / 1000)}KB`);
  if (size > limit) throw new Error(`${path.basename(file)} 용량이 ${limit / 1000}KB를 넘었습니다`);
}

/** run이 도는 동안의 화면을 JPEG 프레임으로 모아 GIF로 만든다. */
async function record(p, dir, file, run) {
  const cdp = await p.context().newCDPSession(p);
  const frames = [];
  cdp.on("Page.screencastFrame", ({ data, metadata, sessionId }) => {
    const name = `${String(frames.length).padStart(5, "0")}.jpg`;
    fs.writeFileSync(path.join(dir, name), Buffer.from(data, "base64"));
    frames.push({ name, at: metadata.timestamp });
    cdp.send("Page.screencastFrameAck", { sessionId }).catch(() => {}); // 끝난 뒤 도착한 프레임은 답할 곳이 없다
  });
  await cdp.send("Page.startScreencast", { format: "jpeg", quality: 92 });
  await run();
  const end = Date.now() / 1000;
  await cdp.send("Page.stopScreencast");
  if (frames.length === 0) throw new Error("영상 프레임을 하나도 받지 못했습니다");

  // 화면이 바뀔 때만 프레임이 오므로 다음 프레임까지의 시간을 길이로 쓴다
  const list = frames.map((f, i) => {
    const seconds = Math.max(0.001, (frames[i + 1]?.at ?? end) - f.at);
    return `file '${f.name}'\nduration ${seconds.toFixed(4)}`;
  });
  list.push(`file '${frames.at(-1).name}'`); // concat은 마지막 길이를 쓰려면 파일을 한 번 더 적어야 한다
  const listFile = path.join(dir, "frames.txt");
  fs.writeFileSync(listFile, list.join("\n"));
  ffmpeg(
    "-f", "concat", "-i", listFile,
    "-vf", "fps=12,scale=360:-2:flags=lanczos,split[a][b];[a]palettegen=max_colors=64:stats_mode=full[p];[b][p]paletteuse=dither=none:diff_mode=rectangle",
    "-t", (end - frames[0].at).toFixed(2), file,
  );
  console.log(`영상 길이 ${(end - frames[0].at).toFixed(1)}초`);
  report(file, GIF_LIMIT);
}

// ── 찍을 화면 ──

async function captureDemo(browser) {
  const p = await (await browser.newContext({ ...PHONE, deviceScaleFactor: 2 })).newPage();
  await p.goto(`${BASE}/`);
  await settle(p);
  await shot(p, "01-intro");

  await openDemo(p);
  await p.goto(`${BASE}/`);
  await p.locator(".asset-card .meta").waitFor();
  await settle(p);
  await shot(p, "02-asset-list");

  await p.goto(`${BASE}/assets/0`);
  await p.locator(".rung").first().waitFor();
  await settle(p);
  await scrollTo(p, ".asset-tabs");
  await shot(p, "03-lots");

  await p.goto(`${BASE}/tax`);
  await settle(p, 1000);
  await shot(p, "09-tax");

  await p.goto(`${BASE}/me`);
  await settle(p);
  await shot(p, "10-me");

  // 서버를 깨우는 중: 계산 응답을 붙잡아 앱의 실제 안내 띠(ServerBanner)를 띄운다
  await p.goto("about:blank");
  let release;
  const held = new Promise((r) => { release = r; });
  await p.route(`${API}/**`, async (route) => { await held; await route.continue(); });
  await p.goto(`${BASE}/`);
  await p.locator(".server-banner[role=status]").waitFor({ timeout: 10_000 });
  await shot(p, "11-server-waking");
  release();
  await p.locator(".server-banner").waitFor({ state: "detached" });
  await p.context().close();
}

async function captureTradeAndSplit(browser) {
  const p = await newPageWithLedger(browser, { ...PHONE, deviceScaleFactor: 2 });
  await p.goto(`${BASE}/assets/1?tab=trades`);
  await settle(p);
  await tab(p, "직접 입력");
  await p.fill("#tf-date", "2026-05-13");
  await p.fill("#tf-qty", "2.5");
  await p.fill("#tf-settled", "120120");
  await p.fill("#tf-fee", "120");
  await scrollTo(p, "#h-add");
  await shot(p, "04-add-trade");

  await tab(p, "분할·병합");
  await p.fill("#tf-split-date", "2026-05-14");
  await p.fill("#tf-split-from", "10");
  await p.fill("#tf-split-to", "1");
  await scrollTo(p, "#h-add");
  await shot(p, "05-split-input");

  await p.getByRole("button", { name: "분할·병합 기록" }).click();
  await p.locator("form .done").waitFor();
  await p.fill("#price", "600000"); // 10주가 1주가 됐으므로 현재가도 10배
  await tab(p, "매수분");
  await settle(p, 1000);
  await p.evaluate(() => window.scrollTo(0, 0));
  await shot(p, "06-split-result");
  await p.context().close();
}

async function captureImport(browser, pdf) {
  const p = await (await browser.newContext({ ...PHONE, deviceScaleFactor: 2 })).newPage();
  await p.goto(`${BASE}/`);
  await p.getByRole("button", { name: "내 거래로 시작하기" }).click();
  await p.fill("#ticker", "SOXL");
  await p.fill("#name", "디렉시온 반도체 3배 (예시)");
  await p.getByRole("button", { name: "종목 추가" }).last().click();
  await p.locator("#statement").waitFor({ state: "attached" });
  await p.setInputFiles("#statement", pdf);
  const apply = p.getByRole("button", { name: /새 거래 3건 기록/ });
  await apply.waitFor();
  await tab(p, "최근 산 것부터"); // 예시 매도는 물타기로 산 6주를 판 것이다
  await scrollTo(p, "label[for=statement]");
  await shot(p, "07-import-preview");

  await apply.click();
  await p.getByText("3건을 기록했습니다").waitFor();
  await settle(p);
  await scrollTo(p, "#h-add");
  await shot(p, "08-import-done");
  await p.context().close();
}

async function captureGif(browser, dir) {
  const p = await newPageWithLedger(browser, PHONE);
  await p.goto(`${BASE}/`);
  await p.locator(".asset-card .meta").waitFor();
  await settle(p);
  const type = (selector, text) => p.locator(selector).pressSequentially(text, { delay: 90 });
  await record(p, dir, path.join(OUT, "demo.gif"), async () => {
    await p.waitForTimeout(900);
    await p.locator(".asset-card").click();
    await p.locator(".rung").first().waitFor();
    await p.waitForTimeout(700);
    await scrollTo(p, ".asset-tabs", { smooth: true });
    await p.waitForTimeout(1300);
    await tab(p, "거래");
    await p.waitForTimeout(400);
    await tab(p, "직접 입력");
    await scrollTo(p, "form.panel", { smooth: true });
    await p.fill("#tf-date", "2026-05-13");
    await type("#tf-qty", "2.5");
    await type("#tf-settled", "120120");
    await p.waitForTimeout(500);
    await p.getByRole("button", { name: "매수 기록" }).click();
    await p.locator("form .done").waitFor();
    await p.waitForTimeout(1000);
    await tab(p, "매수분");
    await p.evaluate(() => window.scrollTo({ top: 0, behavior: "smooth" }));
    await p.waitForTimeout(1900); // 보유 수량과 요약 카드가 바뀐 것을 보여준다
    await p.locator(".rung").filter({ hasText: "2.5주" }).waitFor();
    await p.waitForTimeout(600);
    await p.locator(".rung").filter({ hasText: "2.5주" }).evaluate((el) => el.scrollIntoView({ block: "center", behavior: "smooth" }));
    await p.waitForTimeout(2600);
  });
  await p.context().close();
}

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  await waitForServer();
  const work = fs.mkdtempSync(path.join(os.tmpdir(), "lotwise-docs-"));
  const browser = await chromium.launch({ args: ["--lang=ko-KR"] }); // 날짜 칸을 한국식으로 보이게
  try {
    // 정지 화면은 창이 서로 독립이라 함께 찍고, 영상은 끊기지 않게 따로 찍는다
    if (!GIF_ONLY) {
      await Promise.all([
        captureDemo(browser),
        captureTradeAndSplit(browser),
        captureImport(browser, makeFakePdf(work)),
      ]);
    }
    await captureGif(browser, work);
  } finally {
    await browser.close();
    fs.rmSync(work, { recursive: true, force: true });
  }
})().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
