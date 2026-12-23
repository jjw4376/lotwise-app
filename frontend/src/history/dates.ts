/**
 * 주문내역 캡처 읽기의 날짜 도우미. Date 객체를 쓰지 않고 "YYYY-MM-DD" 문자열과 정수만 다룬다.
 * 기기 시간대에 따라 날짜가 하루 밀리는 일을 막기 위해서다 ("오늘"과 "올해"는 한국 시간으로 직접 구한다).
 */

export interface MonthDay {
  month: number;
  day: number;
}

/** 연도를 붙인 결과. rolled는 위 줄보다 월.일이 커져(또는 오늘보다 뒤라) 한 해 앞으로 넘긴 줄 */
export interface YearGuess {
  year: number;
  rolled: boolean;
}

const YMD = /^(\d{4})-(\d{2})-(\d{2})$/;

/** 이날 체결부터 미국 결제 주기가 1영업일이 됐다. 그 전 체결은 2영업일로 본다 (임시 규칙, 주말만 건너뛴다) */
export const T1_START = "2024-05-28";

export function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

export function daysInMonth(year: number, month: number): number {
  return [31, isLeapYear(year) ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1];
}

export function isValidDate(year: number, month: number, day: number): boolean {
  return Number.isInteger(year) && year >= 1900 && year <= 9999
    && Number.isInteger(month) && month >= 1 && month <= 12
    && Number.isInteger(day) && day >= 1 && day <= daysInMonth(year, month);
}

export function formatYmd(year: number, month: number, day: number): string {
  return `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

/** "YYYY-MM-DD" → 연·월·일. 형식이 틀리거나 없는 날이면 null */
export function parseYmd(text: string): { year: number; month: number; day: number } | null {
  const m = YMD.exec(text);
  if (!m) return null;
  const [year, month, day] = [Number(m[1]), Number(m[2]), Number(m[3])];
  return isValidDate(year, month, day) ? { year, month, day } : null;
}

/** 1970-01-01부터 센 날 수 (그레고리력, 정수 계산만) */
function toDays(year: number, month: number, day: number): number {
  const y = month <= 2 ? year - 1 : year;
  const era = Math.floor(y / 400);
  const yoe = y - era * 400;
  const doy = Math.floor((153 * (month + (month > 2 ? -3 : 9)) + 2) / 5) + day - 1;
  const doe = yoe * 365 + Math.floor(yoe / 4) - Math.floor(yoe / 100) + doy;
  return era * 146097 + doe - 719468;
}

function fromDays(days: number): { year: number; month: number; day: number } {
  const z = days + 719468;
  const era = Math.floor(z / 146097);
  const doe = z - era * 146097;
  const yoe = Math.floor((doe - Math.floor(doe / 1460) + Math.floor(doe / 36524) - Math.floor(doe / 146096)) / 365);
  const doy = doe - (365 * yoe + Math.floor(yoe / 4) - Math.floor(yoe / 100));
  const mp = Math.floor((5 * doy + 2) / 153);
  const day = doy - Math.floor((153 * mp + 2) / 5) + 1;
  const month = mp + (mp < 10 ? 3 : -9);
  return { year: era * 400 + yoe + (month <= 2 ? 1 : 0), month, day };
}

/** 0=일요일 … 6=토요일 */
export function weekday(year: number, month: number, day: number): number {
  return (((toDays(year, month, day) + 4) % 7) + 7) % 7; // 1970-01-01은 목요일
}

/**
 * 한국 시간 기준 오늘 "YYYY-MM-DD". now는 밀리초 시각(Date.now() 값)이고, 시험에서 넣어 줄 수 있다.
 * 기기 시간대가 한국이 아니어도 한국 날짜를 돌려준다.
 */
export function todayKst(now: number = Date.now()): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Seoul", year: "numeric", month: "2-digit", day: "2-digit",
  }).formatToParts(now);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  return `${get("year")}-${get("month")}-${get("day")}`;
}

/**
 * 연도 없는 월.일 목록(위가 최신)에 연도를 붙인다. today는 한국 시간 오늘 "YYYY-MM-DD".
 * - 첫 날짜가 오늘의 월.일보다 뒤면 작년으로 본다
 * - 아래로 내려가며 월.일이 위 줄보다 커지면 한 해 앞으로 넘긴다
 * null(날짜를 모르는 줄)은 null로 두고 비교에서 건너뛴다. 1년 넘게 빈 기간은 알 수 없으므로 화면에서 고치게 한다.
 */
export function inferYears(dates: (MonthDay | null)[], today: string): (YearGuess | null)[] {
  const t = parseYmd(today);
  if (!t) throw new Error(`오늘 날짜 형식이 올바르지 않습니다: ${today}`);
  let year = t.year;
  let prev: MonthDay = { month: t.month, day: t.day };
  return dates.map((md) => {
    if (!md) return null;
    const rolled = md.month > prev.month || (md.month === prev.month && md.day > prev.day);
    if (rolled) year -= 1;
    prev = md;
    return { year, rolled };
  });
}

/**
 * 체결일(한국 날짜)에서 결제일을 추정한다 (임시 규칙).
 * T1_START 이후 체결은 1영업일, 그 전은 2영업일 뒤. 영업일은 주말만 건너뛰고 휴일은 보지 않는다.
 * 형식이 틀리거나 없는 날이면 오류를 낸다.
 */
export function estimateSettleDate(tradeDate: string): string {
  const d = parseYmd(tradeDate);
  if (!d) throw new Error(`체결일 형식이 올바르지 않습니다: ${tradeDate}`);
  let left = tradeDate >= T1_START ? 1 : 2;
  let days = toDays(d.year, d.month, d.day);
  while (left > 0) {
    days += 1;
    const wd = (((days + 4) % 7) + 7) % 7;
    if (wd !== 0 && wd !== 6) left -= 1;
  }
  const r = fromDays(days);
  return formatYmd(r.year, r.month, r.day);
}
