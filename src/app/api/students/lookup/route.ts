import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { canAccessSalesTools, getSession } from "@/lib/auth";

// Used by the registration form: an existing phone number returns the stored student info.
export async function GET(req: NextRequest) {
  const session = await getSession();
  if (!session || !canAccessSalesTools(session.roles)) {
    return NextResponse.json({ error: "Không có quyền truy cập." }, { status: 403 });
  }

  const phone = req.nextUrl.searchParams.get("phone")?.trim() ?? "";
  // A phone number or a student code.
  if (!/^[A-Za-z0-9._/-]{6,30}$/.test(phone)) return NextResponse.json({ found: false });

  const user =
    (await prisma.user.findUnique({ where: { phone } })) ?? (await prisma.user.findUnique({ where: { staffCode: phone.toUpperCase() } }));
  if (!user) return NextResponse.json({ found: false });
  if (user.role !== "STUDENT") return NextResponse.json({ found: false, notStudent: true });

  const [remaining, last] = await Promise.all([
    prisma.mealSession.count({ where: { studentId: user.id, status: "SCHEDULED" } }),
    prisma.mealSession.findFirst({
      where: { studentId: user.id, status: { not: "CANCELLED" } },
      orderBy: { date: "desc" },
      select: { date: true },
    }),
  ]);
  return NextResponse.json({
    found: true,
    name: user.name,
    major: user.major,
    className: user.className,
    orderCode: user.orderCode,
    remaining,
    lastSessionDate: last?.date ?? null,
  });
}
