import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { canUseCourts } from "@/lib/courts";
import { findPerson } from "@/lib/hall";

// Who a code or phone number belongs to, so the person registering sees the name of each one they add to the group.
export async function GET(req: NextRequest) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Chưa đăng nhập." }, { status: 401 });
  if (!canUseCourts(session.roles)) return NextResponse.json({ error: "Không có quyền." }, { status: 403 });
  const person = await findPerson(req.nextUrl.searchParams.get("code") ?? "");
  if (!person) return NextResponse.json({ error: "Không tìm thấy. Nhập đúng mã sinh viên hoặc số điện thoại." }, { status: 404 });
  return NextResponse.json({ id: person.id, name: person.name, classCode: person.classCode, me: person.id === session.userId });
}
