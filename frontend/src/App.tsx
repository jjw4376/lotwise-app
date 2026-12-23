import { lazy, Suspense, useEffect, useSyncExternalStore } from "react";
import { HashRouter, Route, Routes, useLocation } from "react-router-dom";
import { server, wakeServer } from "./api";
import { DemoBanner } from "./components/DemoBanner";
import { ServerBanner } from "./components/ServerBanner";
import { TabBar } from "./components/TabBar";
import { AssetDetail } from "./pages/AssetDetail";
import { AssetList } from "./pages/AssetList";
import { MePage } from "./pages/MePage";
import { PrivacyPage } from "./pages/PrivacyPage";
import { TaxPage } from "./pages/TaxPage";

// 글자 인식 시험판: VITE_OCR_LAB=1로 빌드했을 때만 경로와 코드가 들어간다
const OcrLab = import.meta.env.VITE_OCR_LAB === "1"
  ? lazy(() => import("./lab/OcrLab").then((m) => ({ default: m.OcrLab })))
  : null;
const HistoryLab = import.meta.env.VITE_OCR_LAB === "1"
  ? lazy(() => import("./lab/HistoryLab").then((m) => ({ default: m.HistoryLab })))
  : null;

// 앱인토스 WebView와 정적 호스팅 모두에서 새로고침이 동작하도록 HashRouter를 쓴다.
// 이동은 하단 탭 3개(내 종목 · 올해 세금 · 내 정보)로 하고, 뒤로가기는 앱인토스 네비게이션 바에 맡긴다.
export default function App() {
  // 서버에 다시 연결되면 값이 바뀌고, 화면을 새로 그려 데이터를 다시 읽는다
  const generation = useSyncExternalStore(server.subscribe, server.generation);
  useEffect(() => { wakeServer(); }, []);
  return (
    <HashRouter>
      {/* 위쪽 안내 띠 두 개는 한 묶음으로 붙어 있어 겹치지 않는다 */}
      <div className="top-banners">
        <ServerBanner />
        <DemoBanner />
      </div>
      <Routes key={generation}>
        <Route path="/" element={<AssetList />} />
        <Route path="/assets/:id" element={<AssetDetailRoute />} />
        <Route path="/tax" element={<TaxPage />} />
        <Route path="/me" element={<MePage />} />
        <Route path="/privacy" element={<PrivacyPage />} />
        {OcrLab && <Route path="/lab/ocr" element={<Suspense fallback={null}><OcrLab /></Suspense>} />}
        {HistoryLab && <Route path="/lab/history" element={<Suspense fallback={null}><HistoryLab /></Suspense>} />}
      </Routes>
      <TabBar />
    </HashRouter>
  );
}

/** 종목 화면은 주소(종목 번호·?tab=)가 바뀌면 새로 그린다. 탭은 화면 안 상태라서, 같은 종목 화면에 있는 채로
 *  다른 탭 주소로 이동하면 주소를 무시하던 문제를 막는다. */
function AssetDetailRoute() {
  const { pathname, search } = useLocation();
  return <AssetDetail key={pathname + search} />;
}
