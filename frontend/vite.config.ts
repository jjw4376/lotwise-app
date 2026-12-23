import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { defineConfig, loadEnv, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import { OCR_FILES } from "./src/ocr/files";
import { findCdnHosts, findUrls, stripCdnDefaults } from "./src/ocr/buildGuard";
import aitDevtools from "@apps-in-toss/devtools/unplugin";
import pkg from "./package.json" with { type: "json" };

// 기기 안 글자 인식 파일(엔진·워커·한국어 데이터)을 앱 안 ocr/ 폴더로 내보낸다. CDN에서 받지 않기 위해서다.
// 목록은 src/ocr/files.ts 한 곳에 있다. 개발 서버는 node_modules에서 바로 읽어 준다.
// 빌드에는 VITE_OCR_LAB=1일 때만 넣는다 (지금은 시험판 단계라 정식 빌드를 13MB 키우지 않는다).
const require = createRequire(import.meta.url);
const OCR_SOURCES: Record<string, string> = {
  [OCR_FILES.worker]: join(dirname(require.resolve("tesseract.js/package.json")), "dist", OCR_FILES.worker),
  ...Object.fromEntries(
    OCR_FILES.cores.map((f) => [f, join(dirname(require.resolve("tesseract.js-core/package.json")), f)]),
  ),
  // 가벼운 판(LSTM 전용 정수 모델). 엔진도 LSTM 전용으로 띄운다
  [OCR_FILES.lang]: join(dirname(require.resolve("@tesseract.js-data/kor/package.json")), "4.0.0_best_int", OCR_FILES.lang),
};

/** 글자 인식 파일을 읽는다. 워커는 CDN 기본 주소를 지운 판으로 (엔진·언어 기본값 두 곳이 있어야 한다) */
function readOcrFile(name: string): Buffer {
  const raw = readFileSync(OCR_SOURCES[name]);
  if (name !== OCR_FILES.worker) return raw;
  const { code, count } = stripCdnDefaults(raw.toString("utf8"));
  if (count !== 2) {
    throw new Error(
      `${name}에서 CDN 기본 주소를 ${count}곳 찾았습니다(2곳이어야 함). tesseract.js가 바뀌었을 수 있으니 src/ocr/buildGuard.ts를 확인하세요.`,
    );
  }
  return Buffer.from(code, "utf8");
}

const isTesseract = (id: string) => id.replaceAll("\\", "/").includes("node_modules/tesseract.js/");
const TEXT_FILE = /\.(js|css|html|json|svg|txt)$/;

function ocrAssets(emit: boolean): Plugin {
  let strippedInChunks = 0;
  return {
    name: "lotwise-ocr-assets",
    configureServer(server) {
      // 개발 서버: ocr/ 파일을 node_modules에서 바로 준다. 화면 쪽 workerPath 기본값은 개발 중에는 남는다
      // (라이브러리를 미리 묶는 단계라 바꿀 수 없다). 빌드 결과물에서는 지운다.
      server.middlewares.use((req, res, next) => {
        const name = req.url?.split("?")[0].match(/\/ocr\/([^/]+)$/)?.[1];
        if (!name || !OCR_SOURCES[name]) return next();
        res.setHeader("Content-Type", name.endsWith(".js") ? "text/javascript" : "application/octet-stream");
        res.end(readOcrFile(name));
      });
    },
    renderStart() {
      strippedInChunks = 0;
    },
    // 화면 쪽 tesseract.js 조각의 workerPath 기본값(jsdelivr)을 지운다
    renderChunk(code, chunk) {
      if (!chunk.moduleIds.some(isTesseract)) return null;
      const r = stripCdnDefaults(code);
      strippedInChunks += r.count;
      return { code: r.code, map: null };
    },
    generateBundle() {
      if (!emit) return;
      for (const name of Object.keys(OCR_SOURCES)) {
        this.emitFile({ type: "asset", fileName: `ocr/${name}`, source: readOcrFile(name) });
      }
    },
    // 빌드 결과물 검사: 어디에도 CDN 호스트가 없고, 글자 인식 파일에는 http(s) 주소가 하나도 없어야 한다
    writeBundle(_options, bundle) {
      const problems: string[] = [];
      let ocrChunks = 0;
      for (const [fileName, out] of Object.entries(bundle)) {
        if (out.type === "asset" && !TEXT_FILE.test(fileName)) continue; // wasm·gz 같은 이진 파일
        const text = out.type === "chunk" ? out.code
          : typeof out.source === "string" ? out.source : Buffer.from(out.source).toString("utf8");
        const hosts = findCdnHosts(text);
        if (hosts.length) problems.push(`${fileName}: CDN 주소 ${hosts.join(", ")}`);
        const tesseractChunk = out.type === "chunk" && out.moduleIds.some(isTesseract);
        if (tesseractChunk) ocrChunks += 1;
        const urls = tesseractChunk || fileName.startsWith("ocr/") ? findUrls(text) : [];
        if (urls.length) problems.push(`${fileName}: 글자 인식 파일에 외부 주소 ${urls.join(", ")}`);
      }
      if (emit && (ocrChunks === 0 || strippedInChunks === 0)) {
        problems.push(`tesseract.js 조각 ${ocrChunks}개, 지운 기본 주소 ${strippedInChunks}곳 (둘 다 1 이상이어야 함). src/ocr/buildGuard.ts를 확인하세요.`);
      }
      if (problems.length) throw new Error(`빌드 결과물 외부 주소 검사 실패\n- ${problems.join("\n- ")}`);
      if (emit) this.info(`외부 주소 검사 통과: CDN 주소 0, 글자 인식 파일의 외부 주소 0 (지운 기본 주소: 조각 ${strippedInChunks}곳, 워커 2곳)`);
    },
  };
}

// 모드 두 가지
// - 기본(웹): 브라우저 저장소를 쓰는 웹 버전
// - toss: 앱인토스 미니앱. 개발 중에는 devtools가 토스 앱 대신 SDK를 흉내 내고 내비게이션 바를 그려 준다
export default defineConfig(({ mode, command }) => {
  const toss = mode === "toss";
  if (toss && command === "build") {
    const api = loadEnv(mode, process.cwd(), "VITE_").VITE_API_URL ?? "";
    if (!api.startsWith("https://")) {
      throw new Error(
        "미니앱 빌드에는 HTTPS 계산 서버 주소가 필요합니다. frontend/.env.toss 파일에 VITE_API_URL=https://... 를 적어 주세요.",
      );
    }
  }
  const ocrLab = (process.env.VITE_OCR_LAB ?? loadEnv(mode, process.cwd(), "VITE_").VITE_OCR_LAB) === "1";
  return {
    plugins: [react(), ocrAssets(ocrLab), ...(toss ? [aitDevtools.vite()] : [])],
    // 화면의 버전 표시는 package.json 하나에서 온다. 앱인토스 콘솔은 이 버전이 같은 번들을 다시 받지 않으므로
    // 올릴 때마다 package.json의 version을 올린다
    define: {
      __APP_VERSION__: JSON.stringify(pkg.version),
      // dev:toss는 내 PC의 계산 서버를 쓴다. .env.toss의 공개 서버 주소는 미니앱 Origin만 허용해서
      // localhost 화면에서 부르면 막히기 때문이다. 공개 서버 주소는 build:toss에서만 쓴다.
      ...(toss && command === "serve" ? { "import.meta.env.VITE_API_URL": JSON.stringify("http://127.0.0.1:8000") } : {}),
    },
    // 웹·미니앱 개발 서버를 같이 띄우면 미리 묶어 둔 라이브러리 폴더가 서로 덮여 React가 두 벌이 되는 일이 있어 나눈다
    cacheDir: toss ? "node_modules/.vite-toss" : "node_modules/.vite",
    // 개인정보 처리 안내 원문(backend/lotwise/privacy.md)을 화면에서도 읽는다
    server: { fs: { allow: [".."] } },
  };
});
