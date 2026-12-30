"use client";

import Hint from "@/components/Hint";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { localDateKey } from "@/lib/client-session-rules";
import { COURT_KINDS, openDaysLabel, WEEKDAYS, type CourtKind, needsCaptain } from "@/lib/court-kinds";
import HallMap from "./HallMap";
import WeekPlan from "./WeekPlan";
import { holderOf, DEFAULT_LIMITS, type Limits, type HeldSession, badmintonProblem } from "@/lib/hall-rules";
import { btnGhost, btnPrimary, call, confirmCancel, dayOfKey, fmtKey, input, post, STATUS_LABEL, type Mode, type Status } from "./shared";

type BoardSlot = {
  id: string;
  startTime: string;
  endTime: string;
  past: boolean;
  /** The school uses the hall at this time: why. */
  priority: string | null;
  booking: { id: string; status: Status; mine: boolean; who: string | null; note: string | null } | null;
};
type BoardCourt = {
  id: string;
  name: string;
  description: string | null;
  managerName: string | null;
  kind: CourtKind;
  openDays: number[];
  /** This account may book the court; otherwise `blockReason` says why not. */
  canBook: boolean;
  blockReason: string | null;
  /** The booking is an application by a club captain: its content is required. */
  needsApplication: boolean;
  /** The others playing must be listed (badminton, table tennis). */
  needsMembers: boolean;
  /** Lent out on the day being looked at. */
  open: boolean;
  /** What happens to a booking made now: approved at once, or it waits (for the union, then the court manager). */
  startsAs: "PENDING" | "UNION_APPROVED" | "APPROVED";
  slots: BoardSlot[];
};

const DAYS_SHOWN = 15;

/** The courts inside the indoor hall are chosen on one floor plan ("HALL"); every other sport has its own group. */
const HALL_KINDS: CourtKind[] = ["TABLE_TENNIS", "BADMINTON"];
type Group = "HALL" | CourtKind;
const inGroup = (c: { kind: CourtKind }, g: Group) => (g === "HALL" ? HALL_KINDS.includes(c.kind) : c.kind === g);
function groupsOf(list: { kind: CourtKind }[]): { key: Group; label: string; icon: string }[] {
  const others = COURT_KINDS.filter((k) => !HALL_KINDS.includes(k.key) && list.some((c) => c.kind === k.key));
  const hall = list.some((c) => HALL_KINDS.includes(c.kind)) ? [{ key: "HALL" as Group, label: "Nhà thi đấu", icon: "🏟️" }] : [];
  return [...hall, ...others];
}
const CONFETTI_COLORS = ["#be1651", "#f59f00", "#22a085", "#3b82c4", "#7c3aed", "#ea6f9a"];

/** "17:00" as "17h". */
function hour(t: string) {
  return t.endsWith(":00") ? `${Number(t.slice(0, 2))}h` : t.replace(":", "h");
}

/** Step title with a numbered bubble. */
function Step({ n, title, hint, info }: { n: number; title: string; hint?: string; info?: React.ReactNode }) {
  return (
    <div className="mb-2 flex items-center gap-2">
      <span className="flex h-6 w-6 items-center justify-center rounded-full bg-gradient-to-br from-red-600 to-red-400 text-xs font-bold text-white">
        {n}
      </span>
      <h2 className="text-sm font-semibold text-slate-800">{title}</h2>
      {hint && <span className="text-xs text-slate-400">{hint}</span>}
      {info && <Hint>{info}</Hint>}
    </div>
  );
}

/** A burst of confetti when a booking goes through (pure CSS; positions are fixed, so it never changes between renders). */
function Confetti() {
  return (
    <div className="confetti pointer-events-none" aria-hidden>
      {Array.from({ length: 28 }, (_, i) => {
        const angle = (i / 28) * Math.PI * 2;
        const dist = 90 + (i % 5) * 24;
        return (
          <span
            key={i}
            style={
              {
                "--x": `${Math.round(Math.cos(angle) * dist)}px`,
                "--y": `${Math.round(Math.sin(angle) * dist - 50)}px`,
                "--r": `${(i * 47) % 360}deg`,
                "--c": CONFETTI_COLORS[i % CONFETTI_COLORS.length],
                "--d": `${(i % 7) * 25}ms`,
              } as React.CSSProperties
            }
          />
        );
      })}
    </div>
  );
}

type Member = {
  id: string;
  name: string;
  classCode: string | null;
  studentCode: string | null;
  /** The account's number; null when it has none and one is written here. */
  phone: string | null;
  typedPhone: string;
  code: string;
  weekCount: number;
  maxPerWeek: number;
  badmintonTimes: string[];
  badmintonHeld: HeldSession[];
};
type Me = {
  self: { name: string; classCode: string | null; studentCode: string | null; phone: string | null; weekCount: number; badmintonTimes: string[]; badmintonHeld: HeldSession[] };
  limits: Limits;
};

export default function CourtBoard({ mode }: { mode: Mode }) {
  const days = useMemo(() => {
    const now = new Date();
    return Array.from({ length: DAYS_SHOWN }, (_, i) => localDateKey(new Date(now.getFullYear(), now.getMonth(), now.getDate() + i)));
  }, []);
  const [day, setDay] = useState(days[0]);
  const [courts, setCourts] = useState<BoardCourt[] | null>(null);
  const [kind, setKind] = useState<Group | null>(null);
  const [courtId, setCourtId] = useState<string | null>(null);
  const [slotId, setSlotId] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [celebrate, setCelebrate] = useState(0);
  const firstLoad = useRef(true);
  const [members, setMembers] = useState<Member[]>([]);
  const [me, setMe] = useState<Me | null>(null);
  const [myPhone, setMyPhone] = useState("");
  const [memberCode, setMemberCode] = useState("");
  const [memberError, setMemberError] = useState<string | null>(null);

  const lookup = (code: string, on: string) => call(`/api/courts/members?code=${encodeURIComponent(code)}&date=${on}`);

  /** `auto`: tried while typing, so an unfinished code is not an error. */
  async function addMember(auto = false) {
    const code = memberCode.trim();
    if (!code) return;
    const r = await lookup(code, day);
    if (!r.ok) {
      if (!auto) setMemberError(r.data.error ?? "Không tìm thấy.");
      return;
    }
    const found = r.data;
    if (found.me) return setMemberError("Bạn đã được tính là người đại diện, chỉ thêm người chơi cùng.");
    if (members.some((m) => m.id === found.id)) return setMemberError("Người này đã có trong danh sách.");
    if (found.lockedUntil) return setMemberError(`${found.name} đang bị khóa quyền mượn sân đến ${new Date(found.lockedUntil).toLocaleDateString("vi-VN")}.`);
    if (found.weekCount >= found.maxPerWeek) return setMemberError(`${found.name} đã đủ ${found.maxPerWeek} ca trong tuần này.`);
    setMembers((list) => (list.some((m) => m.id === found.id) ? list : [...list, { ...found, code, typedPhone: found.suggestedPhone ?? "" }]));
    setMemberCode((now) => (now.trim() === code ? "" : now));
    setMemberError(null);
  }

  // A finished mã sinh viên fills in its row by itself, without pressing anything.
  useEffect(() => {
    if (memberCode.trim().length < 6) return;
    const timer = setTimeout(() => addMember(true), 700);
    return () => clearTimeout(timer);
    // Only a change of what is typed starts a new try.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [memberCode]);

  // The week's counts belong to the day being looked at.
  const loadMe = useCallback(async () => {
    const r = await call(`/api/courts/me?date=${day}`);
    if (!r.ok) return;
    setMe(r.data);
    setMyPhone((typed) => typed || (r.data.self.suggestedPhone ?? ""));
  }, [day]);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    loadMe();
  }, [loadMe]);

  const load = useCallback(async () => {
    const r = await call(`/api/courts?date=${day}`);
    if (!r.ok) {
      setError(r.data.error ?? "Không tải được lịch sân.");
      return;
    }
    const list: BoardCourt[] = r.data.courts;
    setCourts(list);
    setError(null);
    // The first time: if the sport shown is not lent out today, start on the next day it is.
    if (firstLoad.current) {
      firstLoad.current = false;
      const first = groupsOf(list)[0]?.key;
      const ofKind = first ? list.filter((c) => inGroup(c, first)) : [];
      if (ofKind.length > 0 && !ofKind.some((c) => c.open)) {
        const next = days.find((k) => ofKind.some((c) => c.openDays.includes(dayOfKey(k))));
        if (next && next !== day) setDay(next);
      }
    }
  }, [day, days]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load();
  }, [load]);

  const kinds = groupsOf(courts ?? []);
  const activeKind = kind && kinds.some((k) => k.key === kind) ? kind : (kinds[0]?.key ?? null);
  const kindCourts = (courts ?? []).filter((c) => activeKind !== null && inGroup(c, activeKind));
  const court = kindCourts.find((c) => c.id === courtId) ?? kindCourts.find((c) => c.open) ?? kindCourts[0] ?? null;
  const slot = court?.slots.find((s) => s.id === slotId) ?? null;
  const limits = me?.limits ?? DEFAULT_LIMITS;
  // Badminton: already playing at this time on the other court, so this one is held for others.
  const mine = court?.kind === "BADMINTON" ? (me?.self.badmintonTimes ?? []) : [];
  const second = !!slot && mine.includes(slot.startTime);
  const problemOf = (playing: string[], held: HeldSession[]) =>
    court?.kind === "BADMINTON" && slot ? badmintonProblem(day, slot.startTime, playing, held) : null;
  const otherSession = court?.needsMembers && !second ? problemOf(mine, me?.self.badmintonHeld ?? []) : null;
  const players = members.length + (second ? 0 : 1);
  // Someone added who may not play this session.
  const clash = members.find((m) => problemOf(m.badmintonTimes, m.badmintonHeld));
  const phoneMissing = (!!me && !me.self.phone && !myPhone.trim()) || members.some((m) => !m.phone && !m.typedPhone.trim());

  /** Is the chosen sport lent out on this day? (Everything is "open" until the courts have loaded.) */
  const dayOpen = (k: string) => kindCourts.length === 0 || kindCourts.some((c) => c.openDays.includes(dayOfKey(k)));

  function pickKind(next: Group) {
    setKind(next);
    setCourtId(null);
    setSlotId(null);
    setNotice(null);
    const ofKind = (courts ?? []).filter((c) => inGroup(c, next));
    // Jump to the next lending day when the sport does not run on the day being looked at.
    if (ofKind.length > 0 && !ofKind.some((c) => c.openDays.includes(dayOfKey(day)))) {
      const to = days.find((k) => ofKind.some((c) => c.openDays.includes(dayOfKey(k))));
      if (to) setDay(to);
    }
  }

  function pickDay(k: string) {
    setDay(k);
    setSlotId(null);
    setNotice(null);
    setError(null);
    Promise.all(members.map((m) => lookup(m.code, k))).then((rs) =>
      setMembers((list) =>
        list.map((m) => {
          const fresh = rs.find((r) => r.ok && r.data.id === m.id)?.data;
          return fresh ? { ...m, weekCount: fresh.weekCount, badmintonTimes: fresh.badmintonTimes, badmintonHeld: fresh.badmintonHeld } : m;
        }),
      ),
    );
  }

  async function book() {
    if (!slot) return;
    setBusy(true);
    setError(null);
    const r = await post("/api/courts/bookings", {
      slotId: slot.id,
      date: day,
      note: note.trim() || undefined,
      phone: myPhone || undefined,
      members: court?.needsMembers ? members.map((m) => ({ code: m.code, phone: m.typedPhone || undefined })) : undefined,
    });
    setBusy(false);
    if (!r.ok) {
      await load();
      setError(r.data.error ?? "Không đặt được.");
      return;
    }
    setNotice(
      r.data.status === "PENDING"
        ? "Đã nộp đơn! Chỉ được dùng sân khi Liên chi đoàn duyệt, xem trạng thái ở mục \"Của tôi\"."
        : r.data.status === "UNION_APPROVED"
          ? "Đã gửi quản lý sân để duyệt."
          : "Đặt sân thành công! Hẹn gặp bạn trên sân.",
    );
    setCelebrate((n) => n + 1);
    setSlotId(null);
    setNote("");
    load();
    loadMe();
  }

  async function cancel(id: string, startTime: string, kind: string) {
    if (!confirmCancel(day, startTime, kind)) return;
    const r = await call(`/api/courts/bookings/${id}`, { method: "DELETE" });
    if (!r.ok) setError(r.data.error ?? "Không hủy được.");
    else setNotice(r.data.late ? "Đã hủy. Vì hủy khi còn dưới 6 giờ, một vi phạm \"Hủy ca muộn\" đã được ghi." : "Đã hủy lượt đặt.");
    load();
  }

  return (
    <div className="space-y-6 pb-28">
      {celebrate > 0 && <Confetti key={celebrate} />}

      {notice && (
        <div className="flex items-center gap-3 rounded-2xl bg-green-50 px-4 py-3 text-sm text-green-800 animate-pop-in">
          <span className="flex h-8 w-8 items-center justify-center rounded-full bg-green-500 text-white" aria-hidden>
            ✓
          </span>
          {notice}
        </div>
      )}
      {error && <p className="rounded-2xl bg-red-50 px-4 py-3 text-sm text-red-600 animate-pop-in">{error}</p>}
      {courts === null && !error && <p className="text-sm text-slate-400">Đang tải sân...</p>}
      {courts?.length === 0 && <p className="text-sm text-slate-500">Chưa có sân nào mở đặt.</p>}

      {kinds.length > 0 && (
        <section>
          <Step n={1} title="Chọn môn" />
          <div className="no-scrollbar flex gap-2 overflow-x-auto pb-1">
            {kinds.map((k) => (
              <button
                key={k.key}
                onClick={() => pickKind(k.key)}
                className={`flex flex-shrink-0 items-center gap-2 rounded-2xl px-4 py-2.5 text-sm font-semibold transition-all ${
                  activeKind === k.key
                    ? "scale-105 bg-gradient-to-br from-red-600 to-red-500 text-white shadow-md"
                    : "bg-white text-slate-600 ring-1 ring-slate-200 hover:-translate-y-0.5 hover:ring-red-300"
                }`}
              >
                <span className="text-xl" aria-hidden>
                  {k.icon}
                </span>
                {k.label}
              </button>
            ))}
          </div>
        </section>
      )}

      {activeKind && (
        <section>
          <Step n={2} title="Chọn ngày" />
          <div className="no-scrollbar flex gap-2 overflow-x-auto pb-1">
            {days.map((k, i) => {
              const open = dayOpen(k);
              const on = day === k;
              const [, m, d] = k.split("-").map(Number);
              const wd = WEEKDAYS.find((w) => w.day === dayOfKey(k))!;
              return (
                <button
                  key={k}
                  onClick={() => pickDay(k)}
                  style={{ animationDelay: `${i * 25}ms` }}
                  className={`animate-rise-in flex w-16 flex-shrink-0 flex-col items-center rounded-2xl py-2 transition-all ${
                    on
                      ? "scale-105 bg-gradient-to-br from-red-600 to-red-500 text-white shadow-md"
                      : open
                        ? "bg-white text-slate-700 ring-1 ring-slate-200 hover:-translate-y-0.5 hover:ring-red-300"
                        : "bg-slate-50 text-slate-300 ring-1 ring-slate-100"
                  }`}
                >
                  <span className="text-[11px] font-medium opacity-80">{i === 0 ? "Hôm nay" : wd.short}</span>
                  <span className="text-lg font-bold leading-tight">{String(d).padStart(2, "0")}</span>
                  <span className="text-[10px] opacity-70">Th{m}</span>
                  <span className={`mt-1 h-1.5 w-1.5 rounded-full ${open ? (on ? "bg-white" : "bg-green-500") : "bg-transparent"}`} />
                </button>
              );
            })}
          </div>
        </section>
      )}

      {activeKind === "HALL" && <WeekPlan today={dayOfKey(day)} />}

      {kindCourts.length > 0 && (
        <section>
          <Step
            n={3}
            title="Chọn sân trên sơ đồ"
            hint={fmtKey(day)}
            info={
              <>
                Chạm vào sân để chọn, sau đó chọn ca. Kéo ngang trên sơ đồ để xoay. Ngày mờ là sân nghỉ.
                <br />
                {kindCourts.some((c) => needsCaptain(c.kind)) && "Sân này do đội trưởng CLB nộp đơn. "}
                Liên chi đoàn xét duyệt{court?.managerName ? `, rồi quản lý sân (${court.managerName})` : ""}; được duyệt thì lượt đặt mới có hiệu lực (xem ở mục Lịch của tôi).
              </>
            }
          />
          <div className="rounded-3xl bg-gradient-to-b from-slate-50 to-white p-3 ring-1 ring-slate-200">
            <HallMap
              // A fresh plan (and starting angle) for each place.
              key={activeKind}
              courts={kindCourts.map((c) => ({
                id: c.id,
                name: c.name,
                kind: c.kind,
                open: c.open,
                holder: holderOf(c.kind, dayOfKey(day)),
                free: c.slots.filter((s) => !s.booking && !s.past && !s.priority).length,
              }))}
              selectedId={court?.id ?? null}
              heldNote={dayOfKey(day) === 5 ? "có chơi tự do" : undefined}
              onPick={(id) => {
                setCourtId(id);
                setSlotId(null);
                setNotice(null);
              }}
            />
          </div>
        </section>
      )}

      {court && (
        <section>
          <Step n={4} title="Chọn ca" hint={(!court.open && holderOf(court.kind, dayOfKey(day))) || court.name} />
          {court.open && mode && !court.canBook && court.blockReason && (
            <p className="mb-3 rounded-2xl bg-amber-50 px-4 py-3 text-sm text-amber-800 animate-pop-in">🔒 {court.blockReason}</p>
          )}
          {!court.open ? (
            <div className="rounded-2xl border border-dashed border-slate-300 bg-slate-50 p-4 text-sm text-slate-500 animate-pop-in">
              {holderOf(court.kind, dayOfKey(day))
                ? `${holderOf(court.kind, dayOfKey(day))} dùng sân vào ${WEEKDAYS.find((w) => w.day === dayOfKey(day))?.label}.`
                : `${court.name} không cho thuê vào ${WEEKDAYS.find((w) => w.day === dayOfKey(day))?.label}.`}{" "}
              Sân cho thuê vào{" "}
              <b>{openDaysLabel(court.openDays)}</b>.
              <button
                onClick={() => {
                  const to = days.find((k) => court.openDays.includes(dayOfKey(k)));
                  if (to) pickDay(to);
                }}
                className="ml-2 font-semibold text-red-600 underline"
              >
                Xem ngày gần nhất
              </button>
            </div>
          ) : court.slots.length === 0 ? (
            <p className="text-sm text-slate-400">Sân chưa có ca nào.</p>
          ) : (
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              {court.slots.map((s, i) => {
                const label = `${hour(s.startTime)} – ${hour(s.endTime)}`;
                const b = s.booking;
                const style = { animationDelay: `${i * 60}ms` };
                if (b) {
                  return (
                    <div
                      key={s.id}
                      style={style}
                      className={`animate-pop-in flex flex-col rounded-2xl px-4 py-3 text-sm ${
                        b.mine ? "bg-red-50 ring-2 ring-red-300" : "bg-slate-50 text-slate-400 ring-1 ring-slate-100"
                      }`}
                    >
                      <span className="text-base font-bold">{label}</span>
                      <span className="text-xs">
                        {b.mine ? `Của bạn · ${STATUS_LABEL[b.status]}` : b.who ? `${b.who} · ${STATUS_LABEL[b.status]}` : "Đã có người đặt"}
                      </span>
                      {b.mine && !s.past && (
                        <button onClick={() => cancel(b.id, s.startTime, court.kind)} className="mt-1 w-fit text-xs font-semibold text-red-600 underline">
                          Hủy lượt đặt
                        </button>
                      )}
                    </div>
                  );
                }
                if (s.priority && !s.past) {
                  return (
                    <div key={s.id} style={style} className="animate-pop-in rounded-2xl bg-amber-50 px-4 py-3 text-amber-700 ring-1 ring-amber-200">
                      <span className="text-base font-bold">{label}</span>
                      <span className="block text-xs">Nhà trường sử dụng: {s.priority}</span>
                    </div>
                  );
                }
                if (s.past || !mode || !court.canBook) {
                  return (
                    <div key={s.id} style={style} className="animate-pop-in rounded-2xl bg-slate-50 px-4 py-3 text-slate-300 ring-1 ring-slate-100">
                      <span className="text-base font-bold">{label}</span>
                      <span className="block text-xs">{s.past ? "Đã qua" : "Trống"}</span>
                    </div>
                  );
                }
                const on = slotId === s.id;
                return (
                  <button
                    key={s.id}
                    onClick={() => {
                      setSlotId(s.id);
                      setNotice(null);
                      setError(null);
                    }}
                    style={style}
                    className={`animate-pop-in rounded-2xl px-4 py-3 text-left transition-all ${
                      on
                        ? "slot-pulse bg-gradient-to-br from-red-600 to-red-500 text-white shadow-lg"
                        : "bg-green-50 text-green-800 ring-1 ring-green-200 hover:-translate-y-0.5 hover:ring-green-400"
                    }`}
                  >
                    <span className="text-base font-bold">{label}</span>
                    <span className="block text-xs opacity-80">{on ? "Đã chọn ✓" : "Còn trống"}</span>
                  </button>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* Booking bar: appears once a slot is picked */}
      {court && slot && (
        <div className="fixed inset-x-0 bottom-0 z-30 px-3 pb-3 animate-rise-in">
          <div className="mx-auto max-h-[75vh] max-w-2xl overflow-y-auto rounded-3xl border border-red-200 bg-white/95 p-4 shadow-2xl backdrop-blur">
            <p className="text-sm text-slate-700">
              <b>{court.name}</b> · {fmtKey(day)} · {hour(slot.startTime)}–{hour(slot.endTime)}
            </p>
            {court.startsAs !== "APPROVED" && (
              <p className="mt-1 flex items-center gap-1.5 text-xs text-amber-700">
                Cần duyệt
                <Hint>
                  {court.startsAs === "UNION_APPROVED"
                    ? "Lượt đặt sẽ gửi quản lý sân duyệt."
                    : `Lượt đặt sẽ gửi Liên chi đoàn duyệt${court.managerName ? `, rồi chuyển ${court.managerName} (quản lý sân) duyệt lần cuối` : ""}.`}
                </Hint>
              </p>
            )}
            {court.needsMembers && (
              <div className="mt-2 rounded-2xl bg-slate-50 p-2 text-sm">
                <p className="text-xs font-medium text-slate-600">
                  Danh sách đăng ký: {players} người (cần {limits.minPlayers}–{limits.maxPlayers}){second ? ", sân thứ hai của bạn" : ""}
                </p>
                {otherSession && <p className="mt-1 text-xs text-red-600">Bạn {otherSession}</p>}
                {clash && (
                  <p className="mt-1 text-xs text-red-600">
                    {clash.name} {problemOf(clash.badmintonTimes, clash.badmintonHeld)}
                  </p>
                )}
                <table className="mt-1 w-full text-left text-xs">
                  <thead className="text-slate-400">
                    <tr>
                      <th className="py-1 pr-1.5 font-medium">Họ và tên</th>
                      <th className="py-1 pr-1.5 font-medium">Lớp</th>
                      <th className="py-1 pr-1.5 font-medium">Mã SV</th>
                      <th className="py-1 font-medium">SĐT</th>
                      <th />
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {me && (
                      <tr>
                        <td className="py-1 pr-1.5">
                          {me.self.name}
                          <span className="block text-slate-400">
                            <span className="font-semibold text-red-700">{second ? "Đại diện (đánh sân kia)" : "Đại diện"}</span> · {me.self.weekCount}/{limits.maxPerWeek} ca
                          </span>
                        </td>
                        <td className="py-1 pr-1.5">{me.self.classCode ?? "—"}</td>
                        <td className="py-1 pr-1.5 tabular-nums">{me.self.studentCode ?? "—"}</td>
                        <td className="py-1 tabular-nums">
                          {me.self.phone ?? (
                            <input value={myPhone} onChange={(e) => setMyPhone(e.target.value)} inputMode="tel" maxLength={15} placeholder="Điền SĐT" aria-label="Số điện thoại của bạn" className={`${input} w-[6.5rem] !px-1.5 !text-xs`} />
                          )}
                        </td>
                        <td />
                      </tr>
                    )}
                    {members.map((m) => (
                      <tr key={m.id}>
                        <td className="py-1 pr-1.5">
                          {m.name}
                          <span className="block text-slate-400">
                            {m.weekCount}/{m.maxPerWeek} ca
                          </span>
                        </td>
                        <td className="py-1 pr-1.5">{m.classCode ?? "—"}</td>
                        <td className="py-1 pr-1.5 tabular-nums">{m.studentCode ?? "—"}</td>
                        <td className="py-1 tabular-nums">
                          {m.phone ?? (
                            <input value={m.typedPhone} onChange={(e) => setMembers(members.map((x) => (x.id === m.id ? { ...x, typedPhone: e.target.value } : x)))} inputMode="tel" maxLength={15} placeholder="Điền SĐT" aria-label={`Số điện thoại của ${m.name}`} className={`${input} w-[6.5rem] !px-1.5 !text-xs`} />
                          )}
                        </td>
                        <td className="py-1 text-right">
                          <button onClick={() => setMembers(members.filter((x) => x.id !== m.id))} className="pl-1 text-red-600" aria-label={`Bỏ ${m.name}`}>
                            ✕
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {players < limits.maxPlayers && (
                  <div className="mt-1 flex gap-2">
                    <input
                      value={memberCode}
                      onChange={(e) => setMemberCode(e.target.value)}
                      onKeyDown={(e) => e.key === "Enter" && addMember()}
                      placeholder="Gõ mã sinh viên"
                      maxLength={30}
                      className={`${input} min-w-0 flex-1`}
                    />
                    <button onClick={() => addMember()} disabled={!memberCode.trim()} className={btnGhost}>
                      Thêm
                    </button>
                  </div>
                )}
                {memberError && <p className="mt-1 text-xs text-red-600">{memberError}</p>}
              </div>
            )}
            {error && <p className="mt-2 text-xs text-red-600">{error}</p>}
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <input
                value={note}
                onChange={(e) => setNote(e.target.value)}
                maxLength={200}
                placeholder={court.needsApplication ? "Nội dung đơn: tên CLB, số người, mục đích (bắt buộc)" : "Ghi chú / mục đích (không bắt buộc)"}
                className={`${input} min-w-48 flex-1`}
              />
              <button onClick={book} disabled={busy || (court.needsApplication && !note.trim()) || (court.needsMembers && (players < limits.minPlayers || phoneMissing || !!otherSession || !!clash))} className={`${btnPrimary} rounded-full px-6 py-2`}>
                {busy ? "Đang gửi..." : court.startsAs === "APPROVED" ? "Đặt sân ngay" : court.needsApplication ? "Nộp đơn" : "Gửi yêu cầu"}
              </button>
              <button onClick={() => setSlotId(null)} className={`${btnGhost} rounded-full`}>
                Thôi
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
