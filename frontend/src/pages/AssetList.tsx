import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { api, ApiError, type Asset, type Summary } from "../api";
import { direction, formatSignedPct, formatSignedWon, formatWon, formatQty } from "../format";
import { useQuotes, useQuotesEnabled } from "../quotes";
import { APP_NAME, loadLive, loadPrice } from "../settings";
import { startDemo, useDemo } from "../demo/useDemo";
import { DEMO_ASSET_ID } from "../store";
import { IN_TOSS } from "../platform";

/** 내 종목 탭. 종목이 없으면 인트로(서비스 설명)를 먼저 보여준다. */
export function AssetList() {
  const [assets, setAssets] = useState<Asset[] | null>(null);
  const [summaries, setSummaries] = useState<Record<number, Summary>>({});
  const [error, setError] = useState("");
  const [adding, setAdding] = useState(false);
  const quotesOn = useQuotesEnabled();
  const isDemo = useDemo();
  const { quotes } = useQuotes(assets?.map((a) => a.ticker) ?? [], quotesOn && loadLive());

  useEffect(() => {
    api.listAssets().then(async (list) => {
      setAssets(list);
      // 종목 카드의 보유 수량과 매수분 요약. 현재가는 종목 화면에서 입력해 둔 값을 쓴다.
      const pairs = await Promise.all(list.map(async (a) => {
        try { return [a.id, await api.summary(a.id, loadPrice(a.id) || undefined)] as const; }
        catch { return null; }
      }));
      setSummaries(Object.fromEntries(pairs.filter((p) => p !== null)));
    }).catch((e) => setError(e instanceof ApiError ? e.message : "불러오지 못했습니다."));
  }, [isDemo]); // 예시 모드를 켜고 끄면 목록을 다시 읽는다

  if (assets === null) {
    return (
      <main className="shell">
        {error ? <p className="error" role="alert">{error}</p> : <p className="empty">불러오는 중</p>}
      </main>
    );
  }

  if (assets.length === 0 && !adding) return <Intro onStart={() => setAdding(true)} />;

  return (
    <main className="shell">
      {/* 미니앱에서는 토스 내비게이션 바가 서비스 이름을 보여주므로 겹쳐 쓰지 않는다 */}
      {!IN_TOSS && (
        <div className="topbar">
          <span className="brand">{APP_NAME}</span>
        </div>
      )}

      <section aria-labelledby="h-assets" className="first">
        <div className="list-head">
          <h2 id="h-assets">내 종목</h2>
          {!adding && !isDemo && (
            <button type="button" className="btn ghost" onClick={() => setAdding(true)}>종목 추가</button>
          )}
        </div>
        {error && <p className="error" role="alert">{error}</p>}
        {adding && <AddAsset onCancel={assets.length > 0 ? () => setAdding(false) : undefined} />}
        {assets.length === 0 && (
          <p className="empty">종목을 추가한 뒤, 종목 화면에서 토스 거래내역서 PDF를 올리면 매수분별 손익을 볼 수 있습니다.</p>
        )}
        <ul className="asset-list">
          {assets.map((a) => {
            const q = quotes[a.ticker];
            const s = summaries[a.id];
            const b = s?.lot_breakdown;
            return (
              <li key={a.id}>
                <Link to={`/assets/${a.id}`} className="asset-card">
                  <span>
                    <span className="ticker">{a.ticker}</span>
                    <span className="nm">{a.name}</span>
                    {s && (
                      <span className="meta num">
                        보유 {formatQty(s.held_qty)}
                        {b && b.gain_count > 0 && <> · <span className="rise">이익인 매수분 {b.gain_count}개</span></>}
                        {s.held_qty > 0 && !b && " · 현재가를 넣으면 매수분 손익이 보입니다"}
                      </span>
                    )}
                  </span>
                  <span className="price num">
                    {q?.ok && q.price_krw ? (
                      <>
                        {formatWon(q.price_krw)}
                        {q.change_pct !== null && (
                          <small className={direction(q.change_pct)}>{formatSignedPct(q.change_pct)}</small>
                        )}
                      </>
                    ) : s?.moving_average.unrealized_krw != null && s.held_qty > 0 ? (
                      <>
                        <small className="muted">평가손익</small>
                        <span className={direction(s.moving_average.unrealized_krw)}>
                          {formatSignedWon(s.moving_average.unrealized_krw)}
                        </span>
                      </>
                    ) : s && s.held_qty > 0 ? (
                      <>
                        <small className="muted">보유 원가</small>
                        <span>{formatWon(s.moving_average.remaining_cost_krw)}</span>
                      </>
                    ) : null}
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
      </section>
    </main>
  );
}

/** 종목이 하나도 없을 때의 첫 화면. 자동으로 뜨는 안내 없이, 무엇을 하는 서비스인지 한 화면에 설명한다. */
function Intro({ onStart }: { onStart: () => void }) {
  const navigate = useNavigate();
  return (
    <main className="shell intro-screen">
      {!IN_TOSS && <p className="brand">{APP_NAME}</p>}
      <h1 className="intro">같은 종목도 매수분마다<br />손익이 다릅니다.</h1>
      <p className="intro-sub">
        평균단가로는 손실이어도, 매수분마다 나눠 보면 이익인 부분이 있습니다.
        토스증권 거래내역서를 올리면 매수 한 번마다의 손익과 세금 기준 손익을 함께 계산합니다.
      </p>

      <figure className="intro-figure" aria-label="예시: 매수분 세 개 중 하나는 이익, 둘은 손실">
        <IntroRung label="5월 4일 매수 · 단가 80,080원" cost={80} />
        <IntroRung label="5월 6일 매수 · 단가 65,070원" cost={50} />
        <IntroRung label="5월 11일 매수 · 단가 45,045원" cost={10} />
        <figcaption>예시 · 세로선이 현재가, 굵은 눈금이 내 단가입니다.</figcaption>
      </figure>

      <ol className="first-steps">
        <li>종목을 추가합니다. (예: SOXL)</li>
        <li>토스증권 앱에서 받은 거래내역서 PDF를 올립니다.</li>
        <li>현재가를 넣고 매수분마다의 손익을 봅니다.</li>
      </ol>

      <button
        type="button"
        className="btn"
        onClick={() => { startDemo(); navigate(`/assets/${DEMO_ASSET_ID}`, { state: { guide: true } }); }}
      >예시로 둘러보기</button>
      <button type="button" className="btn secondary" onClick={onStart}>내 거래로 시작하기</button>
      <p className="note center">예시는 분할매수 모양을 본뜬 SOXL 가상 매매 14건으로 만들었고, 기록은 남지 않습니다.</p>
    </main>
  );
}

function IntroRung({ label, cost }: { label: string; cost: number }) {
  // 설명용 고정 그림(예시 원장 값). 가로축 40,000~90,000원에서 현재가 60,000원은 40% 위치다.
  const now = 40;
  const cls = cost < now ? "rise" : "fall";
  return (
    <div className={`rung ${cls} static`} aria-hidden>
      <span className="rung-head">{label}</span>
      <span className="rung-track">
        <span className="rung-bar" style={{ left: `${Math.min(cost, now)}%`, width: `${Math.abs(cost - now)}%` }} />
        <span className="rung-cost" style={{ left: `${cost}%` }} />
        <span className="rung-now" style={{ left: `${now}%` }} />
      </span>
      <span className={`rung-nums ${cls}`}>{cls === "rise" ? "이익" : "손실"}</span>
    </div>
  );
}

function AddAsset({ onCancel }: { onCancel?: () => void }) {
  const navigate = useNavigate();
  const [ticker, setTicker] = useState("");
  const [name, setName] = useState("");
  const [error, setError] = useState("");

  async function add(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    try {
      const t = ticker.trim().toUpperCase();
      const a = await api.createAsset({ ticker: t, name: name.trim() || t });
      navigate(`/assets/${a.id}?tab=trades`); // 새 종목은 거래를 넣는 탭부터
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "추가하지 못했습니다.");
    }
  }

  return (
    <form className="panel add-asset" onSubmit={add}>
      <h2>종목 추가</h2>
      <p className="lead">지금은 해외주식(달러)만 지원합니다.</p>
      <div className="row2">
        <div className="field">
          <label htmlFor="ticker">티커</label>
          <input id="ticker" required autoFocus placeholder="SOXL" value={ticker} onChange={(e) => setTicker(e.target.value)} />
        </div>
        <div className="field">
          <label htmlFor="name">이름</label>
          <input id="name" placeholder="디렉시온 반도체 3배" value={name} onChange={(e) => setName(e.target.value)} />
        </div>
      </div>
      {error && <p className="error" role="alert">{error}</p>}
      <button className="btn" type="submit" disabled={!ticker.trim()}>종목 추가</button>
      {onCancel && (
        <button type="button" className="linklike cancel" onClick={onCancel}>추가하지 않기</button>
      )}
    </form>
  );
}
