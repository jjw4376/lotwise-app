import { describe, expect, it } from "vitest";
import { groupLines } from "../ocr/lines";
import { allScreen, SIZE, stockScreen, w, words, type FakeAllRow } from "./fakeList";
import { CHECK_FRACTIONAL, CHECK_PRICE_FORMAT } from "./parse";
import {
  CHECK_DATE_FORMAT, CHECK_DATE_MISSING, CHECK_NAME, CHECK_PRICE_COUNT, CHECK_TICKER, isConfirmable, readRows,
} from "./rows";
import { DOLLAR_NOTICE } from "./screen";

const read = (ws: ReturnType<typeof words>, size = SIZE) => readRows(groupLines(ws), size);
const summary = (r: ReturnType<typeof read>["rows"][number]) => ({
  date: r.monthDay ? `${r.monthDay.month}.${r.monthDay.day}` : null,
  dateSource: r.dateSource,
  name: r.name,
  side: r.side,
  qty: r.quantity?.value ?? null,
  price: r.price?.won ?? null,
  conditional: r.conditional,
  cut: r.cut,
});

const buy: FakeAllRow = { date: "4.17", name: ["가짜 종목"], status: "3주 구매 완료", price: "주당 12,345원" };

describe("readRows: 전체 목록", () => {
  it("두 줄 이름, 날짜 이어받기, 구매/판매, 조건 주문", () => {
    const { rows } = read(allScreen([
      { ...buy, name: ["가짜 레버리지", "ETF 종목"] },
      { name: ["다른 가짜"], status: "2주 판매 완료 · 조건 주문", price: "주당 1,234,567원" },
      { date: "4.16", name: ["가짜 종목"], status: "1주 구매 완료", price: "주당 987원" },
    ]));
    expect(rows.map(summary)).toEqual([
      { date: "4.17", dateSource: "own", name: "가짜 레버리지 ETF 종목", side: "buy", qty: "3", price: "12345", conditional: false, cut: false },
      { date: "4.17", dateSource: "inherited", name: "다른 가짜", side: "sell", qty: "2", price: "1234567", conditional: true, cut: false },
      { date: "4.16", dateSource: "own", name: "가짜 종목", side: "buy", qty: "1", price: "987", conditional: false, cut: false },
    ]);
    expect(rows.every((r) => r.checks.length === 0)).toBe(true);
    expect(rows[1].raw.join(" / ")).toContain("조건 주문");
  });

  it("맨 위 행에 날짜가 없으면 날짜 없음, 아래 첫 날짜부터 이어받는다", () => {
    const { rows } = read(allScreen([{ ...buy, date: undefined }, { ...buy, date: undefined }, { ...buy, date: "4.12" }, { ...buy, date: undefined }]));
    expect(rows.map((r) => r.dateSource)).toEqual(["missing", "missing", "own", "inherited"]);
    expect(rows[0].checks).toContain(CHECK_DATE_MISSING);
    expect(rows[3].monthDay).toEqual({ month: 4, day: 12 });
  });

  it("날짜를 읽지 못한 행은 위 날짜를 이어받지 않고, 그 아래 행도 날짜를 모른다", () => {
    const { rows } = read(allScreen([buy, { ...buy, date: "4.1S" }, { ...buy, date: undefined }]));
    expect(rows.map((r) => r.dateSource)).toEqual(["own", "missing", "missing"]);
    expect(rows[1].checks).toContain(CHECK_DATE_FORMAT);
    expect(rows[2].monthDay).toBeNull();
  });

  it("소수 수량은 확인 표시, 깨진 가격은 값 없이 확인 필요", () => {
    const { rows } = read(allScreen([{ ...buy, status: "0.5주 구매 완료", price: "주당 12.345원" }]));
    expect(rows[0].quantity).toMatchObject({ value: "0.5", fractional: true });
    expect(rows[0].price).toMatchObject({ won: null, readAs: "주당 12.345원" });
    expect(rows[0].checks).toEqual(expect.arrayContaining([CHECK_FRACTIONAL, CHECK_PRICE_FORMAT]));
  });

  it("가격 줄이 없거나 둘이면 확인 필요", () => {
    const { rows } = read(allScreen([buy, { ...buy, price: undefined }, { ...buy, name: ["가짜", "종목"], price: ["주당 1,000원", "주당 2,000원"] }]));
    expect(rows[1].checks).toContain(CHECK_PRICE_COUNT);
    expect(rows[1].price).toBeNull();
    expect(rows[2].checks).toContain(CHECK_PRICE_COUNT);
  });

  it("마지막 행이 이미지 아래 끝에 닿으면 잘린 행", () => {
    const ws = allScreen([buy, buy]);
    const bottom = Math.max(...ws.map((x) => x.bbox.y1));
    const { rows } = read(ws, { width: SIZE.width, height: bottom + 5 });
    expect(rows.map((r) => r.cut)).toEqual([false, true]);
  });

  it("표시줄이 잘린 맨 아래 이름 줄은 값 없는 잘린 행", () => {
    const ws = [...allScreen([buy]), ...words("잘린 이름", 230, 1900)];
    const { rows } = read(ws);
    expect(rows).toHaveLength(2);
    expect(rows[1]).toMatchObject({ cut: true, side: null, quantity: null, price: null, raw: ["잘린 이름"] });
  });

  it("맨 위 행의 이름이 위로 잘려 표시줄만 보이면 잘린 행", () => {
    // 머리글 바로 아래에 표시줄과 가격만 있다. 그 아래는 온전한 행 (allScreen의 머리글 단어 3개는 빼고 붙인다)
    const header = allScreen([]);
    const ws = [...header, ...words("3주 구매 완료", 230, 200, 34), ...words("주당 12,345원", 640, 200, 34), ...allScreen([buy], 320).slice(header.length)];
    const { rows } = read(ws);
    expect(rows.map((r) => [r.cut, r.name, r.dateSource])).toEqual([[true, null, "missing"], [false, "가짜 종목", "own"]]);
  });

  it("점이 빠진 날짜('417')와 날짜 칸 장식 기호를 읽는다", () => {
    const { rows } = read(allScreen([{ ...buy, date: "417" }, { ...buy, date: "_、" }, { ...buy, date: "1125" }]));
    expect(rows.map((r) => [r.monthDay, r.dateSource])).toEqual([
      [{ month: 4, day: 17 }, "own"], [{ month: 4, day: 17 }, "inherited"], [{ month: 11, day: 25 }, "own"],
    ]);
  });

  it("이름답지 않은 이름(영문 티커를 잘못 읽은 글자)은 확인 필요", () => {
    const { rows } = read(allScreen([{ ...buy, name: ["가 ＬＬ"] }, { ...buy, name: ["1234"] }, { ...buy, name: ["가짜 종목"] }]));
    expect(rows.map((r) => r.checks.includes(CHECK_NAME))).toEqual([true, true, false]);
    expect(rows.map(isConfirmable)).toEqual([false, false, true]);
  });

  it("가운데 행의 이름이 없으면 확인 필요", () => {
    const { rows } = read(allScreen([buy, { ...buy, name: [] }]));
    expect(rows[1].checks).toContain(CHECK_NAME);
  });

  it("$ 표시 목록은 행을 내지 않는다", () => {
    const { screen, rows } = read(allScreen([{ ...buy, price: "주당 $12.34" }]));
    expect(screen.notice).toBe(DOLLAR_NOTICE);
    expect(rows).toEqual([]);
  });
});

describe("readRows: 종목 탭", () => {
  it("머리글 티커를 종목으로 쓰고, 머리글의 현재가는 읽지 않는다", () => {
    const { rows } = read(stockScreen([
      { date: "4.17", status: "구매 3주", price: "주당 12,345원", conditional: true },
      { status: "판매 1주", price: "주당 13,000원" },
      { date: "7.1", status: "구매 0.25주", price: "주당 999원" },
    ]));
    expect(rows.map(summary)).toEqual([
      { date: "4.17", dateSource: "own", name: "FAKE", side: "buy", qty: "3", price: "12345", conditional: true, cut: false },
      { date: "4.17", dateSource: "inherited", name: "FAKE", side: "sell", qty: "1", price: "13000", conditional: false, cut: false },
      { date: "7.1", dateSource: "own", name: "FAKE", side: "buy", qty: "0.25", price: "999", conditional: false, cut: false },
    ]);
  });

  it("'구매하기' 버튼에 가까운 행은 잘린 행, 버튼 아래 줄은 읽지 않는다", () => {
    // 행 y: 360, 490, 620, 750. 버튼은 640 → 셋째 행(620)은 버튼에 가리고, 넷째 행(750)은 버튼 아래
    const { rows } = read(stockScreen(
      [1, 2, 3, 4].map((n) => ({ date: `7.${10 - n}`, status: `구매 ${n}주`, price: "주당 1,000원" })),
      { button: 640 },
    ));
    expect(rows.map((r) => [r.quantity?.value, r.cut])).toEqual([["1", false], ["2", false], ["3", true]]);
  });

  it("첫 표시줄 위에 남은 줄(위로 잘린 행의 '조건 주문')은 값 없는 잘린 행", () => {
    const ws = [...stockScreen([{ date: "4.17", status: "구매 3주", price: "주당 12,345원" }], { startY: 400 }), ...words("조건 주문", 230, 330, 28)];
    const { rows } = read(ws);
    expect(rows[0]).toMatchObject({ cut: true, raw: ["조건 주문"], side: null });
    expect(rows[1].cut).toBe(false);
  });

  it("티커를 정하지 못하면 행마다 확인 필요", () => {
    const ws = [...stockScreen([{ date: "4.17", status: "구매 3주", price: "주당 12,345원" }]), w("ETF", 300, 110, 390, 144)];
    const { rows } = read(ws);
    expect(rows[0].name).toBeNull();
    expect(rows[0].checks).toContain(CHECK_TICKER);
  });
});
