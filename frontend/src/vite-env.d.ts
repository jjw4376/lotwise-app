/// <reference types="vite/client" />
declare const __APP_VERSION__: string;

interface ImportMetaEnv {
  /** "1"이면 글자 인식 시험판(#/lab/ocr)과 엔진 파일(ocr/)을 빌드에 넣는다 */
  readonly VITE_OCR_LAB?: string;
}
