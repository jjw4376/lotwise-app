import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { demo, DEMO_READ_ONLY, setStorage, store, type Ledger } from "./store";

// 앱인토스 SDK Storage와 같은 모양의 메모리 저장소
function memory() {
  const m = new Map<string, string>();
  return {
    m,
    async getItem(k: string) { return m.get(k) ?? null; },
    async setItem(k: string, v: string) { m.set(k, v); },
    async removeItem(k: string) { m.delete(k); },
  };
}

const ledger = (id: number, ticker: string): Ledger => ({
  asset: { id, ticker, name: ticker, market: "US", currency: "USD", isin: null },
  trades: [],
});

describe("기기 저장소", () => {
  let mem: ReturnType<typeof memory>;
  beforeEach(() => { mem = memory(); setStorage(mem); });

  it("종목을 저장하고 티커 순으로 돌려준다", async () => {
    await store.update(null, () => ledger(2, "TQQQ"));
    await store.update(null, () => ledger(1, "SOXL"));
    expect((await store.ledgers()).map((l) => l.asset.ticker)).toEqual(["SOXL", "TQQQ"]);
  });

  it("같은 종목을 고치면 하나로 바뀌고, null이면 지운다", async () => {
    await store.update(null, () => ledger(1, "SOXL"));
    await store.update(1, (all) => ({ ...all[0], asset: { ...all[0].asset, name: "반도체 3배" } }));
    expect((await store.ledger(1)).asset.name).toBe("반도체 3배");
    await store.update(1, () => null);
    expect(await store.ledgers()).toEqual([]);
  });

  it("동시에 저장해도 덮어쓰지 않는다", async () => {
    await Promise.all([
      store.update(null, () => ledger(1, "SOXL")),
      store.update(null, () => ledger(2, "TQQQ")),
      store.update(null, () => ledger(3, "NVDA")),
    ]);
    expect(await store.ledgers()).toHaveLength(3);
  });

  it("저장하다 실패하면 원래 기록을 유지한다", async () => {
    await store.update(null, () => ledger(1, "SOXL"));
    await expect(store.update(1, () => { throw new Error("서버 거절"); })).rejects.toThrow("서버 거절");
    expect(await store.ledgers()).toHaveLength(1);
  });

  it("깨진 저장값은 빈 기록으로 읽는다", async () => {
    mem.m.set("lotwise:ledgers", "{망가진");
    expect(await store.ledgers()).toEqual([]);
  });

  it("전체 삭제", async () => {
    await store.update(null, () => ledger(1, "SOXL"));
    await store.clear();
    expect(await store.ledgers()).toEqual([]);
  });
});

describe("예시 모드", () => {
  let mem: ReturnType<typeof memory>;
  beforeEach(() => {
    mem = memory();
    setStorage(mem);
    const s = new Map<string, string>();
    vi.stubGlobal("sessionStorage", {
      getItem: (k: string) => s.get(k) ?? null,
      setItem: (k: string, v: string) => { s.set(k, v); },
      removeItem: (k: string) => { s.delete(k); },
    });
  });
  afterEach(() => { demo.stop(); vi.unstubAllGlobals(); });

  it("켜면 예시 종목만 보이고, 끄면 내 기록이 그대로 보인다", async () => {
    await store.update(null, () => ledger(1, "TQQQ"));
    demo.start();
    const shown = await store.ledgers();
    expect(shown.map((l) => [l.asset.id, l.asset.ticker])).toEqual([[0, "SOXL"]]);
    expect(shown[0].trades).toHaveLength(14);
    demo.stop();
    expect((await store.ledgers()).map((l) => l.asset.ticker)).toEqual(["TQQQ"]);
  });

  it("예시에서는 기록·삭제가 막히고 내 저장소는 바뀌지 않는다", async () => {
    await store.update(null, () => ledger(1, "TQQQ"));
    const before = mem.m.get("lotwise:ledgers");
    demo.start();
    await expect(store.update(0, () => null)).rejects.toThrow(DEMO_READ_ONLY);
    await expect(store.clear()).rejects.toThrow(DEMO_READ_ONLY);
    expect(mem.m.get("lotwise:ledgers")).toBe(before);
  });

  it("켜고 끌 때 구독자에게 알린다", () => {
    let n = 0;
    const off = demo.subscribe(() => { n += 1; });
    demo.start();
    demo.stop();
    off();
    demo.start();
    expect(n).toBe(2);
  });
});

describe("창 사이 쓰기 순서", () => {
  afterEach(() => { vi.unstubAllGlobals(); });

  it("Web Locks가 있으면 원장 쓰기를 잠금 안에서 한다", async () => {
    setStorage(memory());
    const names: string[] = [];
    vi.stubGlobal("navigator", {
      locks: { request: (name: string, fn: () => Promise<unknown>) => { names.push(name); return fn(); } },
    });
    await store.update(null, () => ledger(1, "SOXL"));
    await store.clear();
    expect(names).toEqual(["lotwise:ledgers", "lotwise:ledgers"]);
  });
});
