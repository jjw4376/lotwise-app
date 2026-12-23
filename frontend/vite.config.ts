import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";
import aitDevtools from "@apps-in-toss/devtools/unplugin";
import pkg from "./package.json" with { type: "json" };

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
  return {
    plugins: [react(), ...(toss ? [aitDevtools.vite()] : [])],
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
