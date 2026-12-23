"""토스증권 해외주식 거래내역서(PDF) 읽기.

- 거래 행과 조회 기간만 읽는다. 성명·계좌번호 줄은 정규식에 맞지 않아 아예 버려진다.
- 거래 1건은 두 줄: 원화 줄(날짜로 시작) + 달러 줄('('로 시작, 종목코드와 달러 금액).
- 날짜와 환율은 결제일 기준이다.
- '잔고' 열로 파싱 결과를 스스로 검증한다.
"""
from __future__ import annotations

import io
import re
from dataclasses import dataclass, field
from datetime import date
from decimal import Decimal
from pathlib import Path

import pdfplumber

ROW = re.compile(
    r"^(?P<date>\d{4}\.\d{2}\.\d{2})\s+(?P<type>구매|판매)\s+(?P<name>.+?)\s+"
    r"(?P<fx>[\d,]+\.\d{2})\s+(?P<qty>\d+)\s+(?P<gross>[\d,]+)\s+(?P<settled>[\d,]+)\s+"
    r"(?P<unit>[\d,]+)\s+(?P<fee>[\d,]+)\s+(?P<tax>[\d,]+)\s+(?P<repay>[\d,]+)\s+"
    r"(?P<bal>\d+)\s+(?P<cash>[\d,]+)$"
)
USD = re.compile(r"\(\$\s*([\d,]+\.\d+)\)")
ISIN = re.compile(r"^\((?P<code>[A-Z]{2}[A-Z0-9]{9}\d)\)")
PERIOD = re.compile(
    r"조회\s*기간\s*(\d{4})년\s*(\d{1,2})월\s*(\d{1,2})일\s*~\s*(\d{4})년\s*(\d{1,2})월\s*(\d{1,2})일"
)
MAX_BYTES = 5 * 1024 * 1024


class StatementError(ValueError):
    """거래내역서로 읽을 수 없는 파일."""


@dataclass
class ParsedTrade:
    settle_date: date
    side: str  # BUY / SELL
    name: str
    isin: str
    quantity: int
    fx_rate: Decimal
    gross_krw: Decimal
    settled_krw: Decimal
    fee_krw: Decimal
    tax_krw: Decimal
    gross_usd: Decimal
    settled_usd: Decimal
    fee_usd: Decimal
    tax_usd: Decimal
    balance_qty: int


@dataclass
class Statement:
    period_start: date | None
    period_end: date | None
    trades: list[ParsedTrade] = field(default_factory=list)
    opening_qty: int = 0  # 조회 기간 시작 전에 이미 갖고 있던 수량

    @property
    def isins(self) -> set[str]:
        return {t.isin for t in self.trades}

    @property
    def name(self) -> str | None:
        return self.trades[0].name if self.trades else None


def _num(s: str) -> Decimal:
    return Decimal(s.replace(",", ""))


def _lines(source: bytes | str | Path) -> list[str]:
    if isinstance(source, (str, Path)):
        source = Path(source).read_bytes()
    if len(source) > MAX_BYTES:
        raise StatementError("파일이 5MB보다 큽니다. 토스 거래내역서 PDF인지 확인하세요.")
    if not source.startswith(b"%PDF"):
        raise StatementError("PDF 파일이 아닙니다.")
    try:
        with pdfplumber.open(io.BytesIO(source)) as pdf:
            lines: list[str] = []
            for page in pdf.pages:
                lines += (page.extract_text() or "").splitlines()
            return lines
    except Exception as e:  # 손상된 PDF 등
        raise StatementError("PDF를 열 수 없습니다. 파일이 손상되었거나 암호가 걸려 있습니다.") from e


def parse_statement(source: bytes | str | Path) -> Statement:
    lines = _lines(source)
    period_start = period_end = None
    trades: list[ParsedTrade] = []
    pending: dict | None = None

    for raw in lines:
        line = raw.strip()
        if period_start is None and (m := PERIOD.search(line)):
            y1, m1, d1, y2, m2, d2 = map(int, m.groups())
            period_start, period_end = date(y1, m1, d1), date(y2, m2, d2)
            continue
        if m := ROW.match(line):
            pending = m.groupdict()
            continue
        if pending and line.startswith("("):
            usd = USD.findall(line)
            code = ISIN.match(line)
            if len(usd) < 5 or not code:
                raise StatementError(f"{pending['date']} 거래의 달러 금액 줄을 읽지 못했습니다.")
            # 달러 줄 순서: 거래대금, 정산금액, 단가, 수수료, 제세금, 변제, 잔액
            trades.append(ParsedTrade(
                settle_date=date(*map(int, pending["date"].split("."))),
                side="BUY" if pending["type"] == "구매" else "SELL",
                name=pending["name"].strip(),
                isin=code.group("code"),
                quantity=int(pending["qty"]),
                fx_rate=_num(pending["fx"]),
                gross_krw=_num(pending["gross"]),
                settled_krw=_num(pending["settled"]),
                fee_krw=_num(pending["fee"]),
                tax_krw=_num(pending["tax"]),
                gross_usd=_num(usd[0]),
                settled_usd=_num(usd[1]),
                fee_usd=_num(usd[3]),
                tax_usd=_num(usd[4]),
                balance_qty=int(pending["bal"]),
            ))
            pending = None

    if not trades:
        raise StatementError("거래 내역을 찾지 못했습니다. 토스증권 '해외주식' 거래내역서인지 확인하세요.")

    stmt = Statement(period_start, period_end, trades)
    stmt.opening_qty = check_balances(trades)
    return stmt


def check_balances(trades: list[ParsedTrade]) -> int:
    """잔고 열과 수량 흐름이 맞는지 확인하고, 기간 시작 전 보유 수량을 돌려준다."""
    first = trades[0]
    opening = first.balance_qty - (first.quantity if first.side == "BUY" else -first.quantity)
    if opening < 0:
        raise StatementError("첫 거래의 잔고가 맞지 않습니다.")
    held = opening
    for t in trades:
        held += t.quantity if t.side == "BUY" else -t.quantity
        if held != t.balance_qty:
            raise StatementError(
                f"{t.settle_date} 거래에서 잔고가 맞지 않습니다 (계산 {held}주, 내역서 {t.balance_qty}주). "
                "여러 종목이 섞인 파일이면 종목을 하나만 골라 다시 발급하세요."
            )
    return opening
