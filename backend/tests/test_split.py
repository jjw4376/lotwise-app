"""주식 분할·병합 (CALCULATION_RULES 8절). 계산 전용 API로 기기 원장을 주고받으며 확인한다."""
from decimal import Decimal

import pytest

from lotwise.engine import run_lot_method, run_moving_average, split_quantities
from lotwise.models import Side, Trade

from .test_api import close
from .test_calc import add, api, empty  # noqa: F401  (api는 pytest fixture)

D = Decimal


def view(api, led, price=None):
    body = {"ledger": led}
    if price is not None:
        body["price_krw"] = str(price)
    r = api.post("/calc/view", json=body)
    assert r.status_code == 200, r.text
    return r.json()


def buy(api, led, day, qty, krw):
    return add(api, led, side="BUY", settle_date=day, quantity=qty, settled_krw=str(krw))


def split(api, led, day, frm, to, **extra):
    return add(api, led, side="SPLIT", settle_date=day, split_from=frm, split_to=to, **extra)


def example_8_1(api):
    """CALCULATION_RULES 8-1."""
    led = buy(api, empty(), "2026-01-05", 10, 1_000_000)
    led = buy(api, led, "2026-02-02", 20, 1_500_000)
    a = led["trades"][0]["id"]
    led = add(api, led, side="SELL", settle_date="2026-03-02", quantity=5, settled_krw="600000",
              lot_picks=[{"lot_id": a, "quantity": 5}])
    led = split(api, led, "2026-04-01", 10, 1)
    led = add(api, led, side="SELL", settle_date="2026-05-04", quantity=0.5, settled_krw="450000")
    return led


def test_reverse_split_expected_values(api):
    led = example_8_1(api)
    out = view(api, led)
    s, trades = out["summary"], out["trades"]

    sp = next(t for t in trades if t["side"] == "SPLIT")
    assert (sp["held_before"], sp["held_after"]) == (25, 2.5)
    assert (sp["split_from"], sp["split_to"], sp["quantity"]) == (10, 1, 0)

    assert s["held_qty"] == 2
    [b] = s["lots"]
    assert (b["remaining_qty"], b["original_qty"]) == (2, 2)
    assert close(b["unit_cost_krw"], "750000") and close(b["cost_krw"], "1500000")

    last = trades[-1]
    assert last["quantity"] == 0.5 and close(last["realized_krw"], "-50000")
    assert last["disposals"][0]["quantity"] == 0.5

    assert close(s["specific"]["realized_total_krw"], "50000")
    assert close(s["moving_average"]["realized_total_krw"], "216666.67")
    assert close(s["fifo"]["realized_total_krw"], "50000")
    assert close(s["moving_average"]["remaining_cost_krw"], "1666666.67")
    assert close(s["average_unit_cost_krw"], "833333.33")


def test_lot_state_right_after_split(api):
    led = example_8_1(api)
    before_cash = {**led, "trades": led["trades"][:-1]}
    s = view(api, before_cash)["summary"]
    a, b = s["lots"]
    assert (a["remaining_qty"], a["original_qty"]) == (0.5, 1)
    assert close(a["unit_cost_krw"], "1000000")
    assert (b["remaining_qty"], b["original_qty"]) == (2, 2)
    assert s["held_qty"] == 2.5
    assert close(s["average_unit_cost_krw"], "833333.33")


def test_ledger_round_trip_keeps_split(api):
    """기기에 저장되는 원장: 분할은 SPLIT 거래, 매도 배분은 그날 단위 수량."""
    led = example_8_1(api)
    sp = next(t for t in led["trades"] if t["side"] == "SPLIT")
    assert sp["split_from"] == 10 and sp["split_to"] == 1 and sp["picks"] == []
    sell1 = led["trades"][2]
    assert sell1["picks"] == [{"buy_id": led["trades"][0]["id"], "quantity": 5}]
    # 다시 불러와도 같은 결과
    assert view(api, led)["summary"]["held_qty"] == 2


def test_split_quantities_sum_matches_total():
    """8-2: 10주 + 20주를 3:1 병합 → 3.333333 + 6.666667 = 10."""
    assert split_quantities([D(10), D(20)], (3, 1)) == [D("3.333333"), D("6.666667")]
    qs = split_quantities([D(7), D(5), D(1)], (3, 1))
    assert sum(qs) == D("4.333333")


def test_engine_split_lot_and_moving_average_agree():
    t = [Trade(__import__("datetime").date(2026, 1, 1), Side.BUY, D(10), D(0), D(100), D(100)),
         Trade(__import__("datetime").date(2026, 1, 2), Side.BUY, D(20), D(0), D(200), D(200)),
         Trade(__import__("datetime").date(2026, 1, 3), Side.SPLIT, D(0), D(0), D(0), D(0),
               split_from=3, split_to=1)]
    ledger, _ = run_lot_method(t)
    qty, cost, _ = run_moving_average(t)
    assert ledger.held_qty == qty == D(10)
    assert ledger.held_cost == cost == D(300)
    # 다 팔 수 있다
    sell = Trade(__import__("datetime").date(2026, 1, 4), Side.SELL, D(10), D(0), D(330), D(330))
    run_lot_method(t + [sell])
    run_moving_average(t + [sell])


def test_forward_split_halves_unit_cost(api):
    led = buy(api, empty(), "2026-01-05", 3, 300_000)
    led = split(api, led, "2026-02-02", 1, 2)
    s = view(api, led, price=60_000)["summary"]
    [lot] = s["lots"]
    assert (lot["remaining_qty"], lot["original_qty"]) == (6, 6)
    assert close(lot["unit_cost_krw"], "50000")
    assert close(lot["unrealized_krw"], "60000")  # (60,000 − 50,000) × 6


def test_same_day_trade_settles_before_split(api):
    """효력 발생일에 결제된 매수는 바뀌기 전 수량이다 (나중에 기록해도)."""
    led = buy(api, empty(), "2026-01-05", 10, 1_000_000)
    led = split(api, led, "2026-02-02", 10, 1)
    led = buy(api, led, "2026-02-02", 10, 1_000_000)  # 같은 날 결제 → 병합 대상
    led = buy(api, led, "2026-02-03", 1, 1_000_000)   # 다음 날 결제 → 병합 뒤 단위
    s = view(api, led)["summary"]
    assert [l["remaining_qty"] for l in s["lots"]] == [1, 1, 1]
    assert s["held_qty"] == 3


def test_split_applied_after_later_trades(api):
    """병합 뒤 거래를 먼저 기록하고 병합을 나중에 넣어도 된다."""
    led = buy(api, empty(), "2026-01-05", 30, 3_000_000)
    led = add(api, led, side="SELL", settle_date="2026-03-02", quantity=1, settled_krw="1200000")  # 병합 뒤 1주
    led = split(api, led, "2026-02-02", 10, 1)
    s = view(api, led)["summary"]
    assert s["held_qty"] == 2
    sell = next(t for t in view(api, led)["trades"] if t["side"] == "SELL")
    assert close(sell["realized_krw"], "200000")  # 1주 원가 1,000,000


def test_split_rejected_when_later_sale_no_longer_fits(api):
    led = buy(api, empty(), "2026-01-05", 30, 3_000_000)
    led = add(api, led, side="SELL", settle_date="2026-03-02", quantity=10, settled_krw="1200000")
    r = api.post("/calc/trades", json={"ledger": led, "trade": {
        "side": "SPLIT", "settle_date": "2026-02-02", "split_from": 10, "split_to": 1}})
    assert r.status_code == 409 and "많이 팔" in r.json()["detail"]


def test_cancel_split_restores_and_guards(api):
    led = buy(api, empty(), "2026-01-05", 30, 3_000_000)
    led = split(api, led, "2026-02-02", 10, 1)
    sid = led["trades"][-1]["id"]
    r = api.post("/calc/cancel", json={"ledger": led, "trade_id": sid})
    assert r.status_code == 200
    assert view(api, r.json()["ledger"])["summary"]["held_qty"] == 30

    # 병합 뒤 3주를 모두 판 기록이 있으면 병합만 취소할 수 없다... 30주가 되니 오히려 맞는다.
    # 반대로 분할(1→2) 뒤 판 수량이 분할 전 보유보다 많으면 취소할 수 없다.
    led = buy(api, empty(), "2026-01-05", 3, 300_000)
    led = split(api, led, "2026-02-02", 1, 2)
    sid = led["trades"][-1]["id"]
    led = add(api, led, side="SELL", settle_date="2026-03-02", quantity=5, settled_krw="400000")
    r = api.post("/calc/cancel", json={"ledger": led, "trade_id": sid})
    assert r.status_code == 409


def test_split_validation(api):
    led = buy(api, empty(), "2026-02-05", 10, 1_000_000)

    def post(**trade):
        return api.post("/calc/trades", json={"ledger": led, "trade": trade})

    assert post(side="SPLIT", settle_date="2026-02-02", split_from=10, split_to=1).status_code == 400  # 그 전 매수 없음
    assert post(side="SPLIT", settle_date="2026-03-02", split_from=10, split_to=10).status_code == 422
    assert post(side="SPLIT", settle_date="2026-03-02", split_from=10).status_code == 422
    assert post(side="SPLIT", settle_date="2026-03-02", split_from=10, split_to=1, quantity=3).status_code == 422
    assert post(side="SPLIT", settle_date="2026-03-02", split_from=1001, split_to=1).status_code == 422
    assert post(side="BUY", settle_date="2026-03-02", quantity=1, settled_krw="1", split_from=2).status_code == 422
    assert post(side="BUY", settle_date="2026-03-02", quantity=0.0000001, settled_krw="1").status_code == 422

    led2 = split(api, led, "2026-03-02", 10, 1)
    r = api.post("/calc/trades", json={"ledger": led2, "trade": {
        "side": "SPLIT", "settle_date": "2026-03-02", "split_from": 2, "split_to": 1}})
    assert r.status_code == 409  # 같은 날 두 번


def test_action_id_recorded_once(api):
    led = buy(api, empty(), "2026-01-05", 10, 1_000_000)
    led = split(api, led, "2026-02-02", 10, 1, action_id="TEST-2026-02-02")
    r = api.post("/calc/trades", json={"ledger": led, "trade": {
        "side": "SPLIT", "settle_date": "2026-02-02", "split_from": 10, "split_to": 1,
        "action_id": "TEST-2026-02-02", "status": "cancelled"}})
    assert r.status_code == 409


def test_declined_split_is_kept_but_ignored(api):
    """안내를 반영하지 않기로 하면 취소 상태 분할로 남고 수량은 그대로다."""
    led = buy(api, empty(), "2026-01-05", 10, 1_000_000)
    led = split(api, led, "2026-02-02", 10, 1, action_id="X", status="cancelled")
    assert led["trades"][-1]["status"] == "cancelled"
    assert view(api, led)["summary"]["held_qty"] == 10


@pytest.mark.parametrize("bad", [
    {"side": "SPLIT", "split_from": 10, "split_to": 1, "quantity": 1},
    {"side": "SPLIT", "split_from": 10, "split_to": 10},
    {"side": "BUY", "quantity": 1, "settled_krw": "1", "split_from": 2, "split_to": 1},
])
def test_tampered_split_rows_rejected(api, bad):
    led = buy(api, empty(), "2026-01-05", 10, 1_000_000)
    led["trades"].append({"id": 99, "settle_date": "2026-02-02", **bad})
    assert api.post("/calc/view", json={"ledger": led}).status_code == 422


def test_fractional_quantities_round_trip_as_numbers(api):
    led = buy(api, empty(), "2026-01-05", 1.5, 150_000)
    assert led["trades"][0]["quantity"] == 1.5
    led = add(api, led, side="SELL", settle_date="2026-01-06", quantity=0.333333, settled_krw="40000")
    s = view(api, led)["summary"]
    assert s["held_qty"] == 1.166667


def test_tax_report_with_split(api):
    led = example_8_1(api)
    r = api.post("/calc/tax/2026", json={"ledgers": [led], "method": "moving_average",
                                          "prices": {"1": "800000"}})
    assert r.status_code == 200, r.text
    row = r.json()["rows"][0]
    assert row["held_qty"] == 2
    assert close(row["realized_krw"], "216666.67")


# ── 공용 분할·병합 목록 ──
SAMPLE = __import__("pathlib").Path(__file__).parent / "fixtures" / "corporate_actions_sample.json"


def test_shipped_action_list_is_valid():
    from lotwise import corporate_actions
    corporate_actions.ActionList.model_validate_json(corporate_actions.DEFAULT_PATH.read_text(encoding="utf-8"))
    corporate_actions.ActionList.model_validate_json(SAMPLE.read_text(encoding="utf-8"))


def test_action_list_rejects_duplicates():
    from pydantic import ValidationError

    from lotwise.corporate_actions import ActionList
    one = {"id": "A", "ticker": "SOXL", "effective_date": "2026-01-02", "split_from": 10, "split_to": 1, "source": "x"}
    with pytest.raises(ValidationError):
        ActionList.model_validate({"actions": [one, {**one, "id": "B"}]})
    with pytest.raises(ValidationError):
        ActionList.model_validate({"actions": [{**one, "split_to": 10}]})


@pytest.fixture
def sample_actions(monkeypatch):
    monkeypatch.setenv("LOTWISE_CORPORATE_ACTIONS", str(SAMPLE))


def test_pending_action_offered_then_applied(api, sample_actions):
    assert [a["id"] for a in api.get("/calc/corporate-actions", params={"ticker": "soxl"}).json()] == \
        ["SOXL-2026-11-20-TEST"]

    led = buy(api, empty(), "2026-11-02", 30, 3_000_000)
    [p] = view(api, led)["pending_actions"]
    assert p["id"] == "SOXL-2026-11-20-TEST" and (p["held_before"], p["held_after"]) == (30, 3)

    led = split(api, led, p["effective_date"], p["split_from"], p["split_to"], action_id=p["id"])
    out = view(api, led)
    assert out["pending_actions"] == [] and out["summary"]["held_qty"] == 3


def test_pending_action_declined_or_not_applicable(api, sample_actions):
    led = buy(api, empty(), "2026-11-02", 30, 3_000_000)
    led = split(api, led, "2026-11-20", 10, 1, action_id="SOXL-2026-11-20-TEST", status="cancelled")
    out = view(api, led)
    assert out["pending_actions"] == [] and out["summary"]["held_qty"] == 30

    # 효력 발생일 뒤에 처음 산 경우, 다 팔고 없던 경우는 안내하지 않는다
    later = buy(api, empty(), "2026-11-21", 3, 3_000_000)
    assert view(api, later)["pending_actions"] == []
    sold = buy(api, empty(), "2026-11-02", 30, 3_000_000)
    sold = add(api, sold, side="SELL", settle_date="2026-11-12", quantity=30, settled_krw="2900000")
    assert view(api, sold)["pending_actions"] == []

    # 같은 날 직접 넣은 분할·병합이 있으면 안내하지 않는다
    manual = split(api, buy(api, empty(), "2026-11-02", 30, 3_000_000), "2026-11-20", 10, 1)
    assert view(api, manual)["pending_actions"] == []


def test_tampered_ledger_with_duplicate_splits_rejected(api):
    led = buy(api, empty(), "2026-01-05", 10, 1_000_000)
    led = split(api, led, "2026-02-02", 10, 1, action_id="A")
    dup = {**led["trades"][-1], "id": 50, "action_id": None}
    r = api.post("/calc/view", json={"ledger": {**led, "trades": led["trades"] + [dup]}})
    assert r.status_code == 400 and "두 개" in r.json()["detail"]
    same = {**led["trades"][-1], "id": 51, "settle_date": "2026-03-02", "status": "cancelled"}
    r = api.post("/calc/view", json={"ledger": {**led, "trades": led["trades"] + [same]}})
    assert r.status_code == 400 and "두 번" in r.json()["detail"]


def test_extreme_merge_keeps_tiny_fraction(api):
    led = buy(api, empty(), "2026-01-05", 3, 300_000)
    led = split(api, led, "2026-02-02", 1000, 1)
    s = view(api, led, price=1)["summary"]
    assert s["held_qty"] == 0.003
    [lot] = s["lots"]
    assert close(lot["unit_cost_krw"], "100000000")
    led = add(api, led, side="SELL", settle_date="2026-02-03", quantity=0.003, settled_krw="250000")
    out = view(api, led)
    assert out["summary"]["held_qty"] == 0 and close(out["trades"][-1]["realized_krw"], "-50000")
