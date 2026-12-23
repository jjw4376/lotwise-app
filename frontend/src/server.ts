// 계산 서버 연결 상태. 화면 위 안내 띠(ServerBanner)가 이 상태를 보여준다.
// - ok: 평소
// - slow: 계산 요청이 3초 넘게 걸리는 중. 무료 서버가 잠에서 깨는 중일 때가 많다 (D23)
// - down: 서버에 닿지 못함. '다시 시도'를 누르면 서버를 확인하고, 되면 화면을 다시 읽는다

export type ServerState = "ok" | "slow" | "down";

export const SLOW_AFTER_MS = 3000;
export const TIMEOUT_MS = 75_000; // 무료 서버가 깨는 데 약 1분

type Listener = () => void;

// 브라우저의 setTimeout을 객체 메서드로 부르면 'Illegal invocation'이 나므로 화살표 함수로 감싼다
const browserTimers = {
  setTimeout: (f: () => void, ms: number) => globalThis.setTimeout(f, ms),
  clearTimeout: (t: ReturnType<typeof globalThis.setTimeout>) => globalThis.clearTimeout(t),
};

export function createServerStatus(ping: () => Promise<boolean>, timers = browserTimers) {
  let state: ServerState = "ok";
  let generation = 0; // 다시 연결되면 늘어나고, 화면이 이 값을 key로 다시 그려 데이터를 새로 읽는다
  let pending = 0;
  let retrying: Promise<void> | null = null;
  const listeners = new Set<Listener>();

  const set = (s: ServerState) => {
    if (s === state) return;
    state = s;
    listeners.forEach((f) => f());
  };

  return {
    state: () => state,
    generation: () => generation,
    subscribe(f: Listener) {
      listeners.add(f);
      return () => { listeners.delete(f); };
    },
    /** 계산 요청 하나가 시작될 때 부른다. 돌려받은 함수로 끝을 알린다(true: 서버가 답함, false: 닿지 못함). */
    begin(): (reached: boolean) => void {
      pending += 1;
      const t = timers.setTimeout(() => { if (state === "ok") set("slow"); }, SLOW_AFTER_MS);
      let ended = false;
      return (reached: boolean) => {
        if (ended) return;
        ended = true;
        pending -= 1;
        timers.clearTimeout(t);
        if (!reached) set("down");
        else if (pending === 0 && state === "slow") set("ok");
        else if (state === "down") { generation += 1; set("ok"); } // 다른 요청이 닿았다면 회복으로 본다
      };
    },
    /** '다시 시도': 서버 상태를 확인하고, 닿으면 화면을 다시 읽게 한다. */
    retry(): Promise<void> {
      if (retrying) return retrying;
      set("slow");
      retrying = ping()
        .then((ok) => {
          if (ok) { generation += 1; set("ok"); }
          else set("down");
        })
        .finally(() => { retrying = null; });
      return retrying;
    },
  };
}
