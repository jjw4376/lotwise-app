"""API 입출력 형식 (Pydantic). 금액은 JSON에서 문자열로 나간다 (정밀도 보존)."""
from __future__ import annotations

from datetime import date, datetime
from decimal import Decimal
from typing import Annotated, Literal

from pydantic import (
    AfterValidator, BaseModel, ConfigDict, Field, PlainSerializer, field_validator,
    model_validator,
)


TICKER = r"^[A-Z0-9.\-]{1,15}$"


# ── 수량 ──
# 소수점 거래와 병합 뒤 남는 소수 주식 때문에 수량은 소수 6자리까지 받는다.
# JSON에서는 숫자로 오가며(기기에 저장된 원장과 호환), 정수면 3처럼, 아니면 3.333333처럼 쓴다.
MAX_SPLIT_RATIO = 1000  # 분할·병합 비율의 한 쪽 최대값 (예: 1000주 → 1주)


def _qty_scale(v: Decimal) -> Decimal:
    if v != v.quantize(Decimal("0.000001")):
        raise ValueError("수량은 소수 여섯째 자리까지만 넣을 수 있습니다")
    return v


def _qty_json(v: Decimal):
    v = v.normalize()
    # 소수 6자리 이하 수량은 float로 바꿔도 같은 숫자로 읽힌다 (금액이 아니라 수량에만 쓴다)
    return int(v) if v == v.to_integral_value() else float(v)


Qty = Annotated[Decimal, Field(ge=0, max_digits=18), AfterValidator(_qty_scale),
                PlainSerializer(_qty_json, when_used="json")]
PositiveQty = Annotated[Decimal, Field(gt=0, max_digits=18), AfterValidator(_qty_scale),
                        PlainSerializer(_qty_json, when_used="json")]


def _clean_ticker(v):
    return v.strip().upper() if isinstance(v, str) else v


class AssetIn(BaseModel):
    ticker: str = Field(pattern=TICKER, description="미국 티커 (예: SOXL)")
    name: str = Field(min_length=1, max_length=100)
    market: str = "US"
    currency: str = "USD"

    _upper = field_validator("ticker", mode="before")(_clean_ticker)


class AssetUpdate(BaseModel):
    ticker: str | None = Field(None, pattern=TICKER)
    name: str | None = Field(None, min_length=1, max_length=100)

    _upper = field_validator("ticker", mode="before")(_clean_ticker)


class AssetOut(AssetIn):
    model_config = ConfigDict(from_attributes=True)
    id: int
    isin: str | None = None


class LotPick(BaseModel):
    lot_id: int
    quantity: PositiveQty


class TradeIn(BaseModel):
    """거래 1건. SPLIT(주식 분할·병합)은 날짜와 split_from주 → split_to주 비율만 넣는다."""
    side: Literal["BUY", "SELL", "SPLIT"]
    settle_date: date = Field(description="결제일. 분할·병합이면 효력 발생일")
    quantity: Qty = Decimal(0)
    settled_krw: Decimal = Field(default=Decimal(0), ge=0, description="정산금액(원). 매수=대금+수수료, 매도=대금-수수료-제세금")
    gross_krw: Decimal | None = None
    fee_krw: Decimal = Field(default=Decimal(0), ge=0)
    tax_krw: Decimal = Field(default=Decimal(0), ge=0)
    fx_rate: Decimal | None = None
    gross_usd: Decimal | None = None
    settled_usd: Decimal | None = None
    source: str = "manual"
    lot_picks: list[LotPick] | None = Field(
        default=None, description="매도할 LOT 지정. 없으면 선입선출로 배분"
    )
    split_from: int | None = Field(None, ge=1, le=MAX_SPLIT_RATIO, description="분할·병합 전 수량 (예: 10주 → 1주면 10)")
    split_to: int | None = Field(None, ge=1, le=MAX_SPLIT_RATIO, description="분할·병합 뒤 수량")
    action_id: str | None = Field(None, max_length=40, description="공용 분할·병합 목록에서 반영한 항목")
    status: Literal["active", "cancelled"] = Field(
        "active", description="분할·병합 안내를 반영하지 않기로 할 때만 cancelled로 기록한다")

    @model_validator(mode="after")
    def _by_side(self):
        if self.side == "SPLIT":
            if not self.split_from or not self.split_to:
                raise ValueError("분할·병합 전 수량과 뒤 수량을 모두 넣으세요")
            if self.split_from == self.split_to:
                raise ValueError("분할·병합 전과 뒤 수량이 같습니다")
            if self.quantity or self.settled_krw or self.fee_krw or self.tax_krw:
                raise ValueError("분할·병합에는 수량·금액을 넣지 않습니다")
        else:
            if self.split_from or self.split_to or self.action_id or self.status != "active":
                raise ValueError("분할·병합 항목은 매수·매도에 쓸 수 없습니다")
            if self.quantity <= 0:
                raise ValueError("수량은 0보다 커야 합니다")
            if self.settled_krw <= 0:
                raise ValueError("정산금액은 0보다 커야 합니다")
        return self


class DisposalOut(BaseModel):
    lot_id: int
    quantity: Qty
    cost_krw: Decimal


class TradeOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    side: str
    settle_date: date
    quantity: Qty
    settled_krw: Decimal
    fee_krw: Decimal
    tax_krw: Decimal
    status: str
    source: str
    lot_id: int | None = None
    disposals: list[DisposalOut] = []
    realized_krw: Decimal | None = Field(None, description="매도일 때 LOT 기준 실현손익")
    split_from: int | None = None
    split_to: int | None = None
    action_id: str | None = None
    held_before: Qty | None = Field(None, description="분할·병합일 때 바로 전 보유 수량")
    held_after: Qty | None = Field(None, description="분할·병합일 때 바로 뒤 보유 수량")


class LotOut(BaseModel):
    id: int
    acquired: date
    original_qty: Qty = Field(description="산 수량. 그 뒤 분할·병합이 있으면 그 비율로 바뀐 수량")
    remaining_qty: Qty
    cost_krw: Decimal
    unit_cost_krw: Decimal
    unrealized_krw: Decimal | None = None
    return_pct: Decimal | None = None
    state: Literal["양전", "음전", "보합"] | None = None


class MethodView(BaseModel):
    """원가 방식 하나로 본 손익."""
    realized_total_krw: Decimal
    realized_by_year: dict[int, Decimal]
    remaining_cost_krw: Decimal
    unrealized_krw: Decimal | None = None


class LotBreakdown(BaseModel):
    """현재가 기준으로 이익인 매수분과 손실인 매수분을 나눠 더한 값 (종목 화면 핵심 요약 카드)."""
    gain_count: int
    gain_krw: Decimal
    loss_count: int
    loss_krw: Decimal


class SummaryOut(BaseModel):
    asset: AssetOut
    held_qty: Qty
    price_krw: Decimal | None
    average_unit_cost_krw: Decimal | None
    lots: list[LotOut]
    specific: MethodView
    moving_average: MethodView
    fifo: MethodView
    lot_breakdown: LotBreakdown | None = None  # 현재가가 없으면 None
    note: str = "세금 관련 값은 참고용입니다. 실제 신고는 증권사 신고대행 결과로 확인하세요."


class SimulateIn(BaseModel):
    quantity: PositiveQty
    price_krw: Decimal = Field(gt=0, description="1주당 예상 매도가(원)")
    fee_krw: Decimal = Decimal(0)
    tax_krw: Decimal = Decimal(0)
    settle_date: date | None = None
    lot_picks: list[LotPick] | None = None


class SimulatedDisposal(BaseModel):
    lot_id: int
    quantity: Qty
    cost_krw: Decimal
    proceeds_krw: Decimal
    gain_krw: Decimal


class TaxViewOut(BaseModel):
    sale_gain_krw: Decimal
    year_gain_before_krw: Decimal
    year_gain_after_krw: Decimal
    estimated_tax_before_krw: Decimal
    estimated_tax_after_krw: Decimal


class SimulateOut(BaseModel):
    quantity: Qty
    proceeds_krw: Decimal
    disposals: list[SimulatedDisposal]
    specific_gain_krw: Decimal
    held_qty_after: Qty
    moving_average: TaxViewOut
    fifo: TaxViewOut
    note: str = "미리 계산한 결과는 기록되지 않습니다. 세금 값은 참고용입니다."


# ── 세금 리포트 ──
class TaxReportIn(BaseModel):
    method: Literal["moving_average", "fifo"] = Field(
        "moving_average", description="증권사의 취득가액 계산 방식 (토스증권: 이동평균)"
    )
    prices: dict[int, Decimal] = Field(default_factory=dict, description="{자산 id: 현재가(원)}")
    fee_rate: Decimal = Field(Decimal(0), ge=0, lt=Decimal("0.05"), description="예상 매도 수수료율 (예: 0.001)")


class TaxAssetRow(BaseModel):
    asset_id: int
    ticker: str
    name: str
    realized_krw: Decimal
    held_qty: Qty
    average_cost_krw: Decimal | None
    price_krw: Decimal | None
    unrealized_krw: Decimal | None


class TaxPlan(BaseModel):
    """공제 한도에 맞추는 매도 계산 결과 (권유가 아님)."""
    asset_id: int
    ticker: str
    kind: Literal["loss", "gain"] = Field(description="loss: 손실 실현으로 초과분 줄이기, gain: 공제 안에서 이익 실현")
    quantity: Qty
    price_krw: Decimal
    sale_gain_krw: Decimal
    year_total_after_krw: Decimal
    estimated_tax_after_krw: Decimal
    reaches_deduction: bool = Field(description="loss일 때 전량 매도해도 250만 원 이하가 안 되면 false")


class TaxReportOut(BaseModel):
    year: int
    method: Literal["moving_average", "fifo"]
    rows: list[TaxAssetRow]
    total_gain_krw: Decimal
    deduction_krw: Decimal
    taxable_krw: Decimal
    estimated_tax_krw: Decimal
    headroom_krw: Decimal = Field(description="양수: 공제까지 남은 금액, 음수: 공제 초과분")
    plans: list[TaxPlan]
    note: str = (
        "해외주식 양도세는 결제일 기준 연간 손익을 합산해 250만 원을 공제한 뒤 22%로 계산합니다. "
        "참고용 예상값입니다."
    )


# ── 거래내역서 가져오기 ──
class ImportRow(BaseModel):
    settle_date: date
    side: Literal["BUY", "SELL"]
    quantity: PositiveQty
    settled_krw: Decimal = Field(gt=0)
    gross_krw: Decimal | None = None
    fee_krw: Decimal = Decimal(0)
    tax_krw: Decimal = Decimal(0)
    fx_rate: Decimal | None = None
    gross_usd: Decimal | None = None
    settled_usd: Decimal | None = None
    status: Literal["new", "duplicate"] = "new"


class ImportPreviewOut(BaseModel):
    isin: str
    name: str
    period_start: date | None
    period_end: date | None
    opening_qty: Qty = Field(description="조회 기간 시작 전 보유 수량")
    rows: list[ImportRow]
    new_count: int
    duplicate_count: int
    warnings: list[str]
    can_import: bool
    problem: str | None = None


class ImportIn(BaseModel):
    rows: list[ImportRow] = Field(max_length=5000)
    allocation: Literal["fifo", "latest_first"] = Field(
        "fifo", description="매도를 어느 매수분에 배분할지: 먼저 산 것부터 / 최근 산 것부터"
    )
    isin: str | None = None


class ImportOut(BaseModel):
    added: int
    skipped_duplicates: int
    held_qty: Qty


# ── 시세 ──
class QuoteOut(BaseModel):
    symbol: str
    ok: bool
    error: str | None = None
    price_usd: Decimal | None = None
    previous_close_usd: Decimal | None = None
    change_pct: Decimal | None = None
    fx_rate: Decimal | None = Field(None, description="원/달러 환율 (토스 기준환율과 다를 수 있음)")
    price_krw: Decimal | None = None
    as_of: datetime | None = None
    market_state: Literal["PRE", "REGULAR", "POST", "CLOSED"] | None = None
    source: str | None = None


class QuoteStatus(BaseModel):
    enabled: bool
    source: str | None = None
