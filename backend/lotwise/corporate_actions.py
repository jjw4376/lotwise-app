"""주식 분할·병합 공용 목록 (D25).

운영자가 공시를 확인해 lotwise/data/corporate_actions.json에 넣은 항목을 읽는다.
사용자 거래와는 상관없는 공개 정보라 서버에 두고, 종목 화면은 아직 반영하지 않은 항목을 안내로 받는다.
반영은 사용자가 고른다: 반영하면 SPLIT 거래(action_id 포함)가 원장에 더해지고,
반영하지 않기로 하면 같은 항목이 취소 상태로 남아 다시 안내하지 않는다.

LOTWISE_CORPORATE_ACTIONS 환경변수로 다른 파일을 지정할 수 있다 (로컬 시험용).
"""
from __future__ import annotations

import os
from datetime import date, timedelta
from decimal import Decimal
from functools import lru_cache
from pathlib import Path

from pydantic import BaseModel, Field, model_validator
from sqlalchemy.orm import Session

from . import schemas
from .engine import split_total
from .models import today_kst
from .orm import Asset
from .services import FUTURE_SETTLE_DAYS, list_transactions, replay

DEFAULT_PATH = Path(__file__).parent / "data" / "corporate_actions.json"


class CorporateAction(BaseModel):
    id: str = Field(min_length=1, max_length=40)
    ticker: str = Field(pattern=schemas.TICKER)
    effective_date: date = Field(description="효력 발생일 (바뀐 수량으로 거래가 시작되는 날)")
    split_from: int = Field(ge=1, le=schemas.MAX_SPLIT_RATIO)
    split_to: int = Field(ge=1, le=schemas.MAX_SPLIT_RATIO)
    source: str = Field(min_length=1, max_length=300, description="확인한 공시·안내")

    @model_validator(mode="after")
    def _ratio(self):
        if self.split_from == self.split_to:
            raise ValueError(f"{self.id}: 분할 전과 뒤 수량이 같습니다")
        return self


class ActionList(BaseModel):
    about: str = ""
    actions: list[CorporateAction] = Field(default_factory=list)

    @model_validator(mode="after")
    def _unique(self):
        ids = [a.id for a in self.actions]
        if len(set(ids)) != len(ids):
            raise ValueError("같은 id가 두 번 있습니다")
        days = [(a.ticker, a.effective_date) for a in self.actions]
        if len(set(days)) != len(days):
            raise ValueError("같은 종목·날짜가 두 번 있습니다")
        return self


class PendingAction(CorporateAction):
    held_before: schemas.Qty = Field(description="효력 발생일 직전 보유 수량")
    held_after: schemas.Qty = Field(description="반영하면 바뀌는 보유 수량")


def path() -> Path:
    return Path(os.environ.get("LOTWISE_CORPORATE_ACTIONS") or DEFAULT_PATH)


@lru_cache(maxsize=4)
def _load(p: str, mtime: float) -> tuple[CorporateAction, ...]:
    return tuple(ActionList.model_validate_json(Path(p).read_text(encoding="utf-8")).actions)


def all_actions() -> tuple[CorporateAction, ...]:
    p = path()
    return _load(str(p), p.stat().st_mtime)


def for_ticker(ticker: str) -> list[CorporateAction]:
    return sorted((a for a in all_actions() if a.ticker == ticker.upper()), key=lambda a: a.effective_date)


def pending(s: Session, asset: Asset) -> list[PendingAction]:
    """이 종목 원장에 아직 반영하지도, 반영 안 하기로 하지도 않은 항목 중 그날 가진 주식이 있는 것."""
    txs = list_transactions(s, asset, include_cancelled=True)
    seen = {t.action_id for t in txs if t.action_id}
    manual_days = {t.settle_date for t in txs if t.side == "SPLIT" and t.status == "active"}
    limit = today_kst() + timedelta(days=FUTURE_SETTLE_DAYS)
    out = []
    for a in for_ticker(asset.ticker):
        if a.id in seen or a.effective_date in manual_days or a.effective_date > limit:
            continue
        lots = replay(s, asset, before=(a.effective_date, 1, -1)).open_lots()
        held = sum((l.remaining_qty for l in lots), Decimal(0))
        if held <= 0:
            continue
        out.append(PendingAction(**a.model_dump(), held_before=held,
                                 held_after=split_total(held, (a.split_from, a.split_to))))
    return out
