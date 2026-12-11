"use client";

import Hint from "@/components/Hint";
import { useState } from "react";
import { parseDelimited, readXlsx, type Sheet } from "@/lib/read-sheet";
import { FIELD_LABEL, guessColumns, isWorkStudy, matchMajor, matchYear, type Columns, type Field, type ImportRow } from "@/lib/student-import";
import { classLevelsFor, MAJORS } from "@/lib/student-info";

/** One sheet of the file with the choices made for it. */
type Part = Sheet & {
  use: boolean;
  /** Line number (from 0) of the column titles. */
  header: number;
  columns: Columns;
  /** Used for the lines that have no major / class of their own. */
  major: string;
  className: string;
  /** A work-and-study list: its students may order meals online. */
  online: boolean;
};

type Result = {
  applied: boolean;
  summary: { create: number; update: number; same: number; error: number; ordered: number; samePhone: number };
  rows: {
    source: string;
    name: string;
    code: string;
    phone: string;
    orderCode: number | null;
    action: "create" | "update" | "same" | "error";
    note: string;
    added: string[];
    /** Has registered meals at the canteen before. */
    ordered: boolean;
    /** Recognised as an account already in the system by this. */
    matchedBy: "phone" | "code" | null;
  }[];
};

const FIELDS: Field[] = ["code", "name", "familyName", "givenName", "phone", "className", "major"];
const ADDED_LABEL: Record<string, string> = { selfOrder: "quyền đăng ký ăn online", name: "tên mới", role: "vai trò sinh viên", staffCode: "mã SV", phone: "SĐT", major: "ngành", className: "năm học", classCode: "lớp", orderCode: "mã căn tin" };
const matchLabel = (r: Result["rows"][number]) => (r.matchedBy === "phone" ? "Trùng SĐT" : r.matchedBy === "code" ? "Trùng mã SV" : "");
const orderedLabel = (r: Result["rows"][number]) => (r.action === "error" ? "" : r.ordered ? "Đã từng đặt ăn" : "Chưa từng đặt ăn");
const ACTION: Record<Result["rows"][number]["action"], { label: string; style: string }> = {
  create: { label: "Tạo mới", style: "bg-green-50 text-green-700" },
  update: { label: "Bổ sung", style: "bg-blue-50 text-blue-700" },
  same: { label: "Đã có đủ", style: "bg-slate-100 text-slate-500" },
  error: { label: "Lỗi", style: "bg-red-50 text-red-700" },
};
const select = "rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs outline-none focus:border-red-500";

function partOf(sheet: Sheet): Part {
  const { header, columns } = guessColumns(sheet.rows);
  // Class lists often name the sheet or the title after the class ("Y2 Điều dưỡng").
  const title = [sheet.name, ...sheet.rows.slice(0, Math.max(header, 0)).map((r) => r.join(" "))].join(" ");
  const major = matchMajor(title);
  const year = matchYear(title);
  // "Vừa làm vừa học" shows in the sheet's name or title, or in a column such as "Hệ đào tạo".
  const marked = sheet.rows.slice(header + 1).filter((r) => r.some((c) => isWorkStudy(c))).length;
  const online = isWorkStudy(title) || marked > (sheet.rows.length - header - 1) / 2;
  return { ...sheet, use: header >= 0, header, columns, major, className: major && classLevelsFor(major).includes(year) ? year : "", online };
}

function rowsOf(parts: Part[]): ImportRow[] {
  return parts
    .filter((p) => p.use && p.header >= 0)
    .flatMap((p) =>
      p.rows.slice(p.header + 1).flatMap((cells, i) => {
        const get = (f: Field) => (p.columns[f] === undefined ? "" : (cells[p.columns[f]!] ?? "").trim());
        const name = get("name") || [get("familyName"), get("givenName")].filter(Boolean).join(" ");
        const code = get("code");
        const phone = get("phone");
        // Lines with no code and no phone and a lone word are footers ("Tổng cộng", signatures).
        if (!code && !phone && (!name || !/\s/.test(name) || get("name") === "")) return [];
        return [
          {
            source: `${p.name} dòng ${p.header + i + 2}`,
            name,
            code,
            phone,
            major: get("major") || p.major,
            className: get("className"),
            year: p.className,
            online: p.online || cells.some((c) => isWorkStudy(c)),
          },
        ];
      }),
    );
}

function download(result: Result) {
  const quote = (v: string | number | null) => `"${String(v ?? "").replace(/"/g, '""')}"`;
  const lines = [
    ["Mã căn tin", "Họ và tên", "Mã sinh viên", "Số điện thoại", "Kết quả", "Đối chiếu", "Căng tin", "Ghi chú", "Dòng trong file"].map(quote).join(","),
    ...result.rows.map((r) => [r.orderCode, r.name, r.code, r.phone, ACTION[r.action].label, matchLabel(r), orderedLabel(r), r.note, r.source].map(quote).join(",")),
  ];
  const url = URL.createObjectURL(new Blob(["﻿" + lines.join("\r\n")], { type: "text/csv;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = "ket-qua-nhap-sinh-vien.csv";
  a.click();
  URL.revokeObjectURL(url);
}

/** Admin: creates the accounts of whole classes from an Excel file or cells pasted from Excel. */
export default function StudentImport({ onDone }: { onDone?: () => void }) {
  const [open, setOpen] = useState(false);
  const [parts, setParts] = useState<Part[]>([]);
  const [pasted, setPasted] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<Result | null>(null);
  const [onlyProblems, setOnlyProblems] = useState(false);

  function show(sheets: Sheet[]) {
    const next = sheets.map(partOf);
    setParts(next);
    setResult(null);
    setError(next.length === 0 ? "Không thấy dữ liệu nào." : null);
  }

  async function pickFile(file: File | undefined) {
    if (!file) return;
    setError(null);
    try {
      if (/\.xlsx$/i.test(file.name)) show(await readXlsx(await file.arrayBuffer()));
      else if (/\.(csv|txt|tsv)$/i.test(file.name)) show([{ name: file.name.replace(/\.[^.]+$/, ""), rows: parseDelimited(await file.text()) }]);
      else setError("Chỉ đọc được file .xlsx hoặc .csv (file .xls cũ: mở bằng Excel rồi lưu thành .xlsx).");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Không đọc được file.");
    }
  }

  function change(index: number, patch: Partial<Part>) {
    setParts((prev) => prev.map((p, i) => (i === index ? { ...p, ...patch } : p)));
    setResult(null);
  }

  const rows = rowsOf(parts);

  async function run(apply: boolean) {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/admin/students-import", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ rows, apply }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error ?? "Không thực hiện được.");
        return;
      }
      setResult(data);
      if (apply) onDone?.();
    } catch {
      setError("Không kết nối được máy chủ, thử lại.");
    } finally {
      setBusy(false);
    }
  }

  const shown = (result?.rows ?? []).filter((r) => !onlyProblems || r.action === "error" || r.note);
  const todo = result ? result.summary.create + result.summary.update : 0;

  return (
    <section>
      <div className="flex items-center gap-2">
      <button onClick={() => setOpen((v) => !v)} className="text-sm font-semibold text-slate-700 hover:text-red-700">
        {open ? "▾" : "▸"} Nhập danh sách sinh viên
      </button>
        <Hint>
          <ul className="list-disc space-y-1 pl-5">
            <li>
              File cần dòng tiêu đề có <b>Họ và tên</b> và ít nhất một trong hai cột <b>Mã sinh viên</b>, <b>Số điện thoại</b> (thêm Lớp, Ngành
              nếu có).
            </li>
            <li>
              Sinh viên mới đăng nhập bằng <b>mã sinh viên hoặc số điện thoại</b>, mật khẩu <b>123</b>.
            </li>
            <li>
              Rà soát theo <b>số điện thoại</b> trước (không trùng số nào thì mới xét mã sinh viên). Người đã có trong hệ thống <b>lấy họ tên theo
              danh sách</b>, được bổ sung thông tin còn thiếu, giữ nguyên mật khẩu và suất ăn.
            </li>
            <li>
              <b>Mã định danh căn tin</b> cấp tiếp theo thứ tự các dòng trong file (người đã có mã thì giữ mã cũ).
            </li>
          </ul>
        </Hint>
      </div>
      {open && (
        <div className="mt-2 space-y-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm animate-rise-in">
          <div className="flex flex-wrap items-center gap-3">
            <input
              type="file"
              accept=".xlsx,.csv,.tsv,.txt"
              onChange={(e) => pickFile(e.target.files?.[0])}
              className="text-sm file:mr-3 file:rounded-lg file:border-0 file:bg-red-600 file:px-3 file:py-1.5 file:text-sm file:font-semibold file:text-white"
            />
            <span className="text-xs text-slate-400">hoặc dán các ô copy từ Excel (cả dòng tiêu đề) vào đây:</span>
          </div>
          <textarea
            value={pasted}
            onChange={(e) => {
              setPasted(e.target.value);
              if (e.target.value.trim()) show([{ name: "Dán", rows: parseDelimited(e.target.value) }]);
            }}
            rows={3}
            placeholder={"Mã sinh viên\tHọ và tên\tSố điện thoại\tLớp"}
            className="w-full rounded-lg border border-slate-300 p-2 font-mono text-xs outline-none focus:border-red-500 focus:ring-2 focus:ring-red-100"
          />

          {parts.map((p, i) => (
            <div key={`${p.name}-${i}`} className={`rounded-xl border p-3 ${p.use ? "border-red-200 bg-red-50/40" : "border-slate-200 bg-slate-50"}`}>
              <label className="flex items-center gap-2 text-sm font-semibold text-slate-700">
                <input type="checkbox" checked={p.use} disabled={p.header < 0} onChange={(e) => change(i, { use: e.target.checked })} className="h-4 w-4 accent-red-600" />
                {p.name}
                <span className="font-normal text-slate-400">
                  {p.header < 0 ? "không thấy dòng tiêu đề, bỏ qua" : `${rowsOf([{ ...p, use: true }]).length} dòng`}
                </span>
              </label>
              {p.use && p.header >= 0 && (
                <div className="mt-2 flex flex-wrap gap-x-4 gap-y-2">
                  {FIELDS.map((f) => (
                    <label key={f} className="text-[11px] font-medium text-slate-500">
                      {FIELD_LABEL[f]}
                      <select
                        value={p.columns[f] ?? ""}
                        onChange={(e) => {
                          const columns = { ...p.columns };
                          if (e.target.value === "") delete columns[f];
                          else columns[f] = Number(e.target.value);
                          change(i, { columns });
                        }}
                        className={`${select} mt-0.5 block max-w-40`}
                      >
                        <option value="">(không có)</option>
                        {p.rows[p.header].map((title, c) => (
                          <option key={c} value={c}>
                            Cột {c + 1}: {title || "(trống)"}
                          </option>
                        ))}
                      </select>
                    </label>
                  ))}
                  <label className="text-[11px] font-medium text-slate-500">
                    Ngành cho cả danh sách
                    <select value={p.major} onChange={(e) => change(i, { major: e.target.value, className: "" })} className={`${select} mt-0.5 block`}>
                      <option value="">(theo file)</option>
                      {MAJORS.map((m) => (
                        <option key={m} value={m}>
                          {m}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="text-[11px] font-medium text-slate-500">
                    Năm học cho cả danh sách
                    <select value={p.className} onChange={(e) => change(i, { className: e.target.value })} className={`${select} mt-0.5 block`}>
                      <option value="">(theo file)</option>
                      {classLevelsFor(p.major).map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
              )}
              {p.use && p.header >= 0 && (
                <label className="mt-2 flex items-center gap-2 text-xs font-medium text-slate-700">
                  <input type="checkbox" checked={p.online} onChange={(e) => change(i, { online: e.target.checked })} className="h-4 w-4 accent-red-600" />
                  Danh sách <b>vừa làm vừa học</b>: sinh viên được tự đăng ký suất ăn online (không qua căng tin)
                </label>
              )}
            </div>
          ))}

          {error && <p className="text-sm text-red-600">{error}</p>}

          {rows.length > 0 && (
            <div className="flex flex-wrap items-center gap-2">
              <button
                onClick={() => run(false)}
                disabled={busy}
                className="rounded-lg border border-red-300 px-4 py-1.5 text-sm font-semibold text-red-700 hover:bg-red-50 disabled:opacity-50"
              >
                {busy ? "Đang kiểm tra..." : `Xem trước ${rows.length} dòng`}
              </button>
              <button
                onClick={() => run(true)}
                disabled={busy || !result || result.applied || todo === 0}
                className="rounded-lg bg-red-600 px-4 py-1.5 text-sm font-semibold text-white hover:bg-red-700 disabled:opacity-50"
              >
                {result && !result.applied ? `Nhập: tạo ${result.summary.create}, bổ sung ${result.summary.update}` : "Nhập vào hệ thống"}
              </button>
            </div>
          )}

          {result && (
            <div className="space-y-2">
              <p className={`rounded-lg px-3 py-2 text-sm ${result.applied ? "bg-green-50 text-green-800" : "bg-amber-50 text-amber-900"}`}>
                {result.applied ? "Đã nhập xong: " : "Xem trước (chưa lưu gì): "}
                tạo mới <b>{result.summary.create}</b>, bổ sung <b>{result.summary.update}</b>, đã có đủ <b>{result.summary.same}</b>, lỗi{" "}
                <b>{result.summary.error}</b>
                {result.summary.error > 0 && " (dòng lỗi bị bỏ qua, sửa trong file rồi nhập lại)"}. Trong đó <b>{result.summary.ordered}</b> người đã
                từng đặt ăn ở căng tin, <b>{result.summary.samePhone}</b> người trùng số điện thoại với tài khoản có sẵn.
              </p>
              <div className="flex flex-wrap items-center gap-3 text-xs">
                <label className="flex items-center gap-1.5 text-slate-600">
                  <input type="checkbox" checked={onlyProblems} onChange={(e) => setOnlyProblems(e.target.checked)} className="accent-red-600" />
                  Chỉ xem dòng lỗi và dòng có ghi chú
                </label>
                <button onClick={() => download(result)} className="font-semibold text-red-700 underline">
                  Tải kết quả (CSV, có mã căn tin)
                </button>
              </div>
              <div className="max-h-96 overflow-auto rounded-lg border border-slate-200">
                <table className="min-w-full text-xs">
                  <thead className="sticky top-0 bg-slate-50 text-left text-slate-500">
                    <tr>
                      {["Mã căn tin", "Họ và tên", "Mã SV", "Số điện thoại", "Kết quả", "Đối chiếu", "Căng tin", "Ghi chú"].map((h) => (
                        <th key={h} className="px-2 py-1.5 font-medium">
                          {h}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {shown.slice(0, 500).map((r) => (
                      <tr key={r.source} className="border-t border-slate-100">
                        <td className="px-2 py-1 font-semibold">{r.orderCode ?? ""}</td>
                        <td className="px-2 py-1">{r.name}</td>
                        <td className="px-2 py-1 font-mono">{r.code}</td>
                        <td className="px-2 py-1 font-mono">{r.phone}</td>
                        <td className="px-2 py-1">
                          <span className={`whitespace-nowrap rounded-full px-2 py-0.5 ${ACTION[r.action].style}`}>{ACTION[r.action].label}</span>
                        </td>
                        <td className="whitespace-nowrap px-2 py-1 text-slate-600">{matchLabel(r)}</td>
                        <td className={`whitespace-nowrap px-2 py-1 ${r.ordered ? "font-semibold text-green-700" : "text-slate-400"}`}>{orderedLabel(r)}</td>
                        <td className="px-2 py-1 text-slate-500">
                          {r.added.length > 0 && `Cập nhật ${r.added.map((a) => ADDED_LABEL[a] ?? a).join(", ")}. `}
                          {r.note}
                          {r.action === "error" && ` (${r.source})`}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {shown.length > 500 && <p className="text-xs text-slate-400">Hiện 500 dòng đầu; tải CSV để xem đủ.</p>}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
