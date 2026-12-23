import { useState } from "react";
import { prepareImage } from "../ocr/image";
import type { PageSeg } from "../ocr/engine";
import { HISTORY_ENHANCE_SCALE, HISTORY_PAGE_SEG, readHistory, type HistoryRead } from "../history/readHistory";
import { isConfirmable } from "../history/rows";
import { DOLLAR_NOTICE, MIXED_NOTICE, NOT_LIST_NOTICE } from "../history/screen";

/**
 * 주문내역 캡처 읽기 시험판 (`#/lab/history`, VITE_OCR_LAB=1로 빌드했을 때만 있다).
 * 고른 이미지를 이 기기 안에서 읽고, 결과를 화면과 data- 속성으로 보여 준다 (tools/e2e/ocr-history.cjs가 읽는다).
 * 이미지는 어디에도 보내거나 저장하지 않는다.
 *
 * 주소 뒤에 설정을 붙일 수 있다: #/lab/history?seg=sparse&scale=2 (seg: auto·block·line·sparse, scale: 0이면 원본)
 */
const SEGS: PageSeg[] = ["auto", "block", "line", "sparse"];

function settings(): { pageSeg: PageSeg; enhanceScale: number } {
  const query = new URLSearchParams(window.location.hash.split("?")[1] ?? "");
  const seg = query.get("seg") as PageSeg | null;
  const scale = Number(query.get("scale"));
  return {
    pageSeg: seg && SEGS.includes(seg) ? seg : HISTORY_PAGE_SEG,
    enhanceScale: query.has("scale") && Number.isFinite(scale) && scale >= 0 ? scale : HISTORY_ENHANCE_SCALE,
  };
}

function noticeKind(notice: string | null): string {
  if (notice === DOLLAR_NOTICE) return "usd";
  if (notice === MIXED_NOTICE) return "mixed";
  if (notice === NOT_LIST_NOTICE) return "not-list";
  return notice ? "other" : "";
}

export function HistoryLab() {
  const [name, setName] = useState("");
  const [run, setRun] = useState<HistoryRead | null>(null);
  const [error, setError] = useState("");
  const [running, setRunning] = useState(false);
  const opts = settings();

  async function choose(file: File | undefined) {
    if (!file) return;
    setRunning(true);
    setRun(null);
    setError("");
    setName(file.name);
    try {
      const prepared = await prepareImage(file);
      const result = await readHistory(prepared.image, prepared, opts);
      // 조정용 도구가 단어 위치를 볼 수 있게 마지막 결과만 메모리에 걸어 둔다 (시험판에만 있다. 저장하지 않는다)
      (window as unknown as { __historyLab?: HistoryRead }).__historyLab = result;
      setRun(result);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setRunning(false);
    }
  }

  const reading = run?.reading;
  return (
    <main className="shell">
      <section className="first">
        <h1>주문내역 캡처 읽기 시험판</h1>
        <p className="lead">이 기기 안에서만 읽습니다. 이미지는 어디에도 보내거나 저장하지 않습니다.</p>
        <p className="note">설정: 페이지 나누기 {opts.pageSeg} · 키우기 {opts.enhanceScale || "안 함"}</p>
        <label className="lab-check">
          캡처 이미지{" "}
          <input type="file" accept="image/*" disabled={running} data-testid="history-file"
            onChange={(e) => { void choose(e.target.files?.[0]); e.target.value = ""; }} />
        </label>
        {running && <p className="note">읽는 중…</p>}
        {error && <p className="error" role="alert" data-testid="history-error" data-name={name}>{error}</p>}

        {run && reading && (
          <div className="panel" data-testid="history-result" data-name={name}
            data-kind={reading.screen.kind} data-unit={reading.screen.unit}
            data-notice-kind={noticeKind(reading.screen.notice)} data-ticker={reading.screen.ticker ?? ""}>
            <p className="note">
              화면 {reading.screen.kind} · 가격 {reading.screen.unit} · 첫 실행 로딩 {(run.loadMs / 1000).toFixed(1)}초
              · 읽기 {(run.ms / 1000).toFixed(1)}초 · 행 {reading.rows.length}개
            </p>
            {reading.screen.notice && <p className="error">{reading.screen.notice}</p>}
            <ol className="lab-candidates">
              {reading.rows.map((r, i) => (
                <li key={i} data-testid="history-row"
                  data-date={r.monthDay ? `${r.monthDay.month}.${r.monthDay.day}` : ""}
                  data-date-source={r.dateSource}
                  data-name={r.name ?? ""}
                  data-side={r.side ?? ""}
                  data-qty={r.quantity?.value ?? ""}
                  data-price={r.price?.won ?? ""}
                  data-conditional={r.conditional ? "1" : "0"}
                  data-cut={r.cut ? "1" : "0"}
                  data-checks={r.checks.join("|")}
                  data-confirmable={isConfirmable(r) ? "1" : "0"}>
                  <b>
                    {r.monthDay ? `${r.monthDay.month}.${r.monthDay.day}` : "날짜 없음"}({r.dateSource}) · {r.name ?? "이름 없음"}
                    {" "}· {r.side ?? "?"} · {r.quantity?.value ?? "?"}주 · {r.price?.won ?? "?"}원
                    {r.conditional ? " · 조건 주문" : ""}{r.cut ? " · 잘린 행" : ""}{isConfirmable(r) ? " · 확정 가능" : ""}
                  </b>
                  {r.checks.map((c) => <small key={c} className="lab-caution">{c}</small>)}
                  <small>{r.raw.join(" / ")}</small>
                </li>
              ))}
            </ol>
            <details>
              <summary className="note">읽은 글자 (전체)</summary>
              <pre className="lab-pre">{run.lines.map((l) => l.text).join("\n")}</pre>
            </details>
          </div>
        )}
      </section>
    </main>
  );
}
