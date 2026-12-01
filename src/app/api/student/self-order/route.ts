import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { getSession, hasRole } from "@/lib/auth";
import { applySelfOrder } from "@/lib/self-order";
import { SELF_ORDER_PRICES } from "@/lib/self-order-rules";
import { parseDayKey } from "@/lib/courts";
import { logActivity } from "@/lib/log";

const price = z.number().refine((p) => (SELF_ORDER_PRICES as readonly number[]).includes(p), "Mức suất không hợp lệ.");
const schema = z.object({
  add: z.array(z.object({ date: z.string(), mealType: z.enum(["LUNCH", "DINNER"]), price })).max(60),
  remove: z.array(z.string().min(1)).max(60),
});

// A "vừa làm vừa học" student orders and drops their own meals.
export async function POST(req: NextRequest) {
  const session = await getSession();
  if (!session || !hasRole(session.roles, "STUDENT")) return NextResponse.json({ error: "Chưa đăng nhập." }, { status: 401 });
  const me = await prisma.user.findUnique({ where: { id: session.userId }, select: { selfOrder: true, active: true, name: true } });
  if (!me?.active || !me.selfOrder) {
    return NextResponse.json({ error: "Tài khoản này đăng ký suất ăn qua căng tin." }, { status: 403 });
  }
  const parsed = schema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Dữ liệu không hợp lệ." }, { status: 400 });

  const add = [];
  for (const slot of parsed.data.add) {
    const date = parseDayKey(slot.date);
    if (!date) return NextResponse.json({ error: "Ngày không hợp lệ." }, { status: 400 });
    add.push({ date, mealType: slot.mealType, price: slot.price });
  }
  if (add.length === 0 && parsed.data.remove.length === 0) return NextResponse.json({ error: "Chưa chọn gì để lưu." }, { status: 400 });

  try {
    const result = await applySelfOrder({ studentId: session.userId, add, remove: parsed.data.remove });
    await logActivity(
      session.userId,
      "SELF_ORDER",
      `${me.name} tự đăng ký online: thêm ${result.added} bữa (${add.reduce((sum, a) => sum + a.price, 0).toLocaleString("vi-VN")}đ), hủy ${result.removed} bữa`,
    );
    return NextResponse.json(result);
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : "Không lưu được." }, { status: 400 });
  }
}
