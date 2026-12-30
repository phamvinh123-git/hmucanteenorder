// The rules of "Quy định sử dụng và điều phối nhà thi đấu đa năng" (Liên chi đoàn Phân hiệu, 12/2026) as plain data
// and pure functions, safe to import from client components. Days are JavaScript weekdays: 0 = Sunday ... 6 = Saturday.

/** Courts a student books by the session on the website (Mục I.2.c and II.2): badminton and table tennis. */
export const INDIVIDUAL_KINDS = ["BADMINTON", "TABLE_TENNIS"];
export const isIndividualKind = (kind: string) => INDIVIDUAL_KINDS.includes(kind);

/** Mục II.2: people in one session, counting the one who registers. */
export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 6;
/** Mục II.2: sessions one person may register (two in a day must follow each other). */
export const MAX_PER_DAY = 2;
export const MAX_PER_WEEK = 4;
/** Badminton: one session a day for anyone named, and a representative may hold this many courts of that session. */
export const BADMINTON_PER_DAY = 1;
export const BADMINTON_REP_COURTS = 2;
/** Mục II.2: cancel at least this long before; later than LATE_CANCEL_HOURS before it is a violation (Mục IV.3). */
export const FREE_CANCEL_HOURS = 12;
export const LATE_CANCEL_HOURS = 6;

/** Mục I.2: the hall's opening hours. */
export const WEEKEND_HOURS = [14, 15, 16, 17, 18, 19];
export const WEEKDAY_HOURS = [17, 18, 19];

/** Days each sport may be booked on the website (Mục I.2.c). */
export const KIND_DAYS: Record<string, number[]> = { BADMINTON: [2, 3, 4, 6, 0], TABLE_TENNIS: [3, 6, 0] };

export type Club = { key: "HBC" | "VNN"; name: string; days: number[]; time: string; area: string };
/** Mục I.2.a, b: clubs with a fixed weekly slot, registered monthly on paper (not on the website). */
export const CLUBS: Club[] = [
  { key: "HBC", name: "CLB Bóng rổ HBC", days: [1, 5], time: "17:00 – 20:00", area: "toàn bộ mặt sân" },
  { key: "VNN", name: "Đội Võ Nhất Nam", days: [2, 4], time: "17:00 – 20:00", area: "khu 3 sân bóng bàn" },
];

/** The club holding a court of this kind on a weekday, or null: HBC takes the whole floor, Võ Nhất Nam the table tennis area. */
export function holderOf(kind: string, weekday: number) {
  const club = CLUBS.find((c) => c.days.includes(weekday) && (c.key === "HBC" ? isIndividualKind(kind) : kind === "TABLE_TENNIS"));
  return club?.name ?? null;
}

/** Who has the hall on a weekday, for the weekly timetable: the clubs' fixed times, then what is booked on the website. */
export function dayPlan(weekday: number): { who: string; time: string; note: string; club: boolean }[] {
  const plan = CLUBS.filter((c) => c.days.includes(weekday)).map((c) => ({ who: c.name, time: c.time, note: c.area, club: true }));
  if (weekday === 5) plan.push({ who: "Bóng rổ chơi tự do", time: "17:00 – 20:00", note: "cùng CLB HBC, không cần đăng ký", club: true });
  const time = weekday === 0 || weekday === 6 ? "14:00 – 20:00" : "17:00 – 20:00";
  const sports = [KIND_DAYS.BADMINTON.includes(weekday) && "Cầu lông", KIND_DAYS.TABLE_TENNIS.includes(weekday) && "Bóng bàn"].filter(Boolean);
  if (sports.length > 0) plan.push({ who: sports.join(", "), time, note: "đăng ký trên web", club: false });
  return plan;
}

export type ViolationType =
  | "LATE_CANCEL"
  | "NO_SHOW"
  | "NO_CHECKOUT"
  | "SHOES_HYGIENE"
  | "PROCEDURE"
  | "EQUIPMENT"
  | "LIGHTS_WATER"
  | "ALCOHOL"
  | "OUTSIDER"
  | "TOXIC"
  | "OCCUPY"
  | "DAMAGE";

/**
 * `person`: what it does to an individual (Mục IV.3) — "count": 1st time reminded, 2nd locked 2 weeks, again 1 month;
 * "serious": locked at least 1 month; "record": noted only. `points`: taken from a club (Mục IV.1).
 */
export const VIOLATIONS: Record<ViolationType, { label: string; person: "count" | "serious" | "record"; points: number }> = {
  LATE_CANCEL: { label: "Hủy ca muộn", person: "count", points: 0.5 },
  NO_SHOW: { label: "Bỏ ca không báo", person: "count", points: 1 },
  NO_CHECKOUT: { label: "Không gửi ảnh/video check-out đúng hạn", person: "count", points: 1 },
  SHOES_HYGIENE: { label: "Sai giày dép quy định hoặc để lại rác", person: "count", points: 1 },
  PROCEDURE: { label: "Sai thủ tục đăng ký, đơn quá hạn, vào/ra sân trễ quá 10 phút", person: "record", points: 0.5 },
  EQUIPMENT: { label: "Không trả bàn, thiết bị về đúng vị trí", person: "record", points: 1 },
  LIGHTS_WATER: { label: "Không tắt đèn hoặc khóa van nước sau ca cuối", person: "record", points: 2 },
  ALCOHOL: { label: "Mang thuốc lá, đồ uống có cồn vào nhà thi đấu", person: "record", points: 2 },
  OUTSIDER: { label: "Đưa hoặc bao che người ngoài trường vào sân", person: "serious", points: 2 },
  TOXIC: { label: "Ứng xử thiếu văn hóa (toxic), gây gổ, tranh chấp sân", person: "serious", points: 2 },
  OCCUPY: { label: "Cố tình chiếm sân sai quy định", person: "serious", points: 2 },
  DAMAGE: { label: "Làm hư hại, mất cơ sở vật chất (đền bù 100%)", person: "record", points: 0 },
};

export type ViolationRecord = { type: string; createdAt: Date };
const addDays = (d: Date, n: number) => new Date(d.getTime() + n * 86400000);

/** Individual penalty from the violations of the last six months (one term). */
export function userPenalty(records: ViolationRecord[], now = new Date()) {
  const recent = records.filter((r) => now.getTime() - r.createdAt.getTime() < 183 * 86400000).sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
  let counted = 0;
  let until: Date | null = null;
  let reason = "";
  const lock = (to: Date, why: string) => {
    if (!until || to > until) {
      until = to;
      reason = why;
    }
  };
  for (const r of recent) {
    const rule = VIOLATIONS[r.type as ViolationType];
    if (!rule) continue;
    if (rule.person === "serious") lock(addDays(r.createdAt, 30), rule.label);
    if (rule.person !== "count") continue;
    counted++;
    if (counted === 2) lock(addDays(r.createdAt, 14), `Vi phạm lần 2: ${rule.label}`);
    if (counted > 2) lock(addDays(r.createdAt, 30), `Tái phạm: ${rule.label}`);
  }
  const locked = until !== null && (until as Date) > now;
  return { counted, lockedUntil: locked ? (until as unknown as Date) : null, reason: locked ? reason : "" };
}

export const CLUB_POINTS = 10;
/** Mục IV.2: days a club is locked the following month, from its points of this month. */
export const lockDays = (points: number) => (points < 5 ? 30 : points < 6 ? 14 : points < 8 ? 7 : 0);

const monthStart = (d: Date) => new Date(d.getFullYear(), d.getMonth(), 1);

export function clubStanding(records: ViolationRecord[], now = new Date()) {
  const thisMonth = monthStart(now);
  const lastMonth = new Date(now.getFullYear(), now.getMonth() - 1, 1);
  const total = (from: Date, to: Date) =>
    records.filter((r) => r.createdAt >= from && r.createdAt < to).reduce((sum, r) => sum + (VIOLATIONS[r.type as ViolationType]?.points ?? 0), 0);
  const points = Math.max(0, CLUB_POINTS - total(thisMonth, addDays(thisMonth, 62)));
  const previous = Math.max(0, CLUB_POINTS - total(lastMonth, thisMonth));
  const days = lockDays(previous);
  const until = days ? addDays(thisMonth, days) : null;
  return { points, previous, lockedUntil: until && until > now ? until : null, report: previous < 5 };
}

const sameDay = (a: Date, b: Date) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
const mondayOf = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate() - ((d.getDay() + 6) % 7));

/**
 * Mục II.2 limits for the person registering. `mine` are their live bookings (any court of these sports) around that
 * week. Returns why not, or null.
 */
export function limitProblem(mine: { date: Date; startTime: string }[], date: Date, startTime: string, limits: Limits = DEFAULT_LIMITS): string | null {
  const hour = Number(startTime.slice(0, 2));
  const today = mine.filter((b) => sameDay(b.date, date));
  if (today.length >= limits.maxPerDay) return `Mỗi người được đăng ký tối đa ${limits.maxPerDay} ca một ngày.`;
  if (today.some((b) => Number(b.startTime.slice(0, 2)) === hour)) return "Bạn đã đăng ký một ca cùng giờ ở sân khác.";
  if (today.length > 0 && !today.some((b) => Math.abs(Number(b.startTime.slice(0, 2)) - hour) === 1)) return "Các ca trong cùng một ngày phải liên tiếp nhau.";
  const week = mondayOf(date).getTime();
  if (mine.filter((b) => mondayOf(b.date).getTime() === week).length >= limits.maxPerWeek) return `Mỗi người được đăng ký tối đa ${limits.maxPerWeek} ca một tuần.`;
  return null;
}

/** A badminton session someone is named to play that has not ended yet; `day` is "YYYY-MM-DD". */
export type HeldSession = { day: string; startTime: string };

/**
 * Badminton's own rules, checked before the general ones, for playing on `day` at `startTime`. `playing`: the start
 * times of the sessions the person is named to play that day; `held`: their sessions not played yet, on any day.
 * One session a day, and only one unplayed session at a time. Returns why not, or null.
 */
export function badmintonProblem(day: string, startTime: string, playing: string[], held: HeldSession[]) {
  const hour = (time: string) => `${Number(time.slice(0, 2))}h`;
  if (playing.includes(startTime)) return `đã có tên trên một sân khác lúc ${hour(startTime)}.`;
  if (playing.length >= BADMINTON_PER_DAY) return `đã có tên trong ca ${hour(playing[0])}, mỗi người chỉ đánh ${BADMINTON_PER_DAY} ca cầu lông một ngày.`;
  const other = held.find((h) => h.day !== day || h.startTime !== startTime);
  if (!other) return null;
  return `đang giữ ca ${hour(other.startTime)} ngày ${other.day.slice(8, 10)}/${other.day.slice(5, 7)} chưa chơi, chơi xong hoặc hủy mới đăng ký tiếp.`;
}

/** Defaults of the settings the Liên chi đoàn can change. */
export const DEFAULT_SETTINGS = {
  /** Booking opens this many days before the day of use ("trước 01 tuần"). */
  maxDaysAhead: "7",
  /** The latest a booking may be made: this many days before (0: also the same day, to take up a cancelled slot). */
  minDaysAhead: "0",
  unionContact: "",
  securityPhone: "",
  /** The limits of Mục II.2, which the Liên chi đoàn may tighten or loosen. */
  minPlayers: String(MIN_PLAYERS),
  maxPlayers: String(MAX_PLAYERS),
  maxPerDay: String(MAX_PER_DAY),
  maxPerWeek: String(MAX_PER_WEEK),
};
export type Settings = typeof DEFAULT_SETTINGS;

export type Limits = { minPlayers: number; maxPlayers: number; maxPerDay: number; maxPerWeek: number };
export const DEFAULT_LIMITS: Limits = { minPlayers: MIN_PLAYERS, maxPlayers: MAX_PLAYERS, maxPerDay: MAX_PER_DAY, maxPerWeek: MAX_PER_WEEK };

export function limitsOf(settings: Settings): Limits {
  const out = { ...DEFAULT_LIMITS };
  for (const key of Object.keys(out) as (keyof Limits)[]) {
    const n = Number.parseInt(settings[key], 10);
    if (n >= 1 && n <= 30) out[key] = n;
  }
  return out;
}

/** Arriving later than this after the start of the session is a violation (Mục IV). */
export const LATE_ARRIVAL_MINUTES = 10;
/** The photo on arrival may be sent from this long before the session starts. */
export const CHECKIN_EARLY_MINUTES = 15;

/** What Đội Xung kích reports about the hall. */
export const INSPECT_AREAS = ["Toàn nhà thi đấu", "Sân cầu lông", "Khu bóng bàn", "Sân bóng rổ", "Đèn, nước, vệ sinh"];
export const CONDITIONS: Record<string, string> = { OK: "Tốt", ATTENTION: "Cần xử lý", BROKEN: "Hư hỏng" };

/** The Vietnamese mobile number in what was typed, or null. */
export function normPhone(value: string) {
  const phone = value.replace(/[\s.\-()]/g, "").replace(/^\+?84/, "0");
  return /^0\d{9}$/.test(phone) ? phone : null;
}
