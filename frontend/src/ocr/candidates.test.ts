import { describe, expect, it } from "vitest";
import {
  bandFor, CANNOT_READ_NOTICE, DOLLAR_ONLY_NOTICE, FALLBACK_BAND, findWon, hasDollar, isChangeLine, isTabLine, MAX_CANDIDATES,
  NO_TAB_HINT, NOTHING_FOUND_NOTICE, pickPriceCandidates, splitByBand, TINY_CAUTION, TINY_WON, type BandLines,
} from "./candidates";
import { FAKE_HEIGHT, FAKE_SCALE, FAKE_SCREENS, fakeWords, type FakeScreen } from "./fakeCapture";
import { groupLines, type OcrLine } from "./lines";

const H = FAKE_HEIGHT * FAKE_SCALE;
/** 글자 인식 없이 화면 정의 그대로 읽었을 때 (1차 읽기가 완벽한 경우) */
const read = (s: FakeScreen, opts = {}) => pickPriceCandidates(splitByBand(groupLines(fakeWords(s)), H), opts);
const values = (s: FakeScreen) => read(s).candidates.map((c) => c.value);

/** 글자만 주고 위에서부터 한 줄씩 쌓은 줄 (높이 60px) */
function textLines(...texts: string[]): OcrLine[] {
  return texts.map((text, i) => ({ text, words: [], top: i * 100, bottom: i * 100 + 60 }));
}
const banded = (band: string[], below: string[] = [], tabLineFound = false): BandLines =>
  ({ band: textLines(...band), below: textLines(...below), tabLineFound });

describe("가짜 화면 D: 맨 위 달러 모드", () => {
  const r = read(FAKE_SCREENS.dollarTop);

  it("탭 줄을 찾고, 큰 달러 옆 원 금액이 첫 후보, 탭 줄 아래 평균 단가는 빠진다", () => {
    expect(r.tabLineFound).toBe(true);
    expect(values(FAKE_SCREENS.dollarTop)).toEqual(["57340"]);
    expect(r.candidates[0]).toMatchObject({ text: "57,340원", kind: "dollar-pair", inRegion: true, caution: null });
    expect(r.notice).toBeNull();
    expect(r.hint).toBeNull();
  });

  it("후보 옆에 같은 줄과 바로 아래 줄을 보여준다", () => {
    expect(r.candidates[0].line).toBe("$41.87 57,340원 · $ | 원");
    expect(r.candidates[0].nextLine).toBe("프리마켓 +$0.22 (0.5%)");
  });

  it("작은 원 금액을 못 읽으면 아래 평균 단가를 보이지 않고 '현재가를 읽지 못했어요'만", () => {
    const broken = { ...FAKE_SCREENS.dollarTop, items: FAKE_SCREENS.dollarTop.items.filter((i) => i.text !== "57,340원") };
    const b = read(broken);
    expect(b.tabLineFound).toBe(true);
    expect(b.candidates).toEqual([]);
    expect(b.notice).toBe(CANNOT_READ_NOTICE);
  });
});

describe("가짜 화면 E: 스크롤한 헤더", () => {
  it("달러 헤더만 있으면 후보 없이 원으로 바꾸라는 안내", () => {
    const r = read(FAKE_SCREENS.dollarHeader);
    expect(r.candidates).toEqual([]);
    expect(r.notice).toBe(DOLLAR_ONLY_NOTICE);
  });

  it("원 헤더(등락률이 붙은 원 금액)가 첫 후보, 비슷한 주당 금액은 '거래 가격일 수 있음'으로 뒤에", () => {
    const r = read(FAKE_SCREENS.wonHeader);
    expect(r.tabLineFound).toBe(false);
    expect(r.candidates).toHaveLength(MAX_CANDIDATES);
    expect(r.candidates[0]).toMatchObject({ value: "57410", kind: "with-change", caution: null });
    expect(r.candidates[1]).toMatchObject({ value: "57180", caution: "거래 가격일 수 있음", line: "구매 2주 · 주당 57,180원" });
    expect(r.candidates.slice(1).every((c) => c.caution === "거래 가격일 수 있음")).toBe(true);
    expect(r.notice).toBeNull();
    expect(r.hint).toBe(NO_TAB_HINT);
  });
});

describe("가짜 화면 B: 홈", () => {
  const r = read(FAKE_SCREENS.home);

  it("부호 붙은 손익은 빼고, 종목 줄 금액은 아래 줄(주 수)과 함께 보여준다", () => {
    expect(r.candidates[0]).toMatchObject({ value: "603000", line: "SOXL · 603,000원", nextLine: "11주", caution: null });
  });

  it("쉼표를 제대로 읽은 투자 합계도 '내 투자' 라벨 때문에 주의 표시를 달고 맨 뒤로 간다", () => {
    // 글자 인식이 쉼표를 놓쳐("1284,500원") 합계가 빠지는 것에 기대지 않는다
    expect(r.candidates.map((c) => c.value)).toEqual(["603000", "418200", "263300", "1284500"]);
    expect(r.candidates[3]).toMatchObject({ text: "1,284,500원", inRegion: true, caution: "현재가가 아닐 수 있음" });
  });

  it("쉼표를 놓친 합계는 금액으로 보지 않는다", () => {
    expect(findWon("1284,500원")).toEqual([]);
  });

  it("탭 줄이 없으니 종목 화면 맨 위를 캡처하라고 안내한다", () => {
    expect(r.tabLineFound).toBe(false);
    expect(r.hint).toBe(NO_TAB_HINT);
  });
});

describe("안내와 후보 카드", () => {
  it("어느 화면에서도 안내와 후보가 함께 나오지 않는다", () => {
    for (const s of Object.values(FAKE_SCREENS)) {
      const r = read(s);
      expect(r.notice !== null && r.candidates.length > 0, s.label).toBe(false);
    }
  });

  it("탭 줄을 찾았는데 띠에 원 금액이 없으면 아래 금액이 있어도 후보 없이 안내만", () => {
    const r = pickPriceCandidates(banded(["SOXL", "$41.87"], ["1주 평균", "56,860원"], true));
    expect(r).toEqual({ candidates: [], notice: CANNOT_READ_NOTICE, hint: null, tabLineFound: true });
  });

  it("탭 줄을 못 찾았고 띠에 달러만 있으면 아래 원 금액이 있어도 달러 안내만", () => {
    const r = pickPriceCandidates(banded(["SOXL $41.90 +0.5%"], ["주당 56,000원"]));
    expect(r).toEqual({ candidates: [], notice: DOLLAR_ONLY_NOTICE, hint: null, tabLineFound: false });
  });

  it("원 금액도 달러도 없으면 다시 캡처 안내", () => {
    expect(pickPriceCandidates(banded(["SOXL"], [], true)).notice).toBe(CANNOT_READ_NOTICE);
    expect(pickPriceCandidates(banded(["SOXL"])).notice).toBe(NOTHING_FOUND_NOTICE);
    expect(pickPriceCandidates(banded([])).notice).toBe(NOTHING_FOUND_NOTICE);
  });
});

describe("탭 줄과 띠", () => {
  it("탭 6개 중 3개 이상이 한 줄에 있어야 탭 줄", () => {
    expect(isTabLine("차트 호가 내 주식 종목정보 옵션 커뮤니티")).toBe(true);
    expect(isTabLine("차트 호가 내주식")).toBe(true);
    expect(isTabLine("차트 호가 1633 종 목 정보\\ 옵션 커뮤니티")).toBe(true); // 글자 인식이 일부를 깨뜨려도
    expect(isTabLine("차트 호가")).toBe(false);
    expect(isTabLine("차트 차트 차트")).toBe(false); // 같은 탭은 한 번만 센다
  });

  it("탭 줄을 찾으면 그 위가 띠, 못 찾으면 위쪽 35%", () => {
    const lines = textLines("SOXL", "$41.87 57,340원", "차트 호가 내 주식", "1주 평균");
    expect(bandFor(lines, 1000)).toEqual({ top: 0, bottom: 200, tabLineFound: true });
    expect(bandFor(textLines("SOXL"), 1000)).toEqual({ top: 0, bottom: 1000 * FALLBACK_BAND, tabLineFound: false });
  });

  it("한 번만 읽은 결과를 띠 안과 아래로 나누고, 탭 줄을 찾았으면 아래는 버린다", () => {
    const withTab = splitByBand(textLines("A", "B", "차트 호가 옵션", "C"), 1000);
    expect(withTab.band.map((l) => l.text)).toEqual(["A", "B"]);
    expect(withTab.below).toEqual([]);
    // 줄 가운데(330)가 35%(350) 위면 띠 안
    const noTab = splitByBand(textLines("A", "B", "C", "D", "E"), 1000);
    expect(noTab.band.map((l) => l.text)).toEqual(["A", "B", "C", "D"]);
    expect(noTab.below.map((l) => l.text)).toEqual(["E"]);
  });

  it("띠 안 순서: 달러와 같은 줄 → 등락률과 같은 줄 → 나머지", () => {
    const r = pickPriceCandidates(banded(["70,000원", "71,000원 +0.5%", "$50.10 72,000원"], [], true));
    expect(r.candidates.map((c) => [c.value, c.kind])).toEqual([
      ["72000", "dollar-pair"], ["71000", "with-change"], ["70000", "other"],
    ]);
  });

  it("탭 줄을 못 찾으면 띠 안 → 띠 아래, 주의 표시가 붙은 금액은 맨 뒤", () => {
    const r = pickPriceCandidates(banded(["50,000원", "주당 51,000원"], ["60,000원"]));
    expect(r.candidates.map((c) => [c.value, c.inRegion, c.caution])).toEqual([
      ["50000", true, null], ["60000", false, null], ["51000", true, "거래 가격일 수 있음"],
    ]);
  });

  it("후보는 최대 5개, 같은 금액은 한 번", () => {
    const r = pickPriceCandidates(banded(["1원 2원 3원 1원", "4원 5원 6원"], [], true));
    expect(r.candidates.map((c) => c.value)).toEqual(["1", "2", "3", "4", "5"]);
  });
});

describe("주의 표시", () => {
  const caution = (...texts: string[]) => pickPriceCandidates(banded(texts)).candidates[0].caution;

  it("주당·구매·판매·날짜 줄은 거래 가격", () => {
    expect(caution("주당 54,604원")).toBe("거래 가격일 수 있음");
    expect(caution("구매 1주 54,604원")).toBe("거래 가격일 수 있음");
    expect(caution("2026.06.24 54,604원")).toBe("거래 가격일 수 있음");
  });

  it("평균·수수료는 평균, 합계·총액·평가 라벨은 현재가가 아닐 수 있음", () => {
    expect(caution("1주 평균", "$39.69", "52,900원")).toBe("평균일 수 있음");
    for (const label of ["내 투자", "투자 합계", "총 금액", "투자 원금", "평가금"]) {
      expect(caution(label, "500,000원")).toBe("현재가가 아닐 수 있음");
    }
  });

  it("같은 줄의 표시가 위 줄보다 먼저", () => {
    expect(caution("1주 평균", "주당 50,000원")).toBe("거래 가격일 수 있음");
  });

  it("세 줄 위의 라벨은 보지 않는다", () => {
    expect(caution("1주 평균", "A", "B", "50,000원")).toBeNull();
  });
});

describe("달러 판별", () => {
  it("$ 기호 또는 소수 둘째 자리 숫자", () => {
    expect(hasDollar("$42.32")).toBe(true);
    expect(hasDollar("S42.32 56,100원")).toBe(true); // $를 S로 잘못 읽어도
    expect(hasDollar("6541.90 +0.5%")).toBe(true); // $를 6으로 잘못 읽어 네 자리가 돼도
    expect(hasDollar("S42.32 56,100원", false)).toBe(false);
    expect(hasDollar("(0.50%)")).toBe(false);
    expect(hasDollar("1,234.50원")).toBe(false);
    expect(hasDollar("57.340원")).toBe(false);
    expect(hasDollar("55,800원 +0.5%")).toBe(false);
  });

  it("$를 못 읽은 달러 줄도 소수점 규칙이면 달러와 같은 줄로 본다", () => {
    const lines = banded(["S38.47 53,180원"], [], true);
    expect(pickPriceCandidates(lines).candidates[0].kind).toBe("dollar-pair");
    expect(pickPriceCandidates(lines, { dollarByDecimal: false }).candidates[0].kind).toBe("other");
  });
});

describe("원 금액 찾기", () => {
  const won = (t: string) => findWon(t).map((c) => c.value);

  it("숫자 뒤 원, 사이 빈칸 한 칸까지", () => {
    expect(findWon("75,000원")).toEqual([{ value: "75000", text: "75,000원" }]);
    expect(findWon("75,000 원")).toEqual([{ value: "75000", text: "75,000원" }]);
    expect(won("75,000  원")).toEqual([]);
    expect(won("투자 원금 555원")).toEqual(["555"]);
  });

  it("원 바로 뒤에 금·화가 오면 낱말이라 뺀다", () => {
    expect(won("1,000원금 2,000원화 3,000 원금 4,000 원화")).toEqual([]);
    expect(won("5,000원 6,000원이")).toEqual(["5000", "6000"]);
  });

  it("달러 뒤 빈칸으로 떨어진 원 금액은 받는다", () => {
    expect(won("$50.10 72,000원")).toEqual(["72000"]);
    expect(won("$50.10 72,000 원")).toEqual(["72000"]);
  });

  it("쉼표를 점으로 읽은 금액(점 뒤 세 자리)은 천 단위로 본다", () => {
    expect(won("57.340원")).toEqual(["57340"]);
    expect(won("1.284.500원")).toEqual(["1284500"]);
  });

  it("부호(+, -, −)가 붙은 금액, 달러 뒤 숫자는 뺀다", () => {
    expect(won("+1,250원 -1,250원 −1,250원 + 1,250원")).toEqual([]);
    expect(won("$1,250원")).toEqual([]);
  });

  it("쉼표 없는 금액과 소수점 금액도 받는다", () => {
    expect(won("현재가 75000원")).toEqual(["75000"]);
    expect(won("1,234.5원")).toEqual(["1234.5"]);
  });

  it("쉼표 자리가 틀리거나 0원이면 받지 않는다", () => {
    expect(won("7,50,000원")).toEqual([]);
    expect(won("0원 1.7% $52.30 75,000 10주")).toEqual([]);
  });

  it("구분 기호를 바꿔 읽었으면 읽은 원문을 남긴다. 그대로 읽었으면 남기지 않는다", () => {
    expect(findWon("57.340원")).toEqual([{ value: "57340", text: "57,340원", readAs: "57.340원" }]);
    expect(findWon("75,000원")[0].readAs).toBeUndefined();
    expect(findWon("1,234.5원")[0].readAs).toBeUndefined(); // 소수점은 바꿔 읽은 것이 아니다
  });
});

describe("등락 줄과 부호처럼 보이는 글자", () => {
  it("등락 줄 낱말은 글자 인식이 띄어 읽어도 알아본다", () => {
    expect(isChangeLine("지난 정 규 장 보다 +11,111원 (0.5%)")).toBe(true);
    expect(isChangeLine("애 프 터 마 켓에서 -2,222원")).toBe(true);
    expect(isChangeLine("프리마켓 +1,250원")).toBe(true);
  });

  it("낱말을 못 읽어도 괄호 안 등락률이 있으면 등락 줄 (점을 ':'로 읽은 것도)", () => {
    expect(isChangeLine("ㅁㅁ *3,333원 (0:2%) 마감")).toBe(true);
    expect(isChangeLine("+1,250원 ( -2.0 %)")).toBe(true);
  });

  it("스크롤한 헤더(괄호 밖 등락률)와 일별 시세 줄은 등락 줄이 아니다", () => {
    expect(isChangeLine("SOXL 52,468원 +12.3%")).toBe(false);
    expect(isChangeLine("13,579원 -2.46% 1,234,567 890")).toBe(false);
  });

  // 실제 원 모드 맨 위 캡처(0.75배 변형)의 읽은 글자를 본뜬 지어낸 값 (2026-12-06).
  // 애프터마켓 줄의 "+"를 "*"로 읽어, 등락률이 붙은 이 금액이 가격 줄보다 앞섰다
  it("부호를 '*'로 읽은 애프터마켓 금액이 가격보다 앞서지 않는다", () => {
    const r = pickPriceCandidates(banded([
      "가짜 종목",
      "2,345,678원~. 원",
      "지난 정규장 보다 +11,111원 (0.5%)",
      "애 프 터 마 켓에서 *3,333원 (0:2%) 마 감 (2)",
    ], [], true));
    expect(r.candidates.map((c) => c.value)).toEqual(["2345678"]);
  });

  it("등락 줄은 원 모드·달러 모드 모두 빠진다 (부호를 바르게 읽은 경우도)", () => {
    const r = pickPriceCandidates(banded(["10,058원~ [의", "지난 정 규 장 보다 -1,111원 (9.9%)", "애 프 터 마 켓 에서 -2,222원 (16.6%)마감(2)"], [], true));
    expect(r.candidates.map((c) => c.value)).toEqual(["10058"]);
  });

  it("스크롤한 헤더의 '종목명 금액 +등락률' 순위는 그대로 (등락률이 붙은 원 금액)", () => {
    const r = pickPriceCandidates(banded(["SOXL 52,468원 +12.3%", "구매 2주 주당 57,180원"]));
    expect(r.candidates[0]).toMatchObject({ value: "52468", kind: "with-change", caution: null });
  });

  it.each(["*", "~", "–", "—", "* "])("금액 바로 앞 '%s'는 부호로 보고 뺀다", (sign) => {
    expect(findWon(`${sign}3,333원`)).toEqual([]);
    expect(findWon(`${sign}3,333원`, true)).toEqual([]);
  });

  it("금액 뒤의 '~'는 상관없다", () => {
    expect(findWon("2,345,678원~. 원").map((c) => c.value)).toEqual(["2345678"]);
  });
});

describe("아주 작은 금액", () => {
  it(`${TINY_WON}원 미만은 빼지 않고 주의 표시를 달아 뒤로 보낸다`, () => {
    // 가격 옆 버튼을 읽은 "6 원"이 바른 금액보다 앞에 있어도 뒤로 간다
    const r = pickPriceCandidates(banded(["6 원 · 2,345,678원"], [], true));
    expect(r.candidates.map((c) => [c.value, c.caution])).toEqual([["2345678", null], ["6", TINY_CAUTION]]);
  });

  it("작은 금액만 있으면 그대로 후보로 남는다 (아주 싼 종목일 수 있다)", () => {
    const r = pickPriceCandidates(banded(["SOXL 7원 +1.2%"], [], true));
    expect(r.candidates).toEqual([expect.objectContaining({ value: "7", caution: TINY_CAUTION })]);
    expect(r.notice).toBeNull();
  });

  it(`${TINY_WON}원부터는 주의 표시가 없다`, () => {
    expect(pickPriceCandidates(banded([`${TINY_WON}원`], [], true)).candidates[0].caution).toBeNull();
    expect(pickPriceCandidates(banded(["9.99원"], [], true)).candidates[0].caution).toBe(TINY_CAUTION);
  });

  it("다른 주의 표시(평균 등)가 있으면 그 표시를 쓴다", () => {
    expect(pickPriceCandidates(banded(["1주 평균 5원"])).candidates[0].caution).toBe("평균일 수 있음");
  });
});

describe("느슨한 천 단위 (달러 줄 오른쪽을 잘라 읽은 결과에만)", () => {
  it("구분 기호 뒤 빈칸 한 칸 + 세 자리를 천 단위로 받고 원문을 남긴다", () => {
    expect(findWon("4. 826원", true)).toEqual([{ value: "4826", text: "4,826원", readAs: "4. 826원" }]);
    expect(findWon("274, 513원", true).map((c) => c.value)).toEqual(["274513"]);
    expect(findWon("2. 345, 678원", true).map((c) => c.value)).toEqual(["2345678"]);
  });

  it("기본(느슨하지 않음)에서는 붙여 읽지 않는다", () => {
    expect(findWon("4. 826원").map((c) => c.value)).not.toContain("4826");
  });

  it("빈칸이 두 칸이거나 뒤가 세 자리가 아니면 붙이지 않는다", () => {
    expect(findWon("4.  826원", true).map((c) => c.value)).not.toContain("4826");
    expect(findWon("4. 82원", true).map((c) => c.value)).not.toContain("482");
  });

  it("묶음 사이 구분 기호가 두 글자로 겹쳐도 묶음 구조가 맞으면 받는다 (실제 변형 캡처: 쉼표 뒤 점을 하나 더 읽음)", () => {
    expect(findWon("2,.345,678원", true)).toEqual([{ value: "2345678", text: "2,345,678원", readAs: "2,.345,678원" }]);
    expect(findWon("10.,058원", true).map((c) => c.value)).toEqual(["10058"]);
    expect(findWon("9 .246원", true).map((c) => c.value)).toEqual(["9246"]);
    // 쉼표만 겹쳐도 바꿔 읽은 것이라 원문을 남긴다
    expect(findWon("2,,345원", true)[0]).toMatchObject({ value: "2345", text: "2,345원", readAs: "2,,345원" });
  });

  it("겹친 구분 기호는 기본(느슨하지 않음)에서는 받지 않는다", () => {
    expect(findWon("2,.345,678원").map((c) => c.value)).not.toContain("2345678");
  });

  it("구분 기호가 세 글자 이상이거나, 쉼표·점 없이 빈칸만이거나, 묶음이 세 자리가 아니면 받지 않는다", () => {
    expect(findWon("2, .345원", true).map((c) => c.value)).not.toContain("2345");
    expect(findWon("4 826원", true).map((c) => c.value)).not.toContain("4826");
    expect(findWon("2,.34원", true).map((c) => c.value)).not.toContain("234");
    expect(findWon("1234,.567원", true).map((c) => c.value)).not.toContain("1234567");
  });

  it("오른쪽 요소를 읽은 작은 금액보다 왼쪽의 바른 금액이 먼저 온다", () => {
    const lines = banded(["2,.345,678원 6 원"], [], true);
    expect(pickPriceCandidates(lines, { looseThousands: true }).candidates[0]).toMatchObject({ value: "2345678", readAs: "2,.345,678원" });
  });

  it("pickPriceCandidates는 looseThousands일 때만 느슨하게 읽고 후보에 원문을 붙인다", () => {
    const lines = banded(["4. 826원"], [], true);
    const loose = pickPriceCandidates(lines, { looseThousands: true }).candidates[0];
    expect(loose).toMatchObject({ value: "4826", readAs: "4. 826원" });
    expect(pickPriceCandidates(lines).candidates.map((c) => c.value)).not.toContain("4826");
  });
});
