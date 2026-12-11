import { dayPlan } from "@/lib/hall-rules";

const DAYS = [
  [1, "Thứ 2"],
  [2, "Thứ 3"],
  [3, "Thứ 4"],
  [4, "Thứ 5"],
  [5, "Thứ 6"],
  [6, "Thứ 7"],
  [0, "CN"],
] as const;

/** The weekly timetable of the indoor hall (Quy định I.2), with the day being looked at marked. */
export default function WeekPlan({ today }: { today?: number }) {
  return (
    <div className="rounded-2xl bg-white p-3 text-sm ring-1 ring-slate-200">
      <h3 className="font-semibold text-slate-800">Lịch nhà thi đấu trong tuần</h3>
      <ul className="mt-1 divide-y divide-slate-100">
        {DAYS.map(([day, label]) => (
          <li key={day} className={`flex gap-2 rounded-lg px-2 py-1.5 ${today === day ? "bg-red-50" : ""}`}>
            <b className="w-12 shrink-0 text-slate-700">{label}</b>
            <span className="space-y-0.5">
              {dayPlan(day).map((p) => (
                <span key={p.who} className="block">
                  <span className={p.club ? "font-semibold text-blue-800" : "text-slate-700"}>{p.who}</span>
                  <span className="text-xs text-slate-500">
                    {" "}
                    · {p.time} · {p.note}
                  </span>
                </span>
              ))}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}
