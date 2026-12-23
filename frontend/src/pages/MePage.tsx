import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { startDemo, stopDemo, useDemo } from "../demo/useDemo";
import { DEMO_ASSET_ID } from "../store";
import { api, ApiError, type TaxMethod } from "../api";
import { DISCLAIMER } from "../components/Disclaimer";
import { APP_NAME, BROKERS, clearLocal, loadTaxMethod, saveTaxMethod, TAX_RULES_CHECKED } from "../settings";

const APP_VERSION = __APP_VERSION__; // package.json의 version (vite.config.ts)

/** 내 정보 탭: 세금 방식 설정, 서비스 설명, 고지 전문, 내 데이터 전체 삭제. */
export function MePage() {
  const [method, setMethod] = useState<TaxMethod>(loadTaxMethod);

  return (
    <main className="shell">
      <div className="topbar">
        <span className="brand">내 정보</span>
      </div>

      <section aria-labelledby="h-method" className="first">
        <h2 id="h-method">내 증권사의 세금 계산 방식</h2>
        <p className="lead">올해 세금 화면과 종목 화면의 '내 세금 기준' 표시에 씁니다.</p>
        <div className="tabs" role="tablist" aria-label="세금 계산 방식">
          {(Object.keys(BROKERS) as TaxMethod[]).map((m) => (
            <button
              key={m}
              type="button"
              role="tab"
              aria-selected={method === m}
              onClick={() => { setMethod(m); saveTaxMethod(m); }}
            >
              {BROKERS[m].label}
              <span className="tab-sub">{BROKERS[m].brokers}</span>
            </button>
          ))}
        </div>
      </section>

      <section aria-labelledby="h-about">
        <h2 id="h-about">{APP_NAME}는</h2>
        <p className="lead">같은 해외주식을 여러 번 나눠 산 사람을 위한 기록·계산 도구입니다.</p>
        <ul className="plain-list">
          <li><b>매수분별 손익:</b> 매수 한 번마다 단가와 지금 손익을 따로 봅니다.</li>
          <li><b>세 가지 기준:</b> 고른 매수분, 평균단가(토스 표시·토스 양도세), 먼저 산 것부터(양도세 원칙)로 같은 매매를 계산합니다.</li>
          <li><b>올해 세금:</b> 결제일 기준 연간 양도차익과 기본공제 250만 원까지 남은 금액을 봅니다.</li>
        </ul>
      </section>

      <section aria-labelledby="h-how">
        <h2 id="h-how">거래내역서 준비</h2>
        <ul className="plain-list">
          <li>토스증권 앱에서 해외주식 거래내역서를 종목별로 PDF로 받습니다. 한 번에 최대 1년까지 발급됩니다.</li>
          <li>기간이 겹치는 파일을 다시 올려도 이미 있는 거래는 건너뜁니다.</li>
          <li>파일은 저장하지 않고 거래 줄만 읽습니다. 성명과 계좌번호는 읽지 않습니다.</li>
        </ul>
      </section>

      <section aria-labelledby="h-notice">
        <h2 id="h-notice">고지</h2>
        <p className="disclaimer">{DISCLAIMER.invest}</p>
        <p className="disclaimer">{DISCLAIMER.tax}</p>
        <p className="note">
          세금 계산은 이 앱에 기록한 종목만 합산합니다. 다른 증권사·계좌의 손익, 국내 과세 주식,
          국내시장 복귀계좌(RIA) 감면은 반영하지 않습니다. 세법 기준 확인일 {TAX_RULES_CHECKED}.
        </p>
        <Link to="/privacy" className="row-link">개인정보 처리 안내 <span aria-hidden>›</span></Link>
        {/* 시험판 빌드(VITE_OCR_LAB=1)에만 있는 입구. 미니앱에는 주소창이 없어 여기서 들어간다 */}
        {import.meta.env.VITE_OCR_LAB === "1" && (
          <Link to="/lab/ocr" className="row-link">글자 인식 시험판 <span aria-hidden>›</span></Link>
        )}
      </section>

      <DemoEntry />

      <DeleteAll />

      <p className="version">{APP_NAME} {APP_VERSION}</p>
    </main>
  );
}

/** 예시(SOXL 가상 매매 14건)를 다시 열거나 끈다. 예시는 내 기록과 섞이지 않는다. */
function DemoEntry() {
  const on = useDemo();
  const navigate = useNavigate();
  return (
    <section aria-labelledby="h-demo">
      <h2 id="h-demo">예시</h2>
      <p className="lead">분할매수 14건(가상 매매)으로 만든 예시 종목을 둘러봅니다. 내 기록은 그대로 두고, 예시에서 한 일은 저장되지 않습니다.</p>
      {on ? (
        <button type="button" className="btn ghost" onClick={() => { stopDemo(); navigate("/"); }}>예시 끄고 내 종목으로</button>
      ) : (
        <button
          type="button"
          className="btn ghost"
          onClick={() => { startDemo(); navigate(`/assets/${DEMO_ASSET_ID}`, { state: { guide: true } }); }}
        >예시 다시 보기</button>
      )}
    </section>
  );
}

/** 모든 종목·거래와 이 기기에 기억한 설정을 지운다. "삭제"를 입력해야 진행된다. */
function DeleteAll() {
  const isDemo = useDemo();
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [error, setError] = useState("");

  async function run() {
    setBusy(true);
    setError("");
    try {
      const assets = await api.listAssets();
      await api.deleteAll();
      clearLocal();
      setMsg(`종목 ${assets.length}개와 거래 기록, 이 기기에 기억한 현재가·설정을 모두 지웠습니다.`);
      setOpen(false);
      setText("");
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "지우는 중에 문제가 생겼습니다. 다시 시도하세요.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section aria-labelledby="h-data">
      <h2 id="h-data">내 데이터</h2>
      <p className="lead">
        거래 기록은 이 기기에만 저장되고, 서버는 계산할 때만 받아서 바로 버립니다.
        토스 앱을 지우거나 기기를 바꾸면 기록도 사라지니, 그때는 거래내역서를 다시 올리면 됩니다.
      </p>
      <p className="lead">아래 버튼은 이 기기의 거래 기록과 현재가·설정을 모두 지웁니다. 되돌릴 수 없습니다.</p>
      {msg && <p className="done" role="status">{msg}</p>}
      {error && <p className="error" role="alert">{error}</p>}
      {isDemo ? (
        <p className="note">예시를 보는 중에는 지울 수 없습니다. 위의 '예시 끄고 내 종목으로'를 누른 뒤 지우세요.</p>
      ) : !open ? (
        <button type="button" className="btn ghost danger-btn" onClick={() => { setOpen(true); setMsg(""); }}>
          내 데이터 전체 삭제
        </button>
      ) : (
        <div className="panel danger-panel">
          <div className="field">
            <label htmlFor="confirm-delete">계속하려면 '삭제'를 입력하세요</label>
            <input id="confirm-delete" value={text} onChange={(e) => setText(e.target.value)} autoComplete="off" />
          </div>
          <span className="danger-actions">
            <button type="button" className="btn danger-solid" disabled={text.trim() !== "삭제" || busy} onClick={run}>
              {busy ? "지우는 중" : "전체 삭제"}
            </button>
            <button type="button" className="btn ghost" onClick={() => { setOpen(false); setText(""); }}>
              지우지 않기
            </button>
          </span>
        </div>
      )}
    </section>
  );
}
