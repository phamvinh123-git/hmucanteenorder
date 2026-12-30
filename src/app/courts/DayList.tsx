"use client";

import { useCallback, useEffect, useState } from "react";
import { localDateKey } from "@/lib/client-session-rules";
import Roster, { type Person } from "./Roster";
import { call, input, STATUS_LABEL, STATUS_STYLE, type Status } from "./shared";

type Day = {
  maxPerWeek: number;
  sessions: {
    id: string;
    court: string;
    time: string;
    status: Status;
    canCancel: boolean;
    people: Person[];
    checkinPhotoId: string | null;
    late: number;
    checkoutPhotoId: string | null;
  }[];
  people: { userId: string; name: string; code: string; phone: string | null; owner: number; joined: number; total: number }[];
};

export function SessionPhoto({ id, label }: { id: string; label: string }) {
  return (
    <a href={`/api/photos/${id}`} target="_blank" rel="noreferrer" className="text-center text-[10px] text-slate-500">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={`/api/photos/${id}`} alt={label} className="h-14 w-14 rounded-lg object-cover ring-1 ring-slate-200" />
      {label}
    </a>
  );
}

/** For the coordinators and Đội Xung kích: who is registered on a day, and each person's sessions that week. */
export default function DayList() {
  const [date, setDate] = useState(() => localDateKey(new Date()));
  const [data, setData] = useState<Day | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const r = await call(`/api/courts/roster?date=${date}`);
    setData(r.ok ? r.data : null);
    setError(r.ok ? null : (r.data.error ?? "Không tải được."));
  }, [date]);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load();
  }, [load]);

  async function cancel(id: string) {
    const reason = window.prompt("Hủy lượt đặt này. Lý do:");
    if (reason === null) return;
    const r = await call(`/api/courts/bookings/${id}?reason=${encodeURIComponent(reason)}`, { method: "DELETE" });
    if (r.ok) load();
    else setError(r.data.error ?? "Không hủy được.");
  }

  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-4 text-sm shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-semibold text-slate-800">Danh sách đăng ký</h2>
        <input type="date" value={date} onChange={(e) => e.target.value && setDate(e.target.value)} className={input} aria-label="Ngày" />
      </div>
      {error && <p className="mt-2 text-red-600">{error}</p>}
      {data && data.sessions.length === 0 && <p className="mt-2 text-slate-500">Ngày này chưa có lượt đặt.</p>}
      <div className="divide-y divide-slate-100">
        {data?.sessions.map((s) => (
          <div key={s.id} className="py-2">
            <p className="flex flex-wrap items-center gap-2">
              <b>{s.court}</b> {s.time}
              <span className={`rounded-full px-2 py-0.5 text-xs ${STATUS_STYLE[s.status]}`}>{STATUS_LABEL[s.status]}</span>
              {s.late > 0 && <span className="rounded-full bg-red-50 px-2 py-0.5 text-xs text-red-700">Vào trễ {s.late} phút</span>}
              {s.canCancel && (
                <button onClick={() => cancel(s.id)} className="ml-auto text-xs font-medium text-red-600 underline">
                  Hủy lượt
                </button>
              )}
            </p>
            <Roster people={s.people} />
            {(s.checkinPhotoId || s.checkoutPhotoId) && (
              <div className="mt-1 flex gap-2">
                {s.checkinPhotoId && <SessionPhoto id={s.checkinPhotoId} label="Check-in" />}
                {s.checkoutPhotoId && <SessionPhoto id={s.checkoutPhotoId} label="Check-out" />}
              </div>
            )}
          </div>
        ))}
      </div>
      {data && data.people.length > 0 && (
        <details className="mt-2 rounded-xl bg-slate-50 px-3 py-2">
          <summary className="cursor-pointer font-medium text-slate-700">Số lượt trong tuần ({data.people.length} người)</summary>
          <table className="mt-1 w-full text-left text-xs">
            <thead className="text-slate-400">
              <tr>
                <th className="py-1 pr-2 font-medium">Họ và tên</th>
                <th className="py-1 pr-2 font-medium">Đại diện</th>
                <th className="py-1 pr-2 font-medium">Cùng chơi</th>
                <th className="py-1 font-medium">Tổng</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {data.people.map((p) => (
                <tr key={p.userId}>
                  <td className="py-1 pr-2">
                    {p.name}
                    <span className="block text-slate-400">{[p.code, p.phone].filter(Boolean).join(" · ")}</span>
                  </td>
                  <td className="py-1 pr-2">{p.owner}</td>
                  <td className="py-1 pr-2">{p.joined}</td>
                  <td className={`py-1 font-semibold ${p.total >= data.maxPerWeek ? "text-red-600" : ""}`}>
                    {p.total}/{data.maxPerWeek}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </details>
      )}
    </section>
  );
}
