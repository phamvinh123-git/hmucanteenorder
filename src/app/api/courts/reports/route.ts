import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { startOfDay } from "date-fns";
import { prisma } from "@/lib/db";
import { getSession } from "@/lib/auth";
import { canUseCourts } from "@/lib/courts";
import { ownPhotos } from "@/lib/hall";

const schema = z.object({
  category: z.enum(["BEFORE_SESSION", "DAMAGE", "TOXIC", "OUTSIDER", "SUGGESTION"]),
  content: z.string().trim().min(5, "Hãy mô tả sự việc.").max(2000),
  photoIds: z.array(z.string()).max(3).default([]),
});

// The confidential report form (Quy định III.4). Only the student union and admin read it; nothing about it is written
// to the activity log, so the reporter's name appears nowhere else.
export async function POST(req: NextRequest) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Chưa đăng nhập." }, { status: 401 });
  if (!canUseCourts(session.roles)) return NextResponse.json({ error: "Không có quyền." }, { status: 403 });
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Dữ liệu không hợp lệ." }, { status: 400 });
  const today = await prisma.hallReport.count({ where: { reporterId: session.userId, createdAt: { gte: startOfDay(new Date()) } } });
  if (today >= 10) return NextResponse.json({ error: "Hôm nay bạn đã gửi nhiều phản ánh, hãy liên hệ trực tiếp cán bộ Liên chi đoàn." }, { status: 429 });
  const { category, content, photoIds } = parsed.data;
  await prisma.hallReport.create({
    data: { reporterId: session.userId, category, content, photoIds: await ownPhotos(session.userId, photoIds) },
  });
  return NextResponse.json({ ok: true });
}
