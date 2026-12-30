import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { getSession } from "@/lib/auth";
import { canUseCourts, parseDayKey } from "@/lib/courts";
import { accountPhone, badmintonHeld, badmintonTimes, hallSettings, weekBookings, writtenPhone } from "@/lib/hall";
import { CLUBS, clubStanding, limitsOf, userPenalty } from "@/lib/hall-rules";

// What anyone using the hall may see: the contacts, the limits, their own record, and where the clubs stand.
// With ?date=, also how many sessions they already have that week.
export async function GET(req: NextRequest) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Chưa đăng nhập." }, { status: 401 });
  if (!canUseCourts(session.roles)) return NextResponse.json({ error: "Không có quyền." }, { status: 403 });
  const day = parseDayKey(req.nextUrl.searchParams.get("date") ?? "") ?? new Date();
  const [settings, user, week, mine, clubRows, held] = await Promise.all([
    hallSettings(),
    prisma.user.findUniqueOrThrow({ where: { id: session.userId }, select: { name: true, phone: true, staffCode: true, classCode: true, className: true } }),
    weekBookings(day),
    prisma.violation.findMany({ where: { userId: session.userId }, orderBy: { createdAt: "desc" }, take: 20, select: { id: true, type: true, note: true, createdAt: true } }),
    prisma.violation.findMany({ where: { clubKey: { not: null } }, select: { clubKey: true, type: true, createdAt: true } }),
    badmintonHeld(),
  ]);
  return NextResponse.json({
    self: {
      name: user.name,
      studentCode: user.staffCode,
      classCode: user.classCode ?? user.className,
      phone: accountPhone(user),
      suggestedPhone: accountPhone(user) ? null : await writtenPhone(session.userId),
      weekCount: week(session.userId).length,
      // The badminton sessions already played that day.
      badmintonTimes: badmintonTimes(week(session.userId), day),
      badmintonHeld: held(session.userId),
    },
    limits: limitsOf(settings),
    unionContact: settings.unionContact,
    securityPhone: settings.securityPhone,
    violations: mine,
    penalty: userPenalty(mine),
    clubs: CLUBS.map((c) => ({ key: c.key, name: c.name, ...clubStanding(clubRows.filter((r) => r.clubKey === c.key)) })),
  });
}
