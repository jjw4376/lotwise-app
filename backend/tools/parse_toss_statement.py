"""토스증권 해외주식 거래내역서 PDF → LotWise 거래 CSV.

사용법 (backend 폴더에서):
    python tools/parse_toss_statement.py 거래내역서.pdf out.csv

화면에서는 종목 화면의 '거래내역서 올리기'로 같은 일을 할 수 있다.
성명·계좌번호 등 개인정보는 읽지도 저장하지도 않는다.
"""
import csv
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from lotwise.toss_pdf import StatementError, parse_statement  # noqa: E402

FIELDS = [
    "settle_date", "trade_type", "isin", "fx_rate", "quantity",
    "gross_krw", "gross_usd", "settled_krw", "settled_usd",
    "fee_krw", "fee_usd", "tax_krw", "tax_usd", "balance_qty",
]


def main(src: str, dst: str) -> None:
    try:
        stmt = parse_statement(src)
    except StatementError as e:
        sys.exit(f"오류: {e}")
    with open(dst, "w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=FIELDS)
        w.writeheader()
        for t in stmt.trades:
            w.writerow({
                "settle_date": t.settle_date.isoformat(), "trade_type": t.side, "isin": t.isin,
                "fx_rate": t.fx_rate, "quantity": t.quantity,
                "gross_krw": t.gross_krw, "gross_usd": t.gross_usd,
                "settled_krw": t.settled_krw, "settled_usd": t.settled_usd,
                "fee_krw": t.fee_krw, "fee_usd": t.fee_usd,
                "tax_krw": t.tax_krw, "tax_usd": t.tax_usd, "balance_qty": t.balance_qty,
            })
    note = f", 기간 이전 보유 {stmt.opening_qty}주" if stmt.opening_qty else ""
    print(f"{len(stmt.trades)}건 추출, 잔고 검증 통과{note} → {dst}")


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2])
