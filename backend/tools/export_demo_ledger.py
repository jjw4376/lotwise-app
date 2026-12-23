"""예시 모드용 원장을 만든다: 테스트 정답과 같은 SOXL 예시 14건(가짜 값)을 계산 API로 넣어 frontend에 저장.

실행 (backend/에서):  python tools/export_demo_ledger.py
계산 규칙이나 테스트 데이터를 바꾸면 다시 실행한다. tests/test_demo_ledger.py가 최신인지 확인한다.

- 5월 12일 매도 6주는 5월 11일에 산 6주를 판 것으로 기록한다 (물타기분만 판 사례).
- 개인정보는 없다. 결제일·수량·금액만 있다.
"""
from __future__ import annotations

import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from fastapi.testclient import TestClient  # noqa: E402

from lotwise.api import app  # noqa: E402
from lotwise.models import load_trades_csv  # noqa: E402

FIXTURE = ROOT / "tests" / "fixtures" / "soxl_trades_2026.csv"
OUT = ROOT.parent / "frontend" / "src" / "demo" / "soxl-ledger.json"
DEMO_ASSET = {"id": 0, "ticker": "SOXL", "name": "디렉시온 미국 반도체 3배 (예시)"}


def build() -> dict:
    c = TestClient(app)
    led = {"asset": DEMO_ASSET, "trades": []}
    for t in load_trades_csv(FIXTURE):
        trade = {
            "side": t.side.value, "settle_date": t.settle_date.isoformat(), "quantity": int(t.quantity),
            "settled_krw": str(t.settled_krw), "gross_krw": str(t.gross_krw), "fee_krw": str(t.fee_krw),
            "tax_krw": str(t.tax_krw), "fx_rate": str(t.fx_rate), "source": "toss_pdf",
        }
        if t.side.value == "SELL" and t.settle_date.isoformat() == "2026-05-12":
            six = next(x for x in led["trades"] if x["side"] == "BUY" and x["quantity"] == 6)
            trade["lot_picks"] = [{"lot_id": six["id"], "quantity": 6}]
        r = c.post("/calc/trades", json={"ledger": led, "trade": trade})
        r.raise_for_status()
        led = r.json()["ledger"]
    return led


def render(led: dict) -> str:
    return json.dumps(led, ensure_ascii=False, indent=1) + "\n"


if __name__ == "__main__":
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(render(build()), encoding="utf-8")
    print(f"{OUT} 저장")
