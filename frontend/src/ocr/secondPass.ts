/**
 * 두 번 읽기 (D26).
 * 1차: 캡처 전체를 읽어 탭 줄을 찾고 후보를 고른다 (페이지 나누기 자동). 후보가 있으면 여기서 끝난다.
 * 2차(보조): 1차 후보가 하나도 없을 때만 다시 읽는다. 2차는 1차가 고른 후보를 바꾸지 않는다.
 *   실제 캡처 8장에서 2차 결과로 후보를 정하면 1차가 맞힌 원 모드 맨 위 2장을 놓쳤다 (D26).
 *   - 띠 안에 달러 줄이 있으면 큰 달러 금액의 오른쪽만 잘라 3배로 키워 읽는다 (dollarStrip.ts).
 *     이때만 "4. 826원"처럼 구분 기호 뒤 빈칸도 천 단위로 받는다 (looseThousands).
 *   - 달러 줄이 없으면 탭 줄 위 띠(못 찾으면 위쪽 35%)를 폭 전체로 잘라 키워 읽는다.
 *   어느 쪽이든 회색조·대비를 맞춘다 (enhance.ts).
 *
 * 탭 줄을 못 찾은 화면(홈 등)의 띠 아래 금액은 1차 결과에서 가져온다.
 */
import { bandFor, pickPriceCandidates, splitByBand, type Band, type PickOptions, type PriceReading } from "./candidates";
import { DOLLAR_STRIP_SCALE, findDollarStrip } from "./dollarStrip";
import { openReader, type OcrOptions, type OcrPass, type PageSeg } from "./engine";
import { BAND_SCALE, cropBand, cropRect, type CropRect, type CroppedBand } from "./image";
import { groupLines, type OcrLine } from "./lines";

/** 2차 읽기 페이지 나누기 기본값. 가짜 화면 비교 결과는 DECISIONS D26 */
export const SECOND_PASS_SEG: PageSeg = "block";

export interface PriceReadOptions extends OcrOptions, PickOptions {
  /** false면 1차 후보가 없어도 2차를 돌리지 않는다 (비교 시험용) */
  secondPass?: boolean;
  secondSeg?: PageSeg;
  /** 달러 줄이 없을 때 위쪽 띠를 키우는 배율 (달러 줄 오른쪽은 늘 DOLLAR_STRIP_SCALE) */
  scale?: number;
}

/** 후보를 어느 읽기에서 가져왔는지 */
export type ReadingSource = "first" | "second";

export interface PriceRead {
  loadMs: number;
  first: OcrPass;
  firstLines: OcrLine[];
  band: Band;
  /** 1차 후보가 없어서 2차를 돌렸을 때만 있다. strip은 달러 줄 오른쪽을 잘랐을 때 그 사각형, 위쪽 띠면 null */
  second: { pass: OcrPass; lines: OcrLine[]; crop: CroppedBand; strip: CropRect | null } | null;
  reading: PriceReading;
  from: ReadingSource;
}

/**
 * 1차 후보가 하나라도 있으면 1차 결과를 그대로 쓴다. 없을 때만 2차 후보를 쓰고,
 * 2차도 후보가 없으면 1차의 안내를 그대로 둔다 (2차는 보조라서 1차 결과를 덮어쓰지 않는다).
 */
export function mergeReadings(first: PriceReading, second: PriceReading | null): { reading: PriceReading; from: ReadingSource } {
  if (first.candidates.length > 0 || !second || second.candidates.length === 0) return { reading: first, from: "first" };
  return { reading: second, from: "second" };
}

export async function readPrice(
  image: Blob,
  size: { width: number; height: number },
  opts: PriceReadOptions = {},
): Promise<PriceRead> {
  const { secondPass = true, secondSeg = SECOND_PASS_SEG, scale = BAND_SCALE, ...rest } = opts;
  const reader = await openReader(rest);
  try {
    const first = await reader.read(image, "auto");
    const firstLines = groupLines(first.words);
    const band = bandFor(firstLines, size.height);
    const firstSplit = splitByBand(firstLines, size.height);
    const firstReading = pickPriceCandidates(firstSplit, rest);
    if (!secondPass || firstReading.candidates.length > 0) {
      return { loadMs: reader.loadMs, first, firstLines, band, second: null, reading: firstReading, from: "first" };
    }

    const strip = findDollarStrip(firstLines, band, size.width, rest.dollarByDecimal);
    const crop = strip ? await cropRect(image, strip, DOLLAR_STRIP_SCALE) : await cropBand(image, band, scale);
    const pass = await reader.read(crop.image, secondSeg);
    const lines = groupLines(pass.words);
    const secondReading = pickPriceCandidates({ ...firstSplit, band: lines }, { ...rest, looseThousands: strip !== null });
    const { reading, from } = mergeReadings(firstReading, secondReading);
    return { loadMs: reader.loadMs, first, firstLines, band, second: { pass, lines, crop, strip }, reading, from };
  } finally {
    await reader.close(); // 다 읽으면 워커와 이미지를 메모리에서 버린다
  }
}
