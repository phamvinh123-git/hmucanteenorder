import { NextRequest, NextResponse } from "next/server";
import { startOfDay, subDays } from "date-fns";
import { prisma } from "@/lib/db";
import { getSession } from "@/lib/auth";
import { canUseCourts } from "@/lib/courts";

// The page shrinks a photo before sending it, so it stays well under the web server's 1 MB limit.
const MAX_BYTES = 900 * 1024;
const KEEP_DAYS = 180;

function imageType(b: Uint8Array) {
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return "image/png";
  return null;
}

export async function POST(req: NextRequest) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Chưa đăng nhập." }, { status: 401 });
  if (!canUseCourts(session.roles)) return NextResponse.json({ error: "Không có quyền." }, { status: 403 });
  const file = (await req.formData().catch(() => null))?.get("photo");
  if (!(file instanceof File) || file.size === 0) return NextResponse.json({ error: "Chưa chọn ảnh." }, { status: 400 });
  if (file.size > MAX_BYTES) return NextResponse.json({ error: "Ảnh quá lớn." }, { status: 413 });
  const data = new Uint8Array(await file.arrayBuffer());
  const mime = imageType(data);
  if (!mime) return NextResponse.json({ error: "Chỉ nhận ảnh JPG hoặc PNG." }, { status: 400 });
  const today = await prisma.photo.count({ where: { ownerId: session.userId, createdAt: { gte: startOfDay(new Date()) } } });
  if (today >= 30) return NextResponse.json({ error: "Hôm nay bạn đã gửi quá nhiều ảnh." }, { status: 429 });

  // Old photos are dropped so the database does not keep growing.
  await prisma.photo.deleteMany({ where: { createdAt: { lt: subDays(new Date(), KEEP_DAYS) } } });
  const photo = await prisma.photo.create({ data: { ownerId: session.userId, mime, data }, select: { id: true } });
  return NextResponse.json(photo);
}
