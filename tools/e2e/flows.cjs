// 전체 동작 시험. 사용: node run.cjs <web|toss> <출력 폴더>
const { chromium } = require('playwright');
const MODE = process.argv[2] || "web";
const OUT = process.argv[3];
const BASE = MODE === "toss" ? "http://localhost:5174/#" : "http://localhost:5173/#";
const PDF = process.env.LOTWISE_FAKE_PDF || "fake.pdf"; // backend에서: python -c "from tests.sample_pdf import SOXL_ROWS, make_pdf; open('fake.pdf','wb').write(make_pdf(SOXL_ROWS))"
const results = [];
const problems = [];
let shotN = 0;

function watch(p, label) {
  p.on("pageerror", (e) => problems.push(`[${label}] 페이지 오류: ${e.message}`));
  p.on("console", (m) => { if (m.type() === "error") problems.push(`[${label}] 콘솔 오류: ${m.text()}`); });
  p.on("response", (r) => { if (r.status() >= 500) problems.push(`[${label}] 서버 ${r.status()}: ${r.url()}`); });
}
async function step(p, name, fn) {
  try { await fn(); results.push(["통과", name]); }
  catch (e) {
    results.push(["실패", name + " — " + String(e.message).split("\n")[0]]);
    try { await p.screenshot({ path: `${OUT}/${MODE}-fail-${++shotN}.png` }); } catch {}
  }
}
const expectTrue = (c, msg) => { if (!c) throw new Error(msg); };
async function hideAit(p) { await p.evaluate(() => { for (const el of document.querySelectorAll('body *')) { if (el.childElementCount === 0 && el.textContent.trim() === 'AIT') { let e = el; while (e && getComputedStyle(e).position !== 'fixed') e = e.parentElement; (e || el).style.display = 'none'; } } }); }
async function ledgerCount(p) {
  return p.evaluate(() => {
    const raw = localStorage.getItem("lotwise:ledgers") ?? localStorage.getItem("__ait_storage:lotwise:ledgers");
    if (!raw) return null;
    return JSON.parse(raw).ledgers.map((l) => [l.asset.ticker, l.trades.length, l.trades.filter((t) => t.status === "active").length]);
  });
}
async function settle(p, ms = 400) { await p.waitForLoadState("networkidle").catch(() => {}); await p.waitForTimeout(ms); }

(async () => {
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, locale: "ko-KR" });
  let p = await ctx.newPage(); watch(p, "창1");

  // ── A. 예시 ──
  await step(p, "A1 첫 화면(인트로)이 뜬다", async () => {
    await p.goto(BASE + "/"); await settle(p);
    await p.getByText("예시로 둘러보기").waitFor({ timeout: 5000 });
  });
  await step(p, "A2 예시로 들어가면 사용법 안내가 열리고 5단계를 끝까지 넘길 수 있다", async () => {
    await p.getByText("예시로 둘러보기").click(); await settle(p);
    await p.getByRole("dialog").waitFor({ timeout: 5000 });
    for (let i = 0; i < 5; i++) {
      const btn = p.getByRole("dialog").getByRole("button", { name: /다음|시작하기/ });
      await btn.click(); await p.waitForTimeout(250);
    }
    expectTrue(await p.getByRole("dialog").count() === 0, "안내가 닫히지 않음");
  });
  await step(p, "A3 현재가를 바꾸면 요약 카드가 다시 계산된다", async () => {
    const before = await p.locator(".summary-card").innerText();
    await p.fill("#price", "90000"); await settle(p, 1200);
    const after = await p.locator(".summary-card").innerText();
    expectTrue(before !== after, "요약이 바뀌지 않음");
    await p.fill("#price", "75000"); await settle(p, 1200);
  });
  await step(p, "A3-1 현재가를 비워도 보유 원가와 올해 실현손익이 보인다", async () => {
    await p.fill("#price", ""); await settle(p, 1200);
    const card = await p.locator(".summary-card").innerText();
    expectTrue(card.includes("현재가 없이 계산한 값") && card.includes("보유 원가") && card.includes("실현손익"), "원가 카드 아님: " + card);
    await p.fill("#price", "75000"); await settle(p, 1200);
    expectTrue((await p.locator(".summary-card").innerText()).includes("이익인 매수분"), "현재가를 다시 넣어도 매수분 요약이 안 돌아옴");
  });
  await step(p, "A4 정렬 버튼(단가 순/산 날짜 순)", async () => {
    await p.getByRole("button", { name: "산 날짜 순" }).click();
    const d = await p.locator(".rung-head").allInnerTexts();
    await p.getByRole("button", { name: "단가 순" }).click();
    const c = await p.locator(".rung-head").allInnerTexts();
    expectTrue(d.length === 9 && c.length === 9, `매수분 줄 개수 ${d.length}/${c.length}`);
    expectTrue(d.join() !== c.join(), "정렬 순서가 같음");
  });
  await step(p, "A5 탭을 빠르게 30번 바꿔도 깨지지 않는다", async () => {
    const tabs = ["매수분", "거래", "미리 계산"];
    for (let i = 0; i < 30; i++) await p.getByRole("tab", { name: tabs[i % 3], exact: true }).click();
    await settle(p);
    await p.getByRole("tab", { name: "매수분", exact: true }).click();
    await p.locator(".rung").first().waitFor({ timeout: 3000 });
  });
  await step(p, "A6 매수분 줄을 눌러 담으면 미리 계산으로 넘어가고 결과가 나온다(가상 매도)", async () => {
    await p.locator(".rung").nth(0).click(); await settle(p);
    expectTrue(await p.getByRole("tab", { name: "미리 계산" }).getAttribute("aria-selected") === "true", "미리 계산 탭으로 안 넘어감");
    const btn = p.getByRole("button", { name: /매도 결과 보기/ });
    await btn.click(); await settle(p, 1000);
    const txt = await p.locator("main").innerText();
    expectTrue(/매도 후|양도|세금|합계/.test(txt), "결과 문구가 없음");
  });
  await step(p, "A7 미리 계산: 수량을 보유보다 많이 넣으면 막거나 안내한다", async () => {
    await p.getByRole("button", { name: "선택 지우기" }).click().catch(() => {});
    await p.fill("#sim-qty", "999"); await p.fill("#sim-price", "75000");
    const btn = p.getByRole("button", { name: /매도 결과 보기/ });
    if (await btn.isEnabled()) { await btn.click(); await settle(p, 800); }
    const txt = await p.locator("main").innerText();
    expectTrue(!(await btn.isEnabled()) || /보유|초과|많/.test(txt), "보유 초과 안내 없음: " + txt.slice(0, 200));
  });
  await step(p, "A8 세금·내 정보·개인정보 안내로 이동 후 뒤로가기 3번이면 종목 화면으로 돌아온다", async () => {
    await p.getByRole("link", { name: /올해 세금/ }).click(); await settle(p, 800);
    await p.getByRole("link", { name: /내 정보/ }).click(); await settle(p);
    await p.getByRole("link", { name: /개인정보 처리 안내/ }).click(); await settle(p);
    await p.goBack(); await settle(p); expectTrue(p.url().endsWith("/me"), "1번째 뒤로: " + p.url());
    await p.goBack(); await settle(p); expectTrue(p.url().endsWith("/tax"), "2번째 뒤로: " + p.url());
    await p.goBack(); await settle(p, 800); expectTrue(/assets\/0/.test(p.url()), "3번째 뒤로: " + p.url());
    await p.locator(".summary-card").waitFor({ timeout: 5000 });
    await p.goForward(); await settle(p, 800); expectTrue(p.url().endsWith("/tax"), "앞으로: " + p.url());
  });
  await step(p, "A9 각 화면에서 새로고침해도 그대로 뜬다", async () => {
    for (const r of ["/", "/assets/0", "/tax", "/me", "/privacy"]) {
      await p.goto(BASE + r); await p.reload(); await settle(p, 900);
      const t = await p.locator("main").innerText();
      expectTrue(t.length > 20 && !/찾을 수 없|불러오지 못/.test(t), `${r} 내용 이상: ${t.slice(0, 80)}`);
    }
  });
  await step(p, "A10 예시를 켜고 끄기를 빠르게 6번 반복", async () => {
    for (let i = 0; i < 6; i++) {
      await p.goto(BASE + "/me"); await settle(p, 200);
      const off = p.getByRole("button", { name: "예시 끄고 내 종목으로" });
      if (await off.count()) await off.click(); else await p.getByRole("button", { name: "예시 다시 보기" }).click();
      await p.waitForTimeout(150);
    }
    await settle(p);
    await p.goto(BASE + "/"); await settle(p);
  });
  await step(p, "A11 앱을 닫았다 다시 열면 예시는 꺼진 채로 시작한다", async () => {
    await p.goto(BASE + "/me"); await settle(p);
    if (!(await p.getByRole("button", { name: "예시 끄고 내 종목으로" }).count())) await p.getByRole("button", { name: "예시 다시 보기" }).click();
    await settle(p);
    await p.close(); p = await ctx.newPage(); watch(p, "창1-다시");
    await p.goto(BASE + "/"); await settle(p);
    expectTrue(await p.locator(".demo-banner").count() === 0, "예시 띠가 남아 있음");
    await p.getByText("예시로 둘러보기").waitFor({ timeout: 4000 });
  });

  // ── B. 내 기록 ──
  await step(p, "B1 종목 추가(소문자 입력도 대문자로)", async () => {
    await p.getByRole("button", { name: "내 거래로 시작하기" }).click();
    await p.fill("#ticker", "soxl"); await p.fill("#name", "반도체 3배");
    await p.getByRole("button", { name: "종목 추가" }).last().click(); await settle(p, 800);
    expectTrue(/assets\/1/.test(p.url()), "종목 화면으로 안 감: " + p.url());
    expectTrue((await p.locator("main").innerText()).includes("SOXL"), "티커가 대문자가 아님");
  });
  await step(p, "B2 같은 티커를 또 추가하면 안내가 뜬다", async () => {
    await p.goto(BASE + "/"); await settle(p);
    await p.getByRole("button", { name: "종목 추가" }).first().click();
    await p.fill("#ticker", "SOXL"); await p.getByRole("button", { name: "종목 추가" }).last().click(); await settle(p);
    await p.getByText(/이미 추가되어 있습니다/).waitFor({ timeout: 3000 });
    await p.getByRole("button", { name: "추가하지 않기" }).click();
  });
  await step(p, "B3 거래내역서 PDF 미리보기 → 3건 기록", async () => {
    await p.goto(BASE + "/assets/1?tab=trades"); await settle(p);
    await p.setInputFiles("#statement", PDF); await settle(p, 1200);
    const btn = p.getByRole("button", { name: /새 거래 3건 기록/ });
    await btn.click(); await settle(p, 1200);
    const c = await ledgerCount(p);
    expectTrue(c && c[0][1] === 3, "저장된 거래 수: " + JSON.stringify(c));
  });
  await step(p, "B4 같은 PDF를 다시 올리면 모두 '이미 있음'으로 건너뛴다", async () => {
    await p.setInputFiles("#statement", PDF); await settle(p, 1200);
    await p.getByRole("button", { name: "새로 기록할 거래가 없습니다" }).waitFor({ timeout: 3000 });
    const c = await ledgerCount(p); expectTrue(c[0][1] === 3, "거래 수가 늘어남: " + JSON.stringify(c));
  });
  await step(p, "B5 직접 입력 매수를 두 번 빠르게 눌러도 한 번만 기록된다", async () => {
    await p.getByRole("tab", { name: "직접 입력" }).click();
    await p.fill("#tf-date", "2026-11-12"); await p.fill("#tf-qty", "2"); await p.fill("#tf-settled", "150000");
    const btn = p.getByRole("button", { name: "매수 기록" });
    await Promise.all([btn.click(), btn.dblclick().catch(() => {})]);
    await settle(p, 1500);
    const c = await ledgerCount(p); expectTrue(c[0][1] === 4, "거래 수: " + JSON.stringify(c));
  });
  await step(p, "B6 보유보다 많이 팔면 기록되지 않고 안내가 뜬다", async () => {
    await p.getByRole("tab", { name: "매도" }).click();
    await p.fill("#tf-date", "2026-11-13"); await p.fill("#tf-qty", "50"); await p.fill("#tf-settled", "100000");
    await p.getByRole("button", { name: "매도 기록" }).click(); await settle(p, 1000);
    const err = await p.locator("form .error").innerText().catch(() => "");
    expectTrue(err.length > 0, "오류 안내 없음");
    const c = await ledgerCount(p); expectTrue(c[0][1] === 4, "거래 수 변함: " + JSON.stringify(c));
  });
  await step(p, "B7 매도 1주 기록", async () => {
    await p.fill("#tf-qty", "1"); await p.fill("#tf-settled", "70000");
    await p.getByRole("button", { name: "매도 기록" }).click(); await settle(p, 1200);
    const c = await ledgerCount(p); expectTrue(c[0][1] === 5, "거래 수: " + JSON.stringify(c));
  });
  await step(p, "B8 매도가 걸린 매수를 취소하려 하면 막히고, 마지막 매도 취소는 된다", async () => {
    // 맨 아래(가장 오래된) 매수 = 5/04 1주. 5/12 매도 6주가 걸려 있다
    const rows = p.locator(".ledger li, .trade-list li, [class*=history] li");
    const n = await rows.count();
    expectTrue(n >= 5, "거래 줄 수 " + n);
    // 가장 최근 매도(11/13)를 취소
    const sellRow = rows.filter({ hasText: "11월 13일" }).first();
    await sellRow.getByRole("button", { name: "취소" }).click();
    await sellRow.getByRole("button", { name: "거래 취소" }).click(); await settle(p, 1200);
    const c = await ledgerCount(p); expectTrue(c[0][2] === 4, "활성 거래 수: " + JSON.stringify(c));
    // 5/11 매수(6주)는 5/12 매도가 써서 취소하면 초과 매도가 된다 → 막혀야 함
    const buyRow = rows.filter({ hasText: "5월 11일" }).first();
    await buyRow.getByRole("button", { name: "취소" }).click();
    await buyRow.getByRole("button", { name: "거래 취소" }).click(); await settle(p, 1200);
    const c2 = await ledgerCount(p); expectTrue(c2[0][2] === 4, "막혀야 할 취소가 됨: " + JSON.stringify(c2));
    const t = await p.locator("main").innerText();
    expectTrue(/취소할 수 없|먼저|매도/.test(t), "막힌 이유 안내 없음");
  });
  await step(p, "B9 내 종목 목록·세금 화면 값이 나온다", async () => {
    await p.goto(BASE + "/"); await settle(p, 1000);
    expectTrue((await p.locator(".asset-card").innerText()).includes("보유"), "목록 요약 없음");
    await p.goto(BASE + "/tax"); await settle(p, 1200);
    expectTrue(/원/.test(await p.locator("main").innerText()), "세금 값 없음");
  });
  await step(p, "B10 앱을 닫고 다시 열어도 기록이 남아 있다", async () => {
    await p.close(); p = await ctx.newPage(); watch(p, "창1-재시작");
    await p.goto(BASE + "/"); await settle(p, 1000);
    const c = await ledgerCount(p); expectTrue(c && c[0][1] === 5, "기록: " + JSON.stringify(c));
    await p.locator(".asset-card").first().click(); await settle(p, 1000);
    await p.locator(".summary-card, main").first().waitFor();
  });
  if (MODE === "web") {
    await step(p, "B11 창 두 개에서 동시에 기록해도 둘 다 남는다", async () => {
      const q = await ctx.newPage(); watch(q, "창2");
      for (const pg of [p, q]) { await pg.goto(BASE + "/assets/1?tab=trades"); await settle(pg); await pg.getByRole("tab", { name: "직접 입력" }).click(); }
      await p.fill("#tf-date", "2026-11-14"); await p.fill("#tf-qty", "1"); await p.fill("#tf-settled", "71000");
      await q.fill("#tf-date", "2026-11-15"); await q.fill("#tf-qty", "1"); await q.fill("#tf-settled", "72000");
      await Promise.all([p.getByRole("button", { name: "매수 기록" }).click(), q.getByRole("button", { name: "매수 기록" }).click()]);
      await settle(p, 1500); await settle(q, 500);
      const c = await ledgerCount(p);
      await q.close();
      expectTrue(c[0][1] === 7, "기록 수(7이어야 함): " + JSON.stringify(c));
    });
  }
  await step(p, "B12 종목 이름 바꾸기, 종목 삭제(티커 입력 확인)", async () => {
    await p.goto(BASE + "/assets/1"); await settle(p, 800);
    await p.getByRole("button", { name: "종목 설정" }).click();
    await p.fill("#set-name", "새 이름"); await p.getByRole("button", { name: "변경 저장" }).click(); await settle(p, 800);
    expectTrue((await p.locator("main").innerText()).includes("새 이름"), "이름 안 바뀜");
    if (!(await p.locator("#set-name").isVisible().catch(() => false))) await p.getByRole("button", { name: "종목 설정" }).click();
    await p.getByRole("button", { name: "종목 삭제" }).click();
    const del = p.getByRole("button", { name: "삭제", exact: true });
    expectTrue(await del.isDisabled(), "확인 없이 삭제 가능");
    await p.fill("#confirm-del", "soxl"); await del.click(); await settle(p, 800);
    const c = await ledgerCount(p); expectTrue(c && c.length === 0, "남은 종목: " + JSON.stringify(c));
  });
  await step(p, "B13 전체 삭제('삭제' 입력해야 진행)", async () => {
    await p.goto(BASE + "/"); await settle(p);
    await p.getByRole("button", { name: "내 거래로 시작하기" }).click();
    await p.fill("#ticker", "TQQQ"); await p.getByRole("button", { name: "종목 추가" }).last().click(); await settle(p);
    await p.goto(BASE + "/me"); await settle(p);
    await p.getByRole("button", { name: "내 데이터 전체 삭제" }).click();
    const go = p.getByRole("button", { name: "전체 삭제" });
    expectTrue(await go.isDisabled(), "확인 없이 진행 가능");
    await p.fill("#confirm-delete", "삭제"); await go.click(); await settle(p);
    await p.getByText(/모두 지웠습니다/).waitFor({ timeout: 3000 });
    await p.goto(BASE + "/"); await settle(p);
    await p.getByText("예시로 둘러보기").waitFor({ timeout: 3000 });
  });
  await step(p, "B14 없는 종목 주소로 들어가면 안내가 뜬다", async () => {
    await p.goto(BASE + "/assets/42"); await settle(p, 800);
    const t = await p.locator("main").innerText();
    expectTrue(/찾을 수 없/.test(t), "안내 없음: " + t.slice(0, 100));
  });

  await p.screenshot({ path: `${OUT}/${MODE}-last.png` });
  await b.close();
  console.log(`== ${MODE} ==`);
  for (const [r, n] of results) console.log(r === "통과" ? "  ✓" : "  ✗", n);
  console.log("문제 기록:", problems.length ? "\n  " + [...new Set(problems)].join("\n  ") : "없음");
})();
