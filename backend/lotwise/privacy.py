"""개인정보 처리 안내 공개 페이지 (/privacy).

원문은 같은 폴더의 privacy.md 한 곳에만 있다. 화면(내 정보 → 개인정보 처리 안내)도 같은 파일을 읽는다.
앱인토스 콘솔에 개인정보처리방침 주소가 필요하면 https://<계산 서버>/privacy 를 쓴다.
쓰는 문법은 '# 제목', '## 소제목', '- 항목', 빈 줄로 나눈 문단뿐이다.
"""
from __future__ import annotations

from html import escape
from pathlib import Path

SOURCE = Path(__file__).with_name("privacy.md")


def blocks(text: str) -> list[tuple[str, object]]:
    """('h1'|'h2'|'p', 문자열) 또는 ('ul', [항목...])의 목록."""
    out: list[tuple[str, object]] = []
    para: list[str] = []
    items: list[str] = []

    def flush():
        if para:
            out.append(("p", " ".join(para)))
            para.clear()
        if items:
            out.append(("ul", list(items)))
            items.clear()

    for raw in text.splitlines():
        line = raw.strip()
        if not line:
            flush()
        elif line.startswith("## "):
            flush(); out.append(("h2", line[3:]))
        elif line.startswith("# "):
            flush(); out.append(("h1", line[2:]))
        elif line.startswith("- "):
            if para:
                flush()
            items.append(line[2:])
        else:
            if items:
                flush()
            para.append(line)
    flush()
    return out


def render_html() -> str:
    body = []
    title = "개인정보 처리 안내"
    for kind, value in blocks(SOURCE.read_text(encoding="utf-8")):
        if kind == "ul":
            body.append("<ul>" + "".join(f"<li>{escape(v)}</li>" for v in value) + "</ul>")  # type: ignore[union-attr]
        else:
            if kind == "h1":
                title = str(value)
            body.append(f"<{kind}>{escape(str(value))}</{kind}>")
    return f"""<!doctype html>
<html lang="ko"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>{escape(title)} · 분할매수 손익 계산기</title>
<style>
body{{margin:0;background:#fff;color:#191f28;font:16px/1.65 -apple-system,BlinkMacSystemFont,"Apple SD Gothic Neo","Malgun Gothic",sans-serif}}
main{{max-width:640px;margin:0 auto;padding:32px 16px 64px}}
h1{{font-size:24px;margin:0 0 16px}} h2{{font-size:18px;margin:32px 0 8px}}
ul{{padding-left:20px;margin:8px 0}} li{{margin:4px 0}} p{{margin:8px 0}}
</style></head>
<body><main>{"".join(body)}</main></body></html>"""
