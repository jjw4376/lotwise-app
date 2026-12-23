"""거래와 LOT 데이터 모델. 금액은 모두 원화 Decimal."""
from __future__ import annotations

import csv
from dataclasses import dataclass, field
from datetime import date, datetime
from decimal import Decimal
from enum import Enum
from pathlib import Path
from zoneinfo import ZoneInfo


KST = ZoneInfo("Asia/Seoul")


def today_kst() -> date:
    """한국 날짜 기준 오늘. 과세 연도는 한국 날짜로 따지므로 서버 시간대와 무관해야 한다."""
    return datetime.now(KST).date()


class Side(str, Enum):
    BUY = "BUY"
    SELL = "SELL"
    SPLIT = "SPLIT"  # 주식 분할·병합. 수량만 바뀌고 원가는 그대로


# 수량 자릿수. 소수점 거래와 병합 뒤 남는 소수 주식을 담는다 (docs/CALCULATION_RULES.md 8절)
QTY_SCALE = Decimal("0.000001")


@dataclass(frozen=True)
class Trade:
    """토스 거래내역서 한 행. 날짜와 환율은 결제일 기준.

    SPLIT이면 quantity·금액은 0이고 split_from주 → split_to주 비율만 쓴다.
    """

    settle_date: date
    side: Side
    quantity: Decimal
    fx_rate: Decimal
    gross_krw: Decimal
    settled_krw: Decimal  # 매수: 거래대금+수수료, 매도: 거래대금-수수료-제세금
    fee_krw: Decimal = Decimal(0)
    tax_krw: Decimal = Decimal(0)
    balance_qty: Decimal | None = None  # 거래내역서 '잔고' 열 (검증용)
    split_from: int | None = None  # SPLIT만: 예) 10주 → 1주 병합이면 from=10, to=1
    split_to: int | None = None

    @property
    def ratio(self) -> tuple[int, int]:
        assert self.split_from and self.split_to
        return self.split_from, self.split_to


@dataclass
class Lot:
    """매수 1건 = LOT 1개."""

    lot_id: int
    acquired: date
    original_qty: Decimal  # 산 수량. 그 뒤 분할·병합이 있으면 그 비율만큼 바뀐 수량
    remaining_qty: Decimal
    cost_krw: Decimal  # 산 수량 전체의 정산금액 (분할·병합에도 그대로)

    @property
    def unit_cost(self) -> Decimal:
        return self.cost_krw / self.original_qty


@dataclass
class Disposal:
    """매도 1건을 LOT에 배분한 결과."""

    lot_id: int
    quantity: Decimal
    cost_krw: Decimal


@dataclass
class SaleResult:
    settle_date: date
    quantity: Decimal
    proceeds_krw: Decimal
    cost_krw: Decimal
    disposals: list[Disposal] = field(default_factory=list)

    @property
    def gain_krw(self) -> Decimal:
        return self.proceeds_krw - self.cost_krw


def load_trades_csv(path: str | Path) -> list[Trade]:
    """parse_toss_statement.py 형식의 CSV를 읽는다."""
    trades: list[Trade] = []
    with open(path, encoding="utf-8") as f:
        for r in csv.DictReader(f):
            trades.append(
                Trade(
                    settle_date=date.fromisoformat(r["settle_date"]),
                    side=Side(r["trade_type"]),
                    quantity=Decimal(r["quantity"]),
                    fx_rate=Decimal(r["fx_rate"]),
                    gross_krw=Decimal(r["gross_krw"]),
                    settled_krw=Decimal(r["settled_krw"]),
                    fee_krw=Decimal(r.get("fee_krw") or 0),
                    tax_krw=Decimal(r.get("tax_krw") or 0),
                    balance_qty=Decimal(r["balance_qty"]) if r.get("balance_qty") else None,
                )
            )
    return trades
