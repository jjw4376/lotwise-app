"""기기 저장 구조(D19) 테스트: 원장은 테스트(=기기)가 들고 있고, 서버는 계산만 한다.

DB API로 확인한 기대값(CALCULATION_RULES)이 계산 전용 API에서도 그대로 나와야 한다.
"""
import json
from decimal import Decimal

import pytest
from fastapi.testclient import TestClient

from lotwise.api import app
from lotwise.models import load_trades_csv

from .sample_pdf import SOXL_ROWS, make_pdf
from .test_api import close
from .test_soxl_expected import FIXTURE


@pytest.fixture
def api():
    with TestClient(app) as c:
        yield c


def empty(asset_id=1, ticker="SOXL"):
    return {"asset": {"id": asset_id, "ticker": ticker, "name": ticker}, "trades": []}


def add(api, ledger, **trade):
    r = api.post("/calc/trades", json={"ledger": ledger, "trade": trade})
    assert r.status_code == 200, r.text
    return r.json()["ledger"]


def trade_body(t, **extra):
    return {"side": t.side.value, "settle_date": t.settle_date.isoformat(), "quantity": int(t.quantity),
            "settled_krw": str(t.settled_krw), "gross_krw": str(t.gross_krw), "fee_krw": str(t.fee_krw),
            "tax_krw": str(t.tax_krw), "fx_rate": str(t.fx_rate), "source": "toss_pdf", **extra}


def soxl_ledger(api):
    """SOXL 14건. 5/12 매도 6주는 5/11 결제 6주 매수분으로 지정 (DB API 테스트와 같은 조건)."""
    led = empty()
    for t in load_trades_csv(FIXTURE):
        extra = {}
        if t.side.value == "SELL" and t.settle_date.isoformat() == "2026-05-12":
            six = next(x for x in led["trades"] if x["side"] == "BUY" and x["quantity"] == 6)
            extra = {"lot_picks": [{"lot_id": six["id"], "quantity": 6}]}
        led = add(api, led, **trade_body(t, **extra))
    return led


def view(api, ledger, price=None):
    body = {"ledger": ledger}
    if price:
        body["price_krw"] = price
    r = api.post("/calc/view", json=body)
    assert r.status_code == 200, r.text
    return r.json()


def test_server_reproduces_expected_values(api):
    led = soxl_ledger(api)
    assert len(led["trades"]) == 14
    v = view(api, led, "60000")
    s = v["summary"]
    assert s["held_qty"] == 11
    assert close(s["average_unit_cost_krw"], "57881.76")
    assert close(s["specific"]["realized_by_year"]["2026"], "28580")
    assert close(s["moving_average"]["realized_by_year"]["2026"], "-48440.59")
    assert close(s["fifo"]["realized_by_year"]["2026"], "-146600")
    b = s["lot_breakdown"]
    assert (b["gain_count"], b["loss_count"]) == (3, 6)
    sale = [t for t in v["trades"] if t["settle_date"] == "2026-05-12"][0]
    assert close(sale["realized_krw"], "29420")
    # 매수분 id는 매수 거래 id와 같다
    buy_ids = {t["id"] for t in led["trades"] if t["side"] == "BUY"}
    assert {l["id"] for l in s["lots"]} <= buy_ids


def test_현재가가_없어도_원가와_실현손익은_나온다(api):
    """현재가는 평가손익에만 쓴다. 원가·실현손익·매수분 단가는 현재가 없이도 같은 값이어야 한다 (0.7.0 화면이 먼저 보여준다)."""
    led = soxl_ledger(api)
    without = view(api, led)["summary"]
    with_price = view(api, led, "60000")["summary"]

    assert without["price_krw"] is None
    assert without["lot_breakdown"] is None
    assert without["held_qty"] == with_price["held_qty"] == 11
    assert without["average_unit_cost_krw"] == with_price["average_unit_cost_krw"]
    for method in ("specific", "moving_average", "fifo"):
        a, b = without[method], with_price[method]
        assert a["unrealized_krw"] is None
        assert b["unrealized_krw"] is not None
        assert a["realized_total_krw"] == b["realized_total_krw"]
        assert a["realized_by_year"] == b["realized_by_year"]
        assert a["remaining_cost_krw"] == b["remaining_cost_krw"]
    assert close(without["moving_average"]["realized_by_year"]["2026"], "-48440.59")
    # 평균단가 기준 보유 원가 = 평균단가 × 보유 수량 (반올림 전 값끼리라 1원 안쪽으로 맞는다)
    assert abs(Decimal(without["moving_average"]["remaining_cost_krw"]) - Decimal("57881.76") * 11) < 1
    for lot in without["lots"]:
        assert lot["unit_cost_krw"] is not None
        assert lot["unrealized_krw"] is None and lot["state"] is None


def test_server_keeps_nothing(api):
    """같은 원장을 보내면 같은 결과, 빈 원장을 보내면 빈 결과. 서버에 남은 것이 없다."""
    led = soxl_ledger(api)
    assert view(api, led)["summary"]["held_qty"] == 11
    assert view(api, empty())["summary"]["held_qty"] == 0


def test_oversell_rejected_and_ledger_unchanged(api):
    led = add(api, empty(), side="BUY", settle_date="2026-01-02", quantity=2, settled_krw="200000")
    r = api.post("/calc/trades", json={"ledger": led, "trade": {
        "side": "SELL", "settle_date": "2026-01-03", "quantity": 3, "settled_krw": "300000"}})
    assert r.status_code == 409


def test_cancel_keeps_record(api):
    led = add(api, empty(), side="BUY", settle_date="2026-01-02", quantity=2, settled_krw="200000")
    led = add(api, led, side="SELL", settle_date="2026-01-05", quantity=1, settled_krw="150000")
    buy_id, sell_id = led["trades"][0]["id"], led["trades"][1]["id"]

    r = api.post("/calc/cancel", json={"ledger": led, "trade_id": buy_id})
    assert r.status_code == 409  # 매도에 쓰인 매수는 매도를 먼저 취소해야 한다

    led = api.post("/calc/cancel", json={"ledger": led, "trade_id": sell_id}).json()["ledger"]
    assert [t["status"] for t in led["trades"]] == ["active", "cancelled"]
    assert view(api, led)["summary"]["held_qty"] == 2
    assert api.post("/calc/cancel", json={"ledger": led, "trade_id": 99}).status_code == 404


def test_tampered_ledger_rejected(api):
    led = add(api, empty(), side="BUY", settle_date="2026-01-02", quantity=2, settled_krw="200000")
    bad = json.loads(json.dumps(led))
    bad["trades"].append({"id": 9, "side": "SELL", "settle_date": "2026-01-03", "quantity": 5,
                          "settled_krw": "500000", "picks": [{"buy_id": led["trades"][0]["id"], "quantity": 5}]})
    r = api.post("/calc/view", json={"ledger": bad})
    assert r.status_code == 400 and "많이 팔았" in r.json()["detail"]

    missing = json.loads(json.dumps(led))
    missing["trades"].append({"id": 9, "side": "SELL", "settle_date": "2026-01-03", "quantity": 1,
                              "settled_krw": "100000", "picks": [{"buy_id": 77, "quantity": 1}]})
    assert api.post("/calc/view", json={"ledger": missing}).status_code == 400


def test_simulate_does_not_change_ledger(api):
    led = soxl_ledger(api)
    r = api.post("/calc/simulate", json={"ledger": led, "simulate": {"quantity": 1, "price_krw": "60000"}})
    assert r.status_code == 200, r.text
    assert r.json()["held_qty_after"] == 10


def test_tax_report_across_devices_ledgers_with_same_trade_ids(api):
    """종목마다 거래 번호가 1부터 시작해도 합산이 맞아야 한다."""
    a = add(api, empty(1, "AAA"), side="BUY", settle_date="2026-01-02", quantity=1, settled_krw="1000000")
    a = add(api, a, side="SELL", settle_date="2026-01-10", quantity=1, settled_krw="3550000")
    b = add(api, empty(2, "BBB"), side="BUY", settle_date="2026-02-01", quantity=10, settled_krw="1000000")
    assert a["trades"][0]["id"] == b["trades"][0]["id"] == 1
    r = api.post("/calc/tax/2026", json={"ledgers": [a, b], "method": "moving_average", "prices": {"2": "90000"}})
    assert r.status_code == 200, r.text
    rep = r.json()
    assert close(rep["total_gain_krw"], "2550000")
    assert rep["plans"][0]["ticker"] == "BBB" and rep["plans"][0]["quantity"] == 5


def test_import_preview_and_apply(api):
    led = empty()
    files = {"file": ("s.pdf", make_pdf(SOXL_ROWS), "application/pdf")}
    r = api.post("/calc/import/preview", files=files, data={"ledger": json.dumps(led)})
    assert r.status_code == 200, r.text
    p = r.json()
    assert p["new_count"] == 3
    done = api.post("/calc/import", json={"ledger": led, "rows": p["rows"], "allocation": "latest_first",
                                          "isin": p["isin"]}).json()
    assert done["result"]["added"] == 3
    led = done["ledger"]
    assert led["asset"]["isin"] == "US25459W4583"
    sale = [t for t in view(api, led)["trades"] if t["side"] == "SELL"][0]
    assert close(sale["realized_krw"], "29420")

    again = api.post("/calc/import/preview", files=files, data={"ledger": json.dumps(led)}).json()
    assert again["new_count"] == 0 and again["duplicate_count"] == 3


def test_asset_check(api):
    assert api.post("/calc/asset", json={"ticker": " soxl ", "name": "반도체"}).json()["ticker"] == "SOXL"
    assert api.post("/calc/asset", json={"ticker": "삼성", "name": "x"}).status_code == 422


def test_money_values_are_exact_strings(api):
    led = add(api, empty(), side="BUY", settle_date="2026-01-02", quantity=3, settled_krw="1000")
    assert Decimal(led["trades"][0]["settled_krw"]) == Decimal("1000")


def test_직접_입력_결제일이_일주일_넘게_미래면_막는다(api):
    from datetime import timedelta
    from lotwise.models import today_kst
    led = {"asset": {"id": 1, "ticker": "SOXL", "name": "SOXL"}, "trades": []}
    far = (today_kst() + timedelta(days=8)).isoformat()
    near = (today_kst() + timedelta(days=2)).isoformat()
    r = api.post("/calc/trades", json={"ledger": led, "trade": {"side": "BUY", "settle_date": far, "quantity": 1, "settled_krw": "1000"}})
    assert r.status_code == 400
    assert "일주일" in r.json()["detail"]
    r = api.post("/calc/trades", json={"ledger": led, "trade": {"side": "BUY", "settle_date": near, "quantity": 1, "settled_krw": "1000"}})
    assert r.status_code == 200


def test_수수료가_음수면_받지_않는다(api):
    led = {"asset": {"id": 1, "ticker": "SOXL", "name": "SOXL"}, "trades": []}
    r = api.post("/calc/trades", json={"ledger": led, "trade": {"side": "BUY", "settle_date": "2026-06-01", "quantity": 1, "settled_krw": "1000", "fee_krw": "-5"}})
    assert r.status_code == 422
