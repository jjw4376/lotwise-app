// 기기 안 글자 인식에 쓰는 파일 목록. 화면(engine.ts)과 빌드 설정(vite.config.ts)이 함께 쓴다.
// 앱 안 ocr/ 폴더에 이 파일들이 있어야 CDN에서 받지 않는다.
export const OCR_DIR = "ocr/";
export const OCR_FILES = {
  worker: "worker.min.js",
  // 엔진은 기기가 지원하는 명령어에 따라 라이브러리가 이 셋 중 하나를 고른다 (tesseract.js getCore.js)
  cores: ["tesseract-core-relaxedsimd-lstm.wasm.js", "tesseract-core-simd-lstm.wasm.js", "tesseract-core-lstm.wasm.js"],
  lang: "kor.traineddata.gz",
} as const;
