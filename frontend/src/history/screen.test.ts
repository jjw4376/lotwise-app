import { describe, expect, it } from "vitest";
import { groupLines } from "../ocr/lines";
import { allScreen, SIZE, stockScreen, w, words } from "./fakeList";
import { classifyScreen, DOLLAR_NOTICE, MIXED_NOTICE, NOT_LIST_NOTICE, splitColumns } from "./screen";

const classify = (ws: ReturnType<typeof words>) => classifyScreen(groupLines(ws), SIZE);

describe("splitColumns", () => {
  it("날짜 칸 · 가운데 · '주당'부터 가격 칸으로 나눈다", () => {
    const [line] = groupLines([w("4.17", 30, 300, 130, 340), ...words("가짜 종목", 230, 300), ...words("주당 12,345원", 640, 300)]);
    expect(splitColumns(line, SIZE.width)).toEqual({ date: "4.17", middle: "가짜 종목", price: "주당 12,345원" });
  });

  it("날짜·가격이 없으면 빈 글자", () => {
    const [line] = groupLines(words("3주 구매 완료", 230, 300));
    expect(splitColumns(line, SIZE.width)).toEqual({ date: "", middle: "3주 구매 완료", price: "" });
  });
});

describe("classifyScreen", () => {
  const row = { date: "4.17", name: ["가짜 종목"], status: "3주 구매 완료", price: "주당 12,345원" };

  it("머리글 '주문내역'과 'N주 구매 완료' 줄이 있으면 전체 목록, 원 표시", () => {
    expect(classify(allScreen([row, { ...row, date: undefined }]))).toMatchObject({
      kind: "list-all", unit: "won", readable: true, notice: null,
    });
  });

  it("$ 가격이면 읽지 않고 원 표시로 바꾸라고 안내한다", () => {
    expect(classify(allScreen([{ ...row, price: "주당 $12.34" }]))).toMatchObject({
      kind: "list-all", unit: "usd", readable: false, notice: DOLLAR_NOTICE,
    });
  });

  it("원과 $가 섞이면 읽지 않는다", () => {
    expect(classify(allScreen([row, { ...row, price: "주당 $12.34" }]))).toMatchObject({ unit: "mixed", readable: false, notice: MIXED_NOTICE });
  });

  it("탭 줄과 '구매 N주' 줄이 있으면 종목 탭, 머리글 티커를 읽는다", () => {
    expect(classify(stockScreen([{ date: "4.17", status: "구매 3주", price: "주당 12,345원" }]))).toMatchObject({
      kind: "list-stock", unit: "won", readable: true, ticker: "FAKE",
    });
  });

  it("머리글에 영문 대문자 단어가 둘이면 티커를 정하지 않는다", () => {
    const ws = [...stockScreen([{ status: "구매 3주", price: "주당 12,345원" }]), ...words("ETF", 300, 110, 34)];
    expect(classify(ws)).toMatchObject({ kind: "list-stock", ticker: null });
  });

  it("위쪽 상태 표시줄(5% 띠)의 영문 대문자는 티커 후보에서 뺀다", () => {
    const ws = [...stockScreen([{ status: "구매 3주", price: "주당 12,345원" }]), ...words("TALK", 300, 30, 30)];
    expect(classify(ws)).toMatchObject({ kind: "list-stock", ticker: "FAKE" });
  });

  it("머리글 글자를 못 읽어도 원 토글과 표시줄이 둘 이상이면 전체 목록", () => {
    expect(classify(allScreen([row, row], 260, { title: false }))).toMatchObject({ kind: "list-all", unit: "won", readable: true });
    expect(classify(allScreen([row], 260, { title: false }))).toMatchObject({ kind: "other", readable: false });
  });

  it("목록인데 가격이 하나도 없고 원 토글도 없으면 $ 표시로 보고 달러 안내", () => {
    expect(classify(allScreen([{ ...row, price: undefined }], 260, { toggle: false }))).toMatchObject({
      kind: "list-all", unit: "usd", readable: false, notice: DOLLAR_NOTICE,
    });
  });

  it("탭 줄은 있지만 행이 없으면(현재가 화면) 그 외", () => {
    expect(classify(stockScreen([]))).toMatchObject({ kind: "other", readable: false, notice: NOT_LIST_NOTICE });
  });

  it("머리글과 탭 줄이 함께 있으면 불확실하므로 그 외", () => {
    const ws = [...allScreen([row]), ...words("차트 호가 내 주식 종목정보 커뮤니티", 40, 1700)];
    expect(classify(ws)).toMatchObject({ kind: "other", readable: false });
  });

  it("머리글 없이 표시줄만 있으면(상세 화면 등) 그 외", () => {
    const ws = [...words("3주 구매 완료", 230, 400), ...words("주당 12,345원", 640, 400)];
    expect(classify(ws)).toMatchObject({ kind: "other", readable: false });
  });

  it("목록인데 가격 줄이 하나도 없으면 읽지 않는다", () => {
    expect(classify(allScreen([{ ...row, price: undefined }]))).toMatchObject({ unit: "none", readable: false, notice: NOT_LIST_NOTICE });
  });
});
