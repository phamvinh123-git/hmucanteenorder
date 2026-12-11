import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { getSession } from "@/lib/auth";
import { canInspectHall } from "@/lib/courts";
import { ownPhotos } from "@/lib/hall";
import { CONDITIONS, INSPECT_AREAS } from "@/lib/hall-rules";

const schema = z.object({
  note: z.string().trim().min(5, "Hãy ghi kết quả kiểm tra.").max(2000),
  photoIds: z.array(z.string()).max(3).default([]),
  area: z.enum(INSPECT_AREAS as [string, ...string[]]),
  condition: z.enum(Object.keys(CONDITIONS) as [string, ...string[]]),
});

// The checks of Đội Xung kích (at least once a week, Quy định III.1).
export async function GET() {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Chưa đăng nhập." }, { status: 401 });
  if (!canInspectHall(session.roles)) return NextResponse.json({ error: "Không có quyền." }, { status: 403 });
  const rows = await prisma.inspection.findMany({ where: { inspectorId: session.userId }, orderBy: { createdAt: "desc" }, take: 10 });
  return NextResponse.json(rows);
}

export async function POST(req: NextRequest) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Chưa đăng nhập." }, { status: 401 });
  if (!canInspectHall(session.roles)) return NextResponse.json({ error: "Không có quyền." }, { status: 403 });
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Dữ liệu không hợp lệ." }, { status: 400 });
  await prisma.inspection.create({
    data: {
      inspectorId: session.userId,
      note: parsed.data.note,
      area: parsed.data.area,
      condition: parsed.data.condition,
      photoIds: await ownPhotos(session.userId, parsed.data.photoIds),
    },
  });
  return NextResponse.json({ ok: true });
}
