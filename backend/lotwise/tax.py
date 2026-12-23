"""해외주식 양도세 연간 리포트 (참고용).

- 모든 종목의 실현손익을 같은 원가 방식으로 합산한다.
- 방식은 증권사를 따른다: 토스증권·삼성·한투 등은 이동평균, 미래에셋·키움 등은 선입선출.
- 올해 리포트에는 "공제 한도(250만 원)에 맞추려면 몇 주를 팔면 되는가"를 계산해 붙인다.
  매매를 권하는 것이 아니라, 사용자가 입력한 현재가로 계산만 한다.
"""
from __future__ import annotations

from collections.abc import Callable
from datetime import date
from decimal import Decimal
from typing import Literal

from sqlalchemy.orm import Session

from . import schemas
from .engine import BASIC_DEDUCTION, annual_gain, estimated_tax, run_lot_method, run_moving_average
from .models import SaleResult, Side, Trade, today_kst
from .services import active_transactions, list_assets, q2, to_engine_trade

Method = Literal["moving_average", "fifo"]
ZERO = Decimal(0)
MAX_SCAN = 5000  # 계획 계산 시 확인할 최대 수량

RUNNERS: dict[str, Callable[[list[Trade]], list[SaleResult]]] = {
    "moving_average": lambda ts: run_moving_average(ts)[2],
    "fifo": lambda ts: run_lot_method(ts)[1],
}


def _held_and_cost(trades: list[Trade], method: Method) -> tuple[Decimal, Decimal]:
    if method == "moving_average":
        qty, cost, _ = run_moving_average(trades)
        return qty, cost
    ledger, _ = run_lot_method(trades)
    return ledger.held_qty, ledger.held_cost


def _gain_if_sold(trades: list[Trade], k: int, price: Decimal, fee_rate: Decimal,
                  when: date, method: Method, year: int) -> Decimal:
    gross = price * k
    proceeds = gross * (1 - fee_rate)
    hypo = Trade(when, Side.SELL, k, ZERO, gross, proceeds, gross * fee_rate)
    after = sorted(trades + [hypo], key=lambda t: t.settle_date)
    return annual_gain(RUNNERS[method](after), year)


def _plan(
    asset, trades: list[Trade], method: Method, year: int, price: Decimal, fee_rate: Decimal,
    held: Decimal, realized: Decimal, total: Decimal,
) -> schemas.TaxPlan | None:
    """공제 한도에 맞추는 매도 수량을 찾는다.

    - 합계가 250만 원 초과 + 이 종목이 평가손실 → 손실을 실현해 초과분을 줄이는 최소 수량
    - 합계가 250만 원 미만 + 이 종목이 평가이익 → 세금 없이 이익을 실현할 수 있는 최대 수량
    """
    if held < 1:
        return None
    last = max(t.settle_date for t in trades)
    today = today_kst()
    when = max(today, last) if year == today.year else None
    if when is None or when.year != year:
        return None

    others = total - realized
    excess = total - BASIC_DEDUCTION
    limit = min(int(held), MAX_SCAN)  # 1주 단위로 계산한다. 소수 주식(병합 뒤 자투리 등)은 계획에 넣지 않는다
    # 선입선출은 먼저 산 주식부터 빠지므로, 1주를 팔 때 손실이어도 더 팔면 이익이 될 수 있다.
    # 그래서 1주 결과로 방향을 정하지 않고 수량마다 다시 계산한다.
    totals = {k: others + _gain_if_sold(trades, k, price, fee_rate, when, method, year)
              for k in range(1, limit + 1)}

    if excess > 0:
        kind = "loss"
        fitting = [k for k, t in totals.items() if t <= BASIC_DEDUCTION]
        reaches = bool(fitting)
        k = fitting[0] if fitting else min(totals, key=lambda q: (totals[q], q))
        if totals[k] >= total:  # 팔아도 합계가 줄지 않으면 계산할 것이 없다
            return None
    elif excess < 0:
        kind, k, reaches = "gain", 0, True
        for q in range(1, limit + 1):  # "q주까지 팔아도"가 참이려면 그 아래 수량도 모두 공제 안이어야 한다
            if totals[q] > BASIC_DEDUCTION:
                break
            k = q
        if k == 0 or totals[k] <= total:  # 팔아도 이익이 늘지 않으면 계산할 것이 없다
            return None
    else:
        return None

    sale_year_gain = _gain_if_sold(trades, k, price, fee_rate, when, method, year)
    year_total = others + sale_year_gain
    return schemas.TaxPlan(
        asset_id=asset.id, ticker=asset.ticker, kind=kind, quantity=k, price_krw=price,
        sale_gain_krw=q2(sale_year_gain - realized),
        year_total_after_krw=q2(year_total),
        estimated_tax_after_krw=q2(estimated_tax(year_total)),
        reaches_deduction=reaches,
    )


def year_report(s: Session, year: int, data: schemas.TaxReportIn) -> schemas.TaxReportOut:
    method: Method = data.method
    rows, plans_input, total = [], [], ZERO
    for asset in list_assets(s):
        trades = [to_engine_trade(t) for t in active_transactions(s, asset)]
        if not trades:
            continue
        realized = annual_gain(RUNNERS[method](trades), year)
        total += realized
        held, cost = _held_and_cost(trades, method)
        price = data.prices.get(asset.id)
        unrealized = None if price is None or held == 0 else price * held - cost
        rows.append(schemas.TaxAssetRow(
            asset_id=asset.id, ticker=asset.ticker, name=asset.name,
            realized_krw=q2(realized), held_qty=held,
            average_cost_krw=q2(cost / held) if held else None,
            price_krw=price, unrealized_krw=q2(unrealized),
        ))
        if price is not None:
            plans_input.append((asset, trades, held, realized, price))

    plans = []
    for asset, trades, held, realized, price in plans_input:
        p = _plan(asset, trades, method, year, price, data.fee_rate, held, realized, total)
        if p:
            plans.append(p)
    plans.sort(key=lambda p: p.quantity)

    return schemas.TaxReportOut(
        year=year, method=method, rows=rows,
        total_gain_krw=q2(total),
        deduction_krw=BASIC_DEDUCTION,
        taxable_krw=q2(max(ZERO, total - BASIC_DEDUCTION)),
        estimated_tax_krw=q2(estimated_tax(total)),
        headroom_krw=q2(BASIC_DEDUCTION - total),
        plans=plans,
    )
