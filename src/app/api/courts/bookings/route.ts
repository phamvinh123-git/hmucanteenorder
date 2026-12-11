import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { addDays, startOfDay } from "date-fns";
import { prisma } from "@/lib/db";
import { getSession } from "@/lib/auth";
import {
  bookableRange,
  bookingBlock,
  canApproveCourts,
  canCoordinateHall,
  canDecideStep,
  courtBookingMode,
  initialBookingStatus,
  LIVE_STATUSES,
  parseDayKey,
  slotStartsAt,
} from "@/lib/courts";
import { localDateKey } from "@/lib/client-session-rules";
import { needsCaptain, openDaysLabel } from "@/lib/court-kinds";
import { logActivity } from "@/lib/log";
import { findPerson, hallSettings, overlaps, penaltyOf, weekBookings, windowProblem, type Member } from "@/lib/hall";
import { isIndividualKind, limitProblem, MAX_PLAYERS, MIN_PLAYERS } from "@/lib/hall-rules";

const bookingSelect = {
  id: true,
  date: true,
  status: true,
  note: true,
  decisionNote: true,
  createdAt: true,
  members: true,
  checkoutPhotoId: true,
  court: { select: { name: true, kind: true, managerId: true, manager: { select: { name: true } } } },
  slot: { select: { startTime: true, endTime: true } },
} as const;

// scope=mine: my bookings (recent and coming). scope=pending: bookings waiting for my decision (union, court
// manager, admin).
export async function GET(req: NextRequest) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Chưa đăng nhập." }, { status: 401 });
  const scope = req.nextUrl.searchParams.get("scope");
  const today = startOfDay(new Date());

  if (scope === "pending") {
    if (!canApproveCourts(session.roles)) return NextResponse.json({ error: "Không có quyền duyệt." }, { status: 403 });
    const rows = await prisma.courtBooking.findMany({
      where: { status: { in: ["PENDING", "UNION_APPROVED"] }, date: { gte: today } },
      orderBy: [{ date: "asc" }, { createdAt: "asc" }],
      select: { ...bookingSelect, user: { select: { name: true, phone: true, major: true, className: true } } },
    });
    return NextResponse.json(rows.filter((r) => canDecideStep(session, r.court, r.status)));
  }

  const rows = await prisma.courtBooking.findMany({
    where: { userId: session.userId, date: { gte: addDays(today, -14) } },
    orderBy: [{ date: "desc" }, { createdAt: "desc" }],
    select: bookingSelect,
  });
  return NextResponse.json(rows);
}

const createSchema = z.object({
  slotId: z.string().min(1),
  date: z.string(),
  note: z.string().trim().max(200).optional(),
  /** The others playing: phone numbers, mã sinh viên or mã cán bộ. */
  members: z.array(z.string().trim().min(1).max(30)).max(10).optional(),
});

export async function POST(req: NextRequest) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Chưa đăng nhập." }, { status: 401 });
  if (!courtBookingMode(session.roles)) return NextResponse.json({ error: "Tài khoản này không đặt sân được." }, { status: 403 });

  const parsed = createSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Dữ liệu không hợp lệ." }, { status: 400 });
  const day = parseDayKey(parsed.data.date);
  if (!day) return NextResponse.json({ error: "Ngày không hợp lệ." }, { status: 400 });
  const { first, last } = bookableRange();
  if (day < first || day > last) return NextResponse.json({ error: "Chỉ đặt được từ hôm nay đến 14 ngày tới." }, { status: 400 });

  const user = await prisma.user.findUnique({ where: { id: session.userId }, select: { active: true, captainSports: true } });
  if (!user?.active) return NextResponse.json({ error: "Tài khoản đã bị khóa." }, { status: 403 });

  const slot = await prisma.courtSlot.findUnique({ where: { id: parsed.data.slotId }, include: { court: true } });
  if (!slot || !slot.active || !slot.court.active) return NextResponse.json({ error: "Ca này không còn mở." }, { status: 404 });
  const block = bookingBlock({ ...session, captainSports: user.captainSports }, slot.court);
  if (block) return NextResponse.json({ error: block }, { status: 403 });
  if (!slot.court.openDays.includes(day.getDay())) {
    return NextResponse.json({ error: `${slot.court.name} chỉ cho thuê vào ${openDaysLabel(slot.court.openDays)}.` }, { status: 400 });
  }
  if (slotStartsAt(day, slot.startTime) <= new Date()) return NextResponse.json({ error: "Ca này đã bắt đầu hoặc đã qua." }, { status: 400 });

  const taken = await prisma.courtBooking.findFirst({
    where: { slotId: slot.id, date: day, status: { in: LIVE_STATUSES } },
    select: { id: true },
  });
  if (taken) return NextResponse.json({ error: "Ca này đã có người đặt." }, { status: 409 });

  // The hall rules (badminton and table tennis): school priority, window, lock, group of 2-6, sessions per person.
  let members: Member[] | null = null;
  if (isIndividualKind(slot.court.kind)) {
    const priority = (await prisma.hallBlock.findMany({ where: { date: day } })).find((x) => overlaps(slot, x));
    if (priority) return NextResponse.json({ error: `Giờ này nhà trường sử dụng nhà thi đấu: ${priority.reason}.` }, { status: 409 });
  }
  if (isIndividualKind(slot.court.kind) && !canCoordinateHall(session.roles)) {
    const penalty = await penaltyOf(session.userId);
    if (penalty.lockedUntil) {
      return NextResponse.json({ error: `Bạn đang bị khóa quyền đăng ký sân đến ${penalty.lockedUntil.toLocaleDateString("vi-VN")}.` }, { status: 403 });
    }
    const early = windowProblem(day, await hallSettings());
    if (early) return NextResponse.json({ error: early }, { status: 400 });

    members = [];
    for (const code of parsed.data.members ?? []) {
      const person = await findPerson(code);
      if (!person) return NextResponse.json({ error: `Không tìm thấy tài khoản "${code}". Hãy nhập đúng mã sinh viên hoặc số điện thoại.` }, { status: 400 });
      if (person.id === session.userId || members.some((m) => m.userId === person.id)) continue;
      members.push({ userId: person.id, name: person.name, code: person.staffCode ?? person.phone });
    }
    const players = members.length + 1;
    if (players < MIN_PLAYERS || players > MAX_PLAYERS) {
      return NextResponse.json({ error: `Mỗi ca đăng ký từ ${MIN_PLAYERS} đến ${MAX_PLAYERS} người (tính cả bạn).` }, { status: 400 });
    }
    const bookingsOf = await weekBookings(day);
    for (const p of [{ userId: session.userId, name: "" }, ...members]) {
      const problem = limitProblem(bookingsOf(p.userId), day, slot.startTime);
      if (problem) return NextResponse.json({ error: p.name ? `${p.name}: ${problem.replace(/Bạn/g, "người này")}` : problem }, { status: 400 });
    }
  }

  const status = initialBookingStatus(session, slot.court);
  // A captain applies in writing: the union decides on what the application says.
  if (status === "PENDING" && needsCaptain(slot.court.kind) && !parsed.data.note) {
    return NextResponse.json({ error: "Hãy ghi nội dung đơn: tên CLB, số người, mục đích." }, { status: 400 });
  }
  try {
    const booking = await prisma.courtBooking.create({
      data: {
        courtId: slot.courtId,
        slotId: slot.id,
        date: day,
        userId: session.userId,
        note: parsed.data.note || null,
        status,
        ...(members ? { members } : {}),
        ...(status === "APPROVED" ? { decidedAt: new Date() } : {}),
      },
      select: { id: true, status: true },
    });
    await logActivity(
      session.userId,
      "COURT_BOOK",
      `Đặt ${slot.court.name} ${slot.startTime}-${slot.endTime} ngày ${localDateKey(day)}${status === "APPROVED" ? "" : " (chờ duyệt)"}`,
    );
    return NextResponse.json(booking);
  } catch (err) {
    // The database's own guard against two live bookings of one slot (two people clicking at the same moment).
    if (typeof err === "object" && err && "code" in err && err.code === "P2002") {
      return NextResponse.json({ error: "Ca này vừa có người đặt." }, { status: 409 });
    }
    throw err;
  }
}
