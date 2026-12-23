"""LotWise REST API.

실행:  uvicorn lotwise.api:app --reload
문서:  http://127.0.0.1:8000/docs

/calc/*  기기 저장 구조(D19). 기기가 보낸 원장으로 계산만 하고 아무것도 저장하지 않는다. 화면은 이것만 쓴다.
그 밖의  /assets, /trades, /tax 경로는 DB에 저장하는 개발용 API다. 환경변수 LOTWISE_DB_API=1일 때만 켜진다.
"""
from __future__ import annotations

import os
from decimal import Decimal
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, FastAPI, File, Form, Query, Request, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import HTMLResponse, JSONResponse, RedirectResponse
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from . import corporate_actions, importer, ledger, privacy, quotes, schemas, services, tax
from .ratelimit import RateLimit
from .toss_pdf import MAX_BYTES, StatementError, parse_statement
from .db import get_session

app = FastAPI(
    title="LotWise API",
    version="0.6.0",
    # 공개 서버에서는 LOTWISE_HIDE_DOCS=1로 API 문서 화면을 끈다
    docs_url=None if os.environ.get("LOTWISE_HIDE_DOCS") == "1" else "/docs",
    redoc_url=None,
    openapi_url=None if os.environ.get("LOTWISE_HIDE_DOCS") == "1" else "/openapi.json",
    description="매수분(LOT)별 손익과 세법 기준(이동평균·선입선출) 손익을 함께 계산합니다. "
                "매매를 권유하지 않으며, 세금 값은 참고용입니다.",
)
# 계산 API만 IP마다 1분 한도 (LOTWISE_RATE_PER_MIN). CORS보다 먼저 등록해야 429 응답에도 CORS 머리글이 붙어
# 화면이 '요청이 너무 많습니다' 안내를 읽을 수 있다 (나중에 등록한 미들웨어가 바깥쪽).
app.add_middleware(RateLimit)
app.add_middleware(
    CORSMiddleware,
    # 기본은 Vite 개발 서버. 배포 때는 환경변수 LOTWISE_CORS_ORIGINS에 쉼표로 구분해 미니앱 주소를 넣는다.
    allow_origins=[o.strip() for o in os.environ.get(
        "LOTWISE_CORS_ORIGINS", "http://localhost:5173,http://127.0.0.1:5173").split(",") if o.strip()],
    allow_methods=["*"],
    allow_headers=["*"],
)

SessionDep = Annotated[Session, Depends(get_session)]


@app.exception_handler(services.ServiceError)
async def _service_error(_: Request, exc: services.ServiceError):
    return JSONResponse(status_code=exc.status_code, content={"detail": str(exc)})


@app.get("/", include_in_schema=False)
def root():
    if app.docs_url is None:
        return {"service": "분할매수 손익 계산기 계산 서버"}
    return RedirectResponse("/docs")


@app.get("/health")
def health():
    return {"status": "ok"}


@app.get("/privacy", response_class=HTMLResponse, include_in_schema=False)
def privacy_page():
    """개인정보 처리 안내. 앱인토스 콘솔에 넣는 공개 주소로 쓴다."""
    return privacy.render_html()


db_api = APIRouter(tags=["개발용 DB API"])

# ── 자산 ──
@db_api.post("/assets", response_model=schemas.AssetOut, status_code=201)
def create_asset(data: schemas.AssetIn, s: SessionDep):
    return services.create_asset(s, data)


@db_api.get("/assets", response_model=list[schemas.AssetOut])
def list_assets(s: SessionDep):
    return services.list_assets(s)


@db_api.patch("/assets/{asset_id}", response_model=schemas.AssetOut)
def update_asset(asset_id: int, data: schemas.AssetUpdate, s: SessionDep):
    return services.update_asset(s, services.get_asset(s, asset_id), data)


@db_api.delete("/assets/{asset_id}", status_code=204)
def delete_asset(asset_id: int, s: SessionDep):
    """종목과 모든 거래 기록을 지운다. 되돌릴 수 없다."""
    services.delete_asset(s, services.get_asset(s, asset_id))


@db_api.get("/assets/{asset_id}/summary", response_model=schemas.SummaryOut)
def asset_summary(
    asset_id: int, s: SessionDep,
    price_krw: Annotated[Decimal | None, Query(gt=0, description="현재가(원). 주면 평가손익 계산")] = None,
):
    return services.summary(s, services.get_asset(s, asset_id), price_krw)


@db_api.get("/assets/{asset_id}/lots", response_model=list[schemas.LotOut])
def list_lots(
    asset_id: int, s: SessionDep,
    price_krw: Annotated[Decimal | None, Query(gt=0)] = None,
):
    asset = services.get_asset(s, asset_id)
    return [services.lot_out(l, price_krw) for l in services.open_lots(s, asset)]


# ── 거래 ──
@db_api.post("/assets/{asset_id}/trades", response_model=schemas.TradeOut, status_code=201)
def record_trade(asset_id: int, data: schemas.TradeIn, s: SessionDep):
    tx = services.record_trade(s, services.get_asset(s, asset_id), data)
    return services.trade_out(tx)


@db_api.get("/assets/{asset_id}/trades", response_model=list[schemas.TradeOut])
def list_trades(asset_id: int, s: SessionDep, include_cancelled: bool = False):
    asset = services.get_asset(s, asset_id)
    splits = services.replay(s, asset).splits
    return [services.trade_out(t, splits) for t in services.list_transactions(s, asset, include_cancelled)]


@db_api.post("/trades/{tx_id}/cancel", response_model=schemas.TradeOut)
def cancel_trade(tx_id: int, s: SessionDep):
    return services.trade_out(services.cancel_transaction(s, tx_id))


# ── 시뮬레이션 ──
@db_api.post("/assets/{asset_id}/simulate-sell", response_model=schemas.SimulateOut)
def simulate_sell(asset_id: int, data: schemas.SimulateIn, s: SessionDep):
    return services.simulate_sell(s, services.get_asset(s, asset_id), data)


# ── 세금 ──
@db_api.post("/tax/{year}/report", response_model=schemas.TaxReportOut)
def tax_report(year: int, data: schemas.TaxReportIn, s: SessionDep):
    """연간 해외주식 양도차익 합계와 공제 한도 계산 (참고용)."""
    return tax.year_report(s, year, data)


# ── 거래내역서 가져오기 ──
@db_api.post("/assets/{asset_id}/import/preview", response_model=schemas.ImportPreviewOut)
async def import_preview(asset_id: int, s: SessionDep, file: Annotated[UploadFile, File()]):
    """토스 거래내역서 PDF를 읽어 새 거래·이미 있는 거래를 보여준다. DB에는 쓰지 않는다.
    파일은 메모리에서만 읽고 저장하지 않으며, 성명·계좌번호 줄은 읽지 않는다."""
    data = await file.read(MAX_BYTES + 1)
    try:
        stmt = parse_statement(data)
    except StatementError as e:
        raise services.ServiceError(str(e))
    return importer.preview(s, services.get_asset(s, asset_id), stmt)


@db_api.post("/assets/{asset_id}/import", response_model=schemas.ImportOut)
def import_commit(asset_id: int, data: schemas.ImportIn, s: SessionDep):
    """미리보기에서 받은 새 거래를 결제일 순서로 한 번에 기록한다."""
    return importer.commit(s, services.get_asset(s, asset_id), data)


# ── 시세 ──
def get_quotes() -> quotes.QuoteService | None:
    return quotes.get_service()


QuotesDep = Annotated[quotes.QuoteService | None, Depends(get_quotes)]


@app.get("/quotes/status", response_model=schemas.QuoteStatus)
def quote_status(q: QuotesDep):
    """시세 연동이 켜져 있는지. 꺼져 있으면 화면은 현재가 직접 입력만 보여준다."""
    return schemas.QuoteStatus(enabled=q is not None, source=q.provider.name if q else None)


@app.get("/quotes", response_model=list[schemas.QuoteOut])
def get_quote_list(
    q: QuotesDep,
    symbols: Annotated[str, Query(description="쉼표로 구분한 티커, 최대 20개 (예: SOXL,TQQQ)")],
):
    """설정된 공급원의 달러 시세와 원/달러 환율로 원화 현재가를 계산한다."""
    if q is None:
        raise services.ServiceError("시세 연동이 꺼져 있습니다. 현재가를 직접 입력하세요.")
    names = [x.strip().upper() for x in symbols.split(",") if x.strip()][:20]
    out = []
    for name in dict.fromkeys(names):  # 순서 유지 + 중복 제거
        try:
            r = q.quote(name)
            out.append(schemas.QuoteOut(symbol=name, ok=True, **{
                k: getattr(r, k) for k in (
                    "price_usd", "previous_close_usd", "change_pct", "fx_rate", "price_krw",
                    "as_of", "market_state", "source")
            }))
        except quotes.QuoteError as e:
            out.append(schemas.QuoteOut(symbol=name, ok=False, error=str(e)))
    return out


# ── 기기 저장 구조: 계산만 하는 API (D19) ──
# 기기가 원장을 보내면 메모리에서 원장 규칙을 적용해 결과를 돌려주고 버린다. 거래 내용은 저장하지도, 기록(로그)에 남기지도 않는다.
calc = APIRouter(prefix="/calc", tags=["계산 (저장 안 함)"])


class CalcView(BaseModel):
    ledger: ledger.Ledger
    price_krw: Decimal | None = Field(None, gt=0)


class CalcViewOut(BaseModel):
    summary: schemas.SummaryOut
    trades: list[schemas.TradeOut]
    pending_actions: list[corporate_actions.PendingAction] = Field(
        default_factory=list, description="이 종목에 아직 반영하지 않은 공용 분할·병합 항목")


class CalcTrade(BaseModel):
    ledger: ledger.Ledger
    trade: schemas.TradeIn


class CalcTradeOut(BaseModel):
    ledger: ledger.Ledger
    trade: schemas.TradeOut


class CalcCancel(BaseModel):
    ledger: ledger.Ledger
    trade_id: int


class CalcLedgerOut(BaseModel):
    ledger: ledger.Ledger


class CalcSimulate(BaseModel):
    ledger: ledger.Ledger
    simulate: schemas.SimulateIn


class CalcTax(schemas.TaxReportIn):
    ledgers: list[ledger.Ledger] = Field(default_factory=list, max_length=200)


class CalcImport(BaseModel):
    ledger: ledger.Ledger
    rows: list[schemas.ImportRow] = Field(max_length=5000)
    allocation: Literal["fifo", "latest_first"] = "fifo"
    isin: str | None = None


class CalcImportOut(BaseModel):
    ledger: ledger.Ledger
    result: schemas.ImportOut


@calc.post("/asset", response_model=schemas.AssetIn)
def calc_asset(data: schemas.AssetIn):
    """종목 입력값 확인: 티커를 대문자로 맞추고 형식을 검사한다. 저장은 기기가 한다."""
    return data


@calc.post("/view", response_model=CalcViewOut)
def calc_view(data: CalcView):
    """종목 화면에 필요한 값: 매수분, 세 기준 손익, 요약 카드, 거래 원장."""
    with ledger.opened(data.ledger) as (s, asset):
        txs = services.list_transactions(s, asset, include_cancelled=True)
        splits = services.replay(s, asset).splits
        return CalcViewOut(
            summary=services.summary(s, asset, data.price_krw),
            trades=[services.trade_out(t, splits) for t in txs],
            pending_actions=corporate_actions.pending(s, asset),
        )


@calc.get("/corporate-actions", response_model=list[corporate_actions.CorporateAction])
def calc_corporate_actions(
    ticker: Annotated[str, Query(min_length=1, max_length=15, description="티커 (예: SOXL)")],
):
    """운영자가 확인한 주식 분할·병합 목록 중 이 종목 항목. 사용자 거래와 상관없는 공개 정보다."""
    return corporate_actions.for_ticker(ticker.strip())


@calc.post("/trades", response_model=CalcTradeOut)
def calc_trade(data: CalcTrade):
    """거래 1건을 원장 규칙에 맞는지 확인하고 더한 원장을 돌려준다. 기기는 이 원장을 저장한다."""
    with ledger.opened(data.ledger) as (s, asset):
        tx = services.record_trade(s, asset, data.trade)
        out = services.trade_out(tx)
        return CalcTradeOut(ledger=ledger.export(s, asset), trade=out)


@calc.post("/cancel", response_model=CalcLedgerOut)
def calc_cancel(data: CalcCancel):
    """거래를 취소 상태로 바꾼 원장을 돌려준다 (지우지 않는다)."""
    with ledger.opened(data.ledger) as (s, asset):
        if not any(t.id == data.trade_id for t in data.ledger.trades):
            raise services.NotFound(f"거래 {data.trade_id}가 없습니다")
        services.cancel_transaction(s, data.trade_id)
        return CalcLedgerOut(ledger=ledger.export(s, asset))


@calc.post("/simulate", response_model=schemas.SimulateOut)
def calc_simulate(data: CalcSimulate):
    """팔았다고 가정했을 때의 손익. 원장은 바뀌지 않는다."""
    with ledger.opened(data.ledger) as (s, asset):
        return services.simulate_sell(s, asset, data.simulate)


@calc.post("/tax/{year}", response_model=schemas.TaxReportOut)
def calc_tax(year: int, data: CalcTax):
    """기기에 있는 모든 종목의 원장으로 연간 양도차익과 공제 기준 계산 (참고용)."""
    with ledger.opened_many(data.ledgers) as s:
        return tax.year_report(s, year, data)


@calc.post("/import/preview", response_model=schemas.ImportPreviewOut)
async def calc_import_preview(
    file: Annotated[UploadFile, File()],
    ledger_json: Annotated[str, Form(alias="ledger", description="기기에 저장된 이 종목의 원장(JSON)")],
):
    """토스 거래내역서 PDF를 읽어 새 거래와 이미 있는 거래를 나눈다. 파일과 원장은 저장하지 않는다."""
    try:
        led = ledger.Ledger.model_validate_json(ledger_json)
    except ValueError:
        raise ledger.LedgerError("기기에 저장된 거래 기록을 읽지 못했습니다.")
    data = await file.read(MAX_BYTES + 1)
    try:
        stmt = parse_statement(data)
    except StatementError as e:
        raise services.ServiceError(str(e))
    with ledger.opened(led) as (s, asset):
        return importer.preview(s, asset, stmt)


@calc.post("/import", response_model=CalcImportOut)
def calc_import(data: CalcImport):
    """미리보기의 새 거래를 결제일 순서로 더한 원장을 돌려준다. 하나라도 규칙에 어긋나면 아무것도 더하지 않는다."""
    with ledger.opened(data.ledger) as (s, asset):
        result = importer.commit(s, asset, schemas.ImportIn(rows=data.rows, allocation=data.allocation, isin=data.isin))
        return CalcImportOut(ledger=ledger.export(s, asset), result=result)


app.include_router(calc)
if os.environ.get("LOTWISE_DB_API") == "1":
    app.include_router(db_api)
