import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { getSession } from "@/lib/auth";
import { syncCourtKinds } from "@/lib/court-setup";
import { needsCaptain } from "@/lib/court-kinds";
import {
  bookableRange,
  bookingBlock,
  canApproveCourts,
  canCoordinateHall,
  canUseCourts,
  courtBookingMode,
  initialBookingStatus,
  LIVE_STATUSES,
  parseDayKey,
  slotStartsAt,
} from "@/lib/courts";
import { hallSettings, overlaps, penaltyOf, windowProblem } from "@/lib/hall";
import { allocationsOn, isIndividualKind } from "@/lib/hall-rules";

// The booking board of one day: every active court with its slots and who holds each one.
export async function GET(req: NextRequest) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Chưa đăng nhập." }, { status: 401 });
  if (!canUseCourts(session.roles)) return NextResponse.json({ error: "Không có quyền đặt sân." }, { status: 403 });

  const day = parseDayKey(req.nextUrl.searchParams.get("date") ?? "");
  if (!day) return NextResponse.json({ error: "Ngày không hợp lệ." }, { status: 400 });
  const { first, last } = bookableRange();
  if (day < first || day > last) return NextResponse.json({ error: "Chỉ xem được các ngày từ hôm nay trở đi." }, { status: 400 });

  // Courts still marked "other" get their kind (and lending days) from their name, once.
  await syncCourtKinds();

  const [courts, bookings] = await Promise.all([
    prisma.court.findMany({
      where: { active: true },
      orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
      include: { slots: { where: { active: true }, orderBy: { startTime: "asc" } }, manager: { select: { name: true } } },
    }),
    prisma.courtBooking.findMany({
      where: { date: day, status: { in: LIVE_STATUSES } },
      include: { user: { select: { name: true } } },
    }),
  ]);
  const bySlot = new Map(bookings.map((b) => [b.slotId, b]));
  const approver = canApproveCourts(session.roles);
  const me = await prisma.user.findUnique({ where: { id: session.userId }, select: { captainSports: true } });
  const who = { ...session, captainSports: me?.captainSports ?? [] };
  const now = new Date();
  // The hall rules: school priority times, and for whoever registers badminton or table tennis, the window and any lock.
  const bound = !canCoordinateHall(session.roles);
  const [blocks, settings, penalty] = await Promise.all([
    prisma.hallBlock.findMany({ where: { date: day } }),
    hallSettings(),
    penaltyOf(session.userId),
  ]);
  const ruleReason = !bound
    ? null
    : penalty.lockedUntil
      ? `Bạn đang bị khóa quyền đăng ký sân đến ${penalty.lockedUntil.toLocaleDateString("vi-VN")} (${penalty.reason}).`
      : windowProblem(day, settings, now);
  const reasonFor = (c: { kind: string; managerId: string | null }) => bookingBlock(who, c) ?? (isIndividualKind(c.kind) ? ruleReason : null);

  return NextResponse.json({
    mode: courtBookingMode(session.roles),
    allocations: allocationsOn(day.getDay()),
    courts: courts.map((c) => ({
      id: c.id,
      name: c.name,
      description: c.description,
      managerName: c.manager?.name ?? null,
      kind: c.kind,
      // May this account book this court, and if not, why (captain-only sports).
      canBook: !reasonFor(c),
      blockReason: reasonFor(c),
      // Badminton and table tennis: the others playing must be listed.
      needsMembers: bound && isIndividualKind(c.kind),
      needsApplication: needsCaptain(c.kind) && initialBookingStatus(session, c) === "PENDING",
      openDays: c.openDays,
      // Lent out on this weekday (e.g. badminton and table tennis only on Tuesday, Thursday and Saturday).
      open: c.openDays.includes(day.getDay()),
      // What happens to a booking made now: approved at once, or it waits for the union (and the court's manager).
      startsAs: initialBookingStatus(session, c),
      slots: c.slots.filter((s) => s.days.includes(day.getDay())).map((s) => {
        const b = bySlot.get(s.id);
        const mine = b?.userId === session.userId;
        return {
          id: s.id,
          startTime: s.startTime,
          endTime: s.endTime,
          past: slotStartsAt(day, s.startTime) <= now,
          priority: (isIndividualKind(c.kind) && blocks.find((x) => overlaps(s, x))?.reason) || null,
          booking: b
            ? { id: b.id, status: b.status, mine, who: mine || approver ? b.user.name : null, note: mine || approver ? b.note : null }
            : null,
        };
      }),
    })),
  });
}
