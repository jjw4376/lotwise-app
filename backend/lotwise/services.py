"""원장 쓰기·읽기 규칙. API는 이 모듈만 호출한다.

- 매수 1건 → LOT 1개
- 매도 1건 → LOT 배분 여러 건 (지정이 없으면 선입선출)
- 모든 변경 뒤에 이동평균·선입선출 타임라인이 성립하는지 검사 (초과 매도 차단)
- 시뮬레이션은 DB에 쓰지 않는다
"""
from __future__ import annotations

from collections import defaultdict
from dataclasses import dataclass, field
from datetime import date, timedelta
from decimal import ROUND_HALF_UP, Decimal

from sqlalchemy import delete, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from . import schemas
from .engine import (
    OversellError, annual_gain, estimated_tax, fifo_picker, run_lot_method,
    run_moving_average, split_quantities, split_total,
)
from .models import Lot as EngineLot
from .models import QTY_SCALE, SaleResult, Side, Trade, today_kst
from .orm import Asset, Lot, LotDisposal, Transaction

ZERO = Decimal(0)
MONEY_SCALE = Decimal("0.000001")  # DB 금액 칸(NUMERIC(20,6))과 같은 자릿수


# ── 오류 ──────────────────────────────────────────────
class ServiceError(Exception):
    status_code = 400


class NotFound(ServiceError):
    status_code = 404


class Conflict(ServiceError):
    status_code = 409


def q2(value: Decimal | None) -> Decimal | None:
    """화면 표시용: 소수 둘째 자리 반올림."""
    return None if value is None else value.quantize(Decimal("0.01"), ROUND_HALF_UP)


# ── 자산 ──────────────────────────────────────────────
def create_asset(s: Session, data: schemas.AssetIn) -> Asset:
    asset = Asset(**data.model_dump())
    s.add(asset)
    try:
        s.commit()
    except IntegrityError:
        s.rollback()
        raise Conflict(f"{data.ticker}({data.market})는 이미 등록되어 있습니다")
    return asset


def get_asset(s: Session, asset_id: int) -> Asset:
    asset = s.get(Asset, asset_id)
    if asset is None:
        raise NotFound(f"자산 {asset_id}가 없습니다")
    return asset


def list_assets(s: Session) -> list[Asset]:
    return list(s.scalars(select(Asset).order_by(Asset.ticker)))


def update_asset(s: Session, asset: Asset, data: schemas.AssetUpdate) -> Asset:
    for field, value in data.model_dump(exclude_unset=True).items():
        setattr(asset, field, value)
    try:
        s.commit()
    except IntegrityError:
        s.rollback()
        raise Conflict(f"{data.ticker}는 이미 등록된 티커입니다")
    return asset


def delete_asset(s: Session, asset: Asset) -> None:
    """종목과 그 종목의 거래·매수분·매도 배분을 모두 지운다. 되돌릴 수 없다."""
    lot_ids = select(Lot.id).where(Lot.asset_id == asset.id)
    try:
        s.execute(delete(LotDisposal).where(LotDisposal.lot_id.in_(lot_ids)))
        s.execute(delete(Lot).where(Lot.asset_id == asset.id))
        s.execute(delete(Transaction).where(Transaction.asset_id == asset.id))
        s.delete(asset)
        s.commit()
    except Exception:
        s.rollback()
        raise


# ── 조회 도우미 ───────────────────────────────────────
def event_order(tx: Transaction) -> tuple:
    """원장을 따라가는 순서: 결제일 → 같은 날이면 매수·매도 먼저, 분할·병합은 그 뒤 → 기록 순서.

    분할·병합 날짜는 효력 발생일이다. 그날 결제된 거래는 그 전에 체결됐으므로 바뀌기 전 수량이다.
    """
    return (tx.settle_date, 1 if tx.side == "SPLIT" else 0, tx.id)


def active_transactions(s: Session, asset: Asset) -> list[Transaction]:
    stmt = select(Transaction).where(Transaction.asset_id == asset.id, Transaction.status == "active")
    return sorted(s.scalars(stmt), key=event_order)


@dataclass
class Replay:
    """거래를 순서대로 따라간 결과."""
    lots: dict[int, EngineLot] = field(default_factory=dict)  # 매수분 id → 그 시점 수량·원가
    splits: dict[int, tuple[Decimal, Decimal]] = field(default_factory=dict)  # 분할 거래 id → (전, 후) 보유 수량
    unit_cost_at_sale: dict[int, Decimal] = field(default_factory=dict)  # 매도 배분 id → 그날 1주당 원가

    def open_lots(self) -> list[EngineLot]:
        return sorted((l for l in self.lots.values() if l.remaining_qty > 0),
                      key=lambda l: (l.acquired, l.lot_id))


def replay(s: Session, asset: Asset, before: tuple | None = None) -> Replay:
    """취소되지 않은 거래를 event_order 순서로 따라가 매수분 수량을 구한다.

    before가 있으면 그 순서 앞의 거래까지만 본다. 매수분 수량은 그 시점 단위(분할·병합 반영)다.
    매도 배분이 그 시점에 없는 매수분이나 남은 수량보다 많은 수량을 가리키면 Conflict.
    """
    txs = sorted(s.scalars(select(Transaction).where(Transaction.asset_id == asset.id)), key=event_order)
    lots = {l.buy_transaction_id: l for l in s.scalars(select(Lot).where(Lot.asset_id == asset.id))}
    disposals: dict[int, list[LotDisposal]] = defaultdict(list)
    for d in s.scalars(select(LotDisposal).join(Lot).where(Lot.asset_id == asset.id).order_by(LotDisposal.id)):
        disposals[d.sell_transaction_id].append(d)
    by_lot_id = {l.id: l for l in lots.values()}

    r = Replay()
    for tx in txs:
        if before is not None and event_order(tx) >= before:
            break
        active = tx.status == "active"
        if tx.side == "BUY" and active:
            lot = lots[tx.id]
            r.lots[lot.id] = EngineLot(lot.id, lot.acquired, tx.quantity, tx.quantity, lot.cost_krw)
        elif tx.side == "SPLIT" and active:
            ratio = (tx.split_from, tx.split_to)
            held = r.open_lots()
            total = sum((l.remaining_qty for l in held), ZERO)
            for lot, q in zip(held, split_quantities([l.remaining_qty for l in held], ratio)):
                lot.remaining_qty = q
            for lot in r.lots.values():
                lot.original_qty = lot.original_qty * tx.split_to / tx.split_from
            r.splits[tx.id] = (total, split_total(total, ratio))
        elif tx.side == "SELL":
            for d in disposals[tx.id]:
                st = r.lots.get(d.lot_id)
                if st is None:
                    if active:
                        buy_id = by_lot_id[d.lot_id].buy_transaction_id
                        raise Conflict(f"매도 거래 {tx.id}가 그 날짜에 팔 수 없는 매수분 {buy_id}를 가리킵니다.")
                    lot = by_lot_id[d.lot_id]
                    r.unit_cost_at_sale[d.id] = lot.cost_krw / lot.buy_transaction.quantity
                    continue
                r.unit_cost_at_sale[d.id] = st.unit_cost
                if active:
                    if d.quantity > st.remaining_qty:
                        raise Conflict(
                            f"매도 거래 {tx.id}에서 매수분 {by_lot_id[d.lot_id].buy_transaction_id}의 남은 수량"
                            f"({fmt_qty(st.remaining_qty)}주)보다 많이 팔았습니다 (요청 {fmt_qty(d.quantity)}주)."
                        )
                    st.remaining_qty -= d.quantity
    return r


def rebuild_lots(s: Session, asset: Asset) -> Replay:
    """원장 전체를 다시 따라가 매수분 수량(지금 단위)과 매도 배분 원가를 고쳐 쓴다."""
    s.flush()
    r = replay(s, asset)
    for lot in s.scalars(select(Lot).where(Lot.asset_id == asset.id)):
        st = r.lots.get(lot.id)
        lot.original_qty = st.original_qty if st else lot.buy_transaction.quantity
        lot.remaining_qty = st.remaining_qty if st else ZERO
    for d in s.scalars(select(LotDisposal).join(Lot).where(Lot.asset_id == asset.id)):
        unit = r.unit_cost_at_sale.get(d.id)
        if unit is not None:
            d.cost_krw = (unit * d.quantity).quantize(MONEY_SCALE, ROUND_HALF_UP)
    s.flush()
    return r


def fmt_qty(q: Decimal) -> str:
    """오류 문구용 수량 표시: 3, 3.5, 3.333333"""
    return format(q.normalize(), "f")


def open_lots(s: Session, asset: Asset, as_of: date | None = None) -> list[EngineLot]:
    """남은 수량이 있는 매수분. as_of가 있으면 그날 결제된 매수·매도까지 반영한 상태 (그날 분할·병합 전)."""
    before = None if as_of is None else (as_of, 1, -1)
    return replay(s, asset, before).open_lots()


def to_engine_trade(tx: Transaction) -> Trade:
    return Trade(
        settle_date=tx.settle_date,
        side=Side(tx.side),
        quantity=tx.quantity,
        fx_rate=tx.fx_rate or ZERO,
        gross_krw=tx.gross_krw or tx.settled_krw,
        settled_krw=tx.settled_krw,
        fee_krw=tx.fee_krw,
        tax_krw=tx.tax_krw,
        split_from=tx.split_from,
        split_to=tx.split_to,
    )


def _resolve_picks(
    lots: list[EngineLot], quantity: Decimal, picks: list[schemas.LotPick] | None
) -> list[tuple[EngineLot, Decimal]]:
    """매도 수량을 매수분에 배분한다. 지정이 없으면 선입선출."""
    held = sum((l.remaining_qty for l in lots), ZERO)
    if quantity > held:
        raise Conflict(f"매도 가능 수량 {fmt_qty(held)}주보다 많이 팔 수 없습니다 (요청 {fmt_qty(quantity)}주)")
    by_id = {l.lot_id: l for l in lots}
    if picks is None:
        pairs = fifo_picker(lots, quantity)
    else:
        if sum((p.quantity for p in picks), ZERO) != quantity:
            raise ServiceError("LOT 배분 수량 합계가 매도 수량과 다릅니다")
        merged: dict[int, Decimal] = defaultdict(Decimal)
        for p in picks:
            merged[p.lot_id] += p.quantity
        pairs = list(merged.items())
    result = []
    for lot_id, q in pairs:
        lot = by_id.get(lot_id)
        if lot is None:
            raise Conflict(f"LOT {lot_id}는 이 날짜에 매도할 수 있는 LOT이 아닙니다")
        if q > lot.remaining_qty:
            raise Conflict(f"LOT {lot_id}의 잔여 수량은 {fmt_qty(lot.remaining_qty)}주입니다 (요청 {fmt_qty(q)}주)")
        result.append((lot, q))
    return result


def _check_timeline(s: Session, asset: Asset) -> None:
    """결제일 순서대로 다시 계산해도 초과 매도가 없는지 확인."""
    trades = [to_engine_trade(t) for t in active_transactions(s, asset)]
    try:
        run_moving_average(trades)
        run_lot_method(trades)
    except OversellError as e:
        raise Conflict(f"날짜 순서상 보유 수량보다 많이 팔게 됩니다: {e}")


# ── 쓰기 ──────────────────────────────────────────────
def _check_split(s: Session, asset: Asset, data: schemas.TradeIn) -> None:
    if data.lot_picks:
        raise ServiceError("분할·병합에는 매수분 지정을 쓸 수 없습니다")
    if data.action_id and s.scalar(select(Transaction.id).where(
            Transaction.asset_id == asset.id, Transaction.action_id == data.action_id)):
        raise Conflict("이미 반영했거나 반영하지 않기로 한 분할·병합입니다.")
    if data.status == "active":
        same_day = s.scalar(select(Transaction.id).where(
            Transaction.asset_id == asset.id, Transaction.side == "SPLIT",
            Transaction.status == "active", Transaction.settle_date == data.settle_date))
        if same_day:
            raise Conflict(f"{data.settle_date} 날짜에 이미 분할·병합 기록이 있습니다. 먼저 취소한 뒤 다시 넣으세요.")
        if not any(t.side == "BUY" and t.settle_date <= data.settle_date for t in active_transactions(s, asset)):
            raise ServiceError("이 날짜까지 산 주식이 없어 분할·병합을 반영할 수 없습니다. 날짜를 확인하세요.")


def _add_trade(s: Session, asset: Asset, data: schemas.TradeIn, rebuild: bool = True) -> Transaction:
    """거래 1건을 세션에 추가한다 (커밋은 호출한 쪽에서). 매수분 수량은 rebuild_lots가 다시 채운다.

    여러 건을 한꺼번에 더할 때는 rebuild=False로 더하고 마지막에 rebuild_lots를 한 번 부른다.
    """
    if data.side == "SPLIT":
        _check_split(s, asset, data)
    fields = data.model_dump(exclude={"lot_picks"})
    tx = Transaction(asset_id=asset.id, **fields)
    s.add(tx)
    s.flush()
    if data.side == "BUY":
        if data.lot_picks:
            raise ServiceError("매수에는 lot_picks를 쓸 수 없습니다")
        s.add(Lot(
            asset_id=asset.id, buy_transaction_id=tx.id, acquired=tx.settle_date,
            original_qty=tx.quantity, remaining_qty=tx.quantity, cost_krw=tx.settled_krw,
        ))
    elif data.side == "SELL":
        lots = replay(s, asset, before=event_order(tx)).open_lots()
        for lot, q in _resolve_picks(lots, tx.quantity, data.lot_picks):
            s.add(LotDisposal(sell_transaction_id=tx.id, lot_id=lot.lot_id, quantity=q, cost_krw=ZERO))
    if rebuild:
        rebuild_lots(s, asset)
    return tx


# 직접 입력한 결제일의 한계. 미국 주식은 체결 뒤 하루 이틀 지나 결제되므로 며칠 뒤까지는 받는다.
FUTURE_SETTLE_DAYS = 7


def record_trade(s: Session, asset: Asset, data: schemas.TradeIn) -> Transaction:
    if data.settle_date > today_kst() + timedelta(days=FUTURE_SETTLE_DAYS):
        what = "분할·병합 날짜가" if data.side == "SPLIT" else "결제일이"
        raise ServiceError(f"{what} 오늘보다 일주일 넘게 뒤입니다. 날짜를 확인하세요.")
    try:
        tx = _add_trade(s, asset, data)
        _check_timeline(s, asset)
        s.commit()
    except Exception:
        s.rollback()
        raise
    s.refresh(tx)
    return tx


def latest_first_picks(s: Session, asset: Asset, as_of: date, quantity: Decimal) -> list[schemas.LotPick]:
    """매도일 기준 가장 최근에 산 매수분부터 배분 (물타기한 분량만 판 경우)."""
    picks, left = [], quantity
    for lot in sorted(open_lots(s, asset, as_of=as_of), key=lambda l: (l.acquired, l.lot_id), reverse=True):
        take = min(left, lot.remaining_qty)
        if take:
            picks.append(schemas.LotPick(lot_id=lot.lot_id, quantity=take))
            left -= take
        if left == 0:
            break
    return picks


def cancel_transaction(s: Session, tx_id: int) -> Transaction:
    tx = s.get(Transaction, tx_id)
    if tx is None:
        raise NotFound(f"거래 {tx_id}가 없습니다")
    if tx.status == "cancelled":
        raise Conflict("이미 취소된 거래입니다")
    try:
        if tx.side == "BUY":
            used = [d for d in tx.lot.disposals if d.sell_transaction.status == "active"]
            if used:
                ids = sorted({d.sell_transaction_id for d in used})
                raise Conflict(f"이 매수분은 매도 거래 {ids}에 쓰였습니다. 해당 매도를 먼저 취소하세요")
        tx.status = "cancelled"
        rebuild_lots(s, tx.asset)  # 분할·병합을 취소하면 그 뒤 매도가 맞지 않을 수 있어 다시 따라가 확인한다
        _check_timeline(s, tx.asset)
        s.commit()
    except Exception:
        s.rollback()
        raise
    s.refresh(tx)
    return tx


def list_transactions(s: Session, asset: Asset, include_cancelled: bool = False) -> list[Transaction]:
    stmt = select(Transaction).where(Transaction.asset_id == asset.id)
    if not include_cancelled:
        stmt = stmt.where(Transaction.status == "active")
    return sorted(s.scalars(stmt), key=event_order)


def trade_out(tx: Transaction, splits: dict[int, tuple[Decimal, Decimal]] | None = None) -> schemas.TradeOut:
    """splits: replay().splits. 주면 분할·병합 거래에 전·후 보유 수량을 붙인다."""
    disposals = [
        schemas.DisposalOut(lot_id=d.lot_id, quantity=d.quantity, cost_krw=q2(d.cost_krw))
        for d in tx.disposals
    ]
    realized = None
    if tx.side == "SELL":
        realized = q2(tx.settled_krw - sum((d.cost_krw for d in tx.disposals), ZERO))
    return schemas.TradeOut(
        id=tx.id, side=tx.side, settle_date=tx.settle_date, quantity=tx.quantity,
        settled_krw=tx.settled_krw, fee_krw=tx.fee_krw, tax_krw=tx.tax_krw,
        status=tx.status, source=tx.source, lot_id=tx.lot.id if tx.lot else None,
        disposals=disposals, realized_krw=realized,
        split_from=tx.split_from, split_to=tx.split_to, action_id=tx.action_id,
        held_before=(splits or {}).get(tx.id, (None, None))[0],
        held_after=(splits or {}).get(tx.id, (None, None))[1],
    )


# ── 요약 ──────────────────────────────────────────────
def _by_year(sales: list[SaleResult]) -> dict[int, Decimal]:
    years = sorted({x.settle_date.year for x in sales})
    return {y: q2(annual_gain(sales, y)) for y in years}


def _view(sales: list[SaleResult], remaining_cost: Decimal, held: Decimal, price: Decimal | None):
    return schemas.MethodView(
        realized_total_krw=q2(sum((x.gain_krw for x in sales), ZERO)),
        realized_by_year=_by_year(sales),
        remaining_cost_krw=q2(remaining_cost),
        unrealized_krw=None if price is None else q2(price * held - remaining_cost),
    )


def lot_out(lot: EngineLot, price: Decimal | None) -> schemas.LotOut:
    unit = lot.unit_cost
    unrealized = pct = state = None
    if price is not None:
        unrealized = q2((price - unit) * lot.remaining_qty)
        pct = q2((price - unit) / unit * 100)
        state = "양전" if unrealized > 0 else "음전" if unrealized < 0 else "보합"
    return schemas.LotOut(
        id=lot.lot_id, acquired=lot.acquired, original_qty=lot.original_qty.quantize(QTY_SCALE, ROUND_HALF_UP),
        remaining_qty=lot.remaining_qty, cost_krw=lot.cost_krw, unit_cost_krw=q2(unit),
        unrealized_krw=unrealized, return_pct=pct, state=state,
    )


def lot_breakdown(lots: list[EngineLot], price: Decimal | None) -> schemas.LotBreakdown | None:
    """매수분마다 (현재가 − 내 단가) × 남은 수량을 이익·손실로 나눠 더한다. 반올림은 마지막에 한 번."""
    if price is None:
        return None
    gains = [(price - l.unit_cost) * l.remaining_qty for l in lots]
    up = [g for g in gains if g > 0]
    down = [g for g in gains if g < 0]
    return schemas.LotBreakdown(
        gain_count=len(up), gain_krw=q2(sum(up, ZERO)),
        loss_count=len(down), loss_krw=q2(sum(down, ZERO)),
    )


def summary(s: Session, asset: Asset, price: Decimal | None = None) -> schemas.SummaryOut:
    txs = active_transactions(s, asset)
    trades = [to_engine_trade(t) for t in txs]
    lots = open_lots(s, asset)

    # LOT 지정 (DB에 기록된 실제 배분)
    specific_sales = [
        SaleResult(t.settle_date, t.quantity, t.settled_krw,
                   sum((d.cost_krw for d in t.disposals), ZERO))
        for t in txs if t.side == "SELL"
    ]
    held = sum((l.remaining_qty for l in lots), ZERO)
    specific_cost = sum((l.unit_cost * l.remaining_qty for l in lots), ZERO)

    ma_qty, ma_cost, ma_sales = run_moving_average(trades)
    fifo_ledger, fifo_sales = run_lot_method(trades)

    return schemas.SummaryOut(
        asset=schemas.AssetOut.model_validate(asset),
        held_qty=held,
        price_krw=price,
        average_unit_cost_krw=q2(ma_cost / ma_qty) if ma_qty else None,
        lots=[lot_out(l, price) for l in lots],
        specific=_view(specific_sales, specific_cost, held, price),
        moving_average=_view(ma_sales, ma_cost, ma_qty, price),
        fifo=_view(fifo_sales, fifo_ledger.held_cost, fifo_ledger.held_qty, price),
        lot_breakdown=lot_breakdown(lots, price),
    )


# ── 시뮬레이션 (DB에 쓰지 않음) ───────────────────────
def _tax_view(trades: list[Trade], hypo: Trade, runner) -> schemas.TaxViewOut:
    year = hypo.settle_date.year
    before = runner(trades)
    after_trades = sorted(trades + [hypo], key=lambda t: t.settle_date)  # 안정 정렬: 같은 날이면 맨 뒤
    after = runner(after_trades)
    idx = sum(1 for t in trades if t.side is Side.SELL and t.settle_date <= hypo.settle_date)
    gb, ga = annual_gain(before, year), annual_gain(after, year)
    return schemas.TaxViewOut(
        sale_gain_krw=q2(after[idx].gain_krw),
        year_gain_before_krw=q2(gb), year_gain_after_krw=q2(ga),
        estimated_tax_before_krw=q2(estimated_tax(gb)),
        estimated_tax_after_krw=q2(estimated_tax(ga)),
    )


def simulate_sell(s: Session, asset: Asset, data: schemas.SimulateIn) -> schemas.SimulateOut:
    when = data.settle_date or today_kst()
    gross = data.price_krw * data.quantity
    proceeds = gross - data.fee_krw - data.tax_krw
    if proceeds <= 0:
        raise ServiceError("수수료·세금을 빼면 매도 금액이 0 이하입니다")

    lots = open_lots(s, asset, as_of=when)
    picked = _resolve_picks(lots, data.quantity, data.lot_picks)
    disposals, specific_gain = [], ZERO
    for lot, q in picked:
        cost = lot.unit_cost * q
        part = proceeds * q / data.quantity
        specific_gain += part - cost
        disposals.append(schemas.SimulatedDisposal(
            lot_id=lot.lot_id, quantity=q, cost_krw=q2(cost),
            proceeds_krw=q2(part), gain_krw=q2(part - cost),
        ))

    trades = [to_engine_trade(t) for t in active_transactions(s, asset)]
    hypo = Trade(when, Side.SELL, data.quantity, ZERO, gross, proceeds, data.fee_krw, data.tax_krw)
    try:
        ma = _tax_view(trades, hypo, lambda ts: run_moving_average(ts)[2])
        fifo = _tax_view(trades, hypo, lambda ts: run_lot_method(ts)[1])
    except OversellError as e:
        raise Conflict(f"날짜 순서상 보유 수량보다 많이 팔게 됩니다: {e}")

    held_now = sum((l.remaining_qty for l in open_lots(s, asset)), ZERO)
    return schemas.SimulateOut(
        quantity=data.quantity,
        proceeds_krw=q2(proceeds),
        disposals=disposals,
        specific_gain_krw=q2(specific_gain),
        held_qty_after=held_now - data.quantity,
        moving_average=ma,
        fifo=fifo,
    )
