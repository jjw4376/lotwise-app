import { useState, useSyncExternalStore } from "react";
import { server } from "../api";

/** 계산 서버가 늦거나 닿지 않을 때 화면 위에 붙는 띠. 평소에는 보이지 않는다. */
export function ServerBanner() {
  const state = useSyncExternalStore(server.subscribe, server.state);
  const [trying, setTrying] = useState(false);
  if (state === "ok") return null;
  if (state === "slow") {
    return (
      <div className="server-banner" role="status" aria-live="polite">
        <span className="spinner" aria-hidden />
        <span>계산 서버를 준비하고 있습니다. 처음 한 번은 1분 정도 걸릴 수 있습니다.</span>
      </div>
    );
  }
  return (
    <div className="server-banner down" role="alert">
      <span>계산 서버에 연결하지 못했습니다. 인터넷 연결을 확인하고 다시 시도하세요.</span>
      <button
        type="button"
        disabled={trying}
        onClick={() => { setTrying(true); void server.retry().finally(() => setTrying(false)); }}
      >다시 시도</button>
    </div>
  );
}
