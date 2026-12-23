"""테스트용 가짜 토스 거래내역서 PDF를 만든다.

실제 거래내역서에는 성명·계좌번호가 있어 저장소에 올리지 않는다.
대신 같은 줄 구성의 PDF를 테스트 때마다 만들어 쓴다 (개인정보 줄은 가짜 값).
"""
from __future__ import annotations

import io
from collections.abc import Iterable

from reportlab.lib.pagesizes import A4, landscape
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.cidfonts import UnicodeCIDFont
from reportlab.pdfgen import canvas

FONT = "HYGothic-Medium"
pdfmetrics.registerFont(UnicodeCIDFont(FONT))

NAME = "디렉시온 미국 반도체 3배 ETF"
ISIN = "US25459W4583"


def row(date: str, side: str, fx: str, qty: int, gross: str, settled: str, unit: str,
        fee: str, tax: str, bal: int, usd: tuple[str, ...], isin: str = ISIN) -> tuple[str, str]:
    """원화 줄 + 달러 줄. usd = (거래대금, 정산금액, 단가, 수수료, 제세금)."""
    kind = "구매" if side == "BUY" else "판매"
    krw = f"{date} {kind} {NAME} {fx} {qty} {gross} {settled} {unit} {fee} {tax} 0 {bal} 100,000"
    dollars = " ".join(f"($ {v})" for v in (*usd, "0.00", "70.00"))
    return krw, f"({isin}) {dollars}"


def make_pdf(rows: Iterable[tuple[str, str]], period: str = "2026년 1월 1일 ~ 2026년 12월 31일") -> bytes:
    buf = io.BytesIO()
    c = canvas.Canvas(buf, pagesize=landscape(A4))
    c.setFont(FONT, 8)
    y = 560
    header = [
        "거래내역서",
        "요청 고객 발급기준",
        "성명 홍길동 종목 " + NAME + f"({ISIN})",
        "계좌 번호 000-00-000000 원화-외화 거래구분 달러",
        "거래구분 주식거래",
        f"조회 기간 {period}",
        "거래일자 거래구분 종목명(종목코드) 환율 거래수량 거래대금 정산금액 단가 수수료 제세금 변제/연체합 잔고 잔액",
    ]
    for line in header:
        c.drawString(30, y, line)
        y -= 14
    for krw, usd in rows:
        c.drawString(30, y, krw)
        c.drawString(30, y - 11, usd)
        y -= 26
        if y < 40:
            c.showPage()
            c.setFont(FONT, 8)
            y = 560
    c.save()
    return buf.getvalue()


# 예시 원장(tests/fixtures/soxl_trades_2026.csv)의 일부와 같은 가짜 값 (5/11 6주 매수 → 5/12 6주 매도)
SOXL_ROWS = [
    row("2026.05.04", "BUY", "1,000.00", 1, "80,000", "80,080", "80,000", "80", "0", 1,
        ("80.00", "80.08", "80.00", "0.08", "0.00")),
    row("2026.05.11", "BUY", "1,000.00", 6, "270,000", "270,270", "45,000", "270", "0", 7,
        ("270.00", "270.27", "45.00", "0.27", "0.00")),
    row("2026.05.12", "SELL", "1,000.00", 6, "300,000", "299,690", "50,000", "300", "10", 1,
        ("300.00", "299.69", "50.00", "0.30", "0.01")),
]
