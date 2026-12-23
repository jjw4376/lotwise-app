// 계산 서버(FastAPI) 호출. 금액은 정밀도를 위해 문자열로 오간다.
// 거래 기록은 기기 저장소(store.ts)에 있고, 서버에는 계산할 때만 보낸다 (D19).
import { positiveOrEmpty } from "./format";
import { createServerStatus, TIMEOUT_MS } from "./server";
import { store, type Ledger } from "./store";

const BASE = (import.meta.env.VITE_API_URL as string | undefined) ?? "http://127.0.0.1:8000";

/** 서버가 응답하는지 본다. 무료 서버를 미리 깨우는 데도 쓴다. */
async function ping(): Promise<boolean> {
  try {
    const res = await fetchWithTimeout(BASE + "/health", {});
    return res.ok;
  } catch {
    return false;
  }
}

export const server = createServerStatus(ping);

/** 앱을 열 때 한 번 부른다. 사용자가 계산을 누르기 전에 잠든 서버를 깨워 둔다. 결과는 화면에 알리지 않는다. */
export function wakeServer() {
  void ping();
}

function fetchWithTimeout(url: string, init: RequestInit): Promise<Response> {
  // AbortSignal.timeout이 없는 WebView도 있어 직접 만든다
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  return fetch(url, { ...init, signal: ctrl.signal }).finally(() => clearTimeout(t));
}

export type Money = string;

export interface Asset {
  id: number;
  ticker: string;
  name: string;
  market: string;
  currency: string;
  isin?: string | null;
}

export interface Quote {
  symbol: string;
  ok: boolean;
  error: string | null;
  price_usd: Money | null;
  previous_close_usd: Money | null;
  change_pct: Money | null;
  fx_rate: Money | null;
  price_krw: Money | null;
  as_of: string | null;
  market_state: "PRE" | "REGULAR" | "POST" | "CLOSED" | null;
  source: string | null;
}

export interface LotPick {
  lot_id: number;
  quantity: number;
}

export interface Lot {
  id: number;
  acquired: string;
  original_qty: number;
  remaining_qty: number;
  cost_krw: Money;
  unit_cost_krw: Money;
  unrealized_krw: Money | null;
  return_pct: Money | null;
  state: "양전" | "음전" | "보합" | null;
}

export interface Trade {
  id: number;
  side: "BUY" | "SELL" | "SPLIT"; // SPLIT: 주식 분할·병합 (수량·금액 0, split_from주 → split_to주)
  settle_date: string;
  quantity: number;
  settled_krw: Money;
  fee_krw: Money;
  tax_krw: Money;
  status: "active" | "cancelled";
  source: string;
  lot_id: number | null;
  disposals: { lot_id: number; quantity: number; cost_krw: Money }[];
  realized_krw: Money | null;
  split_from?: number | null;
  split_to?: number | null;
  action_id?: string | null;
  held_before?: number | null; // 분할·병합 바로 전 보유 수량
  held_after?: number | null;
}

/** 운영자가 확인한 공용 분할·병합 목록 중 이 종목에 아직 반영하지 않은 항목. */
export interface PendingAction {
  id: string;
  ticker: string;
  effective_date: string;
  split_from: number;
  split_to: number;
  source: string;
  held_before: number;
  held_after: number;
}

export interface MethodView {
  realized_total_krw: Money;
  realized_by_year: Record<string, Money>;
  remaining_cost_krw: Money;
  unrealized_krw: Money | null;
}

export interface LotBreakdown {
  gain_count: number;
  gain_krw: Money;
  loss_count: number;
  loss_krw: Money;
}

export interface Summary {
  asset: Asset;
  held_qty: number;
  price_krw: Money | null;
  average_unit_cost_krw: Money | null;
  lots: Lot[];
  specific: MethodView;
  moving_average: MethodView;
  fifo: MethodView;
  lot_breakdown: LotBreakdown | null;
  note: string;
}

export interface TradeInput {
  side: "BUY" | "SELL" | "SPLIT";
  settle_date: string;
  quantity?: number;
  settled_krw?: string;
  split_from?: number;
  split_to?: number;
  action_id?: string;
  status?: "active" | "cancelled";
  fee_krw?: string;
  tax_krw?: string;
  lot_picks?: LotPick[] | null;
  /** 거래를 어디서 가져왔는지. 빼면 서버가 "manual"로 기록한다 (캡처에서 읽은 거래는 "toss_capture") */
  source?: string;
}

export interface TaxView {
  sale_gain_krw: Money;
  year_gain_before_krw: Money;
  year_gain_after_krw: Money;
  estimated_tax_before_krw: Money;
  estimated_tax_after_krw: Money;
}

export interface SimulateInput {
  quantity: number;
  price_krw: string;
  fee_krw?: string;
  tax_krw?: string;
  settle_date?: string;
  lot_picks?: LotPick[] | null;
}

export interface SimulateResult {
  quantity: number;
  proceeds_krw: Money;
  disposals: { lot_id: number; quantity: number; cost_krw: Money; proceeds_krw: Money; gain_krw: Money }[];
  specific_gain_krw: Money;
  held_qty_after: number;
  moving_average: TaxView;
  fifo: TaxView;
  note: string;
}

export type TaxMethod = "moving_average" | "fifo";

export interface TaxAssetRow {
  asset_id: number;
  ticker: string;
  name: string;
  realized_krw: Money;
  held_qty: number;
  average_cost_krw: Money | null;
  price_krw: Money | null;
  unrealized_krw: Money | null;
}

export interface TaxPlan {
  asset_id: number;
  ticker: string;
  kind: "loss" | "gain";
  quantity: number;
  price_krw: Money;
  sale_gain_krw: Money;
  year_total_after_krw: Money;
  estimated_tax_after_krw: Money;
  reaches_deduction: boolean;
}

export interface TaxReport {
  year: number;
  method: TaxMethod;
  rows: TaxAssetRow[];
  total_gain_krw: Money;
  deduction_krw: Money;
  taxable_krw: Money;
  estimated_tax_krw: Money;
  headroom_krw: Money;
  plans: TaxPlan[];
  note: string;
}

export interface ImportRow {
  settle_date: string;
  side: "BUY" | "SELL";
  quantity: number;
  settled_krw: Money;
  gross_krw: Money | null;
  fee_krw: Money;
  tax_krw: Money;
  fx_rate: Money | null;
  gross_usd: Money | null;
  settled_usd: Money | null;
  status: "new" | "duplicate";
}

export interface ImportPreview {
  isin: string;
  name: string;
  period_start: string | null;
  period_end: string | null;
  opening_qty: number;
  rows: ImportRow[];
  new_count: number;
  duplicate_count: number;
  warnings: string[];
  can_import: boolean;
  problem: string | null;
}

export type Allocation = "fifo" | "latest_first";

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export const OFFLINE = "계산 서버에 연결하지 못했습니다. 인터넷 연결을 확인한 뒤 화면 위의 '다시 시도'를 누르세요.";

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  let res: Response;
  const isForm = init?.body instanceof FormData; // 파일 업로드는 브라우저가 Content-Type을 정한다
  const end = server.begin();
  try {
    res = await fetchWithTimeout(BASE + path, {
      ...init,
      headers: isForm ? init?.headers : { "Content-Type": "application/json", ...init?.headers },
    });
  } catch {
    end(false);
    throw new ApiError(0, OFFLINE);
  }
  end(true);
  if (res.status === 204) return undefined as T;
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new ApiError(res.status, describeError(body.detail));
  }
  return res.json() as Promise<T>;
}

const FIELD_LABELS: Record<string, string> = {
  settled_krw: "정산금액", quantity: "수량", settle_date: "결제일", price_krw: "가격",
  fee_krw: "수수료", tax_krw: "제세금", ticker: "티커", name: "이름", fee_rate: "수수료율",
  split_from: "바뀌기 전 주식 수", split_to: "바뀐 뒤 주식 수",
};

/** 서버의 입력 검사 오류(영어)를 화면에 보일 한국어 문장으로 바꾼다. */
export function describeError(detail: unknown): string {
  if (typeof detail === "string") return detail;
  if (Array.isArray(detail) && detail.length) {
    const first = detail[0] as { loc?: unknown[]; type?: string; msg?: string };
    const key = String(first.loc?.slice(-1)[0] ?? "");
    const label = FIELD_LABELS[key] ?? "입력값";
    switch (first.type) {
      case "value_error": // 서버가 한국어로 쓴 검사 문구 (예: 수량은 소수 여섯째 자리까지만…)
        return String(first.msg ?? "").replace(/^Value error, /, "") || `${label}을(를) 확인하고 다시 입력하세요.`;
      case "less_than_equal":
        return `${label}: 값이 너무 큽니다.`;
      case "decimal_max_digits":
        return `${label}: 자릿수가 너무 많습니다.`;
      case "greater_than":
      case "greater_than_equal":
        return `${label}: 0보다 큰 값을 입력하세요.`;
      case "decimal_parsing":
      case "decimal_type":
      case "float_parsing":
        return `${label}: 숫자로 입력하세요.`;
      case "int_parsing":
      case "int_from_float":
        return `${label}: 소수점 없는 정수로 입력하세요.`;
      case "missing":
        return `${label}: 값을 입력하세요.`;
      case "date_parsing":
      case "date_from_datetime_parsing":
      case "date_type":
        return `${label}: 날짜를 골라 주세요.`;
      case "string_pattern_mismatch":
        return `${label} 형식이 올바르지 않습니다. 영문 대문자·숫자로 입력하세요.`;
      case "string_too_long":
      case "too_long":
        return `${label}이(가) 너무 깁니다.`;
      default:
        return `${label}을(를) 확인하고 다시 입력하세요.`;
    }
  }
  return "요청을 처리하지 못했습니다. 잠시 뒤 다시 시도하세요.";
}

const post = <T,>(path: string, body: unknown) =>
  request<T>(path, { method: "POST", body: JSON.stringify(body) });

export interface AssetView {
  summary: Summary;
  trades: Trade[];
  pending_actions?: PendingAction[]; // 예전 서버는 보내지 않는다
}

export interface ImportResult {
  added: number;
  skipped_duplicates: number;
  held_qty: number;
}

/** 기기 저장 오류도 화면에서 같은 방식으로 보여주도록 ApiError로 바꾼다. */
async function local<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (e) {
    if (e instanceof ApiError) throw e;
    throw new ApiError(0, e instanceof Error ? e.message : "이 기기에 저장된 기록을 읽지 못했습니다.");
  }
}

/** 종목 입력값을 서버 규칙(티커 형식, 대문자)으로 확인하고, 이 기기 안에서 티커가 겹치지 않는지 본다. */
async function checkAsset(all: Ledger[], a: { ticker: string; name: string }, selfId?: number) {
  const ok = await post<{ ticker: string; name: string; market: string; currency: string }>("/calc/asset", a);
  if (all.some((l) => l.asset.ticker === ok.ticker && l.asset.id !== selfId)) {
    throw new ApiError(409, `${ok.ticker} 종목은 이미 추가되어 있습니다.`);
  }
  return ok;
}

export const api = {
  // ── 종목: 이 기기에만 저장 ──
  listAssets: () => local(async () => (await store.ledgers()).map((l) => l.asset)),
  createAsset: (a: { ticker: string; name: string }) => local(async () => {
    const saved = await store.update(null, async (all) => {
      const ok = await checkAsset(all, a);
      const id = Math.max(0, ...all.map((l) => l.asset.id)) + 1;
      return { asset: { id, ...ok, isin: null }, trades: [] };
    });
    return saved!.asset;
  }),
  updateAsset: (id: number, a: { ticker: string; name: string }) => local(async () => {
    const saved = await store.update(id, async (all) => {
      const cur = all.find((l) => l.asset.id === id);
      if (!cur) throw new ApiError(404, "이 종목을 찾을 수 없습니다.");
      const ok = await checkAsset(all, a, id);
      return { ...cur, asset: { ...cur.asset, ticker: ok.ticker, name: ok.name } };
    });
    return saved!.asset;
  }),
  deleteAsset: (id: number) => local(async () => { await store.update(id, () => null); }),
  deleteAll: () => local(() => store.clear()),

  // ── 시세 (기본 꺼짐) ──
  quoteStatus: () => request<{ enabled: boolean; source: string | null }>("/quotes/status"),
  quotes: (symbols: string[]) =>
    request<Quote[]>(`/quotes?symbols=${encodeURIComponent(symbols.join(","))}`),

  // ── 계산: 원장을 보내고 결과만 받는다 ──
  view: (id: number, price?: string) => local(async () =>
    post<AssetView>("/calc/view", { ledger: await store.ledger(id), price_krw: positiveOrEmpty(price) || null })),
  summary: async (id: number, price?: string) => (await api.view(id, price)).summary,
  simulate: (id: number, s: SimulateInput) => local(async () =>
    post<SimulateResult>("/calc/simulate", { ledger: await store.ledger(id), simulate: s })),
  taxReport: (year: number, body: { method: TaxMethod; prices: Record<number, string>; fee_rate?: string }) =>
    local(async () => post<TaxReport>(`/calc/tax/${year}`, {
      ...body,
      prices: Object.fromEntries(Object.entries(body.prices).filter(([, v]) => positiveOrEmpty(v))),
      ledgers: await store.ledgers(),
    })),

  // ── 기록: 서버가 규칙을 확인해 돌려준 원장을 이 기기에 저장 ──
  recordTrade: (id: number, t: TradeInput) => local(async () => {
    let trade: Trade | null = null;
    await store.update(id, async (all) => {
      const r = await post<{ ledger: Ledger; trade: Trade }>("/calc/trades", { ledger: find(all, id), trade: t });
      trade = r.trade;
      return r.ledger;
    });
    return trade as unknown as Trade;
  }),
  cancelTrade: (id: number, txId: number) => local(async () => {
    await store.update(id, async (all) =>
      (await post<{ ledger: Ledger }>("/calc/cancel", { ledger: find(all, id), trade_id: txId })).ledger);
  }),
  importPreview: (id: number, file: File) => local(async () => {
    const form = new FormData();
    form.append("file", file);
    form.append("ledger", JSON.stringify(await store.ledger(id)));
    return request<ImportPreview>("/calc/import/preview", { method: "POST", body: form });
  }),
  importApply: (id: number, body: { rows: ImportRow[]; allocation: Allocation; isin: string }) => local(async () => {
    let result: ImportResult | null = null;
    await store.update(id, async (all) => {
      const r = await post<{ ledger: Ledger; result: ImportResult }>("/calc/import", { ledger: find(all, id), ...body });
      result = r.result;
      return r.ledger;
    });
    return result as unknown as ImportResult;
  }),
};

function find(all: Ledger[], id: number): Ledger {
  const l = all.find((x) => x.asset.id === id);
  if (!l) throw new ApiError(404, "이 종목을 찾을 수 없습니다. 내 종목 목록에서 다시 골라 주세요.");
  return l;
}
