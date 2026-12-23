// 주식 분할·병합 시험. 사용: node tools/e2e/split.cjs <출력 폴더>
// 준비: backend에서 시험용 가짜 목록으로 계산 서버를 띄운다 (README 참고)
//   LOTWISE_CORPORATE_ACTIONS=tests/fixtures/corporate_actions_sample.json uvicorn lotwise.api:app
// 가짜 목록에는 "SOXL 2026-11-20 10주 → 1주 병합"이 들어 있다 (실제 공시 아님).
const { chromium } = require("playwright");
const fs = require("fs");
const OUT = process.argv[2] || "out";
const BASE = process.env.LOTWISE_WEB || "http://localhost:5173/#";
fs.mkdirSync(OUT, { recursive: true });
const results = [];
const problems = [];
let n = 0;

function watch(p) {
  p.on("pageerror", (e) => problems.push(`페이지 오류: ${e.message}`));
  p.on("console", (m) => { if (m.type() === "error") problems.push(`콘솔 오류: ${m.text()}`); });
  p.on("response", (r) => { if (r.status() >= 500) problems.push(`서버 ${r.status()}: ${r.url()}`); });
}
async function step(p, name, fn) {
  try { await fn(); results.push(["통과", name]); }
  catch (e) {
    results.push(["실패", name + " — " + String(e.message).split("\n")[0]]);
    try { await p.screenshot({ path: `${OUT}/split-fail-${++n}.png`, fullPage: true }); } catch {}
  }
}
const expectTrue = (c, msg) => { if (!c) throw new Error(msg); };
async function settle(p, ms = 500) { await p.waitForLoadState("networkidle").catch(() => {}); await p.waitForTimeout(ms); }
const main = (p) => p.locator("main").innerText();
async function shot(p, name) { await p.screenshot({ path: `${OUT}/${name}.png`, fullPage: true }); }
async function manualTrade(p, side, date, qty, krw) {
  await p.getByRole("tab", { name: side, exact: true }).click();
  await p.fill("#tf-date", date); await p.fill("#tf-qty", qty); await p.fill("#tf-settled", krw);
  await p.getByRole("button", { name: `${side} 기록` }).click(); await settle(p, 900);
}

(async () => {
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, locale: "ko-KR" });
  const p = await ctx.newPage(); watch(p);

  await step(p, "S1 종목 추가 후 병합 전 매수 2건(10주, 15주)", async () => {
    await p.goto(BASE + "/"); await settle(p);
    await p.getByRole("button", { name: "내 거래로 시작하기" }).click();
    await p.fill("#ticker", "SOXL"); await p.fill("#name", "반도체 3배");
    await p.getByRole("button", { name: "종목 추가" }).last().click(); await settle(p, 800);
    await p.goto(BASE + "/assets/1?tab=trades"); await settle(p);
    await p.getByRole("tab", { name: "직접 입력" }).click();
    await manualTrade(p, "매수", "2026-11-04", "10", "1000000");
    await manualTrade(p, "매수", "2026-11-12", "15", "1200000");
    expectTrue((await main(p)).includes("보유 25주"), "보유 25주가 아님");
  });

  await step(p, "S2 병합 안내가 뜨고 25주 → 2.5주를 보여준다", async () => {
    await p.locator(".split-notice").waitFor({ timeout: 4000 });
    const t = await p.locator(".split-notice").innerText();
    expectTrue(t.includes("10주가 1주로 병합") && t.includes("25주 → 2.5주"), t);
    expectTrue(t.includes("자투리"), "자투리 안내 없음");
    await p.evaluate(() => window.scrollTo(0, 0));
    await shot(p, "1-안내-390");
  });

  await step(p, "S3 '반영하지 않기'는 확인을 한 번 더 묻고, 돌아가기로 취소된다", async () => {
    await p.locator(".split-notice").getByRole("button", { name: "반영하지 않기" }).click();
    await p.getByText("다시 보여주지 않습니다").waitFor({ timeout: 2000 });
    await p.getByRole("button", { name: "돌아가기" }).click();
    await p.getByRole("button", { name: "병합 반영하기" }).waitFor({ timeout: 2000 });
  });

  await step(p, "S4 반영하면 보유 2.5주, 매수분 1주·1.5주, 단가 10배", async () => {
    await p.getByRole("button", { name: "병합 반영하기" }).click(); await settle(p, 1000);
    expectTrue(await p.locator(".split-notice").count() === 0, "안내가 남아 있음");
    const t = await main(p);
    expectTrue(t.includes("보유 2.5주"), "보유 수량이 2.5주가 아님");
    const row = await p.locator(".ledger li").first().innerText();
    expectTrue(row.includes("병합") && row.includes("25주 → 2.5주"), "원장 줄: " + row);
    await p.getByRole("tab", { name: "매수분", exact: true }).click(); await settle(p);
    await p.fill("#price", "850000"); await settle(p, 1200);
    const rungs = (await p.locator(".rung-head").allInnerTexts()).join(" | ");
    expectTrue(rungs.includes("1주 (처음 1주)") || rungs.includes("1주"), rungs);
    expectTrue(rungs.includes("1.5주") && rungs.includes("1,000,000원") && rungs.includes("800,000원"), rungs);
    await p.evaluate(() => window.scrollTo(0, 0));
    await shot(p, "2-반영후-매수분-390");
  });

  await step(p, "S5 자투리 0.5주를 돈으로 받은 것을 매도로 기록 (매수분 직접 고르기)", async () => {
    await p.getByRole("tab", { name: "거래", exact: true }).click();
    await p.getByRole("tab", { name: "직접 입력" }).click();
    await p.getByRole("tab", { name: "매도", exact: true }).click();
    await p.fill("#tf-date", "2026-11-24"); await p.fill("#tf-qty", "0.5"); await p.fill("#tf-settled", "420000");
    await p.getByRole("tab", { name: "직접 고르기" }).click();
    const pick = p.locator(".pick").filter({ hasText: "1.5주" });
    await pick.getByRole("button", { name: "1주 더하기" }).click();
    await pick.getByRole("button", { name: "1주 빼기" }).click(); // 1 → 0
    await pick.getByRole("button", { name: "1주 더하기" }).click(); // 0 → 1
    await pick.getByRole("button", { name: "1주 더하기" }).click(); // 1 → 1.5
    await pick.getByRole("button", { name: "1주 빼기" }).click(); // 1.5 → 1
    expectTrue(await p.getByRole("button", { name: "매도 기록" }).isDisabled(), "합계가 다른데 기록 버튼이 켜져 있음");
    await pick.getByRole("button", { name: "1주 빼기" }).click(); // 1 → 0
    const one = p.locator(".pick").filter({ hasText: "보유 1주" });
    await one.getByRole("button", { name: "1주 더하기" }).click(); // 0 → 1 (합계 1 ≠ 0.5)
    expectTrue(await p.getByRole("button", { name: "매도 기록" }).isDisabled(), "합계가 다른데 기록 버튼이 켜져 있음");
    await one.getByRole("button", { name: "1주 빼기" }).click();
    await p.getByRole("tab", { name: "먼저 산 것부터" }).click();
    await p.getByRole("button", { name: "매도 기록" }).click(); await settle(p, 1000);
    const t = await main(p);
    expectTrue(t.includes("매도 0.5주를 기록했습니다") && t.includes("보유 2주"), "기록 결과: " + t.slice(0, 300));
    await shot(p, "3-자투리매도-거래-390");
  });

  await step(p, "S6 직접 입력의 분할·병합 칸", async () => {
    await p.getByRole("tab", { name: "분할·병합" }).click();
    await p.fill("#tf-split-date", "2026-11-26"); await p.fill("#tf-split-from", "1"); await p.fill("#tf-split-to", "2");
    expectTrue((await p.locator("form").innerText()).includes("1주가 2주로 분할됩니다"), "미리 보기 문구 없음");
    await p.locator("form").scrollIntoViewIfNeeded();
    await shot(p, "4-직접입력-분할-390");
    await p.getByRole("button", { name: "분할·병합 기록" }).click(); await settle(p, 1000);
    expectTrue((await main(p)).includes("보유 4주"), "분할 뒤 4주가 아님");
  });

  await step(p, "S7 같은 날 또 넣으면 막히고 안내가 뜬다", async () => {
    await p.fill("#tf-split-date", "2026-11-26"); await p.fill("#tf-split-from", "2"); await p.fill("#tf-split-to", "1");
    await p.getByRole("button", { name: "분할·병합 기록" }).click(); await settle(p, 800);
    expectTrue((await p.locator("form .error").innerText()).includes("이미 분할·병합 기록이 있습니다"), "안내 없음");
  });

  await step(p, "S8 분할 취소 → 2주로 돌아가고, 병합도 취소하면 처음 수량 기준으로 다시 계산", async () => {
    const splitRow = p.locator(".ledger li").filter({ hasText: "분할" }).first();
    await splitRow.getByRole("button", { name: "취소" }).click();
    await splitRow.getByRole("button", { name: "거래 취소" }).click(); await settle(p, 1000);
    expectTrue((await main(p)).includes("보유 2주"), "분할 취소 뒤 2주가 아님");
    // 병합을 취소하면 0.5주 매도는 병합 전 단위로 계산되어 24.5주가 된다 (남는 원장이 맞으므로 취소 가능)
    const mergeRow = p.locator(".ledger li").filter({ hasText: "병합" }).first();
    await mergeRow.getByRole("button", { name: "취소" }).click();
    await mergeRow.getByRole("button", { name: "거래 취소" }).click(); await settle(p, 1000);
    expectTrue((await main(p)).includes("보유 24.5주"), "병합 취소 뒤 수량: " + (await main(p)).slice(0, 200));
    // 병합 항목은 취소돼도 다시 안내하지 않는다 (이미 판단한 항목)
    expectTrue(await p.locator(".split-notice").count() === 0, "취소한 항목을 다시 안내함");
    await shot(p, "5-취소후-원장-390");
  });

  await step(p, "S9 새로고침해도 원장이 유지된다", async () => {
    await p.reload(); await settle(p, 1000);
    expectTrue((await main(p)).includes("보유 24.5주"), "새로고침 뒤 수량이 다름");
  });

  await step(p, "S10 넓은 화면(1280px)에서 안내·원장 확인, 가로 넘침 없음", async () => {
    // 새 종목으로 안내를 다시 띄워 넓은 화면을 찍는다
    const w = await ctx.newPage(); watch(w);
    await w.setViewportSize({ width: 1280, height: 900 });
    await w.goto(BASE + "/"); await settle(w);
    await w.evaluate(() => {
      const raw = JSON.parse(localStorage.getItem("lotwise:ledgers"));
      const led = raw.ledgers[0];
      raw.ledgers.push({ asset: { ...led.asset, id: 2, ticker: "SOXL2" }, trades: [] });
      localStorage.setItem("lotwise:ledgers", JSON.stringify(raw));
    });
    // 같은 티커만 안내되므로, 원래 종목에서 병합 기록(취소 상태)을 지운 사본을 만든다
    await w.evaluate(() => {
      const raw = JSON.parse(localStorage.getItem("lotwise:ledgers"));
      const src = raw.ledgers[0];
      raw.ledgers[1] = { asset: { ...src.asset, id: 2, ticker: "SOXL", name: "넓은 화면 시험" },
        trades: src.trades.filter((t) => t.side === "BUY") };
      raw.ledgers[0].asset = { ...raw.ledgers[0].asset, ticker: "SOXLX" };
      localStorage.setItem("lotwise:ledgers", JSON.stringify(raw));
    });
    await w.goto(BASE + "/assets/2?tab=trades"); await settle(w, 1200);
    await w.locator(".split-notice").waitFor({ timeout: 4000 });
    const over = await w.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
    expectTrue(!over, "가로 넘침");
    await shot(w, "6-안내-1280");
    await w.getByRole("button", { name: "병합 반영하기" }).click(); await settle(w, 1000);
    await w.getByRole("tab", { name: "직접 입력" }).click();
    await w.getByRole("tab", { name: "분할·병합" }).click();
    await shot(w, "7-반영후-거래-1280");
    await w.close();
  });

  await step(p, "S11 390px 가로 넘침 없음", async () => {
    const over = await p.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
    expectTrue(!over, "가로 넘침");
  });

  await b.close();
  for (const [r, name] of results) console.log(`${r}  ${name}`);
  console.log(problems.length ? "\n문제:\n" + [...new Set(problems)].join("\n") : "\n페이지·콘솔 오류 없음");
  process.exit(results.some(([r]) => r === "실패") ? 1 : 0);
})();
