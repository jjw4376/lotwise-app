import { useEffect, useRef, useState } from "react";
import { CAPTURE_GUIDE } from "../ocr/candidates";
import type { OcrPaths, PageSeg } from "../ocr/engine";
import { canvasToBlob, drawFakeScreen, FAKE_SCREENS, type FakeScreenId } from "../ocr/fakeCapture";
import { BAND_SCALE, prepareImage, type PreparedImage } from "../ocr/image";
import { readPrice, SECOND_PASS_SEG, type PriceRead } from "../ocr/secondPass";

/**
 * 글자 인식 시험판 (`#/lab/ocr`, VITE_OCR_LAB=1로 빌드했을 때만 있다).
 * 목적: 앱인토스 WebView에서 가짜 화면과 갤러리 이미지를 두 번 읽어 후보 규칙과 시간을 확인한다.
 * 2차 읽기에 쓴 잘라서 키운 이미지와 읽은 글자를 보여 줘 무엇이 읽혔는지 폰에서 볼 수 있다.
 * 후보를 눌러야 시험용 칸에 채워진다(자동으로 채우지 않음). 실제 현재가 입력칸과는 연결하지 않는다.
 * 이미지는 이 기기 메모리에서만 읽고 어디에도 보내거나 저장하지 않는다.
 */
const TIMEOUT_MS = 120_000;
const SECOND_SEGS: { id: PageSeg; label: string }[] = [
  { id: "block", label: "한 덩어리(PSM 6)" },
  { id: "line", label: "한 줄(PSM 7)" },
  { id: "sparse", label: "흩어진 글자(PSM 11)" },
];

type Source = { kind: "fake"; id: FakeScreenId } | { kind: "file"; name: string; prepared: PreparedImage };

export function OcrLab() {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [source, setSource] = useState<Source>({ kind: "fake", id: "dollarTop" });
  const [preview, setPreview] = useState("");
  const [cropUrl, setCropUrl] = useState("");
  const [blobWorker, setBlobWorker] = useState(false);
  const [omitPath, setOmitPath] = useState<keyof OcrPaths | "">("");
  const [secondPass, setSecondPass] = useState(true);
  const [secondSeg, setSecondSeg] = useState<PageSeg>(SECOND_PASS_SEG);
  const [scale, setScale] = useState(BAND_SCALE);
  const [dollarByDecimal, setDollarByDecimal] = useState(true);
  const [running, setRunning] = useState(false);
  // 고른 이미지를 준비하는 동안은 읽기를 막는다 (준비가 끝나기 전에 누르면 앞 이미지를 읽는다)
  const [preparing, setPreparing] = useState(false);
  const [log, setLog] = useState<string[]>([]);
  const [run, setRun] = useState<PriceRead | null>(null);
  const [error, setError] = useState("");
  const [picked, setPicked] = useState("");

  useEffect(() => {
    if (source.kind === "fake" && canvas.current) {
      drawFakeScreen(canvas.current, FAKE_SCREENS[source.id]).catch((e: unknown) => setError(String(e)));
    }
  }, [source]);

  // 미리 보기 주소는 화면을 떠나거나 다른 이미지를 고르면 바로 버린다
  useEffect(() => {
    if (source.kind !== "file") return;
    const url = URL.createObjectURL(source.prepared.image);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [source]);
  useEffect(() => {
    const crop = run?.second?.crop.image;
    if (!crop) {
      setCropUrl("");
      return;
    }
    const url = URL.createObjectURL(crop);
    setCropUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [run]);

  function choose(next: Source) {
    setSource(next);
    setRun(null);
    setPicked("");
    setError("");
    setLog([]);
  }

  async function onFile(file: File | undefined) {
    if (!file) return;
    setPreparing(true);
    try {
      const prepared = await prepareImage(file);
      choose({ kind: "file", name: file.name, prepared });
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setPreparing(false);
    }
  }

  async function start() {
    setRunning(true);
    setRun(null);
    setPicked("");
    setError("");
    const started = performance.now();
    const lines: string[] = [];
    const note = (s: string) => {
      lines.push(`${((performance.now() - started) / 1000).toFixed(1)}초 ${s}`);
      setLog([...lines]);
    };
    note(`시작 · 워커 ${blobWorker ? "Blob URL" : "파일 주소 직접"} · 2차 ${secondPass ? `1차 후보 없을 때 ${secondSeg}, 달러 줄 오른쪽 3배(없으면 띠 ${scale}배)` : "끔"}`
      + ` · SIMD ${simdSupported() ? "지원" : "미지원"}` + (omitPath ? ` · ${omitPath} 뺌 (실패해야 정상)` : ""));
    let last = "";
    try {
      let image: Blob;
      let size: { width: number; height: number };
      if (source.kind === "fake") {
        if (!canvas.current) throw new Error("가짜 화면을 아직 그리지 못했습니다.");
        image = await canvasToBlob(canvas.current);
        size = { width: canvas.current.width, height: canvas.current.height };
      } else {
        image = source.prepared.image;
        size = { width: source.prepared.width, height: source.prepared.height };
      }
      const result = await Promise.race([
        readPrice(image, size, {
          blobWorker,
          omitPath: omitPath || undefined,
          secondPass,
          secondSeg,
          scale,
          dollarByDecimal,
          onProgress: (status, p) => {
            if (status !== last || p === 1) note(`${status} ${Math.round(p * 100)}%`);
            last = status;
          },
        }),
        new Promise<never>((_, reject) =>
          setTimeout(() => reject(new Error(`${TIMEOUT_MS / 1000}초 안에 끝나지 않았습니다 (마지막 단계: ${last || "없음"})`)), TIMEOUT_MS),
        ),
      ]);
      setRun(result);
      note("완료");
    } catch (e) {
      // 워커 스크립트를 못 불러오면 원인 없이(undefined) 거절되기도 한다
      const msg = e instanceof Error ? e.message : e ? String(e) : "원인 없음 (워커를 띄우지 못했을 수 있습니다)";
      setError(msg);
      note(`실패: ${msg}`);
    } finally {
      setRunning(false);
    }
  }

  const fake = source.kind === "fake" ? FAKE_SCREENS[source.id] : null;
  const reading = run?.reading;
  const candidates = reading?.candidates ?? [];
  const check = fake && reading ? {
    // 현재가가 없는 화면(달러 헤더, 홈)은 첫 후보를 따지지 않는다
    first: fake.price === null ? null : candidates[0]?.value === fake.price,
    excluded: fake.excluded.every((v) => !candidates.some((c) => c.value === v)),
    notice: fake.dollarNotice === (reading.notice !== null),
  } : null;

  return (
    <main className="shell">
      <section className="first">
        <h1>글자 인식 시험판</h1>
        <p className="lead">이 기기 안에서만 읽습니다. 이미지는 어디에도 보내거나 저장하지 않습니다.</p>
        <p className="note" data-testid="ocr-guide">{CAPTURE_GUIDE}</p>

        <div className="sort-switch" role="group" aria-label="가짜 화면 종류">
          {(Object.keys(FAKE_SCREENS) as FakeScreenId[]).map((id) => (
            <button key={id} type="button" disabled={running}
              aria-pressed={source.kind === "fake" && source.id === id}
              onClick={() => choose({ kind: "fake", id })}>
              {FAKE_SCREENS[id].label}
            </button>
          ))}
        </div>
        <label className="lab-check">
          갤러리에서 이미지 고르기{" "}
          <input type="file" accept="image/*" disabled={running} data-testid="ocr-file"
            onChange={(e) => { void onFile(e.target.files?.[0]); e.target.value = ""; }} />
        </label>

        <label className="lab-check">
          <input type="checkbox" checked={secondPass} onChange={(e) => setSecondPass(e.target.checked)} disabled={running}
            data-testid="ocr-second" />
          {" "}2차 읽기 (1차 후보가 하나도 없을 때만 위쪽 띠를 잘라 키워 다시 읽기. 끄면 1차만)
        </label>
        <div className="sort-switch" role="group" aria-label="2차 읽기 페이지 나누기">
          {SECOND_SEGS.map((p) => (
            <button key={p.id} type="button" aria-pressed={secondSeg === p.id} onClick={() => setSecondSeg(p.id)}
              disabled={running || !secondPass}>
              {p.label}{p.id === SECOND_PASS_SEG ? " 기본" : ""}
            </button>
          ))}
        </div>
        <div className="sort-switch" role="group" aria-label="2차 읽기 배율">
          {[2, 3].map((k) => (
            <button key={k} type="button" aria-pressed={scale === k} onClick={() => setScale(k)} disabled={running || !secondPass}>
              {k}배{k === BAND_SCALE ? " 기본" : ""}
            </button>
          ))}
        </div>
        <label className="lab-check">
          <input type="checkbox" checked={dollarByDecimal} onChange={(e) => setDollarByDecimal(e.target.checked)} disabled={running} />
          {" "}소수 둘째 자리 숫자(42.32)도 달러로 보기 (끄면 $ 기호만)
        </label>
        <label className="lab-check">
          <input type="checkbox" checked={blobWorker} onChange={(e) => setBlobWorker(e.target.checked)} disabled={running} />
          {" "}Blob URL 워커로 띄우기 (기본은 파일 주소로 직접)
        </label>

        {/* 빌드 결과물에서만: 개발 서버에서는 화면 쪽 CDN 기본값이 남아 있어 빼면 실제로 CDN에 요청한다 */}
        {import.meta.env.PROD && (
          <label className="lab-check">
            경로 빼고 시험 (CDN으로 새지 않고 실패해야 정상){" "}
            <select value={omitPath} onChange={(e) => setOmitPath(e.target.value as keyof OcrPaths | "")} disabled={running}>
              <option value="">빼지 않음</option>
              <option value="workerPath">workerPath</option>
              <option value="corePath">corePath</option>
              <option value="langPath">langPath</option>
            </select>
          </label>
        )}

        {source.kind === "fake"
          ? <canvas ref={canvas} className="lab-canvas" aria-label="가짜 토스 화면 캡처" data-testid="ocr-canvas" />
          : (
            <>
              <p className="note" data-testid="ocr-source" data-name={source.name}>
                {source.name} · {source.prepared.width}×{source.prepared.height}
                {source.prepared.resizedFrom
                  ? ` (원래 ${source.prepared.resizedFrom.width}×${source.prepared.resizedFrom.height}에서 줄임)`
                  : " (줄이지 않음)"}
              </p>
              {preview && <img src={preview} alt="고른 캡처" className="lab-canvas" />}
            </>
          )}

        <button type="button" className="btn" onClick={start} disabled={running || preparing}>
          {running ? "읽는 중…" : preparing ? "이미지 준비 중…" : "이 이미지 읽기"}
        </button>

        {error && <p className="error" role="alert">{error}</p>}

        {run && reading && (
          <div className="panel" data-testid="ocr-result">
            <p data-testid="ocr-time">
              첫 실행 로딩 {sec(run.loadMs)}초 · 1차 {sec(run.first.ms)}초
              {run.second ? ` · 2차 ${sec(run.second.pass.ms)}초` : ""}
              {" "}· 탭 줄 {reading.tabLineFound ? "찾음" : "못 찾음"}
              {" "}· 후보는 <span data-testid="ocr-from">{run.from === "first" ? "1차" : "2차"}</span>에서
            </p>
            {check && (
              <p data-testid="ocr-check">
                <b>
                  첫 후보 {check.first === null ? "해당 없음" : check.first ? "맞음" : "틀림"}
                  {" · "}평균·거래 금액 {check.excluded ? "빠짐" : "후보에 있음"}
                  {" · "}달러 안내 {check.notice ? "맞음" : "틀림"}
                </b>
              </p>
            )}
            {reading.notice && <p className="error" data-testid="ocr-notice">{reading.notice}</p>}
            {reading.hint && <p className="note" data-testid="ocr-hint">{reading.hint}</p>}
            {candidates.length > 0 && (
              <ul className="lab-candidates" data-testid="ocr-candidates">
                {candidates.map((c) => (
                  <li key={c.value}>
                    <button type="button" className="lab-candidate" aria-pressed={picked === c.value} data-value={c.value}
                      onClick={() => setPicked(c.value)}>
                      <b>{c.text}</b>
                      {c.readAs && <small className="lab-read-as" data-testid="ocr-read-as">읽은 글자 그대로: {c.readAs}</small>}
                      {c.caution && <span className="lab-caution">{c.caution}</span>}
                      <small>{c.line}</small>
                      {c.nextLine && <small>{c.nextLine}</small>}
                    </button>
                  </li>
                ))}
              </ul>
            )}
            <label className="lab-check">
              현재가(시험용 칸, 후보를 눌러야 채워짐){" "}
              <input inputMode="decimal" value={picked} onChange={(e) => setPicked(e.target.value)} data-testid="ocr-picked" />
            </label>

            {run.second && (
              <>
                <p className="note" data-testid="ocr-second-kind">
                  2차 읽기 이미지: {run.second.strip
                    ? `달러 줄 오른쪽(x ${Math.round(run.second.strip.x0)}px부터, y ${Math.round(run.second.strip.y0)}~${Math.round(run.second.strip.y1)}px)을 잘라`
                    : `위에서 ${Math.round(run.band.bottom)}px까지 잘라`} {run.second.crop.scale.toFixed(1)}배
                  ({run.second.crop.width}×{run.second.crop.height}){run.second.crop.inverted ? ", 어두운 배경이라 뒤집음" : ""}
                </p>
                {cropUrl && <img src={cropUrl} alt="2차 읽기에 쓴 잘라서 키운 이미지" className="lab-crop" data-testid="ocr-crop" />}
                <p className="note">2차 읽은 글자</p>
                <pre className="lab-pre" data-testid="ocr-second-lines">{run.second.lines.map((l) => l.text).join("\n") || "(없음)"}</pre>
              </>
            )}
            <details>
              <summary className="note">1차 읽은 글자 (전체)</summary>
              <pre className="lab-pre" data-testid="ocr-lines">{run.firstLines.map((l) => l.text).join("\n")}</pre>
            </details>
          </div>
        )}

        {log.length > 0 && <pre className="lab-pre" data-testid="ocr-log">{log.join("\n")}</pre>}
        <p className="note">경로: ocr/ (앱 안 파일) · 엔진 tesseract.js, 한국어 데이터 4.0.0_best_int</p>
      </section>
    </main>
  );
}

const sec = (ms: number) => (ms / 1000).toFixed(1);

// 가장 작은 SIMD wasm 모듈로 지원 여부만 본다 (라이브러리가 고를 엔진 파일을 짐작하는 참고값)
function simdSupported(): boolean {
  try {
    return WebAssembly.validate(new Uint8Array([
      0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10, 10, 1, 8, 0, 65, 0, 253, 15, 253, 98, 11,
    ]));
  } catch {
    return false;
  }
}
