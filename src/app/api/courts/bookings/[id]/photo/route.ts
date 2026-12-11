import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { getSession } from "@/lib/auth";
import { slotStartsAt } from "@/lib/courts";
import { membersOf, ownPhotos } from "@/lib/hall";
import { CHECKIN_EARLY_MINUTES } from "@/lib/hall-rules";

const schema = z.object({ when: z.enum(["in", "out"]), photoId: z.string().min(1) });

// The photo on arrival (check-in) and of the tidied court afterwards (check-out, Quy định III.1), sent by anyone
// playing in the session.
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Chưa đăng nhập." }, { status: 401 });
  const { id } = await params;
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Dữ liệu không hợp lệ." }, { status: 400 });

  const booking = await prisma.courtBooking.findUnique({ where: { id }, include: { slot: true } });
  if (!booking || (booking.userId !== session.userId && !membersOf(booking.members).some((m) => m.userId === session.userId))) {
    return NextResponse.json({ error: "Không tìm thấy lượt đặt của bạn." }, { status: 404 });
  }
  if (booking.status !== "APPROVED") return NextResponse.json({ error: "Chỉ gửi ảnh cho ca đã được duyệt." }, { status: 400 });

  const now = new Date();
  const start = slotStartsAt(booking.date, booking.slot.startTime).getTime();
  if (parsed.data.when === "in") {
    if (now.getTime() < start - CHECKIN_EARLY_MINUTES * 60000) {
      return NextResponse.json({ error: `Check-in từ ${CHECKIN_EARLY_MINUTES} phút trước giờ bắt đầu.` }, { status: 400 });
    }
    if (now > slotStartsAt(booking.date, booking.slot.endTime)) return NextResponse.json({ error: "Ca này đã kết thúc." }, { status: 400 });
  } else if (now.getTime() < start) {
    return NextResponse.json({ error: "Chưa đến giờ của ca này." }, { status: 400 });
  }
  const [photoId] = await ownPhotos(session.userId, [parsed.data.photoId]);
  if (!photoId) return NextResponse.json({ error: "Ảnh không hợp lệ." }, { status: 400 });

  await prisma.courtBooking.update({
    where: { id },
    // The arrival time is that of the first photo: retaking it does not move it.
    data: parsed.data.when === "in" ? { checkinPhotoId: photoId, checkinAt: booking.checkinAt ?? now } : { checkoutPhotoId: photoId, checkoutAt: now },
  });
  return NextResponse.json({ ok: true });
}
