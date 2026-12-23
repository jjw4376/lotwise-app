"""CALCULATION_RULES.md 6장의 기대값 회귀 테스트 (SOXL 예시 거래 14건, 실제 거래와 같은 모양의 가짜 값)."""
from datetime import date
from decimal import Decimal
from pathlib import Path

import pytest

from lotwise.engine import (
    OversellError, annual_gain, estimated_tax, fifo_picker,
    run_lot_method, run_moving_average,
)
from lotwise.models import Side, Trade, load_trades_csv

FIXTURE = Path(__file__).parent / "fixtures" / "soxl_trades_2026.csv"
TOL = Decimal(50)  # 증권사 달러 반올림 오차 허용


@pytest.fixture
def trades():
    return load_trades_csv(FIXTURE)


def close(actual, expected):
    return abs(Decimal(actual) - Decimal(expected)) <= TOL


def test_balance_matches_statement(trades):
    ledger, _ = run_lot_method(trades)  # 내부에서 잔고 열과 대조
    assert ledger.held_qty == 11


def test_march_cycle_same_for_all_methods(trades):
    _, fifo_sales = run_lot_method(trades)
    _, _, ma_sales = run_moving_average(trades)
    for sales in (fifo_sales, ma_sales):
        assert close(sales[0].gain_krw, "-20400")
        assert close(sales[1].gain_krw, "19560")


def test_may_sale_moving_average(trades):
    qty, cost, sales = run_moving_average(trades)
    assert close(sales[2].gain_krw, "-47600.59")
    assert qty == 11
    assert close(cost, "636699.41")


def test_may_sale_fifo(trades):
    _, sales = run_lot_method(trades)
    assert close(sales[2].gain_krw, "-145760")


def test_may_sale_specific_lot(trades):
    """5/12 매도는 5/11 결제 6주 LOT을 지정, 나머지는 선입선출."""
    def picker(lots, qty):
        if qty == 6:
            six = [l for l in lots if l.original_qty == 6 and l.acquired == date(2026, 5, 11)]
            return [(six[0].lot_id, 6)]
        return fifo_picker(lots, qty)

    _, sales = run_lot_method(trades, picker)
    assert close(sales[2].gain_krw, "29420")


def test_annual_totals(trades):
    _, fifo_sales = run_lot_method(trades)
    _, _, ma_sales = run_moving_average(trades)
    assert close(annual_gain(ma_sales, 2026), "-48440.59")
    assert close(annual_gain(fifo_sales, 2026), "-146600")
    assert estimated_tax(annual_gain(ma_sales, 2026)) == 0


def test_oversell_is_blocked():
    buy = Trade(date(2026, 1, 2), Side.BUY, 1, Decimal("1300"), Decimal(1000), Decimal(1001))
    sell = Trade(date(2026, 1, 3), Side.SELL, 2, Decimal("1300"), Decimal(2000), Decimal(1990))
    with pytest.raises(OversellError):
        run_lot_method([buy, sell])
    with pytest.raises(OversellError):
        run_moving_average([buy, sell])


def test_tax_above_deduction():
    assert estimated_tax(Decimal(2_550_000)) == Decimal(11_000)
