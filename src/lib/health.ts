import { addDays, startOfDay } from "date-fns";
import { prisma } from "@/lib/db";
import { logActivity } from "@/lib/log";
import { localDateKey } from "@/lib/client-session-rules";
import { needsCaptain } from "@/lib/court-kinds";
import { syncCompletedSessions } from "@/lib/meal-logic";
import { CLOSED_DAYS } from "@/lib/client-session-rules";

// The "Cảnh báo" page of the admin: the whole database is scanned for anything unusual (double accounts, meals that do
// not add up, court bookings that should not exist, signs of password guessing...). It runs whenever the page is open,
// is kept for 5 minutes, and is recorded once a day in the activity log so the history can be seen.

export type Check = {
  key: string;
  /** "alert": something is wrong. "notice": worth knowing, not necessarily wrong. */
  severity: "alert" | "notice";
  section: "Tài khoản" | "Suất ăn" | "Đặt sân" | "Đăng nhập";
  title: string;
  /** What to do about it. */
  hint: string;
  count: number;
  samples: string[];
};

export type Report = {
  at: string;
  /** How many checks were made, and the ones that found something. */
  checked: number;
  problems: Check[];
  alerts: number;
  /** Titles of the checks that found nothing. */
  fine: string[];
  facts: { label: string; value: string }[];
};

/** Meals older than this are history: they are not checked. */
const RECENT_DAYS = 30;
const SAMPLES = 6;
const CACHE_MS = 5 * 60 * 1000;

const fold = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/đ/g, "d")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
const normPhone = (p: string) => {
  let d = p.replace(/[^0-9+]/g, "");
  if (d.startsWith("+84")) d = "0" + d.slice(3);
  d = d.replace(/\+/g, "");
  if (d.length === 9 && !d.startsWith("0")) d = "0" + d;
  return d;
};
function groupBy<T>(list: T[], keyOf: (x: T) => string) {
  const map = new Map<string, T[]>();
  for (const x of list) {
    const k = keyOf(x);
    const l = map.get(k);
    if (l) l.push(x);
    else map.set(k, [x]);
  }
  return map;
}

export async function runHealthChecks(): Promise<Report> {
  // Meals whose time has passed are marked finished by the clock; do that first so they are not reported as stale.
  await syncCompletedSessions().catch(() => {});
  const now = new Date();
  const today = startOfDay(now);
  const recentFrom = addDays(today, -RECENT_DAYS);

  const [users, sessions, regs, courts, bookings, logs] = await Promise.all([
    prisma.user.findMany({
      select: {
        id: true, name: true, phone: true, staffCode: true, role: true, extraRoles: true, isOfficer: true, orderCode: true,
        active: true, mustChangePassword: true, selfOrder: true, captainSports: true, createdAt: true,
      },
    }),
    prisma.mealSession.findMany({
      where: { OR: [{ date: { gte: recentFrom } }, { status: "SCHEDULED" }] },
      select: { id: true, studentId: true, registrationId: true, date: true, mealType: true, status: true, pickedUp: true, price: true, note: true, compensationForId: true },
    }),
    prisma.mealRegistration.findMany({ select: { id: true, studentId: true, totalSessions: true, selfOrder: true, createdAt: true } }),
    prisma.court.findMany({ include: { slots: true } }),
    prisma.courtBooking.findMany({ select: { id: true, courtId: true, slotId: true, date: true, status: true, userId: true, createdAt: true } }),
    prisma.activityLog.findMany({ where: { createdAt: { gte: addDays(now, -7) }, action: "LOGIN_FAILED" }, select: { userId: true, createdAt: true, detail: true } }),
  ]);

  const problems: Check[] = [];
  const fine: string[] = [];
  let checked = 0;
  const add = <T,>(
    key: string,
    severity: Check["severity"],
    section: Check["section"],
    title: string,
    hint: string,
    items: T[],
    show: (x: T) => string,
  ) => {
    checked++;
    if (items.length === 0) return void fine.push(title);
    problems.push({ key, severity, section, title, hint, count: items.length, samples: items.slice(0, SAMPLES).map(show) });
  };

  const userById = new Map(users.map((u) => [u.id, u]));
  const students = users.filter((u) => u.role === "STUDENT");
  const who = (id: string) => userById.get(id)?.name ?? "?";
  const person = (u: (typeof users)[number]) => `${u.name}${u.orderCode ? ` (mã ${u.orderCode})` : ""}`;
  const slot = (s: { studentId: string; date: Date; mealType: string }) => `${who(s.studentId)} ${localDateKey(s.date).split("-").reverse().join("/")} ${s.mealType === "LUNCH" ? "trưa" : "tối"}`;

  // ------------------------------------------------------------------ accounts
  const byPhone = groupBy(users.filter((u) => !(u.staffCode && u.phone === u.staffCode)), (u) => normPhone(u.phone));
  add("dup-phone", "alert", "Tài khoản", "Một số điện thoại dùng cho nhiều tài khoản", "Giữ một tài khoản, khóa hoặc gộp tài khoản còn lại ở Quản trị > Tài khoản.", [...byPhone.values()].filter((l) => l.length > 1), (l) => l.map(person).join(" | "));
  add("bad-phone", "alert", "Tài khoản", "Số điện thoại sai định dạng", "Sửa số ở Quản trị > Tài khoản > Sửa đăng nhập.", users.filter((u) => !(u.staffCode && u.phone === u.staffCode) && !/^[0-9]{9,15}$/.test(u.phone)), person);
  const meals = groupBy(sessions.filter((s) => s.status !== "CANCELLED"), (s) => s.studentId);
  const twins = [...groupBy(students, (u) => fold(u.name)).values()].filter((l) => l.length > 1 && l.some((u) => !u.staffCode) && l.some((u) => u.staffCode));
  add("twins", "alert", "Tài khoản", "Một sinh viên có thể có hai tài khoản (một theo số điện thoại, một theo mã sinh viên)", "Nhờ kỹ thuật chạy `node prisma/merge-accounts.mjs` để xem và gộp các cặp chắc chắn.", twins, (l) => l.map((u) => `${person(u)} ${(meals.get(u.id) ?? []).length} buổi`).join(" | "));
  add("student-officer", "alert", "Tài khoản", "Sinh viên bị gắn cờ cán bộ", "Sinh viên không thể đồng thời là cán bộ: bỏ cờ cán bộ của tài khoản này.", students.filter((u) => u.isOfficer), person);
  add("selforder-staff", "alert", "Tài khoản", "Quyền đăng ký ăn online ở tài khoản không phải sinh viên", "Chỉ sinh viên mới đăng ký ăn online: bấm Tắt đăng ký online ở tài khoản này.", users.filter((u) => u.selfOrder && u.role !== "STUDENT"), person);
  const isCaptain = (u: (typeof users)[number]) => u.role === "CLUB_CAPTAIN" || u.extraRoles.includes("CLUB_CAPTAIN");
  add("captain", "alert", "Tài khoản", "Đội trưởng CLB chưa chọn môn, hoặc có môn mà không có vai trò đội trưởng", "Mở Phân quyền của tài khoản và chọn lại vai trò, môn.", users.filter((u) => (isCaptain(u) && u.captainSports.length === 0) || (!isCaptain(u) && u.captainSports.length > 0)), person);
  add("no-code", "notice", "Tài khoản", "Sinh viên chưa có mã căn tin", "Ở Bán hàng > Công cụ, bấm Gán mã cho SV chưa có mã.", students.filter((u) => u.orderCode == null), person);
  add("default-password", "notice", "Tài khoản", "Sinh viên tạo trên 14 ngày vẫn dùng mật khẩu mặc định 123", "Nhắc các bạn đăng nhập và đổi mật khẩu.", students.filter((u) => u.mustChangePassword && now.getTime() - u.createdAt.getTime() > 14 * 86400000), person);

  // ------------------------------------------------------------------ meals (recent days and what is to come)
  const live = sessions.filter((s) => s.status !== "CANCELLED");
  add("dup-slot", "alert", "Suất ăn", "Hai suất cùng người, cùng ngày, cùng bữa", "Ở Bán hàng > Công cụ, bấm Quét trùng buổi rồi gộp.", [...groupBy(live, (s) => `${s.studentId}|${localDateKey(s.date)}|${s.mealType}`).values()].filter((l) => l.length > 1), (l) => slot(l[0]));
  const closed = CLOSED_DAYS.map((d) => d.day).filter((d) => d >= localDateKey(recentFrom));
  add("closed-day", "alert", "Suất ăn", "Ngày trường nghỉ vẫn còn suất ăn chưa hủy", "Ở Bán hàng bấm Nghỉ cả ngày để hủy và bù cho sinh viên.", live.filter((s) => closed.includes(localDateKey(s.date)) && !s.pickedUp), slot);
  add("picked-cancelled", "alert", "Suất ăn", "Buổi đã lấy cơm nhưng lại ghi là đã hủy", "Mở Chi tiết của sinh viên, khôi phục hoặc bỏ dấu đã lấy cho đúng thực tế.", sessions.filter((s) => s.pickedUp && s.status === "CANCELLED" && s.date >= recentFrom), slot);
  add("inactive-meals", "alert", "Suất ăn", "Tài khoản đang khóa nhưng còn suất ăn sắp tới", "Mở khóa tài khoản hoặc hủy các suất sắp tới.", [...groupBy(sessions.filter((s) => s.status === "SCHEDULED" && userById.get(s.studentId) && !userById.get(s.studentId)!.active), (s) => s.studentId).values()], (l) => `${who(l[0].studentId)}: ${l.length} buổi`);
  add("price", "alert", "Suất ăn", "Suất có giá 0 hoặc giá lẻ", "Mở Chi tiết, Sửa gói và đặt lại giá đúng.", live.filter((s) => s.price === 0 || s.price % 1000 !== 0), slot);
  add("far-future", "notice", "Suất ăn", "Suất ăn xa hơn 120 ngày nữa", "Kiểm tra gói có đăng ký nhầm ngày bắt đầu không.", sessions.filter((s) => s.status === "SCHEDULED" && s.date.getTime() - today.getTime() > 120 * 86400000), slot);

  const officerIds = new Set(users.filter((u) => u.isOfficer).map((u) => u.id));
  // Only the latest package of each student is checked: older ones are history.
  const latest = new Map<string, (typeof regs)[number]>();
  for (const r of regs.filter((r) => !r.selfOrder)) {
    const cur = latest.get(r.studentId);
    if (!cur || r.createdAt > cur.createdAt) latest.set(r.studentId, r);
  }
  const countOf = new Map<string, { eaten: number; upcoming: number; removed: number; booked: number }>();
  const allSessions = await prisma.mealSession.groupBy({ by: ["registrationId", "status"], _count: { _all: true } });
  const removedRows = await prisma.mealSession.groupBy({ by: ["registrationId"], where: { status: "CANCELLED", note: { startsWith: "Xóa thủ công" } }, _count: { _all: true } });
  for (const r of regs) countOf.set(r.id, { eaten: 0, upcoming: 0, removed: 0, booked: 0 });
  for (const g of allSessions) {
    const c = countOf.get(g.registrationId);
    if (!c) continue;
    if (g.status === "COMPLETED") c.eaten = g._count._all;
    if (g.status === "SCHEDULED") c.upcoming = g._count._all;
    if (g.status !== "CANCELLED") c.booked += g._count._all;
  }
  for (const g of removedRows) if (countOf.has(g.registrationId)) countOf.get(g.registrationId)!.removed = g._count._all;
  const lopsided = [...latest.values()]
    .filter((r) => !officerIds.has(r.studentId))
    .map((r) => ({ r, missing: r.totalSessions - countOf.get(r.id)!.removed - countOf.get(r.id)!.eaten - countOf.get(r.id)!.upcoming }))
    .filter((x) => x.missing !== 0);
  add("package", "alert", "Suất ăn", "Gói ăn gần nhất của sinh viên lệch số buổi", "Mở Chi tiết, bấm Bù hoặc Bớt buổi ở dòng cảnh báo của gói.", lopsided, (x) => `${who(x.r.studentId)}: ${x.missing > 0 ? "thiếu" : "dư"} ${Math.abs(x.missing)} buổi`);
  add(
    "self-total",
    "alert",
    "Suất ăn",
    "Đợt tự đăng ký online có tổng số buổi không khớp",
    "Báo kỹ thuật kiểm tra đợt đăng ký này.",
    regs.filter((r) => r.selfOrder && r.totalSessions !== countOf.get(r.id)!.booked + countOf.get(r.id)!.removed),
    (r) => who(r.studentId),
  );

  const byId = new Map(sessions.map((s) => [s.id, s]));
  const regById = new Map(regs.map((r) => [r.id, r]));
  add("self-makeup", "alert", "Suất ăn", "Suất tự đăng ký online lại có buổi bù", "Báo kỹ thuật kiểm tra.", sessions.filter((s) => s.compensationForId && regById.get(s.registrationId)?.selfOrder), slot);
  add("makeup-orig", "alert", "Suất ăn", "Buổi bù mà buổi gốc không ở trạng thái đã hủy", "Mở Chi tiết của sinh viên và xử lý buổi bù.", sessions.filter((s) => s.compensationForId && s.status !== "CANCELLED" && s.date >= recentFrom && byId.get(s.compensationForId) && byId.get(s.compensationForId)!.status !== "CANCELLED"), slot);
  add(
    "makeup-order",
    "alert",
    "Suất ăn",
    "Buổi bù xếp trước buổi gốc của nó",
    "Ở Bán hàng > Công cụ, bấm Dồn lịch bù liền ngày hoặc Đổi ngày buổi bù.",
    sessions.filter((s) => {
      const o = s.compensationForId ? byId.get(s.compensationForId) : undefined;
      return o && s.status !== "CANCELLED" && s.date >= recentFrom && !s.note?.startsWith("Đổi từ ngày") && (s.date < o.date || (s.date.getTime() === o.date.getTime() && s.mealType === "LUNCH" && o.mealType === "DINNER"));
    }),
    slot,
  );
  add("officer-meal", "alert", "Suất ăn", "Suất cán bộ không phải bữa trưa hoặc rơi vào thứ 7, chủ nhật", "Mở Lịch tuần, bỏ suất sai của cán bộ.", live.filter((s) => officerIds.has(s.studentId) && (s.mealType !== "LUNCH" || [0, 6].includes(s.date.getDay()))), slot);

  // ------------------------------------------------------------------ court booking
  const courtById = new Map(courts.map((c) => [c.id, c]));
  const liveBookings = bookings.filter((b) => ["PENDING", "UNION_APPROVED", "APPROVED"].includes(b.status));
  const day = (d: Date) => localDateKey(d).split("-").reverse().join("/");
  add("court-kind", "notice", "Đặt sân", "Sân chưa có loại (vẫn là Sân khác)", "Ở Đặt sân > Quản lý sân, chọn loại sân.", courts.filter((c) => c.active && c.kind === "OTHER"), (c) => c.name);
  add("court-slots", "alert", "Đặt sân", "Sân đang mở nhưng không có ca nào", "Ở Đặt sân > Quản lý sân, thêm ca cho sân.", courts.filter((c) => c.active && !c.slots.some((s) => s.active)), (c) => c.name);
  add("court-stale", "alert", "Đặt sân", "Lượt đặt chờ duyệt mà ngày đã qua", "Từ chối hoặc hủy các lượt này ở Đặt sân > Duyệt đặt sân.", liveBookings.filter((b) => b.status !== "APPROVED" && b.date < today), (b) => `${courtById.get(b.courtId)?.name} ${day(b.date)} - ${who(b.userId)}`);
  add("court-slow", "notice", "Đặt sân", "Lượt đặt chờ Liên chi đoàn duyệt quá 3 ngày", "Nhắc Liên chi đoàn vào Đặt sân > Duyệt đặt sân.", liveBookings.filter((b) => b.status === "PENDING" && b.date >= today && now.getTime() - b.createdAt.getTime() > 3 * 86400000), (b) => `${courtById.get(b.courtId)?.name} ${day(b.date)} - ${who(b.userId)}`);
  add("court-closed-day", "alert", "Đặt sân", "Lượt đặt vào ngày sân không cho thuê", "Hủy lượt đặt hoặc mở thêm ngày cho thuê của sân.", liveBookings.filter((b) => courtById.get(b.courtId) && !courtById.get(b.courtId)!.openDays.includes(b.date.getDay())), (b) => `${courtById.get(b.courtId)!.name} ${day(b.date)}`);
  add(
    "court-rights",
    "alert",
    "Đặt sân",
    "Sân chỉ đội trưởng được đặt nhưng người đặt không có quyền",
    "Hủy lượt đặt, hoặc cấp vai trò Đội trưởng CLB đúng môn cho người đặt.",
    liveBookings.filter((b) => {
      const c = courtById.get(b.courtId);
      const u = userById.get(b.userId);
      if (!c || !u || !needsCaptain(c.kind)) return false;
      const rs = [u.role, ...u.extraRoles];
      if (rs.some((r) => ["ADMIN", "SERVICE_HEAD", "UNION"].includes(r))) return false;
      if (rs.includes("COURT_MANAGER") && c.managerId === u.id) return false;
      return !(rs.includes("CLUB_CAPTAIN") && u.captainSports.includes(c.kind));
    }),
    (b) => `${courtById.get(b.courtId)!.name} ${day(b.date)} - ${who(b.userId)}`,
  );
  add("court-double", "alert", "Đặt sân", "Hai lượt đặt còn hiệu lực cùng ca, cùng ngày", "Hủy một trong hai lượt.", [...groupBy(liveBookings, (b) => `${b.slotId}|${localDateKey(b.date)}`).values()].filter((l) => l.length > 1), (l) => `${courtById.get(l[0].courtId)?.name} ${day(l[0].date)}`);

  // ------------------------------------------------------------------ sign-ins
  const lastDay = logs.filter((l) => now.getTime() - l.createdAt.getTime() < 86400000);
  const failedBy = [...groupBy(logs.filter((l) => l.userId), (l) => l.userId!)].map(([id, l]) => [who(id), l.length] as const).filter(([, n]) => n >= 10).sort((a, b) => b[1] - a[1]);
  add("guessing", "alert", "Đăng nhập", "Tài khoản bị đăng nhập sai từ 10 lần trong 7 ngày", "Liên hệ chủ tài khoản; reset mật khẩu ở Quản trị > Tài khoản nếu bạn ấy quên.", failedBy, ([n, c]) => `${n}: ${c} lần`);
  add("burst", "alert", "Đăng nhập", "Hôm nay có quá nhiều lần đăng nhập sai (từ 60 lần trong 24 giờ)", "Xem Nhật ký, có thể có người đang dò mật khẩu.", lastDay.length >= 60 ? [lastDay.length] : [], (n) => `${n} lần trong 24 giờ`);
  const unknown = [...groupBy(logs.filter((l) => !l.userId), (l) => /"([^"]*)"/.exec(l.detail ?? "")?.[1] ?? "?")].map(([v, l]) => [v, l.length] as const).filter(([, n]) => n >= 3).sort((a, b) => b[1] - a[1]);
  add("unknown-login", "notice", "Đăng nhập", "Tên đăng nhập gõ nhiều lần nhưng không có tài khoản nào", "Có thể là sinh viên chưa có trong danh sách đã nhập, hoặc các bạn gõ sai số; hướng dẫn dùng mã sinh viên.", unknown, ([v, n]) => `${v}: ${n} lần`);

  // ------------------------------------------------------------------ plain facts
  const todayMeals = live.filter((s) => localDateKey(s.date) === localDateKey(today));
  const facts = [
    { label: "Tài khoản", value: `${users.length} (${students.length} sinh viên, ${officerIds.size} cán bộ)` },
    { label: "Suất hôm nay", value: `${todayMeals.filter((s) => s.mealType === "LUNCH").length} trưa, ${todayMeals.filter((s) => s.mealType === "DINNER").length} tối` },
    { label: "Sinh viên đăng ký online", value: String(students.filter((u) => u.selfOrder).length) },
    { label: "Lượt đặt sân đang chờ duyệt", value: String(liveBookings.filter((b) => b.status !== "APPROVED").length) },
  ];

  problems.sort((a, b) => (a.severity === b.severity ? b.count - a.count : a.severity === "alert" ? -1 : 1));
  return { at: now.toISOString(), checked, problems, alerts: problems.filter((p) => p.severity === "alert").length, fine, facts };
}

// ---------------------------------------------------------------------- cache and the daily record
const shared = globalThis as unknown as { healthCache?: { at: number; report: Report } };
let running: Promise<Report> | null = null;

/** The report, kept for 5 minutes (or computed again when `fresh`). */
export async function getReport(fresh = false): Promise<Report> {
  const cache = shared.healthCache;
  if (!fresh && cache && Date.now() - cache.at < CACHE_MS) return cache.report;
  running ??= runHealthChecks()
    .then((report) => {
      shared.healthCache = { at: Date.now(), report };
      return report;
    })
    .finally(() => {
      running = null;
    });
  return running;
}

/** Once a day (the first time it is asked after midnight) the result is written to the activity log. */
export async function ensureDailyHealth() {
  const since = startOfDay(new Date());
  const done = await prisma.activityLog.findFirst({ where: { action: "HEALTH_CHECK", createdAt: { gte: since } }, select: { id: true } });
  if (done) return;
  const report = await getReport(true);
  await logActivity(
    null,
    "HEALTH_CHECK",
    JSON.stringify({ alerts: report.alerts, notices: report.problems.length - report.alerts, keys: report.problems.filter((p) => p.severity === "alert").map((p) => p.key) }),
  );
}

export type DayRecord = { at: string; alerts: number; notices: number };

/** The last days' records, newest first. */
export async function healthHistory(days = 14): Promise<DayRecord[]> {
  const rows = await prisma.activityLog.findMany({ where: { action: "HEALTH_CHECK" }, orderBy: { createdAt: "desc" }, take: days, select: { createdAt: true, detail: true } });
  return rows.flatMap((r) => {
    try {
      const d = JSON.parse(r.detail ?? "{}");
      return [{ at: r.createdAt.toISOString(), alerts: Number(d.alerts) || 0, notices: Number(d.notices) || 0 }];
    } catch {
      return [];
    }
  });
}

/**
 * The number shown on the admin menu. It is the fresh figure while the report is recent; otherwise the figure of the
 * last daily record, and a new report is made in the background for the next page.
 */
export async function alertCount(): Promise<number> {
  const cache = shared.healthCache;
  if (cache && Date.now() - cache.at < CACHE_MS * 2) return cache.report.alerts;
  void ensureDailyHealth().catch((err) => console.error("Daily health check failed", err));
  void getReport(true).catch(() => {});
  return (await healthHistory(1))[0]?.alerts ?? 0;
}
