import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { canUseCourts, parseDayKey } from "@/lib/courts";
import { accountPhone, badmintonHeld, badmintonTimes, findPerson, hallSettings, penaltyOf, weekBookings, writtenPhone } from "@/lib/hall";
import { limitsOf } from "@/lib/hall-rules";

// Who a code or phone number belongs to: fills in the registration table (name, class, mã sinh viên, phone) for
// each one added to the group, and says whether they may still play that week.
export async function GET(req: NextRequest) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Chưa đăng nhập." }, { status: 401 });
  if (!canUseCourts(session.roles)) return NextResponse.json({ error: "Không có quyền." }, { status: 403 });
  const person = await findPerson(req.nextUrl.searchParams.get("code") ?? "");
  if (!person) return NextResponse.json({ error: "Không tìm thấy. Nhập đúng mã sinh viên hoặc số điện thoại." }, { status: 404 });
  const day = parseDayKey(req.nextUrl.searchParams.get("date") ?? "") ?? new Date();
  const [settings, penalty, week, held] = await Promise.all([hallSettings(), penaltyOf(person.id), weekBookings(day), badmintonHeld()]);
  const phone = accountPhone(person);
  return NextResponse.json({
    id: person.id,
    name: person.name,
    classCode: person.classCode ?? person.className,
    studentCode: person.staffCode,
    phone,
    // For an account without a number: the one written down before, which may be corrected.
    suggestedPhone: phone ? null : await writtenPhone(person.id),
    me: person.id === session.userId,
    weekCount: week(person.id).length,
    badmintonTimes: badmintonTimes(week(person.id), day),
    badmintonHeld: held(person.id),
    maxPerWeek: limitsOf(settings).maxPerWeek,
    lockedUntil: penalty.lockedUntil,
  });
}
