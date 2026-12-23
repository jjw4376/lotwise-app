"""DB 테이블 정의 (SQLAlchemy 2.0).

거래 원장은 지우지 않는다. 취소는 status='cancelled'로 남긴다.
"""
from __future__ import annotations

from datetime import date, datetime, timezone
from decimal import Decimal

from sqlalchemy import (
    CheckConstraint, Date, DateTime, ForeignKey, Integer, Numeric, String,
    UniqueConstraint,
)
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column, relationship
from sqlalchemy.types import TypeDecorator


class Money(TypeDecorator):
    """Decimal을 손실 없이 저장한다.

    SQLite는 Decimal을 float로 바꿔 버리므로 문자열로 저장하고,
    PostgreSQL에서는 NUMERIC을 쓴다.
    """

    impl = Numeric(20, 6)
    cache_ok = True

    def load_dialect_impl(self, dialect):
        if dialect.name == "sqlite":
            return dialect.type_descriptor(String(40))
        return dialect.type_descriptor(Numeric(20, 6))

    def process_bind_param(self, value, dialect):
        if value is None:
            return None
        value = Decimal(value)
        return str(value) if dialect.name == "sqlite" else value

    def process_result_value(self, value, dialect):
        return None if value is None else Decimal(value)


def _now() -> datetime:
    return datetime.now(timezone.utc)


class Base(DeclarativeBase):
    pass


class Asset(Base):
    __tablename__ = "assets"
    __table_args__ = (UniqueConstraint("ticker", "market"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    ticker: Mapped[str] = mapped_column(String(20))
    name: Mapped[str] = mapped_column(String(100))
    market: Mapped[str] = mapped_column(String(10), default="US")
    currency: Mapped[str] = mapped_column(String(3), default="USD")
    isin: Mapped[str | None] = mapped_column(String(12), nullable=True)  # 거래내역서로 처음 확인

    transactions: Mapped[list[Transaction]] = relationship(back_populates="asset")
    lots: Mapped[list[Lot]] = relationship(back_populates="asset")


class Transaction(Base):
    """체결된 거래 1건 (거래내역서 1행). 날짜·환율은 결제일 기준.

    side='SPLIT'은 주식 분할·병합 기록이다. 수량·금액은 0이고 split_from주 → split_to주 비율만 쓴다.
    """

    __tablename__ = "transactions"
    __table_args__ = (
        CheckConstraint("side IN ('BUY', 'SELL', 'SPLIT')", name="ck_tx_side"),
        CheckConstraint("status IN ('active', 'cancelled')", name="ck_tx_status"),
        CheckConstraint("side = 'SPLIT' OR quantity > 0", name="ck_tx_qty"),
        CheckConstraint(
            "side != 'SPLIT' OR (split_from > 0 AND split_to > 0)", name="ck_tx_split"
        ),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    asset_id: Mapped[int] = mapped_column(ForeignKey("assets.id"), index=True)
    side: Mapped[str] = mapped_column(String(5))
    settle_date: Mapped[date] = mapped_column(Date, index=True)
    quantity: Mapped[Decimal] = mapped_column(Money)  # 소수 6자리까지 (소수점 거래·병합 뒤 소수 주식)
    settled_krw: Mapped[Decimal] = mapped_column(Money)
    gross_krw: Mapped[Decimal | None] = mapped_column(Money, nullable=True)
    fee_krw: Mapped[Decimal] = mapped_column(Money, default=Decimal(0))
    tax_krw: Mapped[Decimal] = mapped_column(Money, default=Decimal(0))
    fx_rate: Mapped[Decimal | None] = mapped_column(Money, nullable=True)
    gross_usd: Mapped[Decimal | None] = mapped_column(Money, nullable=True)
    settled_usd: Mapped[Decimal | None] = mapped_column(Money, nullable=True)
    source: Mapped[str] = mapped_column(String(20), default="manual")
    status: Mapped[str] = mapped_column(String(10), default="active")
    split_from: Mapped[int | None] = mapped_column(Integer, nullable=True)
    split_to: Mapped[int | None] = mapped_column(Integer, nullable=True)
    action_id: Mapped[str | None] = mapped_column(String(40), nullable=True)  # 공용 분할·병합 목록의 항목
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)

    asset: Mapped[Asset] = relationship(back_populates="transactions")
    lot: Mapped[Lot | None] = relationship(back_populates="buy_transaction")
    disposals: Mapped[list[LotDisposal]] = relationship(back_populates="sell_transaction")


class Lot(Base):
    """매수 1건이 만든 매수분.

    수량은 지금 단위(그 뒤 분할·병합을 반영한 수량)다. services.rebuild_lots가 거래를 날짜 순으로
    다시 따라가 채운다.
    """

    __tablename__ = "lots"
    __table_args__ = (
        CheckConstraint("remaining_qty >= 0", name="ck_lot_remaining"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    asset_id: Mapped[int] = mapped_column(ForeignKey("assets.id"), index=True)
    buy_transaction_id: Mapped[int] = mapped_column(ForeignKey("transactions.id"), unique=True)
    acquired: Mapped[date] = mapped_column(Date)
    original_qty: Mapped[Decimal] = mapped_column(Money)
    remaining_qty: Mapped[Decimal] = mapped_column(Money)
    cost_krw: Mapped[Decimal] = mapped_column(Money)  # 최초 수량 전체 원가

    asset: Mapped[Asset] = relationship(back_populates="lots")
    buy_transaction: Mapped[Transaction] = relationship(back_populates="lot")
    disposals: Mapped[list[LotDisposal]] = relationship(back_populates="lot")

    @property
    def unit_cost(self) -> Decimal:
        return self.cost_krw / self.original_qty


class LotDisposal(Base):
    """매도 1건을 어느 LOT에서 몇 주 뺐는지. 수량은 매도한 날의 단위다."""

    __tablename__ = "lot_disposals"
    __table_args__ = (CheckConstraint("quantity > 0", name="ck_disp_qty"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    sell_transaction_id: Mapped[int] = mapped_column(ForeignKey("transactions.id"), index=True)
    lot_id: Mapped[int] = mapped_column(ForeignKey("lots.id"), index=True)
    quantity: Mapped[Decimal] = mapped_column(Money)
    cost_krw: Mapped[Decimal] = mapped_column(Money)

    sell_transaction: Mapped[Transaction] = relationship(back_populates="disposals")
    lot: Mapped[Lot] = relationship(back_populates="disposals")
