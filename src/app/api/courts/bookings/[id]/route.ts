import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { getSession } from "@/lib/auth";
import { canCoordinateHall, canDecideStep, canManageCourt, LIVE_STATUSES, slotStartsAt, statusAfterApproval } from "@/lib/courts";
import { localDateKey } from "@/lib/client-session-rules";
import { logActivity } from "@/lib/log";
import { isIndividualKind, LATE_CANCEL_HOURS } from "@/lib/hall-rules";

const decisionSchema = z.object({
  decision: z.enum(["approve", "reject"]),
  reason: z.string().trim().max(200).optional(),
});

// Approve or reject a booking in its current step: the student union decides waiting ones (passing them on to the
// court's manager when it has one), the court's manager decides the passed-on ones.
export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Chưa đăng nhập." }, { status: 401 });
  const { id } = await params;

  const parsed = decisionSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Dữ liệu không hợp lệ." }, { status: 400 });

  const booking = await prisma.courtBooking.findUnique({
    where: { id },
    include: { court: true, slot: true, user: { select: { name: true } } },
  });
  if (!booking) return NextResponse.json({ error: "Không tìm thấy lượt đặt." }, { status: 404 });
  if (booking.status !== "PENDING" && booking.status !== "UNION_APPROVED") {
    return NextResponse.json({ error: "Lượt đặt này đã được xử lý." }, { status: 409 });
  }
  if (!canDecideStep(session, booking.court, booking.status)) {
    return NextResponse.json({ error: "Lượt đặt này không thuộc bước bạn được duyệt." }, { status: 403 });
  }
  const approve = parsed.data.decision === "approve";
  if (approve && slotStartsAt(booking.date, booking.slot.startTime) <= new Date()) {
    return NextResponse.json({ error: "Ca này đã bắt đầu hoặc đã qua, không duyệt được." }, { status: 400 });
  }

  const next = approve ? statusAfterApproval(booking.status, booking.court) : "REJECTED";
  await prisma.courtBooking.update({
    where: { id },
    data: {
      status: next,
      decidedById: session.userId,
      decidedAt: new Date(),
      decisionNote: parsed.data.reason || null,
    },
  });
  const verb = !approve ? "Từ chối" : next === "UNION_APPROVED" ? "Duyệt và chuyển quản lý sân" : "Duyệt";
  await logActivity(
    session.userId,
    "COURT_DECIDE",
    `${verb} ${booking.court.name} ${booking.slot.startTime}-${booking.slot.endTime} ngày ${localDateKey(booking.date)} của ${booking.user.name}`,
  );
  return NextResponse.json({ ok: true, status: next });
}

// Cancel a booking: its owner until the slot starts; whoever manages the court at any time, and for badminton and
// table tennis the student union too.
export async function DELETE(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Chưa đăng nhập." }, { status: 401 });
  const { id } = await params;

  const booking = await prisma.courtBooking.findUnique({ where: { id }, include: { court: true, slot: true } });
  if (!booking) return NextResponse.json({ error: "Không tìm thấy lượt đặt." }, { status: 404 });
  const owner = booking.userId === session.userId;
  const manager = canManageCourt(session, booking.court) || (!owner && isIndividualKind(booking.court.kind) && canCoordinateHall(session.roles));
  if (!owner && !manager) return NextResponse.json({ error: "Không có quyền hủy lượt đặt này." }, { status: 403 });
  if (!LIVE_STATUSES.includes(booking.status)) {
    return NextResponse.json({ error: "Lượt đặt này không còn hiệu lực." }, { status: 409 });
  }
  if (!manager && slotStartsAt(booking.date, booking.slot.startTime) <= new Date()) {
    return NextResponse.json({ error: "Ca này đã bắt đầu, không hủy được." }, { status: 400 });
  }

  // The court held for others goes first: otherwise nobody responsible would be playing at that time.
  if (owner && !manager && booking.repPlays) {
    const second = await prisma.courtBooking.findFirst({
      where: { userId: booking.userId, date: booking.date, repPlays: false, status: { in: LIVE_STATUSES }, slot: { startTime: booking.slot.startTime } },
      select: { id: true },
    });
    if (second) return NextResponse.json({ error: "Hãy hủy lượt sân thứ hai (bạn giữ cho nhóm) trước." }, { status: 400 });
  }
  // Why someone else's booking was taken off: its owner sees it under "Lịch của tôi".
  const reason = owner ? null : req.nextUrl.searchParams.get("reason")?.trim().slice(0, 200) || null;
  await prisma.courtBooking.update({
    where: { id },
    data: { status: "CANCELLED", cancelledAt: new Date(), ...(reason ? { decisionNote: reason } : {}) },
  });
  // Quy định IV.3: giving up an approved session less than 6 hours before is a violation (not in the first 15 minutes
  // after registering, so a mistake can be undone).
  const hoursLeft = (slotStartsAt(booking.date, booking.slot.startTime).getTime() - Date.now()) / 3600000;
  const late =
    owner &&
    !manager &&
    booking.status === "APPROVED" &&
    isIndividualKind(booking.court.kind) &&
    hoursLeft < LATE_CANCEL_HOURS &&
    Date.now() - booking.createdAt.getTime() > 15 * 60000;
  if (late) {
    await prisma.violation.create({
      data: { userId: booking.userId, bookingId: booking.id, type: "LATE_CANCEL", note: `Hủy khi còn ${Math.max(0, Math.round(hoursLeft * 10) / 10)} giờ` },
    });
  }
  await logActivity(
    session.userId,
    "COURT_CANCEL",
    `Hủy ${booking.court.name} ${booking.slot.startTime}-${booking.slot.endTime} ngày ${localDateKey(booking.date)}${owner ? "" : " (hủy hộ)"}`,
  );
  return NextResponse.json({ ok: true, late });
}
