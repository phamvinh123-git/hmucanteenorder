// Read-only check of the whole database for anything unusual. It changes nothing.
//
//   node prisma/health-check.mjs
//
// Sections: accounts, meals, court booking, activity of the last 7 days, size of the tables. Every line is either
// "✓" (nothing found) or "⚠" with how many and a few examples (names only, never passwords).
process.env.TZ = process.env.TZ || "Asia/Ho_Chi_Minh";
import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();
let warnings = 0;

const pad = (n) => String(n).padStart(2, "0");
const dayKey = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const fold = (s) =>
  s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/đ/g, "d")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
const normPhone = (p) => {
  let d = String(p).replace(/[^0-9+]/g, "");
  if (d.startsWith("+84")) d = "0" + d.slice(3);
  d = d.replace(/\+/g, "");
  if (d.length === 9 && !d.startsWith("0")) d = "0" + d;
  return d;
};
const title = (t) => console.log(`\n=== ${t}`);
const info = (t) => console.log(`  · ${t}`);
/** One check: no items is fine, otherwise the count and a few examples. */
function check(label, items, show = String, max = 8) {
  if (items.length === 0) return console.log(`  ✓ ${label}`);
  warnings++;
  console.log(`  ⚠ ${label}: ${items.length}`);
  for (const it of items.slice(0, max)) console.log(`      - ${show(it)}`);
  if (items.length > max) console.log(`      ... và ${items.length - max} dòng nữa`);
}
const group = (list, keyOf) => {
  const map = new Map();
  for (const x of list) map.set(keyOf(x), [...(map.get(keyOf(x)) ?? []), x]);
  return map;
};

async function main() {
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  console.log(`Rà soát lúc ${now.toString().slice(0, 24)} (múi giờ ${process.env.TZ})`);

  // ------------------------------------------------------------------ accounts
  title("1. TÀI KHOẢN");
  const users = await prisma.user.findMany({
    select: {
      id: true, name: true, phone: true, staffCode: true, role: true, extraRoles: true, isOfficer: true, orderCode: true,
      major: true, className: true, classCode: true, active: true, mustChangePassword: true, selfOrder: true,
      captainSports: true, createdAt: true,
    },
  });
  const students = users.filter((u) => u.role === "STUDENT");
  const roles = [...group(users, (u) => u.role)].map(([r, l]) => `${r} ${l.length}`).join(", ");
  info(`${users.length} tài khoản (${roles}); ${students.filter((u) => u.selfOrder).length} sinh viên đăng ký ăn online; ${users.filter((u) => !u.active).length} đang khóa`);
  const label = (u) => `${u.name}${u.orderCode ? ` (mã ${u.orderCode})` : ""} ${u.staffCode ?? u.phone}`;

  const byPhone = group(users.filter((u) => !u.staffCode || u.phone !== u.staffCode), (u) => normPhone(u.phone));
  check("Cùng một số điện thoại (kể cả viết khác dạng) ở nhiều tài khoản", [...byPhone.values()].filter((l) => l.length > 1), (l) => l.map(label).join("  |  "));
  check("Số điện thoại sai định dạng (không phải 9-15 chữ số)", users.filter((u) => !(u.staffCode && u.phone === u.staffCode) && !/^[0-9]{9,15}$/.test(u.phone)), label);
  const byName = group(students, (u) => fold(u.name));
  check("Trùng họ tên giữa các sinh viên (có thể là tài khoản tạo hai lần)", [...byName.values()].filter((l) => l.length > 1), (l) => l.map(label).join("  |  "));
  check("Sinh viên chưa có mã căn tin", students.filter((u) => u.orderCode == null), label);
  const codes = students.map((u) => u.orderCode).filter((c) => c != null).sort((a, b) => a - b);
  info(`Mã căn tin từ ${codes[0] ?? "-"} đến ${codes.at(-1) ?? "-"}, ${codes.length} mã; ${codes.length ? codes.at(-1) - codes[0] + 1 - codes.length : 0} số bị bỏ trống giữa chừng`);
  check("Sinh viên có cờ cán bộ", students.filter((u) => u.isOfficer), label);
  check("Có quyền đăng ký online nhưng không phải sinh viên", users.filter((u) => u.selfOrder && u.role !== "STUDENT"), label);
  check("Đội trưởng CLB chưa chọn môn", users.filter((u) => (u.role === "CLUB_CAPTAIN" || u.extraRoles.includes("CLUB_CAPTAIN")) && u.captainSports.length === 0), label);
  check("Có môn đội trưởng nhưng không có vai trò Đội trưởng CLB", users.filter((u) => u.captainSports.length > 0 && u.role !== "CLUB_CAPTAIN" && !u.extraRoles.includes("CLUB_CAPTAIN")), label);
  check("Cán bộ/nhân viên có mã SV dạng sinh viên (mã toàn số 10 chữ số)", users.filter((u) => u.role !== "STUDENT" && /^\d{10}$/.test(u.staffCode ?? "")), label);
  const privileged = users.filter((u) => ["ADMIN", "SERVICE_HEAD", "MANAGER", "COURT_MANAGER", "UNION"].some((r) => u.role === r || u.extraRoles.includes(r)));
  info(`Tài khoản có quyền quản lý (${privileged.length}) để bạn xem có ai lạ không:`);
  for (const u of privileged.slice(0, 25)) console.log(`      - ${u.name} | ${[u.role, ...u.extraRoles].join(", ")}${u.active ? "" : " | ĐANG KHÓA"}`);
  const stale = students.filter((u) => u.mustChangePassword && now - u.createdAt > 14 * 86400000);
  info(`${stale.length}/${students.length} sinh viên tạo trên 14 ngày vẫn chưa đổi mật khẩu 123 (nên nhắc đăng nhập)`);

  // ------------------------------------------------------------------ meals
  title("2. SUẤT ĂN");
  const sessions = await prisma.mealSession.findMany({
    select: { id: true, studentId: true, registrationId: true, date: true, mealType: true, status: true, pickedUp: true, price: true, note: true, compensationForId: true },
  });
  const regs = await prisma.mealRegistration.findMany({ select: { id: true, studentId: true, totalSessions: true, selfOrder: true, createdAt: true } });
  const userById = new Map(users.map((u) => [u.id, u]));
  const sessionById = new Map(sessions.map((s) => [s.id, s]));
  const regById = new Map(regs.map((r) => [r.id, r]));
  info(`${sessions.length} buổi ăn, ${regs.length} đợt đăng ký (${regs.filter((r) => r.selfOrder).length} đợt tự đăng ký online)`);
  const slot = (s) => `${userById.get(s.studentId)?.name ?? "?"} ${dayKey(s.date)} ${s.mealType === "LUNCH" ? "trưa" : "tối"}`;

  const live = sessions.filter((s) => s.status !== "CANCELLED");
  check("Hai suất cùng người, cùng ngày, cùng bữa", [...group(live, (s) => `${s.studentId}|${dayKey(s.date)}|${s.mealType}`).values()].filter((l) => l.length > 1), (l) => slot(l[0]));
  check("Buổi 'sắp tới' nhưng ngày đã qua (chưa được chuyển thành đã xong)", sessions.filter((s) => s.status === "SCHEDULED" && s.date < today), slot);
  check("Buổi ăn ngày nghỉ lễ 24/11/2026 chưa hủy (và chưa lấy cơm)", sessions.filter((s) => dayKey(s.date) === "2026-11-24" && s.status !== "CANCELLED" && !s.pickedUp), slot);
  check("Đã đánh dấu lấy cơm nhưng buổi lại ở trạng thái hủy", sessions.filter((s) => s.pickedUp && s.status === "CANCELLED"), slot);
  check("Buổi ăn xa hơn 120 ngày", sessions.filter((s) => s.status === "SCHEDULED" && s.date - today > 120 * 86400000), slot);
  check("Tài khoản bị khóa nhưng còn buổi ăn sắp tới", [...group(sessions.filter((s) => s.status === "SCHEDULED" && userById.get(s.studentId) && !userById.get(s.studentId).active), (s) => s.studentId).values()], (l) => `${userById.get(l[0].studentId).name}: ${l.length} buổi`);
  const prices = [...group(live, (s) => s.price)].map(([p, l]) => [p, l.length]).sort((a, b) => b[1] - a[1]);
  info(`Giá các buổi còn hiệu lực: ${prices.map(([p, n]) => `${Number(p).toLocaleString("vi-VN")}đ x${n}`).join(", ")}`);
  check("Buổi có giá 0 hoặc giá lẻ (không tròn nghìn)", live.filter((s) => s.price === 0 || s.price % 1000 !== 0), slot);

  const mealsOf = group(sessions.filter((s) => s.status !== "CANCELLED"), (s) => s.studentId);
  const last4 = (u) => String(u.phone).slice(-4);
  const twins = [...group(students, (u) => fold(u.name)).values()].filter((l) => l.length > 1 && l.some((u) => !u.staffCode) && l.some((u) => u.staffCode));
  check(
    "Cùng họ tên, một tài khoản đăng nhập bằng số điện thoại (căng tin tạo trước), một tài khoản có mã SV: có thể là một người",
    twins,
    (l) => l.map((u) => `${u.name} [mã ${u.orderCode}, ${u.staffCode ?? "đt ..." + last4(u)}, ${(mealsOf.get(u.id) ?? []).length} buổi]`).join("  |  "),
    60,
  );

  // packages: bought vs what the schedule holds
  const count = (regId, pred) => sessions.filter((s) => s.registrationId === regId && pred(s)).length;
  const officerIds = new Set(users.filter((u) => u.isOfficer).map((u) => u.id));
  // Only the latest package of each student counts: older ones are history.
  const latestOf = new Map();
  for (const r of regs.filter((r) => !r.selfOrder)) if (!latestOf.has(r.studentId) || r.createdAt > latestOf.get(r.studentId).createdAt) latestOf.set(r.studentId, r);
  const mismatch = [...latestOf.values()]
    .filter((r) => !officerIds.has(r.studentId))
    .map((r) => {
      const removed = count(r.id, (s) => s.status === "CANCELLED" && s.note?.startsWith("Xóa thủ công"));
      const missing = r.totalSessions - removed - count(r.id, (s) => s.status === "COMPLETED") - count(r.id, (s) => s.status === "SCHEDULED");
      return { r, missing };
    })
    .filter((x) => x.missing !== 0);
  check("Gói ăn gần nhất của sinh viên lệch số buổi (thiếu hoặc dư so với đã mua; gói cũ và cán bộ không tính)", mismatch, (x) => `${userById.get(x.r.studentId)?.name ?? "?"} (mã ${userById.get(x.r.studentId)?.orderCode ?? "-"}): ${x.missing > 0 ? "thiếu" : "dư"} ${Math.abs(x.missing)} buổi`, 40);
  const selfMismatch = regs
    .filter((r) => r.selfOrder)
    .filter((r) => r.totalSessions !== count(r.id, (s) => s.status !== "CANCELLED") + count(r.id, (s) => s.status === "CANCELLED" && s.note?.startsWith("Xóa thủ công")));
  check("Đợt tự đăng ký online có tổng số buổi không khớp", selfMismatch, (r) => userById.get(r.studentId)?.name ?? "?");
  check("Đợt tự đăng ký online có buổi bù (không được có)", sessions.filter((s) => s.compensationForId && regById.get(s.registrationId)?.selfOrder), slot);
  check("Buổi bù mà buổi gốc không ở trạng thái hủy", sessions.filter((s) => s.compensationForId && s.status !== "CANCELLED" && sessionById.get(s.compensationForId) && sessionById.get(s.compensationForId).status !== "CANCELLED"), slot);
  check(
    "Buổi bù xếp trước buổi gốc của nó",
    sessions.filter((s) => {
      const o = s.compensationForId && sessionById.get(s.compensationForId);
      return o && s.status !== "CANCELLED" && !s.note?.startsWith("Đổi từ ngày") && (s.date < o.date || (s.date.getTime() === o.date.getTime() && s.mealType === "LUNCH" && o.mealType === "DINNER"));
    }),
    slot,
  );
  check("Suất cán bộ không phải bữa trưa hoặc rơi vào thứ 7, chủ nhật", live.filter((s) => officerIds.has(s.studentId) && (s.mealType !== "LUNCH" || [0, 6].includes(s.date.getDay()))), slot);
  check("Đăng ký ăn của người không còn tài khoản", regs.filter((r) => !userById.has(r.studentId)), (r) => r.id);

  // ------------------------------------------------------------------ courts
  title("3. ĐẶT SÂN");
  const courts = await prisma.court.findMany({ include: { slots: true } });
  const bookings = await prisma.courtBooking.findMany({ select: { id: true, courtId: true, slotId: true, date: true, status: true, userId: true, createdAt: true } });
  info(`${courts.length} sân, ${bookings.length} lượt đặt (${bookings.filter((b) => ["PENDING", "UNION_APPROVED"].includes(b.status)).length} đang chờ duyệt)`);
  const courtById = new Map(courts.map((c) => [c.id, c]));
  check("Sân chưa có loại (vẫn là 'Sân khác')", courts.filter((c) => c.kind === "OTHER"), (c) => c.name);
  check("Sân không có ca nào đang mở", courts.filter((c) => c.active && !c.slots.some((s) => s.active)), (c) => c.name);
  const liveB = bookings.filter((b) => ["PENDING", "UNION_APPROVED", "APPROVED"].includes(b.status));
  check("Lượt đặt chờ duyệt mà ngày đã qua (không ai duyệt)", liveB.filter((b) => b.status !== "APPROVED" && b.date < today), (b) => `${courtById.get(b.courtId)?.name} ${dayKey(b.date)} - ${userById.get(b.userId)?.name}`);
  check("Lượt đặt vào ngày sân không cho thuê", liveB.filter((b) => courtById.get(b.courtId) && !courtById.get(b.courtId).openDays.includes(b.date.getDay())), (b) => `${courtById.get(b.courtId).name} ${dayKey(b.date)}`);
  const captainOnly = new Set(["BADMINTON", "TABLE_TENNIS", "BASKETBALL"]);
  check(
    "Sân chỉ đội trưởng được đặt, nhưng người đặt không có quyền",
    liveB.filter((b) => {
      const c = courtById.get(b.courtId);
      const u = userById.get(b.userId);
      if (!c || !u || !captainOnly.has(c.kind)) return false;
      const rs = [u.role, ...u.extraRoles];
      if (rs.some((r) => ["ADMIN", "SERVICE_HEAD", "UNION"].includes(r))) return false;
      if (rs.includes("COURT_MANAGER") && c.managerId === u.id) return false;
      return !(rs.includes("CLUB_CAPTAIN") && u.captainSports.includes(c.kind));
    }),
    (b) => `${courtById.get(b.courtId).name} ${dayKey(b.date)} - ${userById.get(b.userId)?.name}`,
  );
  check("Hai lượt đặt còn hiệu lực cùng ca, cùng ngày", [...group(liveB, (b) => `${b.slotId}|${dayKey(b.date)}`).values()].filter((l) => l.length > 1), (l) => `${courtById.get(l[0].courtId)?.name} ${dayKey(l[0].date)}`);

  // ------------------------------------------------------------------ activity
  title("4. HOẠT ĐỘNG 7 NGÀY QUA");
  const logs = await prisma.activityLog.findMany({ where: { createdAt: { gte: new Date(now - 7 * 86400000) } }, select: { action: true, userId: true, createdAt: true, detail: true } });
  info(`${logs.length} dòng nhật ký: ${[...group(logs, (l) => l.action)].map(([a, l]) => `${a} ${l.length}`).sort().slice(0, 14).join(", ")}`);
  const failed = logs.filter((l) => l.action === "LOGIN_FAILED");
  const failedBy = [...group(failed.filter((l) => l.userId), (l) => l.userId)].map(([id, l]) => [userById.get(id)?.name ?? id, l.length]).sort((a, b) => b[1] - a[1]);
  check("Tài khoản bị đăng nhập sai từ 10 lần trong 7 ngày (có thể bị dò mật khẩu)", failedBy.filter(([, n]) => n >= 10), ([n, c]) => `${n}: ${c} lần`);
  info(`Đăng nhập sai: ${failed.length} lần (${failed.filter((l) => !l.userId).length} lần không khớp tài khoản nào); đăng nhập đúng: ${logs.filter((l) => l.action === "LOGIN").length} lần`);
  const unknown = [...group(failed.filter((l) => !l.userId), (l) => /"([^"]*)"/.exec(l.detail ?? "")?.[1] ?? "?")].map(([v, l]) => [v, l.length]).sort((a, b) => b[1] - a[1]);
  if (unknown.length) info(`Các tên đăng nhập gõ vào nhưng không có tài khoản nào khớp (có thể là sinh viên chưa có trong danh sách): ${unknown.slice(0, 15).map(([v, n]) => `${v} x${n}`).join(", ")}`);
  for (const [action, text] of [["IMPORT_STUDENTS", "nhập danh sách"], ["CLOSE_MEAL_DAY", "hủy cơm cả ngày"], ["SELF_ORDER", "tự đăng ký online"]]) {
    const last = await prisma.activityLog.findFirst({ where: { action }, orderBy: { createdAt: "desc" }, select: { createdAt: true, detail: true } });
    info(`Lần ${text} gần nhất: ${last ? `${last.createdAt.toString().slice(0, 21)} - ${(last.detail ?? "").slice(0, 110)}` : "chưa có"}`);
  }

  // ------------------------------------------------------------------ size
  title("5. DUNG LƯỢNG");
  const size = await prisma.$queryRaw`SELECT pg_size_pretty(pg_database_size(current_database())) AS size`;
  const tables = await prisma.$queryRaw`SELECT relname, n_live_tup::int AS rows FROM pg_stat_user_tables ORDER BY n_live_tup DESC LIMIT 8`;
  info(`Database ${size[0].size}; bảng nhiều dòng nhất: ${tables.map((t) => `${t.relname} ${t.rows}`).join(", ")}`);

  console.log(`\n${warnings === 0 ? "✓ Không thấy gì bất thường." : `⚠ ${warnings} mục cần xem lại (các dòng có dấu ⚠ ở trên).`}`);
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
