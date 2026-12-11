import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { getSession } from "@/lib/auth";
import { LIVE_STATUSES, slotStartsAt } from "@/lib/courts";
import { membersOf } from "@/lib/hall";
import { localDateKey } from "@/lib/client-session-rules";
import { logActivity } from "@/lib/log";

// Someone listed in another person's booking takes their name off it, before the session starts. This keeps anyone
// from using up a friend's weekly sessions without their agreement.
export async function POST(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Chưa đăng nhập." }, { status: 401 });
  const { id } = await params;
  const booking = await prisma.courtBooking.findUnique({ where: { id }, include: { slot: true, court: { select: { name: true } } } });
  const members = membersOf(booking?.members);
  if (!booking || !members.some((m) => m.userId === session.userId)) return NextResponse.json({ error: "Bạn không có trong lượt đặt này." }, { status: 404 });
  if (!LIVE_STATUSES.includes(booking.status)) return NextResponse.json({ error: "Lượt đặt này không còn hiệu lực." }, { status: 409 });
  if (slotStartsAt(booking.date, booking.slot.startTime) <= new Date()) return NextResponse.json({ error: "Ca này đã bắt đầu." }, { status: 400 });
  await prisma.courtBooking.update({ where: { id }, data: { members: members.filter((m) => m.userId !== session.userId) } });
  await logActivity(
    session.userId,
    "COURT_CANCEL",
    `Rút tên khỏi ${booking.court.name} ${booking.slot.startTime}-${booking.slot.endTime} ngày ${localDateKey(booking.date)}`,
  );
  return NextResponse.json({ ok: true });
}
