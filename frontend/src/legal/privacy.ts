// 개인정보 처리 안내. 원문은 backend/lotwise/privacy.md 한 곳에 있고, 서버의 /privacy 공개 페이지와 이 화면이 함께 쓴다.
import source from "../../../backend/lotwise/privacy.md?raw";

export type Block =
  | { kind: "h1" | "h2" | "p"; text: string }
  | { kind: "ul"; items: string[] };

/** '# 제목', '## 소제목', '- 항목', 빈 줄로 나눈 문단만 해석한다 (서버 privacy.py와 같은 규칙). */
export function parse(text: string): Block[] {
  const out: Block[] = [];
  let para: string[] = [];
  let items: string[] = [];
  const flush = () => {
    if (para.length) { out.push({ kind: "p", text: para.join(" ") }); para = []; }
    if (items.length) { out.push({ kind: "ul", items }); items = []; }
  };
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) flush();
    else if (line.startsWith("## ")) { flush(); out.push({ kind: "h2", text: line.slice(3) }); }
    else if (line.startsWith("# ")) { flush(); out.push({ kind: "h1", text: line.slice(2) }); }
    else if (line.startsWith("- ")) { if (para.length) flush(); items.push(line.slice(2)); }
    else { if (items.length) flush(); para.push(line); }
  }
  flush();
  return out;
}

export const PRIVACY = parse(source);
