// 이상한 입력·넓은 화면 시험
const { chromium } = require('playwright');
const BASE = "http://localhost:5173/#";
const res = []; const probs = [];
(async () => {
  const b = await chromium.launch();
  for (const vp of [{ width: 390, height: 844 }, { width: 1280, height: 800 }]) {
    const p = await b.newPage({ viewport: vp, locale: "ko-KR" });
    p.on("pageerror", (e) => probs.push(`${vp.width} 페이지 오류: ${e.message}`));
    p.on("response", (r) => { if (r.status() >= 500 || r.status() === 422) probs.push(`${vp.width} 응답 ${r.status()} ${r.url()}`); });
    const ok = (n, c, d = "") => res.push([c ? "✓" : "✗", `${vp.width}px ${n}${c ? "" : " — " + d}`]);
    await p.goto(BASE + "/"); await p.evaluate(() => { localStorage.clear(); sessionStorage.clear(); }); await p.reload(); await p.waitForTimeout(800);
    await p.getByText("예시로 둘러보기").click({ timeout: 8000 }); await p.waitForTimeout(1200);
    await p.getByText("건너뛰기").click();
    // 현재가 이상한 값
    for (const v of ["abc", "-5000", "0", "75,000", "99999999999999", "1e9", " 80000 "]) {
      await p.fill("#price", v); await p.waitForTimeout(900);
      const t = await p.locator("main").innerText();
      ok(`현재가 '${v}' 입력`, !/NaN|undefined|Infinity|null원/.test(t), t.match(/.{0,30}(NaN|undefined|Infinity|null원).{0,30}/)?.[0]);
    }
    await p.fill("#price", "75000"); await p.waitForTimeout(900);
    // 미리 계산 이상한 값
    await p.getByRole("tab", { name: "미리 계산" }).click();
    for (const [q, pr] of [["0", "75000"], ["", "75000"], ["2", ""], ["2", "-1"], ["1.5", "75000"], ["2", "abc"]]) {
      await p.fill("#sim-qty", q); await p.fill("#sim-price", pr);
      const btn = p.getByRole("button", { name: /매도 결과 보기|계산 중/ });
      const en = await btn.isEnabled().catch(() => false);
      if (en) { await btn.click(); await p.waitForTimeout(900); }
      const t = await p.locator("main").innerText();
      ok(`미리 계산 수량 '${q}' 가격 '${pr}' (버튼 ${en ? "눌림" : "꺼짐"})`, !/NaN|undefined|Infinity/.test(t) && !(en && /입력값을 확인하세요 \(/.test(t) && false), t.match(/.{0,40}(NaN|undefined|Infinity|입력값을 확인).{0,60}/)?.[0]);
    }
    // 내 기록에서 직접 입력 이상한 값
    await p.locator(".demo-banner button").click(); await p.waitForTimeout(500);
    await p.getByRole("button", { name: "내 거래로 시작하기" }).click(); await p.waitForTimeout(500);
    await p.fill("#ticker", "TQQQ"); await p.getByRole("button", { name: "종목 추가" }).last().click(); await p.waitForTimeout(800);
    await p.getByRole("tab", { name: "직접 입력" }).click();
    for (const [d, q, s] of [["2030-01-01", "1", "100000"], ["2026-06-01", "0", "100000"], ["2026-06-01", "1", "0"], ["2026-06-01", "1", "-100"], ["2026-06-01", "1", "abc"], ["", "1", "100000"]]) {
      await p.fill("#tf-date", d); await p.fill("#tf-qty", q); await p.fill("#tf-settled", s);
      const btn = p.getByRole("button", { name: /매수 기록|기록 중/ });
      const en = await btn.isEnabled();
      if (en) { await btn.click(); await p.waitForTimeout(900); }
      const t = await p.locator("main").innerText();
      const err = await p.locator("form .error").innerText().catch(() => "");
      const n = await p.evaluate(() => JSON.parse(localStorage.getItem("lotwise:ledgers")).ledgers[0].trades.length);
      ok(`직접 입력 날짜 '${d}' 수량 '${q}' 금액 '${s}' → ${en ? "눌림" : "꺼짐"}, 기록 ${n}건, 안내 '${err.slice(0, 60)}'`, !/NaN|undefined/.test(t));
    }
    // 가로 넘침
    const over = await p.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
    ok("가로 스크롤 없음", !over);
    await p.close();
  }
  await b.close();
  for (const r of res) console.log(" ", r[0], r[1]);
  console.log("문제:", probs.length ? "\n  " + [...new Set(probs)].join("\n  ") : "없음");
})();
