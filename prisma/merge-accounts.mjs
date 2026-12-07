// Merges the two accounts of one student: an older account made at the canteen with a phone number (it holds the
// meals) and a newer, empty one created from a class list (it holds the student code). The student code, the name
// written in the list and the class details move onto the older account, which keeps its meals, its canteen code
// and its password; the empty account is deleted.
//
//   node prisma/merge-accounts.mjs            show the pairs it would merge (changes nothing)
//   node prisma/merge-accounts.mjs --apply    really merge them
//
// Only pairs that are certain are touched: exactly two accounts with the same name (accents ignored), the older one
// without a student code and with meals, the newer one with a code and with no meals, no registrations, no court
// bookings and nothing else attached.
import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();
const apply = process.argv.includes("--apply");
const fold = (s) =>
  s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/đ/g, "d")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();

async function main() {
  const students = await prisma.user.findMany({
    where: { role: "STUDENT" },
    select: { id: true, name: true, phone: true, staffCode: true, orderCode: true, major: true, className: true, classCode: true, selfOrder: true },
  });
  const counts = async (promise, key) => new Map((await promise).map((r) => [r[key], r._count._all]));
  const [regs, made, sessions, bookings, decided, managed] = await Promise.all([
    counts(prisma.mealRegistration.groupBy({ by: ["studentId"], _count: { _all: true } }), "studentId"),
    counts(prisma.mealRegistration.groupBy({ by: ["createdById"], _count: { _all: true } }), "createdById"),
    counts(prisma.mealSession.groupBy({ by: ["studentId"], _count: { _all: true } }), "studentId"),
    counts(prisma.courtBooking.groupBy({ by: ["userId"], _count: { _all: true } }), "userId"),
    counts(prisma.courtBooking.groupBy({ by: ["decidedById"], _count: { _all: true } }), "decidedById"),
    counts(prisma.court.groupBy({ by: ["managerId"], _count: { _all: true } }), "managerId"),
  ]);
  const used = (u) => (regs.get(u.id) ?? 0) + (made.get(u.id) ?? 0) + (sessions.get(u.id) ?? 0) + (bookings.get(u.id) ?? 0) + (decided.get(u.id) ?? 0) + (managed.get(u.id) ?? 0);

  const byName = new Map();
  for (const u of students) byName.set(fold(u.name), [...(byName.get(fold(u.name)) ?? []), u]);
  const pairs = [];
  for (const list of byName.values()) {
    if (list.length !== 2) continue;
    const oldAcc = list.find((u) => !u.staffCode && (sessions.get(u.id) ?? 0) > 0);
    const newAcc = list.find((u) => u.staffCode && used(u) === 0);
    if (oldAcc && newAcc && oldAcc !== newAcc) pairs.push({ oldAcc, newAcc });
  }

  console.log(`${pairs.length} cặp chắc chắn là một người:`);
  for (const { oldAcc, newAcc } of pairs) {
    console.log(
      `  - Giữ "${oldAcc.name}" (mã căn tin ${oldAcc.orderCode}, ${sessions.get(oldAcc.id)} buổi, đăng nhập số ...${oldAcc.phone.slice(-4)}) ← nhận mã SV ${newAcc.staffCode}, tên "${newAcc.name}"; xóa tài khoản trống mã căn tin ${newAcc.orderCode}`,
    );
  }
  if (!apply) {
    console.log(pairs.length ? "\nChưa thay đổi gì. Chạy lại với --apply để gộp." : "");
    return;
  }
  for (const { oldAcc, newAcc } of pairs) {
    await prisma.$transaction([
      // The empty account goes first: the student code is unique.
      prisma.activityLog.updateMany({ where: { userId: newAcc.id }, data: { userId: oldAcc.id } }),
      prisma.user.delete({ where: { id: newAcc.id } }),
      prisma.user.update({
        where: { id: oldAcc.id },
        data: {
          staffCode: newAcc.staffCode,
          name: newAcc.name,
          major: oldAcc.major ?? newAcc.major,
          className: oldAcc.className ?? newAcc.className,
          classCode: oldAcc.classCode ?? newAcc.classCode,
          selfOrder: oldAcc.selfOrder || newAcc.selfOrder,
        },
      }),
      prisma.activityLog.create({
        data: { action: "MERGE_ACCOUNTS", detail: `Gộp tài khoản ${newAcc.name} (${newAcc.staffCode}) vào tài khoản cũ mã căn tin ${oldAcc.orderCode}` },
      }),
    ]);
    console.log(`  ✓ ${newAcc.name}: đã gộp, mã SV ${newAcc.staffCode} giờ đăng nhập được vào tài khoản có ${sessions.get(oldAcc.id)} buổi ăn`);
  }
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
