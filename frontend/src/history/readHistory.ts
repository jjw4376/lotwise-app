/**
 * 주문내역 캡처 한 장 → 체결 기록 행. 기기 안에서만 읽고 이미지를 저장하거나 보내지 않는다 (D26과 같은 원칙).
 * 엔진·줄 묶기·이미지 준비는 ocr/의 공용 부분만 쓰고, 현재가 읽기 코드(candidates·secondPass·dollarStrip)는 가져오지 않는다.
 */
import { openReader, type OcrOptions, type PageSeg } from "../ocr/engine";
import { cropRect } from "../ocr/image";
import { groupLines, type OcrLine } from "../ocr/lines";
import { readRows, type HistoryReading } from "./rows";

export interface HistoryReadOptions extends OcrOptions {
  /** 페이지 나누기 방식. 목록은 자동(PSM 3)으로 읽는다 */
  pageSeg?: PageSeg;
  /**
   * 0보다 크면 이미지 전체를 이 배율로 키우고 회색조·대비를 맞춘 뒤(어두운 배경은 뒤집어) 읽는다 (ocr/image.ts의 cropRect).
   * 0이면 받은 이미지를 그대로 읽는다
   */
  enhanceScale?: number;
}

/** 목록 읽기 기본값. 조정용 묶음으로 정했다 (3단계) */
export const HISTORY_PAGE_SEG: PageSeg = "auto";
export const HISTORY_ENHANCE_SCALE = 0;

export interface HistoryRead {
  reading: HistoryReading;
  lines: OcrLine[];
  /** 읽은 이미지 크기 (키웠으면 키운 크기) */
  size: { width: number; height: number };
  loadMs: number;
  ms: number;
}

export async function readHistory(
  image: Blob,
  size: { width: number; height: number },
  opts: HistoryReadOptions = {},
): Promise<HistoryRead> {
  const { pageSeg = HISTORY_PAGE_SEG, enhanceScale = HISTORY_ENHANCE_SCALE, ...ocr } = opts;
  let source = image;
  let readSize = size;
  if (enhanceScale > 0) {
    const crop = await cropRect(image, { x0: 0, y0: 0, x1: size.width, y1: size.height }, enhanceScale);
    source = crop.image;
    readSize = { width: crop.width, height: crop.height };
  }
  const reader = await openReader(ocr);
  try {
    const pass = await reader.read(source, pageSeg);
    const lines = groupLines(pass.words);
    return { reading: readRows(lines, readSize), lines, size: readSize, loadMs: reader.loadMs, ms: pass.ms };
  } finally {
    await reader.close(); // 다 읽으면 워커와 이미지를 메모리에서 버린다
  }
}
