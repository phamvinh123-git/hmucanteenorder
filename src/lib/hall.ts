import { addDays, differenceInCalendarDays, startOfDay } from "date-fns";
import { localDateKey } from "@/lib/client-session-rules";
import { prisma } from "@/lib/db";
import { COURT_BOOK_DAYS_AHEAD, LIVE_STATUSES, slotStartsAt } from "@/lib/courts";
import { DEFAULT_SETTINGS, INDIVIDUAL_KINDS, LATE_ARRIVAL_MINUTES, userPenalty, type Settings } from "@/lib/hall-rules";

// Server side of the hall rules: the settings, who a code belongs to, the bookings that count towards a person's limits.

export async function hallSettings(): Promise<Settings> {
  const rows = await prisma.setting.findMany({ where: { key: { startsWith: "hall." } } });
  const out: Settings = { ...DEFAULT_SETTINGS };
  for (const r of rows) {
    const key = r.key.slice(5) as keyof Settings;
    if (key in out) out[key] = r.value;
  }
  return out;
}

const clamp = (v: string, min: number, max: number, fallback: number) => {
  const n = Number.parseInt(v, 10);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
};

/** Why a badminton / table tennis session on this day cannot be registered now (the registration window), or null. */
export function windowProblem(day: Date, settings: Settings, now = new Date()): string | null {
  const ahead = differenceInCalendarDays(day, startOfDay(now));
  const max = clamp(settings.maxDaysAhead, 1, COURT_BOOK_DAYS_AHEAD, 7);
  const min = clamp(settings.minDaysAhead, 0, max, 0);
  if (ahead > max) return `Chỉ đăng ký trước tối đa ${max} ngày so với ngày sử dụng.`;
  if (ahead < min) return `Phải đăng ký trước ít nhất ${min} ngày so với ngày sử dụng.`;
  return null;
}

export async function penaltyOf(userId: string) {
  return userPenalty(await prisma.violation.findMany({ where: { userId }, select: { type: true, createdAt: true } }));
}

/** The account a typed phone number, mã sinh viên or mã cán bộ belongs to. */
export async function findPerson(code: string) {
  const compact = code.replace(/[\s.\-()\u200B-\u200D\uFEFF\u00A0]/g, "");
  if (compact.length < 6) return null;
  const phone = compact.replace(/^\+?84/, "0");
  const select = { id: true, name: true, classCode: true, className: true, active: true, phone: true, staffCode: true } as const;
  const user =
    (await prisma.user.findUnique({ where: { phone }, select })) ?? (await prisma.user.findUnique({ where: { staffCode: compact.toUpperCase() }, select }));
  return user?.active ? user : null;
}

export type Member = { userId: string; name: string; code: string; phone?: string };
export function membersOf(value: unknown): Member[] {
  if (!Array.isArray(value)) return [];
  return value.filter((m): m is Member => !!m && typeof m === "object" && typeof (m as Member).userId === "string" && typeof (m as Member).name === "string");
}

/** Live badminton / table tennis bookings of the week around a day, with everyone playing in them. */
export async function weekBookings(day: Date) {
  const monday = addDays(startOfDay(day), -((day.getDay() + 6) % 7));
  const rows = await prisma.courtBooking.findMany({
    where: { date: { gte: monday, lt: addDays(monday, 7) }, status: { in: LIVE_STATUSES }, court: { kind: { in: INDIVIDUAL_KINDS } } },
    select: { date: true, userId: true, repPlays: true, members: true, slot: { select: { startTime: true } }, court: { select: { kind: true } } },
  });
  return (userId: string) =>
    rows
      .filter((b) => (b.userId === userId && b.repPlays) || membersOf(b.members).some((m) => m.userId === userId))
      .map((b) => ({ date: b.date, startTime: b.slot.startTime, kind: b.court.kind }));
}

export const overlaps = (a: { startTime: string; endTime: string }, b: { startTime: string; endTime: string }) =>
  a.startTime < b.endTime && a.endTime > b.startTime;

/** Of these photo ids, those this person uploaded (what they may attach to a report). */
export async function ownPhotos(userId: string, ids: string[]) {
  if (ids.length === 0) return [];
  const rows = await prisma.photo.findMany({ where: { id: { in: ids }, ownerId: userId }, select: { id: true } });
  return rows.map((r) => r.id);
}

/** An account's own number; the code that stands in for a missing one does not count. */
export const accountPhone = (u: { phone: string; staffCode: string | null }) => (u.phone === u.staffCode ? null : u.phone);

export type Person = { userId: string; name: string; code: string; classCode: string | null; phone: string | null; owner: boolean; plays: boolean };
type Listed = { userId: string; members: unknown; phone: string | null; repPlays?: boolean };

/** The registration table of bookings: whoever registered first, then those playing with them. */
export async function rosters(bookings: Listed[]) {
  const ids = [...new Set(bookings.flatMap((b) => [b.userId, ...membersOf(b.members).map((m) => m.userId)]))];
  const rows = await prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, name: true, phone: true, staffCode: true, classCode: true, className: true } });
  const users = new Map(rows.map((u) => [u.id, u]));
  const person = (userId: string, typed: string | null, owner: boolean, name = "?", plays = true): Person => {
    const u = users.get(userId);
    return {
      userId,
      owner,
      plays,
      name: u?.name ?? name,
      code: u ? (u.staffCode ?? u.phone) : "",
      classCode: u?.classCode ?? u?.className ?? null,
      phone: (u && accountPhone(u)) ?? typed,
    };
  };
  return (b: Listed) => [
    person(b.userId, b.phone, true, "?", b.repPlays ?? true),
    ...membersOf(b.members).map((m) => person(m.userId, m.phone ?? null, false, m.name)),
  ];
}

/** The number last written down for someone whose account has none: their own entry first, else a friend's. */
export async function writtenPhone(userId: string) {
  const own = await prisma.courtBooking.findFirst({ where: { userId, phone: { not: null } }, orderBy: { createdAt: "desc" }, select: { phone: true } });
  if (own?.phone) return own.phone;
  const recent = await prisma.courtBooking.findMany({
    where: { court: { kind: { in: INDIVIDUAL_KINDS } } },
    orderBy: { createdAt: "desc" },
    take: 500,
    select: { members: true },
  });
  for (const b of recent) {
    const phone = membersOf(b.members).find((m) => m.userId === userId)?.phone;
    if (phone) return phone;
  }
  return null;
}

/** Minutes late of the arrival photo, 0 when it was in time. */
export function lateMinutes(date: Date, startTime: string, checkinAt: Date | null) {
  if (!checkinAt) return 0;
  const minutes = Math.floor((checkinAt.getTime() - slotStartsAt(date, startTime).getTime()) / 60000);
  return minutes > LATE_ARRIVAL_MINUTES ? minutes : 0;
}

/** The start times of the badminton sessions on `day` among a person's week of bookings. */
export const badmintonTimes = (week: { date: Date; startTime: string; kind: string }[], day: Date) =>
  week.filter((b) => b.kind === "BADMINTON" && b.date.getTime() === startOfDay(day).getTime()).map((b) => b.startTime);

/** For each person, the badminton sessions they are named to play that have not ended yet, on any day. */
export async function badmintonHeld(now = new Date()) {
  const rows = await prisma.courtBooking.findMany({
    where: { date: { gte: startOfDay(now) }, status: { in: LIVE_STATUSES }, court: { kind: "BADMINTON" } },
    orderBy: { date: "asc" },
    select: { date: true, userId: true, repPlays: true, members: true, slot: { select: { startTime: true, endTime: true } } },
  });
  const open = rows.filter((b) => slotStartsAt(b.date, b.slot.endTime) > now);
  return (userId: string) =>
    open
      .filter((b) => (b.userId === userId && b.repPlays) || membersOf(b.members).some((m) => m.userId === userId))
      .map((b) => ({ day: localDateKey(b.date), startTime: b.slot.startTime }));
}
