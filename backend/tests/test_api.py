"""API 통합 테스트. SOXL 실제 거래 14건을 API로 넣어 CALCULATION_RULES 기대값을 재현한다."""
from datetime import date
from decimal import Decimal

import pytest
from fastapi.testclient import TestClient
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from lotwise.api import app
from lotwise.db import get_session, make_engine
from lotwise.models import load_trades_csv
from lotwise.orm import Base

from .test_soxl_expected import FIXTURE

TOL = Decimal(50)


def close(actual, expected) -> bool:
    return abs(Decimal(str(actual)) - Decimal(str(expected))) <= TOL


@pytest.fixture
def client():
    engine = make_engine("sqlite://", poolclass=StaticPool)
    Base.metadata.create_all(engine)
    Session = sessionmaker(bind=engine, expire_on_commit=False)

    def _session():
        with Session() as s:
            yield s

    app.dependency_overrides[get_session] = _session
    with TestClient(app) as c:
        yield c
    app.dependency_overrides.clear()
    engine.dispose()


@pytest.fixture
def soxl(client):
    return client.post("/assets", json={"ticker": "SOXL", "name": "디렉시온 반도체 3배"}).json()["id"]


def trade_json(t, **extra):
    return {
        "side": t.side.value, "settle_date": t.settle_date.isoformat(), "quantity": int(t.quantity),
        "settled_krw": str(t.settled_krw), "gross_krw": str(t.gross_krw),
        "fee_krw": str(t.fee_krw), "tax_krw": str(t.tax_krw), "fx_rate": str(t.fx_rate),
        "source": "toss_pdf", **extra,
    }


def load_soxl(client, asset_id, may_pick_six=False):
    """14건을 순서대로 기록. 옵션: 5/12 매도에 5/11 결제 6주 LOT 지정."""
    ids = []
    for t in load_trades_csv(FIXTURE):
        extra = {}
        if may_pick_six and t.side.value == "SELL" and t.settle_date == date(2026, 5, 12):
            lots = client.get(f"/assets/{asset_id}/lots").json()
            six = next(l for l in lots if l["original_qty"] == 6 and l["acquired"] == "2026-05-11")
            extra["lot_picks"] = [{"lot_id": six["id"], "quantity": 6}]
        r = client.post(f"/assets/{asset_id}/trades", json=trade_json(t, **extra))
        assert r.status_code == 201, r.text
        ids.append(r.json()["id"])
    return ids


def test_health(client):
    assert client.get("/health").json() == {"status": "ok"}


def test_duplicate_asset_rejected(client, soxl):
    r = client.post("/assets", json={"ticker": "SOXL", "name": "x"})
    assert r.status_code == 409


def test_summary_reproduces_expected_values(client, soxl):
    load_soxl(client, soxl, may_pick_six=True)
    s = client.get(f"/assets/{soxl}/summary").json()

    assert s["held_qty"] == 11
    assert close(s["average_unit_cost_krw"], "57881.76")
    # 연간 실현손익: LOT 지정(3월 -840 + 5월 +29,420), 이동평균, 선입선출
    assert close(s["specific"]["realized_by_year"]["2026"], "28580")
    assert close(s["moving_average"]["realized_by_year"]["2026"], "-48440.59")
    assert close(s["fifo"]["realized_by_year"]["2026"], "-146600")
    assert close(s["moving_average"]["remaining_cost_krw"], "636699.41")
    assert "참고용" in s["note"]


def test_specific_lot_sale_realized(client, soxl):
    ids = load_soxl(client, soxl, may_pick_six=True)
    trades = client.get(f"/assets/{soxl}/trades").json()
    may_sale = next(t for t in trades if t["id"] == ids[-1])
    assert close(may_sale["realized_krw"], "29420")
    assert len(may_sale["disposals"]) == 1


def test_default_sell_uses_fifo(client, soxl):
    ids = load_soxl(client, soxl)
    trades = client.get(f"/assets/{soxl}/trades").json()
    may_sale = next(t for t in trades if t["id"] == ids[-1])
    assert close(may_sale["realized_krw"], "-145760")


def test_lots_show_state_with_price(client, soxl):
    load_soxl(client, soxl, may_pick_six=True)
    lots = client.get(f"/assets/{soxl}/lots", params={"price_krw": 60000}).json()
    assert sum(l["remaining_qty"] for l in lots) == 11
    states = {l["state"] for l in lots}
    assert states == {"양전", "음전"}  # 같은 종목 안에 양전·음전 LOT이 함께 있다


def test_oversell_is_rejected_and_nothing_written(client, soxl):
    client.post(f"/assets/{soxl}/trades", json={
        "side": "BUY", "settle_date": "2026-01-02", "quantity": 1, "settled_krw": "1000"})
    r = client.post(f"/assets/{soxl}/trades", json={
        "side": "SELL", "settle_date": "2026-01-03", "quantity": 2, "settled_krw": "2000"})
    assert r.status_code == 409
    assert len(client.get(f"/assets/{soxl}/trades").json()) == 1


def test_sell_cannot_use_lot_bought_later(client, soxl):
    client.post(f"/assets/{soxl}/trades", json={
        "side": "BUY", "settle_date": "2026-03-01", "quantity": 1, "settled_krw": "1000"})
    r = client.post(f"/assets/{soxl}/trades", json={
        "side": "SELL", "settle_date": "2026-02-01", "quantity": 1, "settled_krw": "900"})
    assert r.status_code == 409


def test_cancel_sell_restores_lot_and_buy_guard(client, soxl):
    ids = load_soxl(client, soxl, may_pick_six=True)
    lots = client.get(f"/assets/{soxl}/lots").json()
    six_buy_tx = ids[-2]

    # 매도에 쓰인 매수는 먼저 취소할 수 없다
    assert client.post(f"/trades/{six_buy_tx}/cancel").status_code == 409

    # 매도를 취소하면 LOT 수량이 복원된다
    r = client.post(f"/trades/{ids[-1]}/cancel")
    assert r.status_code == 200 and r.json()["status"] == "cancelled"
    assert sum(l["remaining_qty"] for l in client.get(f"/assets/{soxl}/lots").json()) == 17
    assert client.post(f"/trades/{ids[-1]}/cancel").status_code == 409  # 두 번 취소 불가

    # 이제 매수도 취소 가능
    assert client.post(f"/trades/{six_buy_tx}/cancel").status_code == 200
    assert client.get(f"/assets/{soxl}/summary").json()["held_qty"] == 11
    history = client.get(f"/assets/{soxl}/trades", params={"include_cancelled": True}).json()
    assert len(history) == 14  # 원장은 지우지 않는다
    assert len(lots) > 0


def test_simulation_does_not_write(client, soxl):
    """5/12 매도 직전 상태에서 같은 매도를 시뮬레이션하면 세 관점 값이 실제와 같다."""
    ids = load_soxl(client, soxl, may_pick_six=True)
    client.post(f"/trades/{ids[-1]}/cancel")
    lots = client.get(f"/assets/{soxl}/lots").json()
    six = next(l for l in lots if l["original_qty"] == 6 and l["acquired"] == "2026-05-11")

    # 예시 원장 5/12 매도: 거래대금 300,000 = 6주 × 50,000, 수수료 300, 제세금 10
    body = {
        "quantity": 6, "price_krw": "50000", "fee_krw": "300", "tax_krw": "10",
        "settle_date": "2026-05-12", "lot_picks": [{"lot_id": six["id"], "quantity": 6}],
    }
    before = client.get(f"/assets/{soxl}/trades").json()
    r = client.post(f"/assets/{soxl}/simulate-sell", json=body)
    assert r.status_code == 200, r.text
    sim = r.json()

    assert close(sim["proceeds_krw"], "299690")
    assert close(sim["specific_gain_krw"], "29420")
    assert close(sim["moving_average"]["sale_gain_krw"], "-47600.59")
    assert close(sim["fifo"]["sale_gain_krw"], "-145760")
    assert sim["held_qty_after"] == 11
    assert Decimal(sim["moving_average"]["estimated_tax_after_krw"]) == 0
    assert client.get(f"/assets/{soxl}/trades").json() == before  # 원장 변화 없음


def test_simulation_rejects_oversell(client, soxl):
    client.post(f"/assets/{soxl}/trades", json={
        "side": "BUY", "settle_date": "2026-01-02", "quantity": 1, "settled_krw": "1000"})
    r = client.post(f"/assets/{soxl}/simulate-sell", json={
        "quantity": 3, "price_krw": "1200", "settle_date": "2026-01-05"})
    assert r.status_code == 409


def test_buy_with_lot_picks_is_rejected(client, soxl):
    r = client.post(f"/assets/{soxl}/trades", json={
        "side": "BUY", "settle_date": "2026-01-02", "quantity": 1, "settled_krw": "1000",
        "lot_picks": [{"lot_id": 1, "quantity": 1}]})
    assert r.status_code == 400


def test_root_redirects_to_docs(client):
    r = client.get("/", follow_redirects=False)
    assert r.status_code == 307 and r.headers["location"] == "/docs"


def test_rename_asset_and_ticker_conflict(client, soxl):
    r = client.patch(f"/assets/{soxl}", json={"name": "반도체 3배", "ticker": " soxl "})
    assert r.status_code == 200 and r.json()["name"] == "반도체 3배" and r.json()["ticker"] == "SOXL"
    other = client.post("/assets", json={"ticker": "tqqq", "name": "나스닥 3배"}).json()
    assert other["ticker"] == "TQQQ"
    assert client.patch(f"/assets/{other['id']}", json={"ticker": "SOXL"}).status_code == 409
    assert client.patch(f"/assets/{soxl}", json={"ticker": "bad ticker!"}).status_code == 422


def test_delete_asset_removes_everything(client, soxl):
    load_soxl(client, soxl, may_pick_six=True)
    keep = client.post("/assets", json={"ticker": "TQQQ", "name": "나스닥 3배"}).json()["id"]
    client.post(f"/assets/{keep}/trades", json={
        "side": "BUY", "settle_date": "2026-01-02", "quantity": 1, "settled_krw": "1000"})

    assert client.delete(f"/assets/{soxl}").status_code == 204
    assert [a["ticker"] for a in client.get("/assets").json()] == ["TQQQ"]
    assert client.get(f"/assets/{soxl}/summary").status_code == 404
    assert len(client.get(f"/assets/{keep}/trades").json()) == 1  # 다른 종목은 그대로
    # 같은 티커로 다시 만들면 빈 종목으로 시작
    again = client.post("/assets", json={"ticker": "SOXL", "name": "x"}).json()["id"]
    assert client.get(f"/assets/{again}/trades").json() == []


def test_lot_breakdown_for_summary_card(client, soxl):
    """핵심 요약 카드: 현재가 60,000원에서 이익인 매수분 3개, 손실인 매수분 6개."""
    load_soxl(client, soxl, may_pick_six=True)
    s = client.get(f"/assets/{soxl}/summary", params={"price_krw": "60000"}).json()
    b = s["lot_breakdown"]
    assert (b["gain_count"], b["loss_count"]) == (3, 6)
    assert close(b["gain_krw"], "31790")
    assert close(b["loss_krw"], "-85510")
    assert client.get(f"/assets/{soxl}/summary").json()["lot_breakdown"] is None
