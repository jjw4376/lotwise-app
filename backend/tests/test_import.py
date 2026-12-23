"""거래내역서 가져오기: 파싱, 미리보기, 중복 방지, 다른 종목 차단, 한 번에 반영."""
import pytest

from lotwise.toss_pdf import StatementError, parse_statement

from .sample_pdf import SOXL_ROWS, make_pdf, row
from .test_api import client, close, soxl  # noqa: F401  (pytest fixture 재사용)


def upload(client, asset_id, pdf: bytes):
    return client.post(
        f"/assets/{asset_id}/import/preview",
        files={"file": ("statement.pdf", pdf, "application/pdf")},
    )


def apply(client, asset_id, preview: dict, allocation="fifo"):
    new = [r for r in preview["rows"] if r["status"] == "new"]
    return client.post(f"/assets/{asset_id}/import", json={
        "rows": new, "allocation": allocation, "isin": preview["isin"]})


# ── 파서 ──
def test_parser_reads_trades_and_period():
    stmt = parse_statement(make_pdf(SOXL_ROWS))
    assert [t.side for t in stmt.trades] == ["BUY", "BUY", "SELL"]
    assert stmt.period_start.isoformat() == "2026-01-01"
    assert stmt.isins == {"US25459W4583"}
    assert stmt.opening_qty == 0
    assert str(stmt.trades[2].settled_krw) == "299690"


def test_parser_never_keeps_personal_info():
    stmt = parse_statement(make_pdf(SOXL_ROWS))
    dump = repr(stmt)
    assert "홍길동" not in dump and "000-00-000000" not in dump


def test_parser_rejects_non_pdf_and_bad_balance():
    with pytest.raises(StatementError):
        parse_statement(b"hello")
    broken = [SOXL_ROWS[0], row("2026.05.11", "BUY", "1,000.00", 6, "270,000", "270,270", "45,000",
                                "270", "0", 9, ("270.00", "270.27", "45.00", "0.27", "0.00"))]
    with pytest.raises(StatementError, match="잔고"):
        parse_statement(make_pdf(broken))


# ── 미리보기와 반영 ──
def test_preview_then_apply_latest_first(client, soxl):  # noqa: F811
    r = upload(client, soxl, make_pdf(SOXL_ROWS))
    assert r.status_code == 200, r.text
    p = r.json()
    assert p["new_count"] == 3 and p["duplicate_count"] == 0 and p["can_import"]
    assert client.get(f"/assets/{soxl}/trades").json() == []  # 미리보기는 기록하지 않는다

    done = apply(client, soxl, p, allocation="latest_first").json()
    assert done == {"added": 3, "skipped_duplicates": 0, "held_qty": 1}
    sale = [t for t in client.get(f"/assets/{soxl}/trades").json() if t["side"] == "SELL"][0]
    assert close(sale["realized_krw"], "29420")  # 5/11에 산 6주를 판 것으로 배분
    assert client.get("/assets").json()[0]["isin"] == "US25459W4583"


def test_fifo_allocation(client, soxl):  # noqa: F811
    apply(client, soxl, upload(client, soxl, make_pdf(SOXL_ROWS)).json(), allocation="fifo")
    sale = [t for t in client.get(f"/assets/{soxl}/trades").json() if t["side"] == "SELL"][0]
    assert [d["quantity"] for d in sale["disposals"]] == [1, 5]  # 5/4 1주 + 5/11 5주


def test_same_file_twice_adds_nothing(client, soxl):  # noqa: F811
    first = upload(client, soxl, make_pdf(SOXL_ROWS)).json()
    apply(client, soxl, first)
    again = upload(client, soxl, make_pdf(SOXL_ROWS)).json()
    assert again["new_count"] == 0 and again["duplicate_count"] == 3
    assert not again["can_import"]
    # 미리보기 결과를 그대로 두 번 보내도 서버가 다시 걸러 낸다
    r = client.post(f"/assets/{soxl}/import", json={"rows": first["rows"]}).json()
    assert r["added"] == 0 and r["skipped_duplicates"] == 3


def test_overlapping_statements(client, soxl):  # noqa: F811
    apply(client, soxl, upload(client, soxl, make_pdf(SOXL_ROWS[:2])).json())
    p = upload(client, soxl, make_pdf(SOXL_ROWS)).json()
    assert p["new_count"] == 1 and p["duplicate_count"] == 2
    assert apply(client, soxl, p).json()["added"] == 1
    assert len(client.get(f"/assets/{soxl}/trades").json()) == 3


def test_other_stock_is_rejected(client, soxl):  # noqa: F811
    apply(client, soxl, upload(client, soxl, make_pdf(SOXL_ROWS)).json())
    other = [row("2026.05.04", "BUY", "1,000.00", 1, "80,000", "80,080", "80,000", "80", "0", 1,
                 ("80.00", "80.08", "80.00", "0.08", "0.00"), isin="US88160R1014")]
    r = upload(client, soxl, make_pdf(other))
    assert r.status_code == 409 and "다른 종목" in r.json()["detail"]


def test_missing_earlier_history_blocks_import(client, soxl):  # noqa: F811
    only_sell = [row("2026.05.12", "SELL", "1,000.00", 6, "300,000", "299,690", "50,000", "300", "10", 1,
                     ("300.00", "299.69", "50.00", "0.30", "0.01"))]
    p = upload(client, soxl, make_pdf(only_sell)).json()
    assert p["opening_qty"] == 7
    assert any("이전 기간" in w for w in p["warnings"])
    assert p["can_import"] is False and p["problem"]
    r = apply(client, soxl, p)
    assert r.status_code == 409
    assert client.get(f"/assets/{soxl}/trades").json() == []  # 하나도 기록되지 않는다


def test_bad_file_gives_clear_message(client, soxl):  # noqa: F811
    r = upload(client, soxl, b"not a pdf")
    assert r.status_code == 400 and "PDF" in r.json()["detail"]
