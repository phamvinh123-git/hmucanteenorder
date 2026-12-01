"use client";

import { useState } from "react";
import { canBookSlot, canCancelSession, localDateKey, type MealType, type SessionStatus } from "@/lib/client-session-rules";
import { SELF_ORDER_DAYS, SELF_ORDER_PRICES } from "@/lib/self-order-rules";

export type SelfOrderMeal = {
  id: string;
  date: string;
  mealType: MealType;
  status: SessionStatus;
  price: number;
  /** Ordered online by the student (otherwise it belongs to a package registered at the canteen). */
  selfOrder: boolean;
};

const money = (n: number) => `${n.toLocaleString("vi-VN")}đ`;
const WEEKDAY = ["Chủ nhật", "Thứ 2", "Thứ 3", "Thứ 4", "Thứ 5", "Thứ 6", "Thứ 7"];
const MEALS: { type: MealType; label: string }[] = [
  { type: "LUNCH", label: "Trưa" },
  { type: "DINNER", label: "Tối" },
];

/** Online meal ordering for "vừa làm vừa học" students: tick the meals wanted, untick to drop, then save. */
export default function SelfOrder({ meals }: { meals: SelfOrderMeal[] }) {
  const [price, setPrice] = useState<number>(SELF_ORDER_PRICES[0]);
  /** Slots whose tick differs from what is booked. */
  const [changed, setChanged] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const now = new Date();
  const days = Array.from({ length: SELF_ORDER_DAYS }, (_, i) => new Date(now.getFullYear(), now.getMonth(), now.getDate() + i));
  const live = new Map<string, SelfOrderMeal>();
  for (const m of meals) if (m.status !== "CANCELLED") live.set(`${localDateKey(new Date(m.date))}|${m.mealType}`, m);

  const month = localDateKey(now).slice(0, 7);
  const thisMonth = meals.filter((m) => m.selfOrder && m.status !== "CANCELLED" && localDateKey(new Date(m.date)).startsWith(month));

  const adds = [...changed].filter((k) => !live.has(k));
  const drops = [...changed].flatMap((k) => (live.has(k) ? [live.get(k)!] : []));

  function toggle(key: string) {
    setError(null);
    setChanged((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }

  async function save() {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/student/self-order", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          price,
          add: adds.map((k) => ({ date: k.split("|")[0], mealType: k.split("|")[1] })),
          remove: drops.map((m) => m.id),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error ?? "Không lưu được.");
        setBusy(false);
        return;
      }
      window.location.reload();
    } catch {
      setError("Không kết nối được máy chủ, thử lại.");
      setBusy(false);
    }
  }

  return (
    <section className="overflow-hidden rounded-2xl border border-red-100 bg-white shadow-sm animate-rise-in">
      <div className="bg-gradient-to-r from-red-600 to-red-500 px-5 py-4 text-white">
        <h2 className="text-lg font-bold">🍱 Đăng ký suất ăn online</h2>
        <p className="mt-0.5 text-xs text-red-100">
          Tích bữa muốn ăn rồi bấm Lưu. Chốt: bữa trưa trước 09h00, bữa tối trước 15h00 trong ngày. Hủy đúng giờ không tính tiền. Căng tin thu tiền
          sau theo báo cáo.
        </p>
        <p className="mt-2 inline-block rounded-full bg-white/20 px-3 py-1 text-xs">
          Tháng này: <b>{thisMonth.length}</b> bữa, <b>{money(thisMonth.reduce((sum, m) => sum + m.price, 0))}</b>
        </p>
      </div>

      <div className="space-y-3 p-4">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-semibold text-slate-600">Mức suất cho các bữa chọn thêm:</span>
          {SELF_ORDER_PRICES.map((p) => (
            <button
              key={p}
              type="button"
              onClick={() => setPrice(p)}
              aria-pressed={price === p}
              className={`rounded-full px-4 py-1.5 text-sm font-semibold transition ${
                price === p ? "bg-red-600 text-white shadow-sm" : "bg-white text-slate-600 ring-1 ring-slate-300 hover:ring-red-300"
              }`}
            >
              {money(p)}
            </button>
          ))}
        </div>

        <ul className="grid gap-2 sm:grid-cols-2">
          {days.map((day, i) => {
            const dayKey = localDateKey(day);
            return (
              <li key={dayKey} className="flex items-center gap-2 rounded-xl border border-slate-200 px-3 py-2">
                <span className="w-24 flex-shrink-0 leading-tight">
                  <span className="block text-sm font-semibold text-slate-700">{i === 0 ? "Hôm nay" : WEEKDAY[day.getDay()]}</span>
                  <span className="text-xs text-slate-400">
                    {String(day.getDate()).padStart(2, "0")}/{String(day.getMonth() + 1).padStart(2, "0")}
                  </span>
                </span>
                {MEALS.map(({ type, label }) => {
                  const key = `${dayKey}|${type}`;
                  const meal = live.get(key);
                  const fromPackage = !!meal && !meal.selfOrder;
                  const open = meal
                    ? !fromPackage && canCancelSession({ date: day, mealType: type, status: meal.status }, now).ok
                    : canBookSlot({ date: day, mealType: type }, now).ok;
                  const ticked = changed.has(key) ? !meal : !!meal;
                  const note = fromPackage ? "theo gói" : meal && !changed.has(key) ? money(meal.price) : ticked ? money(price) : meal ? "sẽ hủy" : open ? "" : "hết giờ";
                  return (
                    <button
                      key={type}
                      type="button"
                      disabled={!open || busy}
                      onClick={() => toggle(key)}
                      aria-pressed={ticked}
                      className={`flex-1 rounded-lg px-2 py-1.5 text-center text-xs transition disabled:cursor-not-allowed ${
                        ticked
                          ? open
                            ? "bg-red-600 text-white shadow-sm"
                            : "bg-red-100 text-red-700"
                          : open
                            ? "bg-white text-slate-600 ring-1 ring-slate-300 hover:ring-red-400"
                            : "bg-slate-50 text-slate-300"
                      } ${changed.has(key) ? "ring-2 ring-amber-400" : ""}`}
                    >
                      <span className="block font-semibold">
                        {ticked ? "✓ " : ""}
                        {label}
                      </span>
                      <span className="block text-[10px] opacity-80">{note || " "}</span>
                    </button>
                  );
                })}
              </li>
            );
          })}
        </ul>

        {error && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-600">{error}</p>}
        {changed.size > 0 && (
          <div className="sticky bottom-2 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-red-200 bg-white/95 p-3 shadow-lg backdrop-blur animate-rise-in">
            <p className="text-sm text-slate-700">
              {adds.length > 0 && (
                <>
                  Thêm <b>{adds.length}</b> bữa = <b className="text-red-700">{money(adds.length * price)}</b>
                </>
              )}
              {adds.length > 0 && drops.length > 0 && " · "}
              {drops.length > 0 && (
                <>
                  Hủy <b>{drops.length}</b> bữa
                </>
              )}
            </p>
            <span className="flex gap-2">
              <button type="button" onClick={() => setChanged(new Set())} disabled={busy} className="rounded-full border border-slate-300 px-4 py-2 text-sm">
                Bỏ chọn
              </button>
              <button type="button" onClick={save} disabled={busy} className="rounded-full bg-red-600 px-6 py-2 text-sm font-semibold text-white hover:bg-red-700 disabled:opacity-50">
                {busy ? "Đang lưu..." : "Lưu"}
              </button>
            </span>
          </div>
        )}
      </div>
    </section>
  );
}
