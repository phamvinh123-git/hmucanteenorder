import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { startOfDay, subDays } from "date-fns";
import { prisma } from "@/lib/db";
import { getSession } from "@/lib/auth";
import { canCoordinateHall, LIVE_STATUSES, parseDayKey, slotStartsAt, TIME_RE } from "@/lib/courts";
import { findPerson, hallSettings, lateMinutes, membersOf, overlaps, rosters } from "@/lib/hall";
import { CLUBS, clubStanding, INDIVIDUAL_KINDS, limitsOf, userPenalty, VIOLATIONS, type ViolationType } from "@/lib/hall-rules";
import { localDateKey } from "@/lib/client-session-rules";
import { logActivity } from "@/lib/log";

// The student union's desk for the indoor hall: finished sessions to check, violations and club points, school
// priority times, the confidential reports, Đội Xung kích's checks and the settings.

async function requireCoordinator() {
  const session = await getSession();
  if (!session) return { error: NextResponse.json({ error: "Chưa đăng nhập." }, { status: 401 }) };
  if (!canCoordinateHall(session.roles)) return { error: NextResponse.json({ error: "Chỉ Liên chi đoàn và Admin." }, { status: 403 }) };
  return { session };
}

export async function GET() {
  const { error } = await requireCoordinator();
  if (error) return error;
  const now = new Date();
  const today = startOfDay(now);

  const [sessions, violations, blocks, reports, inspections, settings] = await Promise.all([
    prisma.courtBooking.findMany({
      where: { status: "APPROVED", date: { gte: subDays(today, 7), lte: today }, court: { kind: { in: INDIVIDUAL_KINDS } } },
      orderBy: [{ date: "desc" }, { createdAt: "desc" }],
      include: { court: { select: { name: true } }, slot: true },
    }),
    prisma.violation.findMany({ where: { createdAt: { gte: subDays(now, 183) } }, orderBy: { createdAt: "desc" } }),
    prisma.hallBlock.findMany({ where: { date: { gte: today } }, orderBy: [{ date: "asc" }, { startTime: "asc" }] }),
    prisma.hallReport.findMany({ orderBy: [{ status: "desc" }, { createdAt: "desc" }], take: 50 }),
    prisma.inspection.findMany({ orderBy: { createdAt: "desc" }, take: 20 }),
    hallSettings(),
  ]);

  const ids = [...violations.map((v) => v.userId), ...reports.map((r) => r.reporterId), ...inspections.map((i) => i.inspectorId)].filter(
    (x): x is string => !!x,
  );
  const people = new Map(
    (await prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, name: true, phone: true, classCode: true } })).map((u) => [u.id, u]),
  );

  const finished = sessions.filter((b) => slotStartsAt(b.date, b.slot.endTime) <= now);
  const rosterOf = await rosters(finished);

  return NextResponse.json({
    settings,
    sessions: finished
      .map((b) => ({
        id: b.id,
        date: b.date,
        court: b.court.name,
        time: `${b.slot.startTime} – ${b.slot.endTime}`,
        people: rosterOf(b),
        checkinPhotoId: b.checkinPhotoId,
        late: lateMinutes(b.date, b.slot.startTime, b.checkinAt),
        photoId: b.checkoutPhotoId,
        short: rosterOf(b).filter((p) => p.plays).length < limitsOf(settings).minPlayers,
        recorded: violations.filter((v) => v.bookingId === b.id).map((v) => ({ type: v.type, userId: v.userId })),
      })),
    violations: violations.slice(0, 60).map((v) => {
      const penalty = v.userId ? userPenalty(violations.filter((x) => x.userId === v.userId)) : null;
      return {
        id: v.id,
        type: v.type,
        note: v.note,
        createdAt: v.createdAt,
        who: v.userId ? (people.get(v.userId)?.name ?? "?") : (CLUBS.find((c) => c.key === v.clubKey)?.name ?? v.clubKey),
        detail: v.userId ? [people.get(v.userId)?.classCode, people.get(v.userId)?.phone].filter(Boolean).join(" · ") : "",
        lockedUntil: penalty?.lockedUntil ?? null,
      };
    }),
    clubs: CLUBS.map((c) => ({ key: c.key, name: c.name, ...clubStanding(violations.filter((v) => v.clubKey === c.key)) })),
    blocks,
    reports: reports.map((r) => ({ ...r, reporter: people.get(r.reporterId) ?? null })),
    inspections: inspections.map((i) => ({ ...i, inspector: people.get(i.inspectorId)?.name ?? "?" })),
  });
}

const time = z.string().regex(TIME_RE, "Giờ không hợp lệ.");
const types = Object.keys(VIOLATIONS) as [ViolationType, ...ViolationType[]];
const actionSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("block"), date: z.string(), startTime: time, endTime: time, reason: z.string().trim().min(3, "Ghi lý do.").max(200) }),
  z.object({ action: z.literal("unblock"), id: z.string() }),
  z.object({
    action: z.literal("violation"),
    type: z.enum(types),
    note: z.string().trim().max(300).optional(),
    /** Exactly one of these says who: a finished session, a code / phone number, or a club. */
    bookingId: z.string().optional(),
    /** With a bookingId: which of those listed; whoever registered it when left out. */
    userId: z.string().optional(),
    code: z.string().trim().max(30).optional(),
    clubKey: z.enum(["HBC", "VNN"]).optional(),
  }),
  z.object({ action: z.literal("unviolation"), id: z.string() }),
  z.object({ action: z.literal("report"), id: z.string(), status: z.enum(["OPEN", "DONE"]), note: z.string().trim().max(300).optional() }),
  z.object({
    action: z.literal("settings"),
    unionContact: z.string().trim().max(120),
    securityPhone: z.string().trim().max(60),
    maxDaysAhead: z.number().int().min(1).max(14),
    minDaysAhead: z.number().int().min(0).max(14),
    minPlayers: z.number().int().min(1).max(30),
    maxPlayers: z.number().int().min(1).max(30),
    maxPerDay: z.number().int().min(1).max(6),
    maxPerWeek: z.number().int().min(1).max(30),
  }),
]);

const bad = (error: string, status = 400) => NextResponse.json({ error }, { status });

export async function POST(req: NextRequest) {
  const { session, error } = await requireCoordinator();
  if (error) return error;
  const parsed = actionSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return bad(parsed.error.issues[0]?.message ?? "Dữ liệu không hợp lệ.");
  const a = parsed.data;

  if (a.action === "block") {
    const day = parseDayKey(a.date);
    if (!day || day < startOfDay(new Date())) return bad("Chọn ngày từ hôm nay.");
    if (a.endTime <= a.startTime) return bad("Giờ kết thúc phải sau giờ bắt đầu.");
    await prisma.hallBlock.create({ data: { date: day, startTime: a.startTime, endTime: a.endTime, reason: a.reason, createdById: session.userId } });
    // Quy định I.1: sessions already registered in that time give way.
    const live = await prisma.courtBooking.findMany({
      where: { date: day, status: { in: LIVE_STATUSES }, court: { kind: { in: INDIVIDUAL_KINDS } } },
      include: { slot: true },
    });
    const hit = live.filter((b) => overlaps(b.slot, a));
    await prisma.courtBooking.updateMany({
      where: { id: { in: hit.map((b) => b.id) } },
      data: { status: "CANCELLED", cancelledAt: new Date(), decisionNote: `Nhường sân cho nhà trường: ${a.reason}` },
    });
    await logActivity(session.userId, "COURT_MANAGE", `Ưu tiên nhà trường ${a.startTime}-${a.endTime} ngày ${localDateKey(day)}: ${a.reason} (hủy ${hit.length} lượt đặt)`);
    return NextResponse.json({ ok: true, cancelled: hit.length });
  }
  if (a.action === "unblock") {
    await prisma.hallBlock.deleteMany({ where: { id: a.id } });
    return NextResponse.json({ ok: true });
  }
  if (a.action === "violation") {
    let userId: string | null = null;
    if (a.bookingId) {
      const booking = await prisma.courtBooking.findUnique({ where: { id: a.bookingId }, select: { userId: true, members: true } });
      if (!booking) return bad("Không tìm thấy lượt đặt.", 404);
      userId = a.userId ?? booking.userId;
      if (userId !== booking.userId && !membersOf(booking.members).some((m) => m.userId === userId)) return bad("Người này không có trong ca đó.");
      if (await prisma.violation.findFirst({ where: { bookingId: a.bookingId, type: a.type, userId }, select: { id: true } })) {
        return bad("Lỗi này đã được ghi cho người đó ở ca này.", 409);
      }
    } else if (a.code) {
      const person = await findPerson(a.code);
      if (!person) return bad("Không tìm thấy tài khoản này.", 404);
      userId = person.id;
    } else if (!a.clubKey) {
      return bad("Chọn người hoặc CLB vi phạm.");
    }
    await prisma.violation.create({
      data: { userId, clubKey: userId ? null : a.clubKey, type: a.type, note: a.note || null, bookingId: a.bookingId ?? null, createdById: session.userId },
    });
    await logActivity(session.userId, "HALL_VIOLATION", `Ghi vi phạm "${VIOLATIONS[a.type].label}" cho ${userId ? "một sinh viên" : a.clubKey}`);
    return NextResponse.json({ ok: true });
  }
  if (a.action === "unviolation") {
    await prisma.violation.deleteMany({ where: { id: a.id } });
    await logActivity(session.userId, "HALL_VIOLATION", "Xóa một vi phạm đã ghi");
    return NextResponse.json({ ok: true });
  }
  if (a.action === "report") {
    await prisma.hallReport.updateMany({ where: { id: a.id }, data: { status: a.status, handledNote: a.note || null } });
    return NextResponse.json({ ok: true });
  }
  if (a.minDaysAhead > a.maxDaysAhead) return bad("Số ngày tối thiểu không được lớn hơn tối đa.");
  if (a.minPlayers > a.maxPlayers) return bad("Số người tối thiểu không được lớn hơn tối đa.");
  const values = Object.fromEntries(Object.entries(a).filter(([key]) => key !== "action").map(([key, value]) => [key, String(value)]));
  await prisma.$transaction(
    Object.entries(values).map(([key, value]) => prisma.setting.upsert({ where: { key: `hall.${key}` }, create: { key: `hall.${key}`, value }, update: { value } })),
  );
  await logActivity(session.userId, "COURT_MANAGE", "Đổi cài đặt nhà thi đấu");
  return NextResponse.json({ ok: true });
}
