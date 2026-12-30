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
import { accountPhone, badmintonHeld, badmintonTimes, findPerson, hallSettings, membersOf, overlaps, penaltyOf, rosters, weekBookings, windowProblem, type Member } from "@/lib/hall";
import { BADMINTON_REP_COURTS, badmintonProblem, INDIVIDUAL_KINDS, isIndividualKind, limitProblem, limitsOf, normPhone } from "@/lib/hall-rules";

const bookingSelect = {
  id: true,
  date: true,
  status: true,
  note: true,
  decisionNote: true,
  createdAt: true,
  members: true,
  phone: true,
  userId: true,
  repPlays: true,
  checkinAt: true,
  checkoutPhotoId: true,
  court: { select: { name: true, kind: true, managerId: true, manager: { select: { name: true } } } },
  slot: { select: { startTime: true, endTime: true } },
} as const;

// scope=mine: the bookings I made or play in (recent and coming). scope=pending: bookings waiting for my decision (union, court
// manager, admin).
export async function GET(req: NextRequest) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Chưa đăng nhập." }, { status: 401 });
  const scope = req.nextUrl.searchParams.get("scope");
  const today = startOfDay(new Date());

  if (scope === "pending") {
    if (!canApproveCourts(session.roles)) return NextResponse.json({ error: "Không có quyền duyệt." }, { status: 403 });
    const rows = await prisma.courtBooking.findMany({
      where: { status: { in: ["PENDING", "UNION_APPROVED"] } },
      orderBy: [{ date: "asc" }, { createdAt: "asc" }],
      select: { ...bookingSelect, user: { select: { name: true, phone: true, major: true, className: true } } },
    });
    const waiting = rows.filter((r) => canDecideStep(session, r.court, r.status));
    const rosterOf = await rosters(waiting);
    const now = new Date();
    // `past`: the session has started, so it can only be turned down.
    return NextResponse.json(waiting.map((r) => ({ ...r, people: rosterOf(r), past: slotStartsAt(r.date, r.slot.startTime) <= now })));
  }

  const recent = await prisma.courtBooking.findMany({
    where: { date: { gte: addDays(today, -14) }, OR: [{ userId: session.userId }, { court: { kind: { in: INDIVIDUAL_KINDS } } }] },
    orderBy: [{ date: "desc" }, { createdAt: "desc" }],
    select: bookingSelect,
  });
  const rows = recent.filter((b) => b.userId === session.userId || membersOf(b.members).some((m) => m.userId === session.userId));
  const rosterOf = await rosters(rows);
  return NextResponse.json(
    rows.map(({ members, phone, userId, repPlays, ...b }) => {
      // Phone numbers stay with the coordinators: here only the names.
      const people = rosterOf({ members, phone, userId, repPlays });
      return { ...b, mine: userId === session.userId, owner: people[0].name, others: people.slice(1).map((x) => x.name) };
    }),
  );
}

const createSchema = z.object({
  slotId: z.string().min(1),
  date: z.string(),
  note: z.string().trim().max(200).optional(),
  /** The registering person's number, when the account has none. */
  phone: z.string().max(30).optional(),
  /** The others playing, by phone number, mã sinh viên or mã cán bộ; a number for those whose account has none. */
  members: z.array(z.object({ code: z.string().trim().min(1).max(30), phone: z.string().max(30).optional() })).max(30).optional(),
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

  const user = await prisma.user.findUnique({ where: { id: session.userId }, select: { active: true, captainSports: true, phone: true, staffCode: true } });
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
  let contact: string | null = null;
  // False for the representative's second court of the same badminton session.
  let repPlays = true;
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

    const limits = limitsOf(await hallSettings());
    if (!accountPhone(user)) {
      contact = normPhone(parsed.data.phone ?? "");
      if (!contact) return NextResponse.json({ error: "Hãy điền số điện thoại của bạn (10 chữ số)." }, { status: 400 });
    }
    members = [];
    for (const { code, phone } of parsed.data.members ?? []) {
      const person = await findPerson(code);
      if (!person) return NextResponse.json({ error: `Không tìm thấy tài khoản "${code}". Hãy nhập đúng mã sinh viên hoặc số điện thoại.` }, { status: 400 });
      if (person.id === session.userId || members.some((m) => m.userId === person.id)) continue;
      // A locked account may not play in someone else's booking either.
      const locked = (await penaltyOf(person.id)).lockedUntil;
      if (locked) return NextResponse.json({ error: `${person.name} đang bị khóa quyền mượn sân đến ${locked.toLocaleDateString("vi-VN")}.` }, { status: 403 });
      const typed = accountPhone(person) ? null : normPhone(phone ?? "");
      if (!accountPhone(person) && !typed) return NextResponse.json({ error: `Hãy điền số điện thoại của ${person.name}.` }, { status: 400 });
      members.push({ userId: person.id, name: person.name, code: person.staffCode ?? person.phone, ...(typed ? { phone: typed } : {}) });
    }
    const bookingsOf = await weekBookings(day);
    const badminton = slot.court.kind === "BADMINTON";
    const heldOf = badminton ? await badmintonHeld() : () => [];
    const problemFor = (userId: string) =>
      badminton ? badmintonProblem(localDateKey(day), slot.startTime, badmintonTimes(bookingsOf(userId), day), heldOf(userId)) : null;
    if (badminton) {
      const courts = await prisma.courtBooking.count({ where: { userId: session.userId, date: day, status: { in: LIVE_STATUSES }, court: { kind: "BADMINTON" } } });
      if (courts >= BADMINTON_REP_COURTS) {
        return NextResponse.json({ error: `Người đại diện chỉ đăng ký tối đa ${BADMINTON_REP_COURTS} lượt sân cầu lông một ngày.` }, { status: 400 });
      }
      const mine = badmintonTimes(bookingsOf(session.userId), day);
      // Already playing at this time on the other court: this one is held for others.
      repPlays = !mine.includes(slot.startTime);
      const problem = repPlays ? problemFor(session.userId) : null;
      if (problem) return NextResponse.json({ error: `Bạn ${problem}` }, { status: 400 });
    }
    const players = members.length + (repPlays ? 1 : 0);
    if (players < limits.minPlayers || players > limits.maxPlayers) {
      return NextResponse.json(
        { error: `Mỗi sân đăng ký từ ${limits.minPlayers} đến ${limits.maxPlayers} người${repPlays ? " (tính cả bạn)" : " (không tính bạn, bạn đánh ở sân kia)"}.` },
        { status: 400 },
      );
    }
    for (const p of [...(repPlays ? [{ userId: session.userId, name: "" }] : []), ...members]) {
      const theirs = bookingsOf(p.userId);
      const own = problemFor(p.userId);
      if (own) return NextResponse.json({ error: `${p.name || "Bạn"} ${own}` }, { status: 400 });
      const problem = limitProblem(theirs, day, slot.startTime, limits);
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
        phone: contact,
        repPlays,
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
