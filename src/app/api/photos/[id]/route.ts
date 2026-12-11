import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { getSession } from "@/lib/auth";
import { canCoordinateHall } from "@/lib/courts";

// A photo is seen by whoever sent it, and by the student union and admin.
export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Chưa đăng nhập." }, { status: 401 });
  const { id } = await params;
  const photo = await prisma.photo.findUnique({ where: { id } });
  if (!photo || (photo.ownerId !== session.userId && !canCoordinateHall(session.roles))) {
    return NextResponse.json({ error: "Không tìm thấy ảnh." }, { status: 404 });
  }
  return new NextResponse(new Uint8Array(photo.data), {
    headers: { "Content-Type": photo.mime, "Cache-Control": "private, max-age=86400", "X-Content-Type-Options": "nosniff" },
  });
}
