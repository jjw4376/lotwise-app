"""기기 저장 구조(D19)의 메모리 원장.

거래 기록은 사용자 기기에만 있다. 서버는 요청마다 기기가 보낸 원장(Ledger)을
메모리 DB에 불러와 기존 원장 규칙(services, importer, tax)을 그대로 적용하고,
결과를 돌려준 뒤 버린다. 디스크에는 아무것도 쓰지 않는다.

- 매수분(LOT) id = 그 매수 거래의 id. 기기에는 매도 배분이 "매수 거래 id + 수량"으로 저장된다.
- 불러온 원장이 규칙에 맞지 않으면(수량 초과, 없는 매수분 등) 400으로 거절한다.
"""
from __future__ import annotations

from collections.abc import Iterator
from contextlib import contextmanager
from datetime import date
from decimal import ROUND_HALF_UP, Decimal
from typing import Literal

from pydantic import BaseModel, Field, PositiveInt
from sqlalchemy import select
from sqlalchemy.orm import Session, sessionmaker
from sqlalchemy.pool import StaticPool

from . import schemas
from .db import make_engine
from .orm import Asset, Base, Lot, LotDisposal, Transaction
from .services import MONEY_SCALE, ServiceError, _check_timeline

MAX_TRADES = 5000  # 원장 하나에 담을 수 있는 거래 수 (과도한 요청 방지)


class LedgerAsset(BaseModel):
    id: int
    ticker: str = Field(pattern=schemas.TICKER)
    name: str = Field(min_length=1, max_length=100)
    market: str = "US"
    currency: str = "USD"
    isin: str | None = None


class LedgerPick(BaseModel):
    buy_id: int = Field(description="매도한 매수분 = 그 매수 거래의 id")
    quantity: PositiveInt


class LedgerTrade(BaseModel):
    id: PositiveInt
    side: Literal["BUY", "SELL"]
    settle_date: date
    quantity: PositiveInt
    settled_krw: Decimal = Field(gt=0)
    gross_krw: Decimal | None = None
    fee_krw: Decimal = Decimal(0)
    tax_krw: Decimal = Decimal(0)
    fx_rate: Decimal | None = None
    gross_usd: Decimal | None = None
    settled_usd: Decimal | None = None
    source: str = "manual"
    status: Literal["active", "cancelled"] = "active"
    picks: list[LedgerPick] = Field(default_factory=list, description="매도일 때만: 어느 매수분을 몇 주 팔았는지")


class Ledger(BaseModel):
    """기기에 저장되는 종목 하나의 원장."""
    asset: LedgerAsset
    trades: list[LedgerTrade] = Field(default_factory=list, max_length=MAX_TRADES)


class LedgerError(ServiceError):
    """기기가 보낸 원장이 규칙에 맞지 않는다."""


def _insert(s: Session, ledger: Ledger, offset: int = 0) -> Asset:
    """원장 하나를 세션에 넣는다. offset은 여러 원장을 한 세션에 넣을 때 id가 겹치지 않게 더하는 값."""
    a = ledger.asset
    asset = Asset(id=a.id, ticker=a.ticker, name=a.name, market=a.market, currency=a.currency, isin=a.isin)
    s.add(asset)
    trades = sorted(ledger.trades, key=lambda t: t.id)
    if len({t.id for t in trades}) != len(trades):
        raise LedgerError("저장된 거래 기록에 같은 번호가 두 번 있습니다.")

    lots: dict[int, Lot] = {}
    for t in trades:
        fields = t.model_dump(exclude={"id", "picks"})
        s.add(Transaction(id=t.id + offset, asset_id=asset.id, **fields))
    s.flush()
    for t in trades:
        if t.side == "BUY":
            lot = Lot(
                id=t.id + offset, asset_id=asset.id, buy_transaction_id=t.id + offset,
                acquired=t.settle_date, original_qty=t.quantity,
                remaining_qty=t.quantity if t.status == "active" else 0, cost_krw=t.settled_krw,
            )
            s.add(lot)
            lots[t.id] = lot
    s.flush()

    by_id = {t.id: t for t in trades}
    for t in trades:
        if t.side != "SELL":
            if t.picks:
                raise LedgerError("매수 거래에는 매도 배분이 있을 수 없습니다.")
            continue
        if t.status == "active" and sum(p.quantity for p in t.picks) != t.quantity:
            raise LedgerError(f"매도 거래 {t.id}의 배분 수량이 매도 수량과 다릅니다.")
        for p in t.picks:
            lot = lots.get(p.buy_id)
            if lot is None:
                raise LedgerError(f"매도 거래 {t.id}가 없는 매수분 {p.buy_id}를 가리킵니다.")
            s.add(LotDisposal(
                sell_transaction_id=t.id + offset, lot_id=lot.id, quantity=p.quantity,
                cost_krw=(lot.unit_cost * p.quantity).quantize(MONEY_SCALE, ROUND_HALF_UP),
            ))
            if t.status == "active":
                buy = by_id[p.buy_id]
                if buy.status != "active" or buy.settle_date > t.settle_date:
                    raise LedgerError(f"매도 거래 {t.id}가 그 날짜에 팔 수 없는 매수분 {p.buy_id}를 가리킵니다.")
                lot.remaining_qty -= p.quantity
                if lot.remaining_qty < 0:
                    raise LedgerError(f"매수분 {p.buy_id}에서 산 수량보다 많이 팔았습니다.")
    s.flush()
    return asset


@contextmanager
def memory_session() -> Iterator[Session]:
    """요청 하나 동안만 쓰는 메모리 DB. 끝나면 통째로 버린다."""
    engine = make_engine("sqlite://", poolclass=StaticPool)
    Base.metadata.create_all(engine)
    try:
        with sessionmaker(bind=engine, expire_on_commit=False)() as s:
            yield s
    finally:
        engine.dispose()


@contextmanager
def opened(ledger: Ledger) -> Iterator[tuple[Session, Asset]]:
    """원장 하나를 불러와 원장 규칙(날짜 순 초과 매도 없음)까지 확인한 세션."""
    with memory_session() as s:
        asset = _insert(s, ledger)
        try:
            _check_timeline(s, asset)
        except ServiceError as e:
            raise LedgerError(f"저장된 거래 기록이 맞지 않습니다: {e}")
        s.commit()
        yield s, asset


@contextmanager
def opened_many(ledgers: list[Ledger]) -> Iterator[Session]:
    """여러 종목을 한 세션에 불러온다 (세금 리포트용, 읽기만 한다)."""
    if len({l.asset.id for l in ledgers}) != len(ledgers):
        raise LedgerError("같은 종목 번호가 두 번 있습니다.")
    with memory_session() as s:
        for i, ledger in enumerate(ledgers):
            asset = _insert(s, ledger, offset=i * 1_000_000)
            try:
                _check_timeline(s, asset)
            except ServiceError as e:
                raise LedgerError(f"{asset.ticker} 종목의 저장된 거래 기록이 맞지 않습니다: {e}")
        s.commit()
        yield s


def export(s: Session, asset: Asset) -> Ledger:
    """세션의 종목 하나를 기기에 저장할 원장으로 바꾼다. 매수분은 매수 거래 id로 가리킨다."""
    s.expire_all()
    asset = s.get(Asset, asset.id)
    txs = list(s.scalars(select(Transaction).where(Transaction.asset_id == asset.id).order_by(Transaction.id)))
    trades = []
    for tx in txs:
        picks = [LedgerPick(buy_id=d.lot.buy_transaction_id, quantity=d.quantity) for d in tx.disposals]
        trades.append(LedgerTrade(
            id=tx.id, side=tx.side, settle_date=tx.settle_date, quantity=tx.quantity,
            settled_krw=tx.settled_krw, gross_krw=tx.gross_krw, fee_krw=tx.fee_krw, tax_krw=tx.tax_krw,
            fx_rate=tx.fx_rate, gross_usd=tx.gross_usd, settled_usd=tx.settled_usd,
            source=tx.source, status=tx.status, picks=picks,
        ))
    return Ledger(
        asset=LedgerAsset(id=asset.id, ticker=asset.ticker, name=asset.name, market=asset.market,
                          currency=asset.currency, isin=asset.isin),
        trades=trades,
    )

