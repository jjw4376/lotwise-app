/**
 * 빌드 때 쓰는 글자 인식 파일 검사 (vite.config.ts가 부른다. 화면 코드는 쓰지 않는다).
 *
 * tesseract.js는 workerPath·corePath·langPath가 비면 jsdelivr CDN에서 받는다. 우리는 세 경로를 모두 앱 안으로
 * 지정하지만, 설정이 잘못돼도 CDN으로 새지 않도록 기본 주소를 쓸 수 없는 주소로 바꾼다.
 * 그러면 경로가 빠졌을 때 네트워크 요청 없이 실패하고, 오류에 BLOCKED_PREFIX가 보인다.
 */
export const CDN_PREFIX = "https://cdn.jsdelivr.net/npm/";
export const BLOCKED_PREFIX = "ocr-path-not-set:/";

/** 빌드 어디에도 있으면 안 되는 CDN 호스트 */
export const CDN_HOSTS = [
  "cdn.jsdelivr.net",
  "unpkg.com",
  "cdnjs.cloudflare.com",
  "tessdata.projectnaptha.com",
  "raw.githubusercontent.com",
  "esm.sh",
  "cdn.skypack.dev",
] as const;

export function stripCdnDefaults(code: string): { code: string; count: number } {
  const parts = code.split(CDN_PREFIX);
  return { code: parts.join(BLOCKED_PREFIX), count: parts.length - 1 };
}

export function findCdnHosts(text: string): string[] {
  return CDN_HOSTS.filter((h) => text.includes(h));
}

/** 글자 인식 파일 안의 http(s) 주소. 기본값을 지운 뒤에는 하나도 없어야 한다 */
export function findUrls(text: string): string[] {
  return [...new Set(text.match(/https?:\/\/[^\s"'`)<>]+/g) ?? [])];
}
