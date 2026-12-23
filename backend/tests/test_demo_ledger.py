"""예시 모드 원장(frontend/src/demo/soxl-ledger.json)이 지금 계산 규칙으로 만든 것과 같은지 확인."""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "tools"))

from export_demo_ledger import OUT, build, render  # noqa: E402


def test_demo_ledger_is_up_to_date():
    assert OUT.read_text(encoding="utf-8") == render(build()), (
        "예시 원장이 오래됐습니다. backend에서 python tools/export_demo_ledger.py 를 실행하세요."
    )
