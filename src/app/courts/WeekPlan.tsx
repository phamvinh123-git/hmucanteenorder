import Hint from "@/components/Hint";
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

/** The weekly timetable of the indoor hall (Quy định I.2), one line a day, with the day being looked at marked. */
export default function WeekPlan({ today }: { today?: number }) {
  return (
    <div className="rounded-2xl bg-white p-3 text-sm ring-1 ring-slate-200">
      <h3 className="flex items-center gap-2 font-semibold text-slate-800">
        Lịch tuần
        <Hint>
          CLB Bóng rổ HBC dùng toàn bộ mặt sân; Thứ 6 mọi sinh viên được chơi tự do cùng CLB. Đội Võ Nhất Nam dùng khu 3 sân bóng bàn. Hai đội
          đăng ký bằng đơn giấy hằng tháng. Cầu lông, bóng bàn đăng ký trên web.
        </Hint>
      </h3>
      <ul className="mt-1">
        {DAYS.map(([day, label]) => {
          const plan = dayPlan(day);
          return (
            <li key={day} className={`flex items-center gap-2 rounded-lg px-2 py-1 ${today === day ? "bg-red-50" : ""}`}>
              <b className="w-12 shrink-0 text-slate-700">{label}</b>
              <span className="flex min-w-0 flex-1 flex-wrap gap-1">
                {plan.map((p) => (
                  <span key={p.who} className={`rounded-full px-2 py-0.5 text-xs ${p.club ? "bg-blue-50 font-semibold text-blue-800" : "bg-slate-100 text-slate-700"}`}>
                    {p.who}
                  </span>
                ))}
              </span>
              <span className="shrink-0 text-xs text-slate-500">{day === 0 || day === 6 ? "14–20h" : "17–20h"}</span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
