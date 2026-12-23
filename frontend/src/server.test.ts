import { describe, expect, it, vi } from "vitest";
import { createServerStatus, SLOW_AFTER_MS } from "./server";

describe("계산 서버 연결 상태", () => {
  it("3초 넘게 걸리면 slow, 답이 오면 ok", () => {
    vi.useFakeTimers();
    const s = createServerStatus(async () => true);
    const end = s.begin();
    vi.advanceTimersByTime(SLOW_AFTER_MS - 1);
    expect(s.state()).toBe("ok");
    vi.advanceTimersByTime(1);
    expect(s.state()).toBe("slow");
    end(true);
    expect(s.state()).toBe("ok");
    vi.useRealTimers();
  });

  it("빨리 끝나면 안내를 띄우지 않는다", () => {
    vi.useFakeTimers();
    const s = createServerStatus(async () => true);
    const seen: string[] = [];
    s.subscribe(() => seen.push(s.state()));
    s.begin()(true);
    vi.advanceTimersByTime(10_000);
    expect(seen).toEqual([]);
    vi.useRealTimers();
  });

  it("닿지 못하면 down, 다시 시도가 성공하면 ok와 함께 화면을 다시 읽게 한다", async () => {
    let up = false;
    const s = createServerStatus(async () => up);
    s.begin()(false);
    expect(s.state()).toBe("down");
    await s.retry();
    expect(s.state()).toBe("down");
    expect(s.generation()).toBe(0);
    up = true;
    await s.retry();
    expect(s.state()).toBe("ok");
    expect(s.generation()).toBe(1);
  });

  it("여러 요청 중 하나가 남아 있으면 slow를 유지한다", () => {
    vi.useFakeTimers();
    const s = createServerStatus(async () => true);
    const a = s.begin();
    const b = s.begin();
    vi.advanceTimersByTime(SLOW_AFTER_MS);
    a(true);
    expect(s.state()).toBe("slow");
    b(true);
    expect(s.state()).toBe("ok");
    vi.useRealTimers();
  });
});

describe("기본 타이머", () => {
  it("브라우저처럼 setTimeout을 메서드로 부르면 안 되는 환경에서도 동작한다", () => {
    const real = globalThis.setTimeout;
    // 브라우저는 window가 아닌 this로 부르면 'Illegal invocation'을 낸다
    const strict = function (this: unknown, f: () => void, ms?: number) {
      if (this !== undefined && this !== globalThis) throw new TypeError("Illegal invocation");
      return real(f, ms);
    } as unknown as typeof setTimeout;
    vi.stubGlobal("setTimeout", strict);
    try {
      const s = createServerStatus(async () => true);
      expect(() => s.begin()(true)).not.toThrow();
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
