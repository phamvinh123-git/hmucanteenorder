import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { getSession } from "@/lib/auth";
import { canUseCourts } from "@/lib/courts";
import { hallSettings } from "@/lib/hall";
import { CLUBS, clubStanding, userPenalty } from "@/lib/hall-rules";

// What anyone using the hall may see: the contacts, their own violations and lock, and where the clubs stand.
export async function GET() {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Chưa đăng nhập." }, { status: 401 });
  if (!canUseCourts(session.roles)) return NextResponse.json({ error: "Không có quyền." }, { status: 403 });
  const [settings, mine, clubRows] = await Promise.all([
    hallSettings(),
    prisma.violation.findMany({ where: { userId: session.userId }, orderBy: { createdAt: "desc" }, take: 20, select: { id: true, type: true, note: true, createdAt: true } }),
    prisma.violation.findMany({ where: { clubKey: { not: null } }, select: { clubKey: true, type: true, createdAt: true } }),
  ]);
  return NextResponse.json({
    unionContact: settings.unionContact,
    securityPhone: settings.securityPhone,
    violations: mine,
    penalty: userPenalty(mine),
    clubs: CLUBS.map((c) => ({ key: c.key, name: c.name, ...clubStanding(clubRows.filter((r) => r.clubKey === c.key)) })),
  });
}
