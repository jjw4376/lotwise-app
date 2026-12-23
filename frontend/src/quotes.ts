import { useEffect, useRef, useState } from "react";
import { api, ApiError, type Quote } from "./api";

export const MARKET_LABEL: Record<NonNullable<Quote["market_state"]>, string> = {
  PRE: "프리마켓",
  REGULAR: "정규장",
  POST: "애프터마켓",
  CLOSED: "장 마감",
};

const REFRESH_MS = 30_000;

// 시세 연동이 켜져 있는지 한 번만 확인하고 기억한다 (기본은 꺼짐 → 현재가 직접 입력)
let statusPromise: Promise<boolean> | null = null;
function quotesEnabled(): Promise<boolean> {
  statusPromise ??= api.quoteStatus().then((s) => s.enabled).catch(() => false);
  return statusPromise;
}

export function useQuotesEnabled(): boolean {
  const [on, setOn] = useState(false);
  useEffect(() => {
    let alive = true;
    quotesEnabled().then((v) => { if (alive) setOn(v); });
    return () => { alive = false; };
  }, []);
  return on;
}

/**
 * 티커들의 시세를 30초마다 가져온다. 화면이 숨겨져 있으면 쉬었다가 돌아오면 바로 갱신.
 * enabled가 false면 아무것도 하지 않는다.
 */
export function useQuotes(symbols: string[], enabled = true) {
  const [quotes, setQuotes] = useState<Record<string, Quote>>({});
  const [error, setError] = useState("");
  const key = symbols.join(",");
  const timer = useRef<number | undefined>(undefined);

  useEffect(() => {
    if (!enabled || !key) return;
    let alive = true;
    const load = async () => {
      if (document.hidden) return;
      try {
        const list = await api.quotes(key.split(","));
        if (!alive) return;
        setQuotes(Object.fromEntries(list.map((q) => [q.symbol, q])));
        setError("");
      } catch (e) {
        if (alive) setError(e instanceof ApiError ? e.message : "시세를 불러오지 못했습니다.");
      }
    };
    load();
    timer.current = window.setInterval(load, REFRESH_MS);
    const onVisible = () => { if (!document.hidden) load(); };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      alive = false;
      window.clearInterval(timer.current);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [key, enabled]);

  return { quotes, error };
}

export function quoteTime(iso: string | null): string {
  if (!iso) return "";
  return new Date(iso).toLocaleTimeString("ko-KR", { hour: "numeric", minute: "2-digit" });
}
