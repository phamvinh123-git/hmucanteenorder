"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { addDays, startOfWeek } from "date-fns";
import { canBookSlot, canCancelSession, localDateKey, type MealType, type SessionStatus } from "@/lib/client-session-rules";
import { SELF_ORDER_PRICES, SELF_ORDER_WEEKS } from "@/lib/self-order-rules";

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
const shortMoney = (n: number) => `${n / 1000}k`;
const WEEKDAY = ["Chủ nhật", "Thứ 2", "Thứ 3", "Thứ 4", "Thứ 5", "Thứ 6", "Thứ 7"];
const WEEK_NAME = ["Tuần này", "Tuần sau", "Tuần kế tiếp"];
const MEALS: { type: MealType; label: string; icon: string; cutoff: string }[] = [
  { type: "LUNCH", label: "Trưa", icon: "☀️", cutoff: "9h00" },
  { type: "DINNER", label: "Tối", icon: "🌙", cutoff: "15h00" },
];
const SAVED_FLAG = "selfOrderSaved";

const dayMonth = (d: Date) => `${String(d.getDate()).padStart(2, "0")}/${String(d.getMonth() + 1).padStart(2, "0")}`;
const slotKey = (d: Date, type: MealType) => `${localDateKey(d)}|${type}`;
const keyDate = (key: string) => {
  const [y, m, d] = key.split("|")[0].split("-").map(Number);
  return new Date(y, m - 1, d);
};
const keyMeal = (key: string) => key.split("|")[1] as MealType;

/**
 * Online meal ordering for "vừa làm vừa học" students, one week at a time: choose the meal price, tap the meals (or use
 * the quick choices), then check the order and confirm. Tapping a booked meal drops it.
 */
export default function SelfOrder({ meals }: { meals: SelfOrderMeal[] }) {
  const [week, setWeek] = useState(0);
  const [price, setPrice] = useState<number>(SELF_ORDER_PRICES[0]);
  /** Meals to add (slot -> price chosen when it was tapped) and booked meals to drop (slots). */
  const [adds, setAdds] = useState<Record<string, number>>({});
  const [drops, setDrops] = useState<string[]>([]);
  const [reviewing, setReviewing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    try {
      // The page reloads after saving: come back to the same week and say it worked.
      const flag = sessionStorage.getItem(SAVED_FLAG);
      if (flag === null) return;
      sessionStorage.removeItem(SAVED_FLAG);
      // eslint-disable-next-line react-hooks/set-state-in-effect -- read the after-save flag on mount
      setWeek(Number(flag) || 0);
      setSaved(true);
    } catch {}
  }, []);

  const now = new Date();
  const today = localDateKey(now);
  const monday = startOfWeek(now, { weekStartsOn: 1 });
  const daysOf = (w: number) => Array.from({ length: 7 }, (_, i) => addDays(monday, w * 7 + i));
  const days = daysOf(week);

  const live = new Map<string, SelfOrderMeal>();
  for (const m of meals) if (m.status !== "CANCELLED") live.set(slotKey(new Date(m.date), m.mealType), m);

  /** Can a new meal still be ordered for this slot? */
  const canAdd = (d: Date, type: MealType) => !live.has(slotKey(d, type)) && canBookSlot({ date: d, mealType: type }, now).ok;
  /** Can this booked online meal still be dropped? */
  const canDrop = (m: SelfOrderMeal) => m.selfOrder && canCancelSession({ date: new Date(m.date), mealType: m.mealType, status: m.status }, now).ok;

  /** The week as it will be once saved: what the student will eat and pay. */
  function weekTotal(w: number) {
    let count = 0;
    let amount = 0;
    for (const d of daysOf(w)) {
      for (const { type } of MEALS) {
        const key = slotKey(d, type);
        const booked = live.get(key);
        if (booked?.selfOrder && !drops.includes(key)) {
          count++;
          amount += booked.price;
        } else if (adds[key] !== undefined) {
          count++;
          amount += adds[key];
        }
      }
    }
    return { count, amount };
  }
  const total = weekTotal(week);

  const addKeys = Object.keys(adds).sort();
  const dropKeys = [...drops].sort();
  const changes = addKeys.length + dropKeys.length;
  const addAmount = addKeys.reduce((sum, k) => sum + adds[k], 0);
  const dropAmount = dropKeys.reduce((sum, k) => sum + (live.get(k)?.price ?? 0), 0);

  const touch = () => {
    setError(null);
    setSaved(false);
  };

  function tap(d: Date, type: MealType) {
    touch();
    const key = slotKey(d, type);
    const booked = live.get(key);
    if (booked) {
      setDrops((prev) => (prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]));
      return;
    }
    setAdds((prev) => {
      const next = { ...prev };
      // Tapping a chosen meal again takes it out; with the other price chosen it changes its price instead.
      if (next[key] === price) delete next[key];
      else next[key] = price;
      return next;
    });
  }

  /** Quick choice: every meal of the week that matches and can still be ordered. */
  function pickMany(types: MealType[], weekdaysOnly = false) {
    touch();
    setAdds((prev) => {
      const next = { ...prev };
      for (const d of days) {
        if (weekdaysOnly && (d.getDay() === 0 || d.getDay() === 6)) continue;
        for (const type of types) if (canAdd(d, type)) next[slotKey(d, type)] = price;
      }
      return next;
    });
  }

  /** The same meals as the week before (booked or just chosen), for the days that can still be ordered. */
  function copyLastWeek() {
    touch();
    setAdds((prev) => {
      const next = { ...prev };
      for (const d of days) {
        for (const { type } of MEALS) {
          const before = slotKey(addDays(d, -7), type);
          const booked = live.get(before);
          const was = booked?.selfOrder && !drops.includes(before) ? booked.price : prev[before];
          if (was !== undefined && canAdd(d, type)) next[slotKey(d, type)] = was;
        }
      }
      return next;
    });
  }

  function clearWeek() {
    touch();
    const keys = new Set(days.flatMap((d) => MEALS.map((m) => slotKey(d, m.type))));
    setAdds((prev) => Object.fromEntries(Object.entries(prev).filter(([k]) => !keys.has(k))));
    setDrops((prev) => prev.filter((k) => !keys.has(k)));
  }

  async function save() {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/student/self-order", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          add: addKeys.map((k) => ({ date: k.split("|")[0], mealType: keyMeal(k), price: adds[k] })),
          remove: dropKeys.flatMap((k) => (live.get(k) ? [live.get(k)!.id] : [])),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error ?? "Không lưu được.");
        setBusy(false);
        setReviewing(false);
        return;
      }
      try {
        sessionStorage.setItem(SAVED_FLAG, String(week));
      } catch {}
      window.location.reload();
    } catch {
      setError("Không kết nối được máy chủ, thử lại.");
      setBusy(false);
      setReviewing(false);
    }
  }

  const chip =
    "whitespace-nowrap rounded-full border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-600 transition hover:border-red-300 hover:bg-red-50 hover:text-red-700 active:scale-95";
  const line = (k: string) => `${WEEKDAY[keyDate(k).getDay()]} ${dayMonth(keyDate(k))} · Bữa ${keyMeal(k) === "LUNCH" ? "trưa" : "tối"}`;

  return (
    <section className="rounded-3xl border border-red-100 bg-white shadow-sm animate-rise-in">
      <div className="rounded-t-3xl bg-gradient-to-r from-red-600 to-red-500 px-4 py-4 text-white sm:px-5">
        <h2 className="text-lg font-bold">🍱 Đặt suất ăn theo tuần</h2>
        <p className="mt-0.5 text-xs text-red-100">
          Chốt trong ngày: bữa trưa trước 9h00, bữa tối trước 15h00. Hủy đúng giờ không tính tiền. Căng tin thu tiền sau theo báo cáo.
        </p>
        <div className="mt-3 grid gap-1 rounded-2xl bg-white/15 p-1" style={{ gridTemplateColumns: `repeat(${SELF_ORDER_WEEKS}, 1fr)` }}>
          {Array.from({ length: SELF_ORDER_WEEKS }, (_, w) => {
            const range = daysOf(w);
            const count = weekTotal(w).count;
            return (
              <button
                key={w}
                type="button"
                onClick={() => setWeek(w)}
                aria-pressed={week === w}
                className={`rounded-xl px-1 py-2 text-center leading-tight transition ${week === w ? "bg-white text-red-700 shadow" : "text-white hover:bg-white/15"}`}
              >
                <span className="block text-sm font-bold">{WEEK_NAME[w] ?? `Tuần +${w}`}</span>
                <span className="block text-[11px] opacity-80">
                  {dayMonth(range[0])} – {dayMonth(range[6])}
                </span>
                <span className="mt-0.5 block text-[11px] font-semibold">{count > 0 ? `${count} bữa` : "Chưa đặt"}</span>
              </button>
            );
          })}
        </div>
      </div>

      <div className="space-y-4 p-3 sm:p-5">
        {saved && <p className="rounded-2xl bg-green-50 px-4 py-2.5 text-sm font-medium text-green-800 animate-pop-in">✓ Đã lưu đơn đặt suất của bạn.</p>}

        <div>
          <p className="mb-2 text-sm font-semibold text-slate-700">1. Chọn mức suất</p>
          <div className="grid grid-cols-2 gap-2 sm:max-w-md">
            {SELF_ORDER_PRICES.map((p) => (
              <button
                key={p}
                type="button"
                onClick={() => setPrice(p)}
                aria-pressed={price === p}
                className={`flex items-center justify-between rounded-2xl border-2 px-4 py-3 text-left transition ${
                  price === p ? "border-red-600 bg-red-50" : "border-slate-200 bg-white hover:border-red-300"
                }`}
              >
                <span>
                  <span className="block text-xs text-slate-500">Suất</span>
                  <span className={`block text-lg font-bold ${price === p ? "text-red-700" : "text-slate-700"}`}>{money(p)}</span>
                </span>
                <span
                  className={`flex h-5 w-5 items-center justify-center rounded-full border-2 text-[11px] ${
                    price === p ? "border-red-600 bg-red-600 text-white" : "border-slate-300 text-transparent"
                  }`}
                >
                  ✓
                </span>
              </button>
            ))}
          </div>
        </div>

        <div>
          <p className="mb-2 text-sm font-semibold text-slate-700">2. Chọn bữa trong tuần</p>
          <div className="no-scrollbar mb-3 flex gap-2 overflow-x-auto pb-1">
            <button type="button" className={chip} onClick={() => pickMany(["LUNCH"], true)}>
              Trưa thứ 2 – 6
            </button>
            <button type="button" className={chip} onClick={() => pickMany(["LUNCH"])}>
              Trưa cả tuần
            </button>
            <button type="button" className={chip} onClick={() => pickMany(["DINNER"])}>
              Tối cả tuần
            </button>
            <button type="button" className={chip} onClick={() => pickMany(["LUNCH", "DINNER"])}>
              Cả ngày, cả tuần
            </button>
            {week > 0 && (
              <button type="button" className={chip} onClick={copyLastWeek}>
                ⟲ Giống tuần trước
              </button>
            )}
            <button type="button" className={`${chip} text-slate-400`} onClick={clearWeek}>
              Bỏ thay đổi tuần này
            </button>
          </div>

          <ul className="grid gap-2 lg:grid-cols-7">
            {days.map((d) => {
              const dayKey = localDateKey(d);
              const isToday = dayKey === today;
              const past = dayKey < today;
              return (
                <li
                  key={dayKey}
                  className={`flex items-stretch gap-2 rounded-2xl border p-2 lg:flex-col ${
                    isToday ? "border-red-300 bg-red-50/40" : "border-slate-200"
                  } ${past ? "opacity-50" : ""}`}
                >
                  <div className="flex w-20 flex-shrink-0 flex-col justify-center leading-tight lg:w-auto lg:items-center lg:py-1">
                    <span className="text-sm font-bold text-slate-700">{WEEKDAY[d.getDay()]}</span>
                    <span className="text-xs text-slate-400">{dayMonth(d)}</span>
                    {isToday && <span className="mt-0.5 w-fit rounded-full bg-red-600 px-1.5 text-[10px] font-semibold text-white">Hôm nay</span>}
                  </div>
                  {MEALS.map(({ type, label, icon, cutoff }) => {
                    const key = slotKey(d, type);
                    const booked = live.get(key);
                    const chosen = adds[key];
                    const dropping = drops.includes(key);
                    const open = booked ? canDrop(booked) : canAdd(d, type);
                    const state = booked
                      ? !booked.selfOrder
                        ? "package"
                        : dropping
                          ? "dropping"
                          : "booked"
                      : chosen !== undefined
                        ? "chosen"
                        : open
                          ? "free"
                          : "closed";
                    const text = {
                      package: "Theo gói",
                      dropping: "Sẽ hủy",
                      booked: `Đã đặt ${shortMoney(booked?.price ?? 0)}`,
                      chosen: `Chọn ${shortMoney(chosen ?? 0)}`,
                      free: "+ Thêm",
                      closed: past ? "Đã qua" : `Hết giờ ${cutoff}`,
                    }[state];
                    const style = {
                      package: "bg-sky-50 text-sky-700 ring-1 ring-sky-200",
                      dropping: "bg-amber-50 text-amber-800 ring-2 ring-dashed ring-amber-400 line-through",
                      booked: "bg-green-600 text-white shadow-sm",
                      chosen: "bg-red-600 text-white shadow-md ring-2 ring-red-300",
                      free: "border border-dashed border-slate-300 bg-white text-slate-500 hover:border-red-400 hover:text-red-700",
                      closed: "bg-slate-50 text-slate-300",
                    }[state];
                    return (
                      <button
                        key={type}
                        type="button"
                        disabled={!open || busy}
                        onClick={() => tap(d, type)}
                        aria-pressed={state === "booked" || state === "chosen"}
                        aria-label={`${line(key)}: ${text}`}
                        className={`flex min-h-16 flex-1 flex-col items-center justify-center rounded-xl px-1 py-2 text-center transition active:scale-95 disabled:cursor-not-allowed disabled:active:scale-100 ${style}`}
                      >
                        <span className="text-xs font-semibold">
                          <span aria-hidden>{icon}</span> {label}
                        </span>
                        <span className="mt-0.5 text-[11px] font-medium">{text}</span>
                      </button>
                    );
                  })}
                </li>
              );
            })}
          </ul>

          <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-slate-500">
            {[
              ["bg-green-600", "Đã đặt (chạm để hủy)"],
              ["bg-red-600", "Đang chọn, chưa lưu"],
              ["bg-amber-300", "Sẽ hủy"],
              ["bg-sky-200", "Theo gói ở căng tin"],
            ].map(([color, label]) => (
              <span key={label} className="flex items-center gap-1.5">
                <span className={`h-2.5 w-2.5 rounded-full ${color}`} />
                {label}
              </span>
            ))}
          </div>
        </div>

        {error && <p className="rounded-2xl bg-red-50 px-4 py-2.5 text-sm text-red-600">{error}</p>}

        <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-slate-50 px-4 py-3">
          <p className="text-sm text-slate-600">
            {WEEK_NAME[week] ?? "Tuần đã chọn"}
            {changes > 0 ? " (sau khi lưu)" : ""}: <b>{total.count}</b> bữa
          </p>
          <p className="text-lg font-bold text-red-700">{money(total.amount)}</p>
        </div>
      </div>

      {/* The basket: follows the screen while there is something to confirm. Portal: a transformed ancestor would anchor "fixed". */}
      {changes > 0 &&
        createPortal(
          <div className="fixed inset-x-0 bottom-0 z-40 px-3 pb-3 animate-rise-in">
            <div className="mx-auto flex max-w-2xl items-center gap-3 rounded-3xl border border-red-200 bg-white p-3 shadow-2xl">
              <div className="min-w-0 flex-1 pl-2 leading-tight">
                <p className="text-sm font-semibold text-slate-800">
                  {addKeys.length > 0 && `Thêm ${addKeys.length} bữa`}
                  {addKeys.length > 0 && dropKeys.length > 0 && " · "}
                  {dropKeys.length > 0 && `Hủy ${dropKeys.length} bữa`}
                </p>
                <p className="text-xs text-slate-500">
                  {addAmount > 0 && <b className="text-red-700">+{money(addAmount)}</b>}
                  {addAmount > 0 && dropAmount > 0 && " "}
                  {dropAmount > 0 && <b className="text-amber-700">−{money(dropAmount)}</b>}
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setAdds({});
                  setDrops([]);
                }}
                className="rounded-full px-3 py-2 text-sm text-slate-500 hover:bg-slate-100"
              >
                Bỏ
              </button>
              <button
                type="button"
                onClick={() => setReviewing(true)}
                className="whitespace-nowrap rounded-full bg-red-600 px-5 py-2.5 text-sm font-semibold text-white shadow hover:bg-red-700"
              >
                Xem đơn →
              </button>
            </div>
          </div>,
          document.body,
        )}

      {reviewing &&
        createPortal(
          <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 sm:items-center sm:p-3" role="dialog" aria-modal="true" aria-label="Xác nhận đơn đặt suất">
            <div className="flex max-h-[88vh] w-full max-w-md flex-col overflow-hidden rounded-t-3xl bg-white shadow-2xl animate-pop-in sm:rounded-3xl">
              <div className="border-b border-slate-100 px-5 py-4">
                <h3 className="text-base font-bold text-slate-800">Xác nhận đơn đặt suất</h3>
              </div>
              <div className="space-y-4 overflow-y-auto px-5 py-3 text-sm">
                {addKeys.length > 0 && (
                  <div>
                    <p className="mb-1 font-semibold text-green-700">Đặt thêm ({addKeys.length})</p>
                    <ul className="divide-y divide-slate-100">
                      {addKeys.map((k) => (
                        <li key={k} className="flex justify-between py-1.5">
                          <span>{line(k)}</span>
                          <span className="font-semibold">{money(adds[k])}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
                {dropKeys.length > 0 && (
                  <div>
                    <p className="mb-1 font-semibold text-amber-700">Hủy ({dropKeys.length})</p>
                    <ul className="divide-y divide-slate-100">
                      {dropKeys.map((k) => (
                        <li key={k} className="flex justify-between py-1.5 text-slate-500">
                          <span>{line(k)}</span>
                          <span>−{money(live.get(k)?.price ?? 0)}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
              <div className="border-t border-slate-100 px-5 py-4">
                <p className="mb-3 flex justify-between text-sm">
                  <span className="text-slate-600">Tiền thay đổi</span>
                  <b className="text-lg text-red-700">
                    {addAmount - dropAmount < 0 ? "−" : "+"}
                    {money(Math.abs(addAmount - dropAmount))}
                  </b>
                </p>
                <div className="flex gap-2">
                  <button type="button" onClick={() => setReviewing(false)} disabled={busy} className="flex-1 rounded-full border border-slate-300 py-3 text-sm font-semibold text-slate-600">
                    Sửa lại
                  </button>
                  <button type="button" onClick={save} disabled={busy} className="flex-[2] rounded-full bg-red-600 py-3 text-sm font-semibold text-white shadow hover:bg-red-700 disabled:opacity-60">
                    {busy ? "Đang lưu..." : "Xác nhận đặt"}
                  </button>
                </div>
              </div>
            </div>
          </div>,
          document.body,
        )}
    </section>
  );
}
