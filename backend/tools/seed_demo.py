"""거래 CSV를 DB에 넣는다 (화면 확인·시연용).

사용법 (backend 폴더에서):
    python tools/seed_demo.py                       # 테스트용 SOXL 14건
    python tools/seed_demo.py ../private/trades.csv  # parse_toss_statement.py로 만든 내 CSV
    python tools/seed_demo.py --latest-first        # 매도를 가장 최근 매수분부터 배분

같은 종목이 이미 있으면 그 종목에 이어서 기록한다. 같은 파일을 두 번 넣으면 중복되니 주의.
"""
from __future__ import annotations

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from sqlalchemy import select  # noqa: E402

from lotwise import schemas, services  # noqa: E402
from lotwise.db import SessionLocal  # noqa: E402
from lotwise.models import load_trades_csv  # noqa: E402
from lotwise.orm import Asset  # noqa: E402

DEFAULT = Path(__file__).resolve().parents[1] / "tests" / "fixtures" / "soxl_trades_2026.csv"


def main(path: Path, ticker: str = "SOXL", name: str = "디렉시온 미국 반도체 3배",
         newest: bool = False) -> None:
    with SessionLocal() as s:
        asset = s.scalar(select(Asset).where(Asset.ticker == ticker, Asset.market == "US"))
        if asset is None:
            asset = services.create_asset(s, schemas.AssetIn(ticker=ticker, name=name))
        for t in load_trades_csv(path):
            picks = None
            if newest and t.side.value == "SELL":
                picks = services.latest_first_picks(s, asset, t.settle_date, t.quantity)
            services.record_trade(s, asset, schemas.TradeIn(
                side=t.side.value, settle_date=t.settle_date, quantity=t.quantity,
                settled_krw=t.settled_krw, gross_krw=t.gross_krw, fee_krw=t.fee_krw,
                tax_krw=t.tax_krw, fx_rate=t.fx_rate, source="toss_pdf", lot_picks=picks,
            ))
        held = sum(l.remaining_qty for l in services.open_lots(s, asset))
        rule = "최근 매수분부터" if newest else "선입선출로"
        print(f"{ticker}: {path.name} 반영 완료, 보유 {held}주 (매도는 {rule} 배분)")


if __name__ == "__main__":
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    main(Path(args[0]) if args else DEFAULT, newest="--latest-first" in sys.argv)
