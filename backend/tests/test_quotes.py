"""시세 연동 자리: 기본은 꺼짐. 공급원을 끼우면 원화 환산·캐시가 동작하는지 가짜 공급원으로 확인."""
from datetime import datetime, timezone
from decimal import Decimal

import pytest

from lotwise import quotes
from lotwise.api import app, get_quotes

from .test_api import client  # noqa: F401

NOW = datetime(2026, 11, 13, 4, 30, tzinfo=timezone.utc)


class FakeProvider:
    name = "fake"

    def __init__(self):
        self.calls = []
        self.table = {
            "SOXL": quotes.RawQuote("SOXL", Decimal("60.00"), Decimal("50.00"), NOW, "REGULAR", "USD"),
            "USDKRW": quotes.RawQuote("USDKRW", Decimal("1000"), None, NOW, "REGULAR", "KRW"),
            "SAMSUNG": quotes.RawQuote("SAMSUNG", Decimal("70000"), None, NOW, "REGULAR", "KRW"),
        }

    def fetch(self, symbol):
        self.calls.append(symbol)
        if symbol not in self.table:
            raise quotes.QuoteError(f"{symbol} 시세를 찾을 수 없습니다. 티커를 확인하세요")
        return self.table[symbol]


@pytest.fixture
def svc():
    return quotes.QuoteService(FakeProvider())


def test_off_by_default(client, monkeypatch):  # noqa: F811
    monkeypatch.delenv("LOTWISE_QUOTE_PROVIDER", raising=False)
    assert quotes.get_service() is None
    assert client.get("/quotes/status").json() == {"enabled": False, "source": None}
    r = client.get("/quotes", params={"symbols": "SOXL"})
    assert r.status_code == 400 and "직접 입력" in r.json()["detail"]


def test_unknown_provider_name_stays_off(monkeypatch):
    monkeypatch.setenv("LOTWISE_QUOTE_PROVIDER", "unknown")  # 등록되지 않은 이름은 무시
    assert quotes.get_service() is None


def test_quote_in_krw(svc):
    q = svc.quote(" soxl ")
    assert q.price_krw == Decimal("60000")  # 60.00 × 1000
    assert q.fx_rate == Decimal("1000.00")
    assert q.change_pct == Decimal("20.00")


def test_cache_and_validation(svc):
    svc.quote("SOXL")
    svc.quote("SOXL")
    assert svc.provider.calls.count("SOXL") == 1
    with pytest.raises(quotes.QuoteError, match="형식"):
        svc.quote("../etc")
    with pytest.raises(quotes.QuoteError, match="달러"):
        svc.quote("SAMSUNG")


def test_endpoint_with_provider(client, svc):  # noqa: F811
    app.dependency_overrides[get_quotes] = lambda: svc
    assert client.get("/quotes/status").json() == {"enabled": True, "source": "fake"}
    body = client.get("/quotes", params={"symbols": "SOXL, nope ,SOXL"}).json()
    assert [b["symbol"] for b in body] == ["SOXL", "NOPE"]
    assert body[0]["ok"] and body[0]["price_krw"] == "60000"
    assert not body[1]["ok"] and "티커" in body[1]["error"]
