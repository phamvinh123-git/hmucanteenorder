import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { canAccessAdmin, DEFAULT_STUDENT_PASSWORD, getSession, hashPassword } from "@/lib/auth";
import { nextOrderCode } from "@/lib/meal-logic";
import { planImport } from "@/lib/student-import";
import { logActivity } from "@/lib/log";

const text = z.string().max(200);
const schema = z.object({
  rows: z
    .array(z.object({ source: text, name: text, code: text, phone: text, major: text, className: text, year: text.optional() }))
    .min(1, "Danh sách trống.")
    .max(4000, "Mỗi lần nhập tối đa 4000 dòng."),
  // false: only report what would happen.
  apply: z.boolean().default(false),
});

// Admin: creates student accounts from class lists (password 123, canteen codes in the order of the file). Accounts
// found by phone number or student code are only completed.
export async function POST(req: NextRequest) {
  const session = await getSession();
  if (!session || !canAccessAdmin(session.roles)) {
    return NextResponse.json({ error: "Chỉ Admin được nhập danh sách sinh viên." }, { status: 403 });
  }
  const parsed = schema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Dữ liệu không hợp lệ." }, { status: 400 });
  }
  const { rows, apply } = parsed.data;

  const existing = await prisma.user.findMany({
    select: { id: true, name: true, phone: true, staffCode: true, role: true, orderCode: true, major: true, className: true, classCode: true },
  });
  // Who has ever registered meals at the canteen, to tell them apart from those who never have.
  const eaters = new Set((await prisma.mealRegistration.groupBy({ by: ["studentId"] })).map((r) => r.studentId));
  const idByPhone = new Map(existing.map((u) => [u.phone.toUpperCase(), u.id]));
  const idByCode = new Map(existing.flatMap((u) => (u.staffCode ? [[u.staffCode.toUpperCase(), u.id] as const] : [])));
  const everOrdered = (p: { phone: string; code: string; action: string }) => {
    if (p.action === "create" || p.action === "error") return false;
    const id = idByPhone.get(p.phone) ?? idByCode.get(p.code) ?? idByPhone.get(p.code) ?? idByCode.get(p.phone);
    return !!id && eaters.has(id);
  };
  const plan = planImport(rows, existing, await nextOrderCode());
  const count = (action: string) => plan.filter((p) => p.action === action).length;
  const summary = {
    create: count("create"),
    update: count("update"),
    same: count("same"),
    error: count("error"),
    ordered: plan.filter(everOrdered).length,
  };

  if (apply) {
    // One hash for all: every new account starts with the same password and must change it.
    const passwordHash = await hashPassword(DEFAULT_STUDENT_PASSWORD);
    const creates = plan.flatMap((p) => (p.action === "create" ? [{ ...p.create, passwordHash, role: "STUDENT" as const, mustChangePassword: true }] : []));
    try {
      // All or nothing.
      await prisma.$transaction([
        ...plan.flatMap((p) => (p.action === "update" ? [prisma.user.update({ where: { id: p.id }, data: p.changes })] : [])),
        ...(creates.length > 0 ? [prisma.user.createMany({ data: creates })] : []),
      ]);
    } catch (err) {
      console.error("Student import failed", err);
      return NextResponse.json(
        { error: "Không lưu được (dữ liệu vừa thay đổi trong lúc nhập). Chưa có gì được lưu, hãy bấm Xem trước rồi nhập lại." },
        { status: 409 },
      );
    }
    await logActivity(
      session.userId,
      "IMPORT_STUDENTS",
      `Nhập danh sách sinh viên: tạo mới ${summary.create}, bổ sung ${summary.update}, giữ nguyên ${summary.same}, lỗi ${summary.error}`,
    );
  }

  return NextResponse.json({
    applied: apply,
    summary,
    rows: plan.map((p) => ({
      source: p.source,
      name: p.name,
      code: p.code,
      phone: p.phone,
      orderCode: p.orderCode,
      action: p.action,
      note: p.note,
      ordered: everOrdered(p),
      added: p.action === "update" ? Object.keys(p.changes) : [],
    })),
  });
}
