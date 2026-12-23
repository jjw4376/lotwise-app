"""LotWise 계산 엔진.

같은 거래 원장을 세 가지 원가 방식으로 계산한다 (docs/CALCULATION_RULES.md).
- specific: 사용자가 고른 LOT의 원가 (투자 판단용)
- moving_average: 이동평균 (토스 표시값, 세금 신고용)
- fifo: 선입선출 (세금 신고 원칙)
"""
from __future__ import annotations

from collections.abc import Callable, Sequence
from decimal import ROUND_DOWN, Decimal

from .models import QTY_SCALE, Disposal, Lot, SaleResult, Side, Trade


class OversellError(ValueError):
    """보유 수량보다 많이 팔려고 할 때."""


# 매도 1건에 대해 (LOT 목록, 매도 수량) → [(lot_id, 수량)] 을 돌려주는 함수
LotPicker = Callable[[list[Lot], Decimal], list[tuple[int, Decimal]]]


Ratio = tuple[int, int]  # (분할 전 수량, 분할 뒤 수량). 1/3 같은 비율을 Decimal로 끊지 않으려고 둘로 둔다


def _scaled(qty: Decimal, ratio: Ratio) -> Decimal:
    frm, to = ratio
    return qty * to / frm


def split_total(qty: Decimal, ratio: Ratio) -> Decimal:
    """분할·병합 뒤 보유 수량. 수량 자릿수(소수 6자리) 아래는 버린다 (없는 주식을 만들지 않는다)."""
    return _scaled(qty, ratio).quantize(QTY_SCALE, ROUND_DOWN)


def split_quantities(qtys: Sequence[Decimal], ratio: Ratio) -> list[Decimal]:
    """매수분마다 남은 수량에 비율을 곱한다. 합계가 split_total(전체)와 꼭 같도록 맞춘다.

    매수분마다 버림하면 합계가 전체 버림보다 작아질 수 있다 (10주+20주를 3:1 병합하면
    3.333333+6.666666=9.999999). 모자란 끝자리(0.000001 단위)는 버린 자투리가 큰 매수분부터,
    같으면 앞 순서부터 하나씩 더한다.
    """
    exact = [_scaled(q, ratio) for q in qtys]
    floored = [x.quantize(QTY_SCALE, ROUND_DOWN) for x in exact]
    short = int((split_total(sum(qtys, Decimal(0)), ratio) - sum(floored, Decimal(0))) / QTY_SCALE)
    order = sorted(range(len(qtys)), key=lambda i: (-(exact[i] - floored[i]), i))
    for i in order[:short]:
        floored[i] += QTY_SCALE
    return floored


def fifo_picker(lots: list[Lot], qty: Decimal) -> list[tuple[int, Decimal]]:
    picks, left = [], qty
    for lot in sorted(lots, key=lambda l: (l.acquired, l.lot_id)):
        if left == 0:
            break
        take = min(left, lot.remaining_qty)
        if take:
            picks.append((lot.lot_id, take))
            left -= take
    return picks


class Ledger:
    """거래를 순서대로 반영하며 LOT 잔고를 관리한다."""

    def __init__(self) -> None:
        self.lots: list[Lot] = []
        self._next_id = 1

    @property
    def held_qty(self) -> Decimal:
        return sum((l.remaining_qty for l in self.lots), Decimal(0))

    @property
    def held_cost(self) -> Decimal:
        return sum((l.unit_cost * l.remaining_qty for l in self.lots), Decimal(0))

    def open_lots(self) -> list[Lot]:
        return [l for l in self.lots if l.remaining_qty > 0]

    def buy(self, trade: Trade) -> Lot:
        lot = Lot(
            lot_id=self._next_id,
            acquired=trade.settle_date,
            original_qty=trade.quantity,
            remaining_qty=trade.quantity,
            cost_krw=trade.settled_krw,
        )
        self._next_id += 1
        self.lots.append(lot)
        return lot

    def split(self, ratio: Ratio) -> None:
        """분할·병합: 남은 수량에 비율을 곱한다. 원가는 그대로라 1주당 단가가 반비례로 바뀐다."""
        held = [l for l in self.lots if l.remaining_qty > 0]
        for lot, q in zip(held, split_quantities([l.remaining_qty for l in held], ratio)):
            lot.remaining_qty = q
        for lot in self.lots:
            lot.original_qty = _scaled(lot.original_qty, ratio)

    def sell(self, trade: Trade, picks: list[tuple[int, Decimal]]) -> SaleResult:
        if trade.quantity > self.held_qty:
            raise OversellError(f"보유 {self.held_qty}주, 매도 {trade.quantity}주")
        if sum(q for _, q in picks) != trade.quantity:
            raise ValueError("LOT 배분 수량 합계가 매도 수량과 다릅니다")
        by_id = {l.lot_id: l for l in self.lots}
        disposals = []
        for lot_id, q in picks:
            lot = by_id[lot_id]
            if q > lot.remaining_qty:
                raise OversellError(f"LOT {lot_id}: 잔여 {lot.remaining_qty}주, 매도 {q}주")
            disposals.append(Disposal(lot_id, q, lot.unit_cost * q))
            lot.remaining_qty -= q
        return SaleResult(
            settle_date=trade.settle_date,
            quantity=trade.quantity,
            proceeds_krw=trade.settled_krw,
            cost_krw=sum((d.cost_krw for d in disposals), Decimal(0)),
            disposals=disposals,
        )


def run_lot_method(trades: Sequence[Trade], picker: LotPicker = fifo_picker) -> tuple[Ledger, list[SaleResult]]:
    """LOT 기반 계산. picker로 매도마다 LOT을 고른다 (기본: 선입선출)."""
    ledger, sales = Ledger(), []
    for t in trades:
        if t.side is Side.BUY:
            ledger.buy(t)
        elif t.side is Side.SPLIT:
            ledger.split(t.ratio)
        else:
            sales.append(ledger.sell(t, picker(ledger.open_lots(), t.quantity)))
        if t.balance_qty is not None and ledger.held_qty != t.balance_qty:
            raise ValueError(f"{t.settle_date} 잔고 불일치: 계산 {ledger.held_qty}, 내역서 {t.balance_qty}")
    return ledger, sales


def run_moving_average(trades: Sequence[Trade]) -> tuple[Decimal, Decimal, list[SaleResult]]:
    """이동평균. (잔여 수량, 잔여 원가, 매도 결과) 를 돌려준다."""
    qty, cost, sales = Decimal(0), Decimal(0), []
    for t in trades:
        if t.side is Side.BUY:
            qty += t.quantity
            cost += t.settled_krw
        elif t.side is Side.SPLIT:
            qty = split_total(qty, t.ratio)  # 원가 합계는 그대로
        else:
            if t.quantity > qty:
                raise OversellError(f"보유 {qty}주, 매도 {t.quantity}주")
            sold_cost = cost / qty * t.quantity
            sales.append(SaleResult(t.settle_date, t.quantity, t.settled_krw, sold_cost))
            cost -= sold_cost
            qty -= t.quantity
    return qty, cost, sales


def annual_gain(sales: Sequence[SaleResult], year: int) -> Decimal:
    """결제일이 해당 연도인 매도의 실현손익 합계."""
    return sum((s.gain_krw for s in sales if s.settle_date.year == year), Decimal(0))


BASIC_DEDUCTION = Decimal(2_500_000)
TAX_RATE = Decimal("0.22")


def estimated_tax(annual_gain_krw: Decimal) -> Decimal:
    """해외주식 양도세 추정 (참고용): (연간 양도차익 − 250만 원) × 22%."""
    taxable = max(Decimal(0), annual_gain_krw - BASIC_DEDUCTION)
    return taxable * TAX_RATE
