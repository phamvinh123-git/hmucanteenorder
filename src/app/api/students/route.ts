import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { canAccessSalesTools, canAccessStats, DEFAULT_STUDENT_PASSWORD, getSession, hashPassword } from "@/lib/auth";
import {
  createRegistrationWithSessions,
  LOW_MEAL_THRESHOLD,
  nextOrderCode,
  registrationBalances,
  syncCompletedSessions,
} from "@/lib/meal-logic";
import { logActivity } from "@/lib/log";
import { generateSessionPlan } from "@/lib/session-rules";
import { localDateKey } from "@/lib/client-session-rules";
import { isMajor, isValidClassFor } from "@/lib/student-info";

const schema = z.object({
  name: z.string().min(1, "Vui lòng nhập tên sinh viên."),
  // A phone number, or the student code of an account that already exists.
  phone: z
    .string()
    .trim()
    .min(3, "Số điện thoại không hợp lệ.")
    .max(30, "Số điện thoại không hợp lệ.")
    .regex(/^[A-Za-z0-9._/-]+$/, "Số điện thoại hoặc mã sinh viên không hợp lệ."),
  startDate: z.string().min(1),
  totalSessions: z.coerce.number().int().min(1).max(200),
  mealPattern: z.enum(["LUNCH", "DINNER", "BOTH"]),
  startMeal: z.enum(["LUNCH", "DINNER"]).optional(),
  pricePerMeal: z.coerce.number().int().min(0),
  note: z.string().optional(),
  major: z.string().optional(),
  className: z.string().optional(),
});

export async function POST(req: NextRequest) {
  const session = await getSession();
  if (!session || !canAccessSalesTools(session.roles)) {
    return NextResponse.json({ error: "Không có quyền truy cập." }, { status: 403 });
  }

  const parsed = schema.safeParse(await req.json());
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Dữ liệu không hợp lệ." }, { status: 400 });
  }
  const data = parsed.data;

  const major = data.major || null;
  const className = data.className || null;
  if (major && !isMajor(major)) {
    return NextResponse.json({ error: "Ngành không hợp lệ." }, { status: 400 });
  }
  if (className && !isValidClassFor(major, className)) {
    return NextResponse.json(
      { error: major ? "Lớp không hợp lệ với ngành đã chọn." : "Hãy chọn ngành trước khi chọn lớp." },
      { status: 400 },
    );
  }

  const existing =
    (await prisma.user.findUnique({ where: { phone: data.phone } })) ??
    (await prisma.user.findUnique({ where: { staffCode: data.phone.toUpperCase() } }));
  if (!existing && !/^[0-9]{9,15}$/.test(data.phone)) {
    return NextResponse.json({ error: "Không có sinh viên nào mang mã này. Tài khoản mới cần số điện thoại (9–15 chữ số)." }, { status: 400 });
  }
  if (existing && existing.role !== "STUDENT") {
    return NextResponse.json({ error: "Số điện thoại này đã được dùng cho một tài khoản không phải sinh viên." }, { status: 400 });
  }

  // A renewal must not double-book a meal the student already has.
  if (existing) {
    const plan = generateSessionPlan(new Date(data.startDate), data.mealPattern, data.totalSessions, data.startMeal);
    const firstDate = plan[0]?.date;
    const active = await prisma.mealSession.findMany({
      where: { studentId: existing.id, status: { not: "CANCELLED" }, ...(firstDate ? { date: { gte: firstDate } } : {}) },
      select: { date: true, mealType: true },
    });
    const taken = new Set(active.map((a) => `${localDateKey(a.date)}|${a.mealType}`));
    const clash = plan.find((p) => taken.has(`${localDateKey(p.date)}|${p.mealType}`));
    if (clash) {
      const [y, m, d] = localDateKey(clash.date).split("-");
      return NextResponse.json(
        { error: `Sinh viên đã có suất ${clash.mealType === "LUNCH" ? "trưa" : "tối"} ngày ${d}/${m}/${y}. Hãy chọn ngày bắt đầu sau suất ăn cuối cùng.` },
        { status: 400 },
      );
    }
  }

  let student = existing;
  if (student) {
    // Returning student: keep the account, but apply any corrected name/major/class from the form.
    const changes: { name?: string; major?: string | null; className?: string | null } = {};
    if (data.name.trim() && data.name.trim() !== student.name) changes.name = data.name.trim();
    if (major !== student.major) changes.major = major;
    if (className !== student.className) changes.className = className;
    if (Object.keys(changes).length > 0) {
      student = await prisma.user.update({ where: { id: student.id }, data: changes });
      await logActivity(session.userId, "UPDATE_STUDENT_INFO", `Cập nhật thông tin ${student.name} (${student.phone}) khi gia hạn: ${JSON.stringify(changes)}`);
    }
  } else {
    const passwordHash = await hashPassword(DEFAULT_STUDENT_PASSWORD);
    // Retry once on a rare order-code race between two concurrent creations.
    for (let attempt = 0; attempt < 2 && !student; attempt++) {
      const orderCode = await nextOrderCode();
      try {
        student = await prisma.user.create({
          data: {
            phone: data.phone,
            name: data.name,
            passwordHash,
            role: "STUDENT",
            mustChangePassword: true,
            orderCode,
            major,
            className,
          },
        });
      } catch (err) {
        if (attempt === 1) throw err;
      }
    }
    if (!student) {
      throw new Error("Không thể tạo tài khoản sinh viên.");
    }
    await logActivity(
      session.userId,
      "CREATE_STUDENT_ACCOUNT",
      `Tạo tài khoản sinh viên ${data.name} (${data.phone}) với mật khẩu mặc định, mã số ${student.orderCode}`,
    );
  }

  const registration = await createRegistrationWithSessions({
    studentId: student.id,
    startDate: new Date(data.startDate),
    totalSessions: data.totalSessions,
    mealPattern: data.mealPattern,
    pricePerMeal: data.pricePerMeal,
    firstMeal: data.startMeal,
    note: data.note,
    createdById: session.userId,
  });

  await logActivity(
    session.userId,
    "CREATE_REGISTRATION",
    `Đăng ký ${data.totalSessions} suất ăn (${data.mealPattern}) cho ${data.name} (${data.phone}) từ ${data.startDate}`,
  );

  return NextResponse.json({ studentId: student.id, registrationId: registration.id });
}

export async function GET(req: NextRequest) {
  const session = await getSession();
  if (!session || !canAccessSalesTools(session.roles)) {
    return NextResponse.json({ error: "Không có quyền truy cập." }, { status: 403 });
  }

  const search = req.nextUrl.searchParams.get("q")?.trim();

  const students = await prisma.user.findMany({
    where: {
      role: "STUDENT",
      ...(search
        ? {
            OR: [
              { name: { contains: search } },
              { phone: { contains: search } },
            ],
          }
        : {}),
    },
    orderBy: { createdAt: "desc" },
    include: {
      // The latest package bought at the canteen (meals ticked online are not a package to renew).
      registrations: {
        where: { selfOrder: false },
        orderBy: { createdAt: "desc" },
        take: 1,
      },
    },
  });

  await syncCompletedSessions();

  // Meals each student is owed (positive) or has too many of (negative) compared with what they bought.
  const allRegistrations = await prisma.mealRegistration.findMany({
    where: { studentId: { in: students.map((s) => s.id) } },
    select: { id: true, studentId: true, totalSessions: true, selfOrder: true, createdAt: true },
  });
  const everOrdered = new Set(allRegistrations.map((r) => r.studentId));
  // Only the latest package of each student is checked: older ones are history and are left alone.
  const latest = new Map<string, (typeof allRegistrations)[number]>();
  for (const r of allRegistrations) {
    const cur = latest.get(r.studentId);
    if (!r.selfOrder && (!cur || r.createdAt > cur.createdAt)) latest.set(r.studentId, r);
  }
  // Only managers and admins see how meals add up against the package, so only they pay for working it out.
  const balances = canAccessStats(session.roles) ? await registrationBalances([...latest.values()]) : new Map<string, { missing: number }>();
  const missingByStudent = new Map<string, number>();
  for (const r of latest.values()) missingByStudent.set(r.studentId, balances.get(r.id)?.missing ?? 0);

  // Counted for everyone in two queries: whole classes are imported, so there are many accounts.
  const ids = students.map((s) => s.id);
  const [scheduled, lastDays] = await Promise.all([
    prisma.mealSession.groupBy({ by: ["studentId"], where: { studentId: { in: ids }, status: "SCHEDULED" }, _count: { _all: true } }),
    prisma.mealSession.groupBy({ by: ["studentId"], where: { studentId: { in: ids }, status: { not: "CANCELLED" } }, _max: { date: true } }),
  ]);
  const remainingBy = new Map(scheduled.map((r) => [r.studentId, r._count._all]));
  const lastBy = new Map(lastDays.map((r) => [r.studentId, r._max.date]));

  const withCounts = students.map((s) => {
    const remaining = remainingBy.get(s.id) ?? 0;
    return {
      id: s.id,
      name: s.name,
      phone: s.phone,
      staffCode: s.staffCode,
      orderCode: s.orderCode,
      major: s.major,
      className: s.className,
      classCode: s.classCode,
      mustChangePassword: s.mustChangePassword,
      active: s.active,
      latestRegistration: s.registrations[0] ?? null,
      everOrdered: everOrdered.has(s.id),
      selfOrder: s.selfOrder,
      remaining,
      missing: missingByStudent.get(s.id) ?? 0,
      lastSessionDate: lastBy.get(s.id) ?? null,
      // Someone who never bought meals has nothing to renew.
      lowMeal: s.registrations.length > 0 && remaining <= LOW_MEAL_THRESHOLD,
    };
  });

  // Order code ascending (nulls last), then most recently added first.
  withCounts.sort((a, b) => {
    if (a.orderCode != null && b.orderCode != null) return a.orderCode - b.orderCode;
    if (a.orderCode != null) return -1;
    if (b.orderCode != null) return 1;
    return 0;
  });

  return NextResponse.json({ students: withCounts });
}
