import { describe, expect, it } from "vitest";
import { CANNOT_READ_NOTICE, DOLLAR_ONLY_NOTICE, type PriceCandidate, type PriceReading } from "./candidates";
import { mergeReadings } from "./secondPass";

const candidate = (value: string): PriceCandidate => ({
  value, text: `${value}원`, line: `${value}원`, nextLine: "", kind: "other", inRegion: true, caution: null,
});
const found = (...values: string[]): PriceReading => ({
  candidates: values.map(candidate), notice: null, hint: null, tabLineFound: true,
});
const none = (notice: string): PriceReading => ({ candidates: [], notice, hint: null, tabLineFound: true });

describe("mergeReadings: 2차는 1차 후보가 없을 때만 쓰는 보조", () => {
  it("1차 후보가 있으면 2차 후보가 달라도 1차를 그대로 쓴다", () => {
    const first = found("52468");
    const { reading, from } = mergeReadings(first, found("4096"));
    expect(from).toBe("first");
    expect(reading).toBe(first);
  });

  it("1차 후보가 있는데 2차가 안내를 내도 1차를 쓴다", () => {
    const first = found("52468");
    expect(mergeReadings(first, none(CANNOT_READ_NOTICE)).reading).toBe(first);
  });

  it("1차 후보가 없으면 2차 후보를 쓴다", () => {
    const second = found("52468");
    const { reading, from } = mergeReadings(none(CANNOT_READ_NOTICE), second);
    expect(from).toBe("second");
    expect(reading).toBe(second);
  });

  it("둘 다 후보가 없으면 1차 안내를 그대로 둔다", () => {
    const first = none(DOLLAR_ONLY_NOTICE);
    const { reading, from } = mergeReadings(first, none(CANNOT_READ_NOTICE));
    expect(from).toBe("first");
    expect(reading.notice).toBe(DOLLAR_ONLY_NOTICE);
  });

  it("2차를 돌리지 않았으면(null) 1차를 쓴다", () => {
    const first = none(CANNOT_READ_NOTICE);
    expect(mergeReadings(first, null)).toEqual({ reading: first, from: "first" });
  });
});
