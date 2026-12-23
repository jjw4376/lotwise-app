/**
 * 기기 안 글자 인식(tesseract.js). 이미지는 이 기기 밖으로 나가지 않는다.
 *
 * - 엔진·워커·한국어 데이터는 모두 앱에 함께 넣은 파일(`ocr/`)에서 읽는다. 경로 하나라도 비우면
 *   라이브러리가 jsdelivr CDN에서 받으므로 세 경로를 반드시 모두 지정한다.
 * - 라이브러리는 이 함수를 부를 때만 불러온다(지연 로딩). 첫 화면 번들은 그대로다.
 * - 한국어 데이터는 가벼운 판(4.0.0_best_int, LSTM 전용)이라 엔진도 LSTM 전용(OEM 1)으로 띄운다.
 * - 인식 데이터를 기기 저장소(IndexedDB)에 남기지 않는다(cacheMethod: "none"). 앱 안 파일이라 다시 받아도 빠르다.
 */
import type { Page, PSM } from "tesseract.js";
import { OCR_DIR, OCR_FILES } from "./files";
import type { OcrWord } from "./lines";

export { OCR_FILES };

export interface OcrPaths {
  workerPath: string;
  corePath: string;
  langPath: string;
}

/** 앱 안 `ocr/` 폴더의 절대 주소. Blob 워커의 importScripts는 상대 주소를 풀지 못하므로 절대 주소로 만든다. */
export function ocrPaths(base: string = new URL(import.meta.env.BASE_URL, document.baseURI).href): OcrPaths {
  const dir = new URL(OCR_DIR, base).href;
  return {
    workerPath: new URL(OCR_FILES.worker, dir).href,
    corePath: dir.replace(/\/$/, ""),
    langPath: dir.replace(/\/$/, ""),
  };
}

export interface OcrOptions {
  /** true면 라이브러리 기본값처럼 Blob URL 워커(importScripts)를 쓴다. 기본은 파일 주소 직접(실제 폰에서 확인, D26) */
  blobWorker?: boolean;
  onProgress?: (status: string, progress: number) => void;
  /** 시험판 전용: 경로 하나를 빼서 CDN으로 새지 않고 실패하는지 확인한다 (빌드 결과물에서만) */
  omitPath?: keyof OcrPaths;
}

/**
 * 페이지 나누기 방식: auto = 자동(PSM 3), block = 한 덩어리(PSM 6, 라이브러리 기본값),
 * line = 한 줄(PSM 7), sparse = 흩어진 글자(PSM 11).
 * 1차(전체) 읽기는 auto. 2차(띠) 읽기 방식은 secondPass.ts에 비교 결과와 함께 적는다.
 */
export type PageSeg = "auto" | "block" | "line" | "sparse";

export interface OcrPass {
  text: string;
  /** 단어마다 글자와 위치 (줄 묶기에 쓴다) */
  words: OcrWord[];
  confidence: number;
  /** 이 이미지를 읽는 데 걸린 시간 */
  ms: number;
}

export interface OcrReader {
  /** 워커·엔진·한국어 데이터를 띄우는 데 걸린 시간 (첫 실행 로딩) */
  loadMs: number;
  read(image: Blob, pageSeg: PageSeg): Promise<OcrPass>;
  /** 워커와 이미지를 메모리에서 버린다. 다 읽으면 꼭 부른다 */
  close(): Promise<void>;
}

/** 워커를 한 번 띄워 여러 번 읽는다 (1차 전체, 2차 띠) */
export async function openReader({ blobWorker = false, onProgress, omitPath }: OcrOptions = {}): Promise<OcrReader> {
  const started = performance.now();
  const { createWorker, OEM, PSM } = await import("tesseract.js");
  const paths: Partial<OcrPaths> = ocrPaths();
  if (omitPath) delete paths[omitPath]; // 키를 지워야 라이브러리 기본값(빌드에서 지운 CDN 주소)이 쓰인다

  // tesseract.js는 언어 데이터·초기화 오류를 삼키고(createWorker 끝의 .catch) errorHandler로만 알린다.
  // 그대로 두면 데이터 파일을 못 받았을 때 createWorker가 끝나지 않으므로, 오류를 받으면 바로 실패시킨다.
  let fail: (e: Error) => void = () => {};
  const failed = new Promise<never>((_, reject) => { fail = reject; });
  failed.catch(() => {}); // 읽기가 끝난 뒤 늦게 온 오류가 처리되지 않은 거절로 남지 않게
  const worker = await Promise.race([
    createWorker("kor", OEM.LSTM_ONLY, {
      ...paths,
      workerBlobURL: blobWorker,
      cacheMethod: "none",
      gzip: true,
      logger: (m) => onProgress?.(m.status, m.progress),
      errorHandler: (e) => fail(new Error(String(e))),
    }),
    failed,
  ]);
  const modes: Record<PageSeg, PSM> = { auto: PSM.AUTO, block: PSM.SINGLE_BLOCK, line: PSM.SINGLE_LINE, sparse: PSM.SPARSE_TEXT };
  return {
    loadMs: Math.round(performance.now() - started),
    async read(image, pageSeg) {
      const t = performance.now();
      await worker.setParameters({ tessedit_pageseg_mode: modes[pageSeg] });
      const { data } = await worker.recognize(image, {}, { text: true, blocks: true });
      return { text: data.text, words: wordsOf(data), confidence: data.confidence, ms: Math.round(performance.now() - t) };
    },
    async close() {
      await worker.terminate();
    },
  };
}

/** 글자 인식 결과(블록 → 문단 → 줄 → 단어)에서 단어만 꺼낸다 */
export function wordsOf(page: Pick<Page, "blocks">): OcrWord[] {
  return (page.blocks ?? []).flatMap((b) =>
    b.paragraphs.flatMap((p) => p.lines.flatMap((l) => l.words.map((w) => ({ text: w.text, bbox: w.bbox })))),
  );
}
