/**
 * 고른 이미지를 글자 인식에 넘기기 전에 준비한다. 이미지는 메모리에서만 다루고 저장하지 않는다.
 *
 * 휴대폰 캡처(가로 1080쯤, 세로 2400 안팎)는 줄이지 않고 그대로 읽는다. 줄이면 헤더의 작은 글씨가 깨진다.
 * 긴 변이 2500px를 넘는 사진(카메라로 찍은 화면 등)만 긴 변을 2500px로 줄인다.
 */
import { enhanceForOcr } from "./enhance";

export const MAX_LONG_SIDE = 2500;

export interface PreparedImage {
  image: Blob;
  width: number;
  height: number;
  /** 줄였으면 원래 크기 */
  resizedFrom: { width: number; height: number } | null;
}

/** 줄일 크기. 줄일 필요가 없으면 null */
export function targetSize(width: number, height: number, max = MAX_LONG_SIDE): { width: number; height: number } | null {
  const long = Math.max(width, height);
  if (long <= max) return null;
  const ratio = max / long;
  return { width: Math.round(width * ratio), height: Math.round(height * ratio) };
}

export async function prepareImage(file: Blob): Promise<PreparedImage> {
  if (!file.type.startsWith("image/")) throw new Error("이미지 파일이 아니에요. 화면 캡처 이미지를 골라 주세요.");
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    throw new Error("이미지를 열지 못했어요. 다른 캡처 이미지를 골라 주세요.");
  }
  try {
    const { width, height } = bitmap;
    const size = targetSize(width, height);
    if (!size) return { image: file, width, height, resizedFrom: null };
    const canvas = document.createElement("canvas");
    canvas.width = size.width;
    canvas.height = size.height;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("이 기기에서 이미지를 줄이지 못했어요.");
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(bitmap, 0, 0, size.width, size.height);
    const image = await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("이미지를 줄이지 못했어요."))), "image/png"),
    );
    return { image, ...size, resizedFrom: { width, height } };
  } finally {
    bitmap.close();
  }
}

export interface CroppedBand {
  image: Blob;
  width: number;
  height: number;
  scale: number;
  /** 어두운 배경이라 뒤집었는지 */
  inverted: boolean;
}

/** 2차 읽기 띠를 키울 배율과 한계. 키운 띠의 긴 변이 이 값을 넘으면 배율을 낮춘다 (읽기 시간·메모리) */
export const BAND_SCALE = 2;
const MAX_BAND_SIDE = 4000;

/** 자를 사각형 (원본 이미지 좌표). 이미지 밖으로 나간 부분은 잘라 낸다 */
export interface CropRect {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/** 이미지에서 위쪽 띠(top~bottom, 폭 전체)를 잘라 scale배로 키운다 (cropRect) */
export function cropBand(image: Blob, band: { top: number; bottom: number }, scale = BAND_SCALE): Promise<CroppedBand> {
  return cropRect(image, { x0: 0, y0: band.top, x1: Number.POSITIVE_INFINITY, y1: band.bottom }, scale);
}

/**
 * 이미지에서 사각형을 잘라 scale배로 키우고 회색조·대비를 맞춘다 (enhance.ts).
 * 메모리에서만 다루고 저장하지 않는다.
 */
export async function cropRect(image: Blob, rect: CropRect, scale = BAND_SCALE): Promise<CroppedBand> {
  const bitmap = await createImageBitmap(image);
  try {
    const left = Math.max(0, Math.floor(rect.x0));
    const right = Math.min(bitmap.width, Math.ceil(rect.x1));
    const top = Math.max(0, Math.floor(rect.y0));
    const bottom = Math.min(bitmap.height, Math.ceil(rect.y1));
    if (bottom - top < 1 || right - left < 1) throw new Error("읽을 띠가 비어 있어요.");
    const k = Math.min(scale, MAX_BAND_SIDE / Math.max(right - left, bottom - top));
    const width = Math.round((right - left) * k);
    const height = Math.round((bottom - top) * k);
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) throw new Error("이 기기에서 이미지를 키우지 못했어요.");
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(bitmap, left, top, right - left, bottom - top, 0, 0, width, height);
    const pixels = ctx.getImageData(0, 0, width, height);
    const { inverted } = enhanceForOcr(pixels.data);
    ctx.putImageData(pixels, 0, 0);
    const out = await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("키운 이미지를 만들지 못했어요."))), "image/png"),
    );
    return { image: out, width, height, scale: k, inverted };
  } finally {
    bitmap.close();
  }
}
