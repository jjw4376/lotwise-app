"""거래내역서 가져오기.

1) 미리보기: PDF를 읽어 새 거래와 이미 기록된 거래를 구분하고, 반영 가능한지 미리 확인한다.
2) 반영: 새 거래만 결제일 순서로 한 번에 기록한다. 하나라도 실패하면 전부 되돌린다.

이미 기록된 거래 판단 기준: (결제일, 매수/매도, 수량, 정산금액)이 같은 거래.
같은 날 같은 금액의 거래가 여러 건이면 개수까지 맞춰 센다.
"""
from __future__ import annotations

from collections import Counter
from decimal import Decimal

from sqlalchemy.orm import Session

from . import schemas
from .engine import OversellError, run_moving_average
from .models import Side, Trade
from .orm import Asset
from .services import (
    Conflict, ServiceError, _add_trade, _check_timeline, active_transactions,
    latest_first_picks, rebuild_lots, to_engine_trade,
)
from .toss_pdf import Statement

Key = tuple


def _key(settle_date, side: str, quantity, settled_krw: Decimal) -> Key:
    return (settle_date, side, Decimal(quantity).normalize(), Decimal(settled_krw).normalize())


def _existing_keys(s: Session, asset: Asset) -> Counter:
    return Counter(
        _key(t.settle_date, t.side, t.quantity, t.settled_krw)
        for t in active_transactions(s, asset) if t.side != "SPLIT"
    )


def _row_trade(r: schemas.ImportRow) -> Trade:
    return Trade(r.settle_date, Side(r.side), r.quantity, r.fx_rate or Decimal(0),
                 r.gross_krw or r.settled_krw, r.settled_krw, r.fee_krw, r.tax_krw)


def preview(s: Session, asset: Asset, stmt: Statement) -> schemas.ImportPreviewOut:
    if len(stmt.isins) != 1:
        raise ServiceError("여러 종목이 섞인 거래내역서입니다. 토스에서 종목을 하나만 골라 다시 발급하세요.")
    isin = next(iter(stmt.isins))
    if asset.isin and asset.isin != isin:
        raise Conflict(
            f"이 파일은 다른 종목({stmt.name}, {isin})의 거래내역서입니다. "
            f"{asset.ticker} 종목의 거래내역서를 올리세요."
        )

    seen = _existing_keys(s, asset)
    rows: list[schemas.ImportRow] = []
    for t in stmt.trades:
        k = _key(t.settle_date, t.side, t.quantity, t.settled_krw)
        status = "new"
        if seen[k] > 0:
            seen[k] -= 1
            status = "duplicate"
        rows.append(schemas.ImportRow(
            settle_date=t.settle_date, side=t.side, quantity=t.quantity,
            settled_krw=t.settled_krw, gross_krw=t.gross_krw, fee_krw=t.fee_krw, tax_krw=t.tax_krw,
            fx_rate=t.fx_rate, gross_usd=t.gross_usd, settled_usd=t.settled_usd, status=status,
        ))
    new_rows = [r for r in rows if r.status == "new"]

    warnings: list[str] = []
    existing = active_transactions(s, asset)
    if stmt.opening_qty and stmt.period_start:
        before = [to_engine_trade(t) for t in existing if t.settle_date < stmt.period_start]
        held_before = run_moving_average(before)[0] if before else 0
        if held_before != stmt.opening_qty:
            warnings.append(
                f"조회 기간({stmt.period_start}) 전에 이미 {stmt.opening_qty}주를 갖고 있었습니다. "
                "그 이전 기간 거래내역서를 먼저 올려야 단가와 손익이 정확합니다."
            )
    if any(r.status == "duplicate" for r in rows):
        warnings.append("이미 기록된 거래는 건너뜁니다. 기간이 겹치는 거래내역서를 올려도 중복되지 않습니다.")

    problem = None
    combined = [to_engine_trade(t) for t in existing] + [_row_trade(r) for r in new_rows]
    try:
        # 같은 날이면 매수·매도 먼저, 분할·병합은 그 뒤 (services.event_order와 같은 순서)
        run_moving_average(sorted(combined, key=lambda t: (t.settle_date, t.side is Side.SPLIT)))
    except OversellError:
        problem = (
            "가진 수량보다 많이 판 기록이 생겨 반영할 수 없습니다. "
            "조회 기간 이전 거래내역서를 먼저 올리세요."
        )

    return schemas.ImportPreviewOut(
        isin=isin, name=stmt.name or "", period_start=stmt.period_start, period_end=stmt.period_end,
        opening_qty=stmt.opening_qty, rows=rows,
        new_count=len(new_rows), duplicate_count=len(rows) - len(new_rows),
        warnings=warnings, can_import=problem is None and bool(new_rows), problem=problem,
    )


def commit(s: Session, asset: Asset, data: schemas.ImportIn) -> schemas.ImportOut:
    if asset.isin and data.isin and asset.isin != data.isin:
        raise Conflict("다른 종목의 거래내역서입니다.")
    seen = _existing_keys(s, asset)
    todo, skipped = [], 0
    for r in data.rows:  # 두 번 눌러도 중복되지 않도록 서버에서 다시 확인
        k = _key(r.settle_date, r.side, r.quantity, r.settled_krw)
        if seen[k] > 0:
            seen[k] -= 1
            skipped += 1
        else:
            todo.append(r)
    todo.sort(key=lambda r: r.settle_date)  # 안정 정렬: 같은 날은 파일 순서 유지

    try:
        if data.isin and not asset.isin:
            asset.isin = data.isin
        for r in todo:
            picks = None
            if r.side == "SELL" and data.allocation == "latest_first":
                picks = latest_first_picks(s, asset, r.settle_date, r.quantity)
            _add_trade(s, asset, schemas.TradeIn(
                side=r.side, settle_date=r.settle_date, quantity=r.quantity,
                settled_krw=r.settled_krw, gross_krw=r.gross_krw, fee_krw=r.fee_krw,
                tax_krw=r.tax_krw, fx_rate=r.fx_rate, gross_usd=r.gross_usd,
                settled_usd=r.settled_usd, source="toss_pdf", lot_picks=picks,
            ), rebuild=False)
        rebuild_lots(s, asset)
        _check_timeline(s, asset)
        s.commit()
    except Exception:
        s.rollback()
        raise

    held = run_moving_average([to_engine_trade(t) for t in active_transactions(s, asset)])[0]
    return schemas.ImportOut(added=len(todo), skipped_duplicates=skipped, held_qty=held)

