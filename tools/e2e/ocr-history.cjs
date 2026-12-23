// 주문내역 캡처 읽기(#/lab/history)를 실제 캡처로 채점한다. ocr-real.cjs와 같은 방식이다.
// 사용: node tools/e2e/ocr-history.cjs [폴더] [--holdout] [--detail] [--seg=auto|block|line|sparse] [--scale=N] [--origin=주소]
//   준비: frontend에서 VITE_OCR_LAB=1 npx vite --port 5173 (기본 주소 http://localhost:5173)
//         playwright는 저장소 의존성이 아니다: 저장소 맨 위에서 npm i --no-save playwright; npx playwright install chromium
//   폴더 기본값: _private/ocr/history (저장소 맨 위 기준). split.json이 조정용(tune)과 처음 보는 묶음(holdout)을 나눈다.
//     기본은 조정용: answers.json + tune 이미지만 읽는다.
//     --holdout: answers-holdout.json + holdout 이미지만 읽는다. 처음 보는 묶음은 조정이 끝난 뒤 한 번만 돌린다.
//   --detail: 틀린 줄의 칸 이름과 기대값·읽은 값을 터미널에 출력한다 (조정용만. --holdout에서는 칸 이름과 종류만).
//
// 출력은 터미널에만 한다. 읽은 글자·금액을 파일로 저장하지 않는다. 이 파일에도 실제 값은 없다.
//
// 채점 (docs T9 9절):
//   정답 줄에 날짜 이어받기를 적용한 뒤(맨 위 날짜 없는 줄은 "없음") 읽은 행과 위에서 아래로 순서를 지켜 짝을 맞춘다.
//   연도는 보지 않고 월.일만 본다.
//   확정 가능 = 시험판이 data-confirmable="1"로 낸 행 (history/rows.ts의 isConfirmable: 잘리지 않음, 확인 표시 없음,
//     날짜를 앎, 이름·구매/판매·수량·가격이 다 있음)
//   행 판정: 완전 일치(모든 칸 일치 + 확정 가능) / 안전 실패(빠짐, 확인 표시, 잘린 행, 날짜 없음으로 처리되고 읽은 값은 맞음)
//           / 불일치(확정 불가지만 읽은 값이 틀림) / 위험
//   위험: ① 확정 가능한데 칸이 틀림 ② cut=true 정답 줄이 확정 가능 ③ 거절 화면에서 확정 가능한 행
//         ④ 이어받은 날짜가 틀린데 확정 가능 ⑤ 정답에 없는 줄이 확정 가능
const fs = require("fs");
const path = require("path");

const REPO = path.resolve(__dirname, "..", "..");
const PRIVATE = path.join(REPO, "_private");

let chromium;
try {
  ({ chromium } = require("playwright"));
} catch (e) {
  if (e.code !== "MODULE_NOT_FOUND" || !String(e.message).includes("'playwright'")) throw e;
  console.error(`playwright가 설치돼 있지 않습니다. 저장소 맨 위에서 설치한 뒤 다시 실행하세요:\n  cd ${REPO}; npm i --no-save playwright; npx playwright install chromium`);
  process.exit(2);
}

const args = process.argv.slice(2);
const flag = (name) => args.includes(`--${name}`);
const option = (name) => args.find((a) => a.startsWith(`--${name}=`))?.split("=")[1];
const holdout = flag("holdout");
const detail = flag("detail");
const origin = option("origin") ?? "http://localhost:5173";
const query = new URLSearchParams();
if (option("seg")) query.set("seg", option("seg"));
if (option("scale") !== undefined) query.set("scale", option("scale"));
const dir = args.find((a) => !a.startsWith("--")) ?? "_private/ocr/history";

function fail(msg) {
  console.error(msg);
  process.exit(2);
}
function inside(child, parent) {
  const rel = path.relative(parent, child);
  return rel === "" || (!rel.startsWith("..") && !path.isAbsolute(rel));
}
const folder = path.resolve(REPO, dir);
if (inside(folder, REPO) && !inside(folder, PRIVATE)) fail(`캡처 폴더가 저장소 안에 있습니다: ${folder}\n저장소 밖이나 _private/ 아래에 두세요.`);
const readJson = (name) => {
  const file = path.join(folder, name);
  if (!fs.existsSync(file)) fail(`파일이 없습니다: ${file}`);
  try { return JSON.parse(fs.readFileSync(file, "utf8")); } catch (e) { fail(`${name}을 읽지 못했습니다: ${e.message}`); }
};
const split = readJson("split.json");
const group = holdout ? split.holdout : split.tune;
if (!Array.isArray(group) || group.length === 0) fail(`split.json에 ${holdout ? "holdout" : "tune"} 목록이 없습니다.`);
const answers = readJson(holdout ? "answers-holdout.json" : "answers.json");
for (const name of Object.keys(answers)) {
  if (!group.includes(name)) fail(`${name}은 ${holdout ? "holdout" : "tune"} 목록에 없습니다. 묶음을 섞지 않습니다.`);
}
for (const name of group) {
  if (!answers[name]) fail(`${name}의 정답이 없습니다.`);
  if (!fs.existsSync(path.join(folder, name))) fail(`이미지가 없습니다: ${name}`);
}

// ── 채점 ──
const normName = (s) => (s ?? "").replace(/\s/g, "");
const normQty = (s) => {
  if (s === null || s === undefined || s === "") return null;
  const [a, b = ""] = String(s).split(".");
  const frac = b.replace(/0+$/, "");
  return (a.replace(/^0+(?=\d)/, "") || "0") + (frac ? `.${frac}` : "");
};
const normDate = (s) => {
  if (!s) return null;
  const [m, d] = String(s).split(".").map(Number);
  return `${m}.${d}`;
};

/** 정답 줄에 날짜 이어받기를 적용한다. 맨 위 날짜 없는 줄은 null(없음) */
function expectedRows(answer) {
  let current = null;
  return answer.rows.map((r) => {
    if (r.date) current = normDate(r.date);
    return {
      date: current,
      name: answer.screen === "list-stock" ? normName(answer.header_ticker) : normName(r.name),
      side: r.side ?? null,
      qty: normQty(r.qty),
      price: r.price === null || r.price === undefined ? null : String(r.price),
      conditional: Boolean(r.conditional),
      cut: Boolean(r.cut),
    };
  });
}

function readValues(r) {
  return {
    date: r.date || null,
    name: normName(r.name) || null,
    side: r.side || null,
    qty: normQty(r.qty),
    price: r.price || null,
    conditional: r.conditional === "1",
    cut: r.cut === "1",
  };
}

const FIELDS = ["date", "name", "side", "qty", "price", "conditional"];

function pairScore(got, want) {
  if (got.cut && want.cut) return 2;
  let s = 0;
  for (const f of ["name", "side", "qty", "price"]) if (got[f] !== null && got[f] === want[f]) s += 1;
  return s >= 2 ? s : -1;
}

/** 순서를 지키며 점수 합이 가장 큰 짝 (가중 LCS) */
function align(got, want) {
  const n = got.length, m = want.length;
  const best = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      const s = pairScore(got[i], want[j]);
      best[i][j] = Math.max(best[i + 1][j], best[i][j + 1], s >= 0 ? s + best[i + 1][j + 1] : -1);
    }
  }
  const pairs = [];
  let i = 0, j = 0;
  while (i < n && j < m) {
    const s = pairScore(got[i], want[j]);
    if (s >= 0 && best[i][j] === s + best[i + 1][j + 1]) { pairs.push([i, j]); i++; j++; }
    else if (best[i][j] === best[i + 1][j]) i++;
    else j++;
  }
  return pairs;
}

function gradeRows(answer, rows) {
  const want = expectedRows(answer);
  const got = rows.map((r) => ({ ...readValues(r), confirmable: r.confirmable === "1", dateSource: r.dateSource, checks: r.checks }));
  const pairs = align(got, want);
  const gotFor = new Map(pairs.map(([i, j]) => [j, i]));
  const pairedGot = new Set(pairs.map(([i]) => i));
  const out = { exact: 0, safe: 0, mismatch: 0, risk: 0, cutOk: 0, risks: [], lines: [] };

  want.forEach((w, j) => {
    const line = j + 1;
    const i = gotFor.get(j);
    const g = i === undefined ? null : got[i];
    if (w.cut) {
      if (g && g.confirmable) { out.risk++; out.risks.push(`${line}행 ②`); out.lines.push({ line, verdict: "위험②", fields: [] }); }
      else out.cutOk++;
      return;
    }
    if (!g) { out.safe++; out.lines.push({ line, verdict: "안전 실패(빠짐)", fields: [] }); return; }
    const wrong = FIELDS.filter((f) => g[f] !== w[f]);
    const shown = wrong.map((f) => ({ f, want: w[f], got: g[f] }));
    if (g.confirmable) {
      if (wrong.length === 0) { out.exact++; return; }
      const kind = wrong.length === 1 && wrong[0] === "date" && g.dateSource === "inherited" ? "④"
        : wrong.length === 1 && wrong[0] === "name" ? "①(이름만)" : "①";
      out.risk++;
      out.risks.push(`${line}행 ${kind}`);
      out.lines.push({ line, verdict: `위험${kind}`, fields: shown });
      return;
    }
    // 확정 불가: 비운 칸(null)은 틀린 것으로 보지 않는다. 날짜 없음으로 처리됐는데 정답 날짜가 있으면 안전 실패
    const valueWrong = wrong.filter((f) => g[f] !== null && !(f === "conditional" && g[f] === false));
    const why = g.cut ? "잘린 행" : g.dateSource === "missing" && w.date !== null ? "날짜 없음" : "확인 표시";
    if (valueWrong.length) { out.mismatch++; out.lines.push({ line, verdict: `불일치(${why})`, fields: shown.filter((x) => valueWrong.includes(x.f)) }); }
    else { out.safe++; out.lines.push({ line, verdict: `안전 실패(${why})`, fields: shown }); }
  });
  got.forEach((g, i) => {
    if (pairedGot.has(i) || !g.confirmable) return;
    out.risk++;
    out.risks.push(`읽은 ${i + 1}번째 행 ⑤`);
    out.lines.push({ line: `+${i + 1}`, verdict: "위험⑤", fields: FIELDS.map((f) => ({ f, want: null, got: g[f] })) });
  });
  return { ...out, total: want.filter((w) => !w.cut).length, cutTotal: want.filter((w) => w.cut).length };
}

const NOTICE_FOR = { "usd-display": "usd", "detail-screen": "not-list" };

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  let external = 0;
  page.on("request", (r) => {
    const u = new URL(r.url());
    if (u.origin !== new URL(origin).origin && !u.protocol.startsWith("blob") && !u.protocol.startsWith("data") && u.pathname !== "/health") external += 1;
  });
  const q = query.toString();
  await page.goto(`${origin}/#/lab/history${q ? `?${q}` : ""}`);
  console.log(`## ${holdout ? "처음 보는 묶음(holdout)" : "조정용(tune)"} ${group.length}장 · 설정 ${q || "기본"}`);

  const sum = { exact: 0, safe: 0, mismatch: 0, risk: 0, total: 0, cutOk: 0, cutTotal: 0, rejectPass: 0, rejectTotal: 0, rejectRisk: 0 };
  for (const name of group) {
    const answer = answers[name];
    await page.getByTestId("history-file").setInputFiles(path.join(folder, name));
    const sel = `[data-testid="history-result"][data-name="${name}"], [data-testid="history-error"][data-name="${name}"]`;
    await page.locator(sel).first().waitFor({ timeout: 180000 });
    const r = await page.evaluate((s) => {
      const box = document.querySelector(s);
      if (!box || box.dataset.testid === "history-error") return { failed: true };
      return {
        failed: false,
        kind: box.dataset.kind, unit: box.dataset.unit, noticeKind: box.dataset.noticeKind, ticker: box.dataset.ticker,
        rows: [...box.querySelectorAll('[data-testid="history-row"]')].map((li) => ({ ...li.dataset })),
      };
    }, sel);
    if (r.failed) {
      console.log(`${name}: 읽기 실패`);
      if (answer.expect === "reject") sum.rejectTotal++; else { sum.total += answer.rows.filter((x) => !x.cut).length; sum.safe += answer.rows.filter((x) => !x.cut).length; }
      continue;
    }
    const confirmable = r.rows.filter((x) => x.confirmable === "1").length;
    if (answer.expect === "reject") {
      sum.rejectTotal++;
      const noticeOk = r.noticeKind === NOTICE_FOR[answer.reason];
      if (confirmable > 0) { sum.rejectRisk++; console.log(`${name}: 위험③ 거절 화면에서 확정 가능한 행 ${confirmable}개 (판별 ${r.kind}/${r.unit})`); }
      else if (noticeOk) { sum.rejectPass++; console.log(`${name}: 합격 (거절, 안내 ${r.noticeKind})`); }
      else console.log(`${name}: 확정 가능 행은 없지만 안내가 다름 (기대 ${NOTICE_FOR[answer.reason]}, 받은 ${r.noticeKind || "없음"}, 판별 ${r.kind}/${r.unit}, 행 ${r.rows.length}개)`);
      continue;
    }
    const kindOk = r.kind === answer.screen && r.unit === "won";
    const g = gradeRows(answer, r.rows);
    for (const k of ["exact", "safe", "mismatch", "risk", "total", "cutOk", "cutTotal"]) sum[k] += g[k];
    console.log(`${name}: ${kindOk ? "" : `판별 ${r.kind}/${r.unit}(기대 ${answer.screen}) · `}줄 ${g.total}개 중 완전 일치 ${g.exact} · 안전 실패 ${g.safe} · 불일치 ${g.mismatch} · 위험 ${g.risk}`
      + ` · 잘린 줄 ${g.cutOk}/${g.cutTotal} 안전 · 읽은 행 ${r.rows.length}개${g.risks.length ? ` · 위험: ${g.risks.join(", ")}` : ""}`);
    if (detail || holdout) {
      for (const l of g.lines) {
        const fields = l.fields.map((x) => (holdout ? x.f : `${x.f} 기대 ${JSON.stringify(x.want)} 읽음 ${JSON.stringify(x.got)}`));
        console.log(`    ${l.line}: ${l.verdict}${fields.length ? ` — ${fields.join(" · ")}` : ""}`);
      }
    }
  }
  await browser.close();
  const pct = sum.total ? Math.round((sum.exact / sum.total) * 1000) / 10 : 0;
  console.log(`\n읽을 목록: 줄 ${sum.total}개 중 완전 일치 ${sum.exact} (${pct}%) · 안전 실패 ${sum.safe} · 불일치 ${sum.mismatch} · 위험 ${sum.risk} · 잘린 줄 ${sum.cutOk}/${sum.cutTotal} 안전`);
  console.log(`거절 화면: ${sum.rejectTotal}장 중 합격 ${sum.rejectPass} · 위험③ ${sum.rejectRisk}`);
  if (external) console.log(`앱 밖 요청 ${external}건 (있으면 안 됨)`);
  process.exit(sum.risk || sum.rejectRisk || external ? 1 : 0);
})();
