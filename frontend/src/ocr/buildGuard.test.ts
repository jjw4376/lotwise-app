import { describe, expect, it } from "vitest";
import { BLOCKED_PREFIX, findCdnHosts, findUrls, stripCdnDefaults } from "./buildGuard";

// tesseract.js 7의 실제 기본값 모양 (worker.min.js, 지연 로딩 조각)
const WORKER = 'b=s||"https://cdn.jsdelivr.net/npm/@tesseract.js-data/".concat(i);c=o||"https://cdn.jsdelivr.net/npm/tesseract.js-core@v".concat(h)';
const MAIN = "workerPath:`https://cdn.jsdelivr.net/npm/tesseract.js@v${s}/dist/worker.min.js`";

describe("stripCdnDefaults", () => {
  it("워커의 엔진·언어 기본 주소 두 곳을 쓸 수 없는 주소로 바꾼다", () => {
    const r = stripCdnDefaults(WORKER);
    expect(r.count).toBe(2);
    expect(r.code).not.toContain("jsdelivr");
    expect(r.code).toContain(`"${BLOCKED_PREFIX}@tesseract.js-data/"`);
    expect(r.code).toContain(`"${BLOCKED_PREFIX}tesseract.js-core@v"`);
  });

  it("화면 쪽 workerPath 기본값도 바꾼다", () => {
    const r = stripCdnDefaults(MAIN);
    expect(r.count).toBe(1);
    expect(findUrls(r.code)).toEqual([]);
  });

  it("바꿀 것이 없으면 0을 돌려준다 (빌드는 이것을 보고 멈춘다)", () => {
    expect(stripCdnDefaults("const a = 1;")).toEqual({ code: "const a = 1;", count: 0 });
  });

  it("바꾼 주소는 http(s)가 아니어서 브라우저가 네트워크로 보내지 않는다", () => {
    expect(new URL(`${BLOCKED_PREFIX}tesseract.js-core@v7/x.js`).protocol).toBe("ocr-path-not-set:");
  });
});

describe("검사", () => {
  it("CDN 호스트를 찾는다", () => {
    expect(findCdnHosts('import("https://unpkg.com/x")')).toEqual(["unpkg.com"]);
    expect(findCdnHosts(WORKER)).toEqual(["cdn.jsdelivr.net"]);
    expect(findCdnHosts('"http://www.w3.org/2000/svg"')).toEqual([]);
  });

  it("http(s) 주소를 모두 찾는다", () => {
    expect(findUrls('a="https://example.com/a.js" b=`http://x.test/`')).toEqual(["https://example.com/a.js", "http://x.test/"]);
    expect(findUrls(stripCdnDefaults(WORKER).code)).toEqual([]);
  });
});
