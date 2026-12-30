"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import PageHeader from "@/components/PageHeader";
import type { DayRecord, Report } from "@/lib/health";

const REFRESH_MS = 5 * 60 * 1000;
const timeFmt = new Intl.DateTimeFormat("vi-VN", { hour: "2-digit", minute: "2-digit", second: "2-digit" });
const dayFmt = new Intl.DateTimeFormat("vi-VN", { weekday: "short", day: "2-digit", month: "2-digit" });

/** The "Cảnh báo" page: what is unusual right now, refreshed by itself, and how the last days went. */
export default function AlertsView({ initial, history: initialHistory }: { initial: Report; history: DayRecord[] }) {
  const router = useRouter();
  const [report, setReport] = useState(initial);
  const [history, setHistory] = useState(initialHistory);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [showFine, setShowFine] = useState(false);

  const load = useCallback(async (fresh: boolean) => {
    setBusy(true);
    try {
      const res = await fetch(`/api/admin/health${fresh ? "?fresh=1" : ""}`, { cache: "no-store" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error ?? "Không kiểm tra được.");
        return;
      }
      setReport(data.report);
      setHistory(data.history);
      setError(null);
      router.refresh();
    } catch {
      setError("Không kết nối được máy chủ.");
    } finally {
      setBusy(false);
    }
  }, [router]);

  // Refreshes by itself while the page is open.
  useEffect(() => {
    const t = setInterval(() => load(false), REFRESH_MS);
    return () => clearInterval(t);
  }, [load]);

  const alerts = report.problems.filter((p) => p.severity === "alert");
  const notices = report.problems.filter((p) => p.severity === "notice");
  const good = alerts.length === 0;
  const worst = Math.max(1, ...history.map((h) => h.alerts));

  const card = (p: Report["problems"][number]) => (
    <li key={p.key} className={`rounded-2xl border bg-white p-4 shadow-sm ${p.severity === "alert" ? "border-red-200" : "border-amber-200"}`}>
      <button type="button" onClick={() => setOpen(open === p.key ? null : p.key)} className="flex w-full items-start gap-3 text-left" aria-expanded={open === p.key}>
        <span className={`mt-0.5 flex h-7 min-w-7 items-center justify-center rounded-full px-2 text-xs font-bold text-white ${p.severity === "alert" ? "bg-red-600" : "bg-amber-500"}`}>{p.count}</span>
        <span className="flex-1">
          <span className="block text-sm font-semibold text-slate-800">{p.title}</span>
          <span className="block text-xs text-slate-400">{p.section}</span>
        </span>
        <span className="text-slate-400">{open === p.key ? "▾" : "▸"}</span>
      </button>
      {open === p.key && (
        <div className="mt-3 space-y-2 border-t border-slate-100 pt-3 text-sm animate-rise-in">
          <p className="rounded-lg bg-slate-50 px-3 py-2 text-slate-600">
            <b>Cách xử lý:</b> {p.hint}
          </p>
          <ul className="space-y-1 text-slate-700">
            {p.samples.map((s, i) => (
              <li key={i} className="rounded-lg bg-slate-50/60 px-3 py-1.5 text-xs">
                {s}
              </li>
            ))}
          </ul>
          {p.count > p.samples.length && <p className="text-xs text-slate-400">... và {p.count - p.samples.length} mục nữa</p>}
        </div>
      )}
    </li>
  );

  return (
    <div className="space-y-6">
      <PageHeader title="Cảnh báo" note="Hệ thống tự rà soát dữ liệu: tài khoản, suất ăn, đặt sân và đăng nhập. Chỉ tính các buổi ăn trong 30 ngày gần đây và sắp tới." />

      <div className={`flex flex-wrap items-center justify-between gap-3 rounded-3xl p-5 text-white shadow-lg ${good ? "bg-gradient-to-r from-emerald-600 to-emerald-500" : "bg-gradient-to-r from-red-600 to-orange-500"}`}>
        <div>
          <p className="text-lg font-bold">{good ? "✓ Mọi thứ bình thường" : `⚠ ${alerts.length} cảnh báo cần xem`}</p>
          <p className="text-xs opacity-90">
            Kiểm tra lúc {timeFmt.format(new Date(report.at))} · {report.checked} mục kiểm tra, {report.fine.length} mục tốt
            {notices.length > 0 ? `, ${notices.length} lưu ý` : ""} · tự cập nhật mỗi 5 phút
          </p>
        </div>
        <button type="button" onClick={() => load(true)} disabled={busy} className="rounded-full bg-white/20 px-4 py-2 text-sm font-semibold backdrop-blur hover:bg-white/30 disabled:opacity-60">
          {busy ? "Đang kiểm tra..." : "Kiểm tra lại ngay"}
        </button>
      </div>
      {error && <p className="rounded-xl bg-red-50 px-4 py-2 text-sm text-red-600">{error}</p>}

      {alerts.length > 0 && (
        <section>
          <h2 className="mb-2 text-sm font-semibold text-slate-700">Cần xử lý ({alerts.length})</h2>
          <ul className="grid gap-2 lg:grid-cols-2">{alerts.map(card)}</ul>
        </section>
      )}
      {notices.length > 0 && (
        <section>
          <h2 className="mb-2 text-sm font-semibold text-slate-700">Lưu ý ({notices.length})</h2>
          <ul className="grid gap-2 lg:grid-cols-2">{notices.map(card)}</ul>
        </section>
      )}

      <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {report.facts.map((f) => (
          <div key={f.label} className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
            <p className="text-xs text-slate-400">{f.label}</p>
            <p className="mt-1 text-sm font-semibold text-slate-800">{f.value}</p>
          </div>
        ))}
      </section>

      <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
        <h2 className="mb-3 text-sm font-semibold text-slate-700">14 ngày gần đây (ghi lại mỗi ngày)</h2>
        {history.length === 0 ? (
          <p className="text-xs text-slate-400">Chưa có bản ghi. Hệ thống sẽ ghi lại từ hôm nay.</p>
        ) : (
          <ul className="flex items-end gap-1.5">
            {[...history].reverse().map((h) => (
              <li key={h.at} className="flex flex-1 flex-col items-center gap-1" title={`${h.alerts} cảnh báo, ${h.notices} lưu ý`}>
                <span className="text-[11px] font-semibold text-slate-600">{h.alerts}</span>
                <span className={`w-full rounded-t ${h.alerts === 0 ? "bg-emerald-400" : "bg-red-500"}`} style={{ height: `${Math.max(4, (h.alerts / worst) * 64)}px` }} />
                <span className="text-[10px] text-slate-400">{dayFmt.format(new Date(h.at)).replace(/^[^,]*,?\s*/, "")}</span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section>
        <button type="button" onClick={() => setShowFine((v) => !v)} className="text-sm font-semibold text-slate-700 hover:text-red-700">
          {showFine ? "▾" : "▸"} Các mục đã kiểm tra và đều tốt ({report.fine.length})
        </button>
        {showFine && (
          <ul className="mt-2 grid gap-1 text-sm text-slate-600 sm:grid-cols-2">
            {report.fine.map((t) => (
              <li key={t} className="flex gap-2">
                <span className="text-emerald-600">✓</span>
                {t}
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
