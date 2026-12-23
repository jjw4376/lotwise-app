"""개인정보 처리 안내 페이지."""
from fastapi.testclient import TestClient

from lotwise.api import app
from lotwise.privacy import SOURCE, blocks


def test_공개_페이지가_원문을_보여준다():
    with TestClient(app) as c:
        r = c.get("/privacy")
    assert r.status_code == 200
    assert r.headers["content-type"].startswith("text/html")
    html = r.text
    for must in ["개인정보 처리 안내", "저장하지 않습니다", "Render Services, Inc.", "싱가포르", "성명과 계좌번호는 읽지 않습니다", "pocketlab1112@gmail.com"]:
        assert must in html


def test_원문에_빠지면_안_되는_항목():
    kinds = blocks(SOURCE.read_text(encoding="utf-8"))
    headings = [v for k, v in kinds if k == "h2"]
    assert headings == ["다루는 정보", "다루지 않는 정보", "쓰는 목적", "저장 위치와 보관 기간",
                        "처리를 맡긴 곳 (국외)", "다른 곳에 제공하는 정보", "문의"]


def test_문법_해석():
    assert blocks("# 제목\n\n문단 한 줄\n이어지는 줄\n\n- 가\n- 나\n## 소제목") == [
        ("h1", "제목"), ("p", "문단 한 줄 이어지는 줄"), ("ul", ["가", "나"]), ("h2", "소제목")]



def test_출시용_원문에_빈_자리가_없다():
    assert "출시 전에 적습니다" not in SOURCE.read_text(encoding="utf-8")
