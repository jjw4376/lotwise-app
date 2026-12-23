"""세금 리포트 테스트: 공제 250만 원, 방식(이동평균/선입선출)별 계획."""
from datetime import date
from decimal import Decimal

from lotwise.models import today_kst

from .test_api import client, close, load_soxl, soxl  # noqa: F401  (pytest fixture 재사용)

THIS_YEAR = today_kst().year


def d(month: int, day: int) -> str:
    return date(THIS_YEAR, month, day).isoformat()


def add_asset(client, ticker):
    return client.post("/assets", json={"ticker": ticker, "name": ticker}).json()["id"]


def trade(client, asset_id, side, when, qty, settled):
    r = client.post(f"/assets/{asset_id}/trades", json={
        "side": side, "settle_date": when, "quantity": qty, "settled_krw": str(settled)})
    assert r.status_code == 201, r.text


def report(client, year=THIS_YEAR, **body):
    r = client.post(f"/tax/{year}/report", json=body)
    assert r.status_code == 200, r.text
    return r.json()


def realized_255(client):
    """올해 다른 종목에서 255만 원 이익 실현."""
    a = add_asset(client, "AAA")
    trade(client, a, "BUY", d(1, 2), 1, 1_000_000)
    trade(client, a, "SELL", d(1, 10), 1, 3_550_000)
    return a


def test_soxl_year_totals_by_method(client, soxl):  # noqa: F811
    load_soxl(client, soxl, may_pick_six=True)
    ma = report(client, year=2026, method="moving_average")
    fifo = report(client, year=2026, method="fifo")
    assert close(ma["total_gain_krw"], "-48440.59")
    assert close(fifo["total_gain_krw"], "-146600")
    assert Decimal(ma["estimated_tax_krw"]) == 0
    assert ma["rows"][0]["held_qty"] == 11


def test_excess_255_offset_by_selling_losing_shares(client):
    """사용자 사례: 연 255만 원 수익 + 손실 종목 → 몇 주 팔면 공제 안으로 들어오나."""
    realized_255(client)
    b = add_asset(client, "BBB")
    trade(client, b, "BUY", d(2, 1), 10, 1_000_000)  # 평균 10만 원

    r = report(client, method="moving_average", prices={str(b): "90000"})  # 주당 -1만 원
    assert close(r["total_gain_krw"], "2550000")
    assert close(r["estimated_tax_krw"], "11000")  # 5만 원 × 22%
    assert close(r["headroom_krw"], "-50000")

    plan = r["plans"][0]
    assert plan["kind"] == "loss" and plan["ticker"] == "BBB"
    assert plan["quantity"] == 5
    assert close(plan["year_total_after_krw"], "2500000")
    assert Decimal(plan["estimated_tax_after_krw"]) == 0
    assert plan["reaches_deduction"] is True


def test_headroom_lets_gain_be_realized_tax_free(client):
    """반대 경우: 공제가 남았으면 세금 없이 이익을 실현할 수 있는 수량."""
    a = add_asset(client, "AAA")
    trade(client, a, "BUY", d(1, 2), 1, 1_000_000)
    trade(client, a, "SELL", d(1, 10), 1, 2_000_000)  # +100만
    b = add_asset(client, "BBB")
    trade(client, b, "BUY", d(2, 1), 30, 3_000_000)  # 평균 10만 원

    r = report(client, prices={str(b): "200000"})  # 주당 +10만 원
    plan = r["plans"][0]
    assert plan["kind"] == "gain"
    assert plan["quantity"] == 15  # 100만 + 15×10만 = 250만
    assert close(plan["year_total_after_krw"], "2500000")
    assert Decimal(plan["estimated_tax_after_krw"]) == 0


def test_method_changes_the_plan(client):
    """비싸게 1주, 싸게 9주 산 종목: 선입선출이면 손실, 평균단가면 이익으로 잡힌다."""
    realized_255(client)
    b = add_asset(client, "BBB")
    trade(client, b, "BUY", d(2, 1), 1, 150_000)
    trade(client, b, "BUY", d(3, 1), 9, 450_000)  # 평균 6만 원
    prices = {str(b): "100000"}

    fifo = report(client, method="fifo", prices=prices)
    assert fifo["plans"][0]["kind"] == "loss" and fifo["plans"][0]["quantity"] == 1

    ma = report(client, method="moving_average", prices=prices)
    assert ma["plans"] == []  # 평균단가 기준으로는 팔면 이익이 늘어날 뿐


def test_fifo_gain_plan_when_first_share_is_a_loss(client):
    """선입선출에서 비싸게 산 1주가 먼저 빠지면 1주 매도는 손실이지만, 전부 팔면 이익이다."""
    b = add_asset(client, "BBB")
    trade(client, b, "BUY", d(2, 1), 1, 150_000)
    trade(client, b, "BUY", d(3, 1), 9, 450_000)  # 주당 5만 원
    r = report(client, method="fifo", prices={str(b): "100000"})
    plan = r["plans"][0]
    assert plan["kind"] == "gain" and plan["quantity"] == 10
    assert close(plan["sale_gain_krw"], "400000")  # 100만 − 60만


def test_loss_not_enough_reports_full_sale(client):
    realized_255(client)
    trade(client, add_asset(client, "CCC"), "BUY", d(2, 1), 2, 200_000)  # 평균 10만 원
    r = report(client, prices={"2": "99000"})  # 2주 전부 팔아도 -2천 원
    plan = r["plans"][0]
    assert plan["quantity"] == 2 and plan["reaches_deduction"] is False


def test_no_price_no_plan(client):
    realized_255(client)
    trade(client, add_asset(client, "BBB"), "BUY", d(2, 1), 10, 1_000_000)
    assert report(client)["plans"] == []


def test_invalid_method_rejected(client):
    r = client.post(f"/tax/{THIS_YEAR}/report", json={"method": "lifo"})
    assert r.status_code == 422


def test_total_is_rounded_once_at_the_end(client):
    """종목별 손익을 반올림한 뒤 더하면 오차가 쌓인다. 합계는 원래 값으로 더한 뒤 한 번만 반올림."""
    for n, ticker in enumerate(["AAA", "BBB", "CCC"]):
        a = add_asset(client, ticker)
        trade(client, a, "BUY", d(1, 2), 3, 1000)   # 주당 333.333…원
        trade(client, a, "SELL", d(1, 10 + n), 1, 1000)  # 손익 666.666…원
    r = report(client)
    assert [row["realized_krw"] for row in r["rows"]] == ["666.67"] * 3
    assert r["total_gain_krw"] == "2000.00"  # 666.67 × 3 = 2000.01 이 아니라 2000.00


def test_today_uses_korean_date():
    from datetime import datetime
    from lotwise.models import KST, today_kst
    assert today_kst() == datetime.now(KST).date()
