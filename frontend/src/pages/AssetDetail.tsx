import { useCallback, useEffect, useState } from "react";
import { Link, useLocation, useParams, useSearchParams } from "react-router-dom";
import { api, ApiError, type PendingAction, type Summary, type Trade } from "../api";
import { MethodCompare } from "../components/MethodCompare";
import type { Picks } from "../picks";
import { PriceLadder } from "../components/PriceLadder";
import { SellSimulator } from "../components/SellSimulator";
import { TradeForm } from "../components/TradeForm";
import { TradeHistory } from "../components/TradeHistory";
import { SplitNotice } from "../components/SplitNotice";
import { cleanNumber, direction, formatSignedPct, formatSignedWon, formatWon, toNum, formatQty } from "../format";
import { loadLadderSort, loadLive, loadPrice, saveLadderSort, saveLive, savePrice, type LadderSort } from "../settings";
import { AssetSettings } from "../components/AssetSettings";
import { MARKET_LABEL, quoteTime, useQuotes, useQuotesEnabled } from "../quotes";
import { Guide, type GuideStep } from "../components/Guide";
import { ImportPanel } from "../components/ImportPanel";
import { SummaryCard } from "../components/SummaryCard";
import { useDemo } from "../demo/useDemo";
import { DEMO_READ_ONLY } from "../store";


const GUIDE: GuideStep[] = [
  {
    target: "price",
    title: "현재가부터 입력하세요",
    body: "토스 앱에 보이는 지금 1주 가격(원)을 넣으면 매수분마다 손익이 계산됩니다. 한 번 넣으면 이 기기에 기억됩니다.",
  },
  {
    target: "card",
    title: "평균단가에 가려진 손익",
    body: "평균단가로는 손실이어도, 매수분마다 나눠 보면 이익인 매수분이 있을 수 있습니다. 이 카드가 그 차이를 보여줍니다.",
  },
  {
    target: "asset-tabs",
    title: "세 탭으로 나뉩니다",
    body: "매수분: 매수 한 번마다의 손익. 거래: 원장과 거래 추가(거래내역서 PDF). 미리 계산: 팔았다고 가정했을 때의 손익.",
  },
  {
    target: "ladder",
    title: "막대 한 줄이 매수 한 번입니다",
    body: "빨강은 지금 가격 기준 이익, 파랑은 손실인 매수분입니다. 줄을 누르면 그 매수분이 담긴 채로 '미리 계산' 탭으로 넘어갑니다.",
  },
  {
    target: "views",
    title: "같은 매매, 세 가지 손익",
    body: "어느 매수분을 팔았다고 보느냐에 따라 손익이 달라집니다. 토스 화면은 '평균단가 기준'이고, 세금도 토스는 이 방식으로 계산합니다.",
  },
];

export function AssetDetail() {
  const assetId = Number(useParams().id);
  const [priceText, setPriceText] = useState(() => loadPrice(assetId));
  const [summary, setSummary] = useState<Summary | null>(null);
  const [trades, setTrades] = useState<Trade[]>([]);
  const [picks, setPicks] = useState<Picks>({});
  const [error, setError] = useState("");
  const [params] = useSearchParams();
  const location = useLocation();
  // 인트로의 '예시로 둘러보기'는 이동할 때 guide 표시를 함께 넘겨 사용법 안내를 바로 연다 (사용자가 누른 경우만)
  const [guideOpen, setGuideOpen] = useState(() => (location.state as { guide?: boolean } | null)?.guide === true);
  const isDemo = useDemo();
  const [pending, setPending] = useState<PendingAction[]>([]);
  // 탭은 주소의 ?tab=으로 시작하고 이후에는 화면 안에서만 바꾼다.
  // 탭을 바꿀 때 주소 기록을 고치지 않는다: 토스 뒤로가기는 바로 이전 화면으로 가고, history.replaceState가
  // 첫 화면의 종료 확인 창을 깨뜨린 사례가 있어서다 (앱인토스 개발자 커뮤니티).
  const [tab, setTab] = useState<"lots" | "trades" | "sim">(
    () => (["lots", "trades", "sim"] as const).find((t) => t === params.get("tab")) ?? "lots",
  );
  const [sort, setSort] = useState<LadderSort>(loadLadderSort);
  const [addMode, setAddMode] = useState<"pdf" | "manual">("pdf");
  const [settingsOpen, setSettingsOpen] = useState(false);
  const quotesOn = useQuotesEnabled();
  const [liveWanted, setLive] = useState(loadLive);
  const live = quotesOn && liveWanted; // 시세 연동이 꺼져 있으면 항상 직접 입력
  const ticker = summary?.asset.ticker;
  const { quotes, error: quoteError } = useQuotes(ticker ? [ticker] : [], live);
  const quote = ticker ? quotes[ticker] : undefined;

  // 실시간 모드면 받아 온 원화 가격을 현재가로 쓴다
  useEffect(() => {
    if (live && quote?.ok && quote.price_krw) {
      const v = String(Math.round(Number(quote.price_krw)));
      setPriceText(v);
      savePrice(assetId, v);
    }
  }, [live, quote, assetId]);

  function setLiveMode(on: boolean) {
    setLive(on);
    saveLive(on);
  }

  const price = cleanNumber(priceText);
  const priceNum = price ? toNum(price) : null;

  const load = useCallback(async () => {
    try {
      const { summary: s, trades: t, pending_actions: pa } = await api.view(assetId, price || undefined);
      setSummary(s);
      setTrades(t);
      setPending(pa ?? []);
      setError("");
      // 이미 다 팔린 LOT은 선택에서 뺀다
      setPicks((p) => {
        const open = new Map(s.lots.map((l) => [l.id, l.remaining_qty]));
        return Object.fromEntries(
          Object.entries(p)
            .filter(([id]) => open.has(Number(id)))
            .map(([id, q]) => [id, Math.min(q, open.get(Number(id))!)]),
        );
      });
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "불러오지 못했습니다.");
    }
  }, [assetId, price]);

  useEffect(() => { load(); }, [load]);

  // 사용법은 버튼을 눌렀을 때만 연다 (앱인토스: 진입 직후 자동으로 뜨는 안내 금지)
  function closeGuide() {
    setGuideOpen(false);
  }

  function togglePick(lotId: number) {
    const lot = summary?.lots.find((l) => l.id === lotId);
    if (!lot) return;
    const adding = !picks[lotId];
    setPicks((p) => ({ ...p, [lotId]: p[lotId] ? 0 : lot.remaining_qty }));
    if (adding) setTab("sim"); // 담으면 바로 미리 계산 탭으로
  }

  const year = new Date().getFullYear();

  if (error && !summary) {
    return (
      <main className="shell">
        <p className="error" role="alert">{error}</p>
        <p className="done"><Link to="/">내 종목으로 돌아가기</Link></p>
      </main>
    );
  }
  if (!summary) return <main className="shell"><p className="empty">불러오는 중</p></main>;

  const avg = summary.average_unit_cost_krw;
  const totalUnrealized = summary.moving_average.unrealized_krw;

  return (
    <main className="shell">
      <Guide steps={GUIDE} open={guideOpen} onClose={closeGuide} />

      <header className="asset-head">
        <div className="head-row">
          <div>
            <h1>{summary.asset.ticker}</h1>
            <p className="name">{summary.asset.name}</p>
          </div>
          <span className="topnav">
            <button
              type="button"
              className="btn ghost"
              onClick={() => { setTab("lots"); setGuideOpen(true); }} // 안내하는 막대·손익이 '매수분' 탭에 있다
            >사용법</button>
            {!isDemo && <button
              type="button"
              className="btn ghost"
              aria-expanded={settingsOpen}
              aria-label="종목 설정"
              onClick={() => setSettingsOpen((v) => !v)}
            >⋯</button>}
          </span>
        </div>
        {settingsOpen && (
          <div className="panel settings-panel">
            <h2>종목 설정</h2>
            <p className="lead">티커나 이름을 고치거나, 종목을 거래 기록과 함께 지웁니다.</p>
            <AssetSettings key={summary.asset.ticker + summary.asset.name} asset={summary.asset} tradeCount={trades.length} onSaved={load} />
          </div>
        )}
        <div className="facts num">
          <span>보유 <b>{formatQty(summary.held_qty)}</b></span>
          {avg && <span>평균단가 <b>{formatWon(avg)}</b></span>}
          {totalUnrealized !== null && summary.held_qty > 0 && (
            <span>
              평가손익{" "}
              <b className={direction(totalUnrealized)}>{formatSignedWon(totalUnrealized)}</b>
            </span>
          )}
        </div>
        <div className="price-input" data-guide="price">
          <label htmlFor="price">현재가</label>
          <input
            id="price"
            inputMode="decimal"
            placeholder="직접 입력"
            value={price ? Number(price).toLocaleString("ko-KR", { maximumFractionDigits: 2 }) : ""}
            onChange={(e) => {
              const v = cleanNumber(e.target.value);
              setPriceText(v);
              savePrice(assetId, v);
              if (live) setLiveMode(false); // 직접 고치면 실시간을 멈춘다
            }}
          />
          <span className="unit">원</span>
        </div>
        {quotesOn ? <p className="quote-line">
          {live ? (
            quote?.ok ? (
              <>
                <span className="live-dot" aria-hidden />
                실시간 · <span className="num">${quote.price_usd} × {Number(quote.fx_rate).toLocaleString("ko-KR")}원</span>
                {quote.change_pct !== null && (
                  <> · 전일 대비 <span className={`num ${direction(quote.change_pct)}`}>
                    {formatSignedPct(quote.change_pct)}</span></>
                )}
                {" · "}{quote.market_state && MARKET_LABEL[quote.market_state]} {quoteTime(quote.as_of)} 기준
              </>
            ) : (
              <span className="muted">
                {quote?.error || quoteError || "시세를 불러오는 중"}
                {(quote?.error || quoteError) && " 현재가를 직접 입력하세요."}
              </span>
            )
          ) : (
            <>
              <span className="muted">직접 입력한 가격으로 계산 중 · </span>
              <button type="button" className="linklike" onClick={() => setLiveMode(true)}>실시간 시세 쓰기</button>
            </>
          )}
        </p> : <p className="quote-line">입력한 현재가 기준으로 계산합니다.</p>}
      </header>

      {!isDemo && <SplitNotice assetId={assetId} actions={pending} onChanged={load} />}

      <SummaryCard summary={summary} year={year} />

      <div className="tabs asset-tabs" role="tablist" aria-label="종목 화면" data-guide="asset-tabs">
        <button type="button" role="tab" aria-selected={tab === "lots"} onClick={() => setTab("lots")}>매수분</button>
        <button type="button" role="tab" aria-selected={tab === "trades"} onClick={() => setTab("trades")}>거래</button>
        <button type="button" role="tab" aria-selected={tab === "sim"} onClick={() => setTab("sim")}>미리 계산</button>
      </div>

      {tab === "lots" && (
        <div role="tabpanel">
          <section aria-labelledby="h-lots" data-guide="ladder">
            <div className="list-head">
              <h2 id="h-lots">매수분별 상태</h2>
              <span className="sort-switch" role="group" aria-label="정렬">
                {(["cost", "date"] as const).map((k) => (
                  <button
                    key={k}
                    type="button"
                    aria-pressed={sort === k}
                    onClick={() => { setSort(k); saveLadderSort(k); }}
                  >{k === "cost" ? "단가 순" : "산 날짜 순"}</button>
                ))}
              </span>
            </div>
            <p className="lead">줄을 누르면 그 매수분을 담아 '미리 계산'으로 넘어갑니다.</p>
            <PriceLadder lots={summary.lots} price={priceNum} picks={picks} onToggle={togglePick} sort={sort} />
          </section>

          <section aria-labelledby="h-views" data-guide="views">
            <h2 id="h-views">{year}년 실현손익</h2>
            <p className="lead">같은 매매를 세 가지 원가 기준으로 계산했습니다.</p>
            <MethodCompare summary={summary} year={year} />
          </section>
        </div>
      )}

      {tab === "trades" && (
        <div role="tabpanel">
          {isDemo ? (
            <p className="panel demo-note">{DEMO_READ_ONLY}</p>
          ) : <section aria-labelledby="h-add">
            <h2 id="h-add">거래 추가</h2>
            <p className="lead">토스 거래내역서 PDF를 올리면 한 번에 들어갑니다. 한 건씩 직접 적어도 됩니다.</p>
            <div className="tabs" role="tablist" aria-label="거래 추가 방법">
              <button type="button" role="tab" aria-selected={addMode === "pdf"} onClick={() => setAddMode("pdf")}>
                거래내역서 PDF
              </button>
              <button type="button" role="tab" aria-selected={addMode === "manual"} onClick={() => setAddMode("manual")}>
                직접 입력
              </button>
            </div>
            {addMode === "pdf"
              ? <ImportPanel assetId={assetId} onSaved={load} />
              : <TradeForm assetId={assetId} lots={summary.lots} onSaved={load} />}
          </section>}
          <section aria-labelledby="h-ledger">
            <h2 id="h-ledger">거래 원장</h2>
            <TradeHistory assetId={assetId} trades={trades} onChanged={load} readOnly={isDemo} />
          </section>
        </div>
      )}

      {tab === "sim" && (
        <div role="tabpanel">
          <section aria-label="미리 계산">
            {summary.lots.length > 0 ? (
              <SellSimulator
                assetId={assetId}
                lots={summary.lots}
                price={priceNum}
                picks={picks}
                onPicksChange={setPicks}
              />
            ) : (
              <p className="empty">보유 중인 매수분이 없습니다. '거래' 탭에서 거래를 먼저 추가하세요.</p>
            )}
          </section>
        </div>
      )}
    </main>
  );
}
