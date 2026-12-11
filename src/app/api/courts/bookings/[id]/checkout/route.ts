import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { getSession } from "@/lib/auth";
import { slotStartsAt } from "@/lib/courts";
import { ownPhotos } from "@/lib/hall";

const schema = z.object({ photoId: z.string().min(1) });

// The photo of the clean court after a session (Quy định III.1), sent by whoever registered it.
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Chưa đăng nhập." }, { status: 401 });
  const { id } = await params;
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Dữ liệu không hợp lệ." }, { status: 400 });

  const booking = await prisma.courtBooking.findUnique({ where: { id }, include: { slot: true } });
  if (!booking || booking.userId !== session.userId) return NextResponse.json({ error: "Không tìm thấy lượt đặt của bạn." }, { status: 404 });
  if (booking.status !== "APPROVED") return NextResponse.json({ error: "Chỉ gửi ảnh cho ca đã được duyệt." }, { status: 400 });
  if (slotStartsAt(booking.date, booking.slot.startTime) > new Date()) return NextResponse.json({ error: "Chưa đến giờ của ca này." }, { status: 400 });
  const [photoId] = await ownPhotos(session.userId, [parsed.data.photoId]);
  if (!photoId) return NextResponse.json({ error: "Ảnh không hợp lệ." }, { status: 400 });

  await prisma.courtBooking.update({ where: { id }, data: { checkoutPhotoId: photoId } });
  return NextResponse.json({ ok: true });
}
