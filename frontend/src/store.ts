// 기기 저장소 (D19). 거래 기록은 이 기기에만 있고, 서버는 계산만 한다.
// 지금은 브라우저 저장소(localStorage)를 쓰고, 앱인토스 미니앱에서는 SDK의 Storage로 바꿔 끼운다.
import type { Asset, Money } from "./api";
import demoLedger from "./demo/soxl-ledger.json";

export interface LedgerPick {
  buy_id: number; // 매도한 매수분 = 그 매수 거래의 id
  quantity: number;
}

export interface LedgerTrade {
  id: number;
  side: "BUY" | "SELL" | "SPLIT";
  settle_date: string; // 분할·병합이면 효력 발생일
  quantity: number; // 소수 6자리까지. 분할·병합이면 0
  settled_krw: Money;
  gross_krw?: Money | null;
  fee_krw?: Money;
  tax_krw?: Money;
  fx_rate?: Money | null;
  gross_usd?: Money | null;
  settled_usd?: Money | null;
  source?: string;
  status: "active" | "cancelled";
  picks: LedgerPick[];
  split_from?: number | null; // 분할·병합만: a주 → b주의 a
  split_to?: number | null;
  action_id?: string | null; // 공용 분할·병합 목록의 항목
}

/** 종목 하나의 원장. 서버에 그대로 보내고, 서버가 돌려준 원장을 그대로 저장한다. */
export interface Ledger {
  asset: Asset;
  trades: LedgerTrade[];
}

interface Saved {
  version: 1;
  ledgers: Ledger[];
}

/** 키-값 저장소. 앱인토스 SDK Storage(getItem/setItem/removeItem)와 같은 모양으로 맞췄다. */
export interface KeyValueStorage {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
  removeItem(key: string): Promise<void>;
}

const browserStorage: KeyValueStorage = {
  async getItem(k) { try { return localStorage.getItem(k); } catch { return null; } },
  async setItem(k, v) {
    try { localStorage.setItem(k, v); } catch {
      throw new Error("이 기기에 저장하지 못했습니다. 저장 공간이나 브라우저 설정(시크릿 창 등)을 확인하세요.");
    }
  },
  async removeItem(k) { try { localStorage.removeItem(k); } catch { /* 지울 것이 없다 */ } },
};

let storage: KeyValueStorage = browserStorage;
/** 앱인토스 빌드에서 SDK Storage로 바꿀 때 쓴다. */
export function setStorage(s: KeyValueStorage) { storage = s; }

const KEY = "lotwise:ledgers";

// ── 예시 모드 ──
// 예시 원장(SOXL 가상 매매 14건)을 읽기 전용으로 보여준다. 내 기록과 섞이지 않고, 아무것도 저장하지 않는다.
export const DEMO_ASSET_ID = 0;
export const DEMO_PRICE = "60000";
export const DEMO_READ_ONLY = "예시에서는 기록하지 않습니다. 맨 위의 '내 거래로 시작하기'를 누르면 내 기록을 만들 수 있습니다.";
const DEMO = demoLedger as Ledger;
const DEMO_KEY = "lotwise:demo";

export const demo = {
  /** 이 탭에서 예시 모드인지 (새로고침해도 유지, 탭을 닫으면 끝) */
  active(): boolean {
    try { return sessionStorage.getItem(DEMO_KEY) === "1"; } catch { return false; }
  },
  start() {
    try { sessionStorage.setItem(DEMO_KEY, "1"); } catch { /* 저장이 막혀도 이번 화면에서는 동작한다 */ }
    listeners.forEach((f) => f());
  },
  stop() {
    try { sessionStorage.removeItem(DEMO_KEY); } catch { /* 없음 */ }
    listeners.forEach((f) => f());
  },
  subscribe(f: () => void) {
    listeners.add(f);
    return () => { listeners.delete(f); };
  },
};
const listeners = new Set<() => void>();

async function read(): Promise<Saved> {
  const raw = await storage.getItem(KEY);
  if (!raw) return { version: 1, ledgers: [] };
  try {
    const data = JSON.parse(raw) as Saved;
    return data?.version === 1 && Array.isArray(data.ledgers) ? data : { version: 1, ledgers: [] };
  } catch {
    return { version: 1, ledgers: [] };
  }
}

// 쓰기는 한 번에 하나씩 (두 화면에서 동시에 저장해도 덮어쓰지 않게).
// 같은 창 안은 queue로, 브라우저 창(탭) 사이는 Web Locks로 순서를 맞춘다. 웹에서 탭 두 개로 동시에 기록하면
// 둘 다 같은 원장을 읽고 나중에 쓴 쪽이 앞의 기록을 덮어쓰던 문제가 있었다. Web Locks가 없는 환경은 창 안 순서만 지킨다.
let queue: Promise<unknown> = Promise.resolve();
function crossTab<T>(fn: () => Promise<T>): Promise<T> {
  const locks = (globalThis.navigator as Navigator | undefined)?.locks;
  return locks ? (locks.request(KEY, fn) as Promise<T>) : fn();
}
function exclusive<T>(fn: () => Promise<T>): Promise<T> {
  const locked = () => crossTab(fn);
  const run = queue.then(locked, locked);
  queue = run.catch(() => undefined);
  return run;
}

export const store = {
  async ledgers(): Promise<Ledger[]> {
    if (demo.active()) return [DEMO];
    return (await read()).ledgers;
  },
  async ledger(assetId: number): Promise<Ledger> {
    const found = (await store.ledgers()).find((l) => l.asset.id === assetId);
    if (!found) throw new Error("이 종목을 찾을 수 없습니다. 내 종목 목록에서 다시 골라 주세요.");
    return found;
  },
  /** 바꾼 원장을 저장한다. fn이 null을 돌려주면 그 종목을 지운다. */
  update(assetId: number | null, fn: (all: Ledger[]) => Promise<Ledger | null> | Ledger | null) {
    if (demo.active()) return Promise.reject(new Error(DEMO_READ_ONLY));
    return exclusive(async () => {
      const saved = await read();
      const next = await fn(saved.ledgers);
      const rest = saved.ledgers.filter((l) => l.asset.id !== (next?.asset.id ?? assetId));
      saved.ledgers = next ? [...rest, next].sort((a, b) => a.asset.ticker.localeCompare(b.asset.ticker)) : rest;
      await storage.setItem(KEY, JSON.stringify(saved));
      return next;
    });
  },
  clear() {
    if (demo.active()) return Promise.reject(new Error(DEMO_READ_ONLY));
    return exclusive(() => storage.removeItem(KEY));
  },
};
