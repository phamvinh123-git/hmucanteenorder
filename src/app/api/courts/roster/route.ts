import { NextRequest, NextResponse } from "next/server";
import { addDays, startOfDay } from "date-fns";
import { prisma } from "@/lib/db";
import { getSession } from "@/lib/auth";
import { canCoordinateHall, canInspectHall, LIVE_STATUSES, parseDayKey, slotStartsAt } from "@/lib/courts";
import { hallSettings, lateMinutes, rosters } from "@/lib/hall";
import { INDIVIDUAL_KINDS, isIndividualKind, limitsOf } from "@/lib/hall-rules";

// For the student union and Đội Xung kích: who is registered on a day, and how many sessions each person has in
// that week, counting both the ones they registered and the ones they are listed in.
export async function GET(req: NextRequest) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Chưa đăng nhập." }, { status: 401 });
  if (!canInspectHall(session.roles)) return NextResponse.json({ error: "Không có quyền." }, { status: 403 });
  const day = parseDayKey(req.nextUrl.searchParams.get("date") ?? "");
  if (!day) return NextResponse.json({ error: "Ngày không hợp lệ." }, { status: 400 });

  const monday = addDays(startOfDay(day), -((day.getDay() + 6) % 7));
  const [rows, week, settings] = await Promise.all([
    prisma.courtBooking.findMany({
      where: { date: day, status: { in: LIVE_STATUSES } },
      orderBy: [{ slot: { startTime: "asc" } }, { court: { sortOrder: "asc" } }],
      include: { court: { select: { name: true, kind: true } }, slot: true },
    }),
    prisma.courtBooking.findMany({
      where: { date: { gte: monday, lt: addDays(monday, 7) }, status: { in: LIVE_STATUSES }, court: { kind: { in: INDIVIDUAL_KINDS } } },
      select: { userId: true, members: true, phone: true, repPlays: true },
    }),
    hallSettings(),
  ]);
  const rosterOf = await rosters([...rows, ...week]);

  const count = new Map<string, { name: string; code: string; phone: string | null; owner: number; joined: number }>();
  for (const b of week) {
    for (const p of rosterOf(b).filter((x) => x.plays)) {
      const c = count.get(p.userId) ?? { name: p.name, code: p.code, phone: p.phone, owner: 0, joined: 0 };
      if (p.owner) c.owner++;
      else c.joined++;
      c.phone ??= p.phone;
      count.set(p.userId, c);
    }
  }

  return NextResponse.json({
    maxPerWeek: limitsOf(settings).maxPerWeek,
    sessions: rows.map((b) => ({
      id: b.id,
      court: b.court.name,
      time: `${b.slot.startTime} – ${b.slot.endTime}`,
      status: b.status,
      canCancel: canCoordinateHall(session.roles) && isIndividualKind(b.court.kind) && slotStartsAt(b.date, b.slot.endTime) > new Date(),
      people: rosterOf(b),
      checkinPhotoId: b.checkinPhotoId,
      late: lateMinutes(b.date, b.slot.startTime, b.checkinAt),
      checkoutPhotoId: b.checkoutPhotoId,
    })),
    people: [...count.entries()]
      .map(([userId, c]) => ({ userId, ...c, total: c.owner + c.joined }))
      .sort((a, b) => b.total - a.total || a.name.localeCompare(b.name, "vi")),
  });
}
