import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { MethodView, Summary } from "../api";
import { SummaryCard } from "./SummaryCard";

// 값은 서버 응답 모양 그대로 (SOXL 예시 원장: 보유 11주, 2026년 이동평균 실현 −48,440.59원)
function view(over: Partial<MethodView> = {}): MethodView {
  return {
    realized_total_krw: "-48440.59",
    realized_by_year: { "2026": "-48440.59" },
    remaining_cost_krw: "636699.41",
    unrealized_krw: null,
    ...over,
  };
}

function summary(over: Partial<Summary> = {}): Summary {
  return {
    asset: { id: 1, ticker: "SOXL", name: "SOXL", market: "US", currency: "USD", isin: null },
    held_qty: 11,
    price_krw: null,
    average_unit_cost_krw: "57881.76",
    lots: [],
    specific: view(),
    moving_average: view(),
    fifo: view(),
    lot_breakdown: null,
    note: "",
    ...over,
  };
}

const html = (s: Summary, year = 2026) => renderToStaticMarkup(<SummaryCard summary={s} year={year} />);

describe("SummaryCard", () => {
  it("현재가가 없으면 보유 원가와 올해 실현손익을 먼저 보여준다", () => {
    const out = html(summary());
    expect(out).toContain("현재가 없이 계산한 값");
    expect(out).toContain("보유 원가 (평균단가 기준)");
    expect(out).toContain("636,699원");
    expect(out).toContain("2026년 실현손익 (평균단가 기준)");
    expect(out).toContain("−48,441원");
    expect(out).toContain('class="num fall"');
    expect(out).toContain("현재가를 넣으면");
    expect(out).not.toMatch(/이익인 매수분 \d+개/);
  });

  it("올해 매도가 없으면 실현손익은 0원", () => {
    const out = html(summary(), 2027);
    expect(out).toContain("2027년 실현손익");
    expect(out).toContain("0원");
  });

  it("현재가가 있으면 이익·손실 매수분을 나눠 보여준다", () => {
    const out = html(summary({
      price_krw: "60000",
      moving_average: view({ unrealized_krw: "23300.59" }),
      lot_breakdown: { gain_count: 3, gain_krw: "120000", loss_count: 6, loss_krw: "-121000" },
    }));
    expect(out).toContain("현재가 60,000원 기준");
    expect(out).toContain("이익인 매수분 3개");
    expect(out).toContain("손실인 매수분 6개");
    expect(out).not.toContain("현재가 없이 계산한 값");
  });

  it("다 팔았으면 현재가가 있어도 올해 실현손익만 보여준다", () => {
    const out = html(summary({
      held_qty: 0,
      price_krw: "60000",
      moving_average: view({ remaining_cost_krw: "0", realized_by_year: { "2026": "29420" } }),
      lot_breakdown: { gain_count: 0, gain_krw: "0", loss_count: 0, loss_krw: "0" },
    }));
    expect(out).toContain("모두 매도한 종목");
    expect(out).toContain("+29,420원");
    expect(out).not.toContain("보유 원가");
  });

  it("보유도 올해 이전 실현도 없으면 카드를 그리지 않는다", () => {
    expect(html(summary({ held_qty: 0, moving_average: view({ realized_by_year: {} }) }))).toBe("");
  });
});
