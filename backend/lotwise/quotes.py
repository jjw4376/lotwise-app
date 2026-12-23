"""시세 연동 자리. 기본은 꺼져 있고, 현재가는 사용자가 직접 입력한다.

공개 서비스에서 시세를 보여주려면 이용 허가(재배포 허용)가 있는 공급원이 필요하다.
허가된 공급원이 정해지면 Provider를 하나 구현해 PROVIDERS에 등록하고
환경변수 LOTWISE_QUOTE_PROVIDER=<이름> 으로 켠다. 화면은 /quotes/status를 보고 자동으로 따라온다.

Provider가 돌려줘야 하는 것: 달러 가격, 전일 종가, 시각, 장 상태, 통화.
원/달러 환율은 FX_SYMBOL로 같은 Provider에서 받는다.
"""
from __future__ import annotations

import os
import re
import threading
import time
from collections.abc import Callable
from dataclasses import dataclass
from datetime import datetime
from decimal import Decimal
from typing import Protocol

SYMBOL = re.compile(r"^[A-Z0-9.\-]{1,15}$")
FX_SYMBOL = "USDKRW"
CACHE_SECONDS = 20


class QuoteError(Exception):
    pass


@dataclass(frozen=True)
class RawQuote:
    symbol: str
    price: Decimal
    previous_close: Decimal | None
    as_of: datetime
    market_state: str  # PRE / REGULAR / POST / CLOSED
    currency: str


class Provider(Protocol):
    name: str

    def fetch(self, symbol: str) -> RawQuote: ...


# 이용 허가가 확인된 공급원만 여기에 등록한다. 지금은 비어 있다.
PROVIDERS: dict[str, Callable[[], Provider]] = {}


@dataclass(frozen=True)
class Quote:
    symbol: str
    price_usd: Decimal
    previous_close_usd: Decimal | None
    change_pct: Decimal | None
    fx_rate: Decimal
    price_krw: Decimal
    as_of: datetime
    market_state: str
    source: str


class QuoteService:
    """같은 종목은 CACHE_SECONDS 동안 재사용해 공급원 호출 횟수 제한을 지킨다."""

    def __init__(self, provider: Provider, ttl: float = CACHE_SECONDS):
        self.provider = provider
        self.ttl = ttl
        self._cache: dict[str, tuple[float, RawQuote]] = {}
        self._lock = threading.Lock()

    def _raw(self, symbol: str) -> RawQuote:
        now = time.monotonic()
        with self._lock:
            hit = self._cache.get(symbol)
            if hit and now - hit[0] < self.ttl:
                return hit[1]
        q = self.provider.fetch(symbol)
        with self._lock:
            self._cache[symbol] = (time.monotonic(), q)
        return q

    def quote(self, symbol: str) -> Quote:
        symbol = symbol.strip().upper()
        if not SYMBOL.match(symbol):
            raise QuoteError("티커 형식이 올바르지 않습니다")
        stock = self._raw(symbol)
        if stock.currency != "USD":
            raise QuoteError(f"{symbol}는 달러 종목이 아닙니다 ({stock.currency})")
        fx = self._raw(FX_SYMBOL).price
        change = None
        if stock.previous_close:
            change = (stock.price - stock.previous_close) / stock.previous_close * 100
        return Quote(
            symbol=symbol,
            price_usd=stock.price,
            previous_close_usd=stock.previous_close,
            change_pct=None if change is None else change.quantize(Decimal("0.01")),
            fx_rate=fx.quantize(Decimal("0.01")),
            price_krw=(stock.price * fx).quantize(Decimal("1")),
            as_of=stock.as_of,
            market_state=stock.market_state,
            source=self.provider.name,
        )


_service: QuoteService | None = None


def provider_name() -> str | None:
    name = os.environ.get("LOTWISE_QUOTE_PROVIDER", "").strip().lower()
    return name if name in PROVIDERS else None


def get_service() -> QuoteService | None:
    """설정된 공급원이 없으면 None (시세 기능 꺼짐)."""
    global _service
    name = provider_name()
    if name is None:
        return None
    if _service is None or _service.provider.name != name:
        _service = QuoteService(PROVIDERS[name]())
    return _service
