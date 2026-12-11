"use client";

import Hint from "@/components/Hint";
import PageHeader from "@/components/PageHeader";
import StudentImport from "./StudentImport";
import { useEffect, useState } from "react";
import { foldText } from "@/lib/text";
import type { Role } from "@prisma/client";
import { ASSIGNABLE_ROLES, ROLE_HINT, ROLE_LABEL } from "@/lib/roles";
import { CAPTAIN_KINDS, kindLabel } from "@/lib/court-kinds";

type MatrixRow = { role: Role; services: string[] };

type UserRow = {
  id: string;
  name: string;
  phone: string;
  staffCode: string | null;
  isOfficer: boolean;
  department: string | null;
  autoRegister: boolean;
  role: Role;
  extraRoles: Role[];
  captainSports: string[];
  classCode: string | null;
  selfOrder: boolean;
  active: boolean;
  mustChangePassword: boolean;
  createdAt: string;
};

/** Every role an account holds: the main one, the extra ones, and officer when flagged. */
function rolesOf(u: UserRow): Role[] {
  return Array.from(new Set<Role>([u.role, ...u.extraRoles, ...(u.isOfficer ? (["OFFICER"] as Role[]) : [])]));
}

const SERVICE_COLUMNS: { key: string; label: string }[] = [
  { key: "canteen", label: "Căng tin" },
  { key: "courts", label: "Đặt sân" },
  { key: "costly", label: "Giá vốn" },
  { key: "admin", label: "Quản trị" },
  { key: "transport", label: "Đặt xe, phòng (sắp có)" },
  { key: "dorm", label: "Ký túc xá (sắp có)" },
];

const emptyForm = { name: "", phone: "", staffCode: "", alsoOfficer: false, password: "123", captainSports: [] as string[], role: "SALES" as "CLUB_CAPTAIN" | "INSPECTOR" | "ADMIN" | "MANAGER" | "SALES" | "OFFICER" | "CANTEEN_SUPPORT" | "UNION" | "SERVICE_HEAD" | "COURT_MANAGER" };

export default function AdminUsers({ matrix }: { matrix: MatrixRow[] }) {
  const [users, setUsers] = useState<UserRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [roleFilter, setRoleFilter] = useState<"ALL" | Role>("ALL");
  const [search, setSearch] = useState("");
  const [departmentFilter, setDepartmentFilter] = useState("ALL");
  const [shownCount, setShownCount] = useState(100);

  const [form, setForm] = useState(emptyForm);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [confirmingResetId, setConfirmingResetId] = useState<string | null>(null);

  async function load() {
    setLoading(true);
    try {
      const res = await fetch("/api/admin/users");
      const data = await res.json();
      if (res.ok) setUsers(data.users);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- initial data load on mount
    load();
  }, []);

  async function onCreate(e: React.FormEvent) {
    e.preventDefault();
    setFormError(null);
    setSubmitting(true);
    try {
      const res = await fetch("/api/admin/users", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(form),
      });
      const data = await res.json();
      if (!res.ok) {
        setFormError(data.error ?? "Không thể tạo tài khoản.");
        return;
      }
      setForm(emptyForm);
      load();
    } finally {
      setSubmitting(false);
    }
  }

  /** Returns the error message when the change was refused. */
  async function patchUser(id: string, body: Record<string, unknown>): Promise<string | null> {
    const res = await fetch(`/api/admin/users/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    load();
    if (res.ok) return null;
    const data = await res.json().catch(() => ({}));
    return data.error ?? "Không lưu được.";
  }

  // Ticking the roles of an account ("Phân quyền"): one person may hold several.
  const [rolesOpenId, setRolesOpenId] = useState<string | null>(null);
  const [roleDraft, setRoleDraft] = useState<Role[]>([]);
  const [sportDraft, setSportDraft] = useState<string[]>([]);
  const [roleError, setRoleError] = useState<string | null>(null);
  const [matrixOpen, setMatrixOpen] = useState(false);

  function openRoles(u: UserRow) {
    setRolesOpenId(u.id);
    setRoleDraft(rolesOf(u));
    setSportDraft(u.captainSports);
    setRoleError(null);
    setEditingId(null);
  }

  // Correcting a wrong phone number or staff code (shown under the row when "Sửa đăng nhập" is pressed).
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editPhone, setEditPhone] = useState("");
  const [editCode, setEditCode] = useState("");
  const [editDepartment, setEditDepartment] = useState("");
  const [editError, setEditError] = useState<string | null>(null);
  const [editBusy, setEditBusy] = useState(false);

  function startEdit(u: UserRow) {
    setEditingId(u.id);
    setRolesOpenId(null);
    // An officer without a phone of their own has the code as a placeholder: show the phone blank.
    setEditPhone(u.staffCode && u.phone === u.staffCode ? "" : u.phone);
    setEditCode(u.staffCode ?? "");
    setEditDepartment(u.department ?? "");
    setEditError(null);
  }

  async function saveEdit(u: UserRow) {
    setEditBusy(true);
    setEditError(null);
    try {
      const body: Record<string, string> = { phone: editPhone.trim() };
      body.staffCode = editCode.trim();
      // Anyone who is an officer already can have a department.
      if (u.isOfficer || u.role === "OFFICER") body.department = editDepartment.trim();
      const res = await fetch(`/api/admin/users/${u.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = await res.json();
      if (!res.ok) {
        setEditError(data.error ?? "Không thể lưu.");
        return;
      }
      setEditingId(null);
      load();
    } finally {
      setEditBusy(false);
    }
  }

  const departments = Array.from(new Set(users.map((u) => u.department).filter((d): d is string => !!d))).sort((a, b) =>
    a.localeCompare(b, "vi"),
  );
  // Registering officers' lunches for them (a range of days, no weekly deadline).
  const [regOpen, setRegOpen] = useState(false);
  const [regSearch, setRegSearch] = useState("");
  const [regIds, setRegIds] = useState<string[]>([]);
  const [regFrom, setRegFrom] = useState(() => new Date().toLocaleDateString("sv"));
  const [regTo, setRegTo] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() + ((5 - d.getDay() + 7) % 7)); // this Friday
    return d.toLocaleDateString("sv");
  });
  const [regBusy, setRegBusy] = useState(false);
  const [regMessage, setRegMessage] = useState<string | null>(null);
  const [regError, setRegError] = useState<string | null>(null);

  async function submitRegister() {
    setRegBusy(true);
    setRegMessage(null);
    setRegError(null);
    try {
      const res = await fetch("/api/admin/officer-register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ officerIds: regIds, from: regFrom, to: regTo }),
      });
      const data = await res.json();
      if (!data.results) {
        setRegError(data.error ?? "Không đăng ký được.");
        return;
      }
      setRegMessage(
        data.results
          .map(
            (r: { name: string; added: number; revived: number; past: number; existing: number; error?: string }) =>
              r.error
                ? `${r.name}: ${r.error}`
                : `${r.name}: thêm ${r.added} ngày${r.revived ? `, bật lại ${r.revived}` : ""}${r.existing ? `, ${r.existing} ngày đã có sẵn từ trước` : ""}${r.past ? `, ${r.past} ngày đã qua nên không đăng ký được` : ""}`,
          )
          .join(" · "),
      );
    } finally {
      setRegBusy(false);
    }
  }

  const q = foldText(search);
  const visible = users.filter(
    (u) =>
      // The "Cán bộ" filter also lists managers/sales/admins who are officers too (one login, two roles).
      (roleFilter === "ALL" || rolesOf(u).includes(roleFilter)) &&
      (departmentFilter === "ALL" || u.department === departmentFilter) &&
      (!q ||
        foldText(u.name).includes(q) ||
        foldText(u.department ?? "").includes(q) ||
        foldText(u.classCode ?? "").includes(q) ||
        u.phone.includes(search.trim()) ||
        (u.staffCode ?? "").toLowerCase().includes(search.trim().toLowerCase())),
  );

  return (
    <div className="space-y-8">
      <PageHeader title="Quản lý tài khoản" />

      <section>
        <div className="flex items-center gap-2">
          <button onClick={() => setMatrixOpen((v) => !v)} className="text-sm font-semibold text-slate-700 hover:text-red-700">
          {matrixOpen ? "▾" : "▸"} Bảng phân quyền
        </button>
          <Hint>Mỗi vai trò mở những màn hình nào. Một tài khoản có nhiều vai trò thì thấy màn hình của tất cả vai trò đó. Quản lý đặt sân chỉ thấy và duyệt các sân được giao.</Hint>
        </div>
        {matrixOpen && (
          <div className="mt-2 overflow-x-auto rounded-2xl border border-slate-200 bg-white shadow-sm animate-rise-in">
            <table className="min-w-full text-sm">
              <thead>
                <tr className="border-b border-slate-100 text-left text-xs text-slate-500">
                  <th className="px-4 py-2 font-medium">Vai trò</th>
                  {SERVICE_COLUMNS.map((c) => (
                    <th key={c.key} className="px-3 py-2 text-center font-medium">
                      {c.label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {matrix.map((m) => (
                  <tr key={m.role} className="border-b border-slate-50 last:border-0">
                    <td className="px-4 py-2 font-medium text-slate-700">{ROLE_LABEL[m.role]}</td>
                    {SERVICE_COLUMNS.map((c) => (
                      <td key={c.key} className="px-3 py-2 text-center">
                        {m.services.includes(c.key) ? <span className="text-green-600">✓</span> : <span className="text-slate-300">–</span>}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <StudentImport onDone={load} />

      <section>
        <div className="flex items-center gap-2">
          <button
          onClick={() => setRegOpen((v) => !v)}
          className="text-sm font-semibold text-slate-700 hover:text-red-700"
        >
          {regOpen ? "▾" : "▸"} Đăng ký cơm trưa hộ cán bộ
        </button>
          <Hint>
            Dùng khi cán bộ lỡ hạn đăng ký hoặc không đăng nhập được. Hệ thống đăng ký cơm trưa các ngày thứ 2 đến thứ 6 trong khoảng đã chọn, <b>không cần chờ hạn tuần</b>. Ngày đã qua được bỏ qua, bữa trưa hôm nay còn đăng ký được đến 14:00.
          </Hint>
        </div>
        {regOpen && (
          <div className="mt-2 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm animate-rise-in">
            <div className="mt-3 grid gap-3 lg:grid-cols-[1fr_auto]">
              <div>
                <input
                  type="search"
                  value={regSearch}
                  onChange={(e) => setRegSearch(e.target.value)}
                  placeholder="Tìm cán bộ theo tên hoặc mã..."
                  className="mb-2 w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm outline-none focus:border-red-500 focus:ring-2 focus:ring-red-100"
                />
                <ul className="max-h-48 divide-y divide-slate-100 overflow-y-auto rounded-lg border border-slate-200">
                  {users
                    .filter((u) => u.isOfficer || u.role === "OFFICER")
                    .filter((u) => !regSearch.trim() || foldText(u.name).includes(foldText(regSearch)) || (u.staffCode ?? "").toLowerCase().includes(regSearch.trim().toLowerCase()))
                    .map((u) => (
                      <li key={u.id}>
                        <label className="flex cursor-pointer items-center gap-2 px-3 py-1.5 text-sm hover:bg-red-50/50">
                          <input
                            type="checkbox"
                            checked={regIds.includes(u.id)}
                            onChange={(e) => setRegIds((prev) => (e.target.checked ? [...prev, u.id] : prev.filter((x) => x !== u.id)))}
                            className="accent-red-600"
                          />
                          <span className="font-medium text-slate-800">{u.name}</span>
                          <span className="text-xs text-slate-400">{u.staffCode ?? u.phone}</span>
                          {u.department && <span className="text-xs text-slate-400">· {u.department}</span>}
                        </label>
                      </li>
                    ))}
                </ul>
              </div>
              <div className="flex flex-col gap-2">
                <label className="text-xs font-medium text-slate-600">
                  Từ ngày
                  <input
                    type="date"
                    value={regFrom}
                    onChange={(e) => setRegFrom(e.target.value)}
                    className="mt-1 block rounded-lg border border-slate-300 px-2 py-1.5 text-sm outline-none focus:border-red-500 focus:ring-2 focus:ring-red-100"
                  />
                </label>
                <label className="text-xs font-medium text-slate-600">
                  Đến ngày
                  <input
                    type="date"
                    value={regTo}
                    onChange={(e) => setRegTo(e.target.value)}
                    className="mt-1 block rounded-lg border border-slate-300 px-2 py-1.5 text-sm outline-none focus:border-red-500 focus:ring-2 focus:ring-red-100"
                  />
                </label>
                <button
                  onClick={submitRegister}
                  disabled={regBusy || regIds.length === 0}
                  className="rounded-lg bg-red-600 px-4 py-2 text-sm font-semibold text-white hover:bg-red-700 disabled:opacity-50"
                >
                  {regBusy ? "Đang đăng ký..." : `Đăng ký cho ${regIds.length} cán bộ`}
                </button>
              </div>
            </div>
            {regError && <p className="mt-2 text-sm text-red-600">{regError}</p>}
            {regMessage && <p className="mt-2 rounded-lg bg-green-50 px-3 py-2 text-sm text-green-700">{regMessage}</p>}
          </div>
        )}
      </section>

      <section>
        <h2 className="text-sm font-semibold text-slate-700 mb-2">Tạo tài khoản nhân sự mới</h2>
        <form
          onSubmit={onCreate}
          className="bg-white border border-slate-200 border-t-4 border-t-red-500 rounded-2xl shadow-sm p-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4 animate-rise-in"
        >
          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">Tên</label>
            <input
              required
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none transition-colors focus:border-red-500 focus:ring-2 focus:ring-red-100"
            />
          </div>
          {(form.role === "OFFICER" || form.alsoOfficer) && (
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">
                Mã cán bộ (đăng nhập){form.role === "OFFICER" ? "" : " — không bắt buộc"}
              </label>
              <input
                required={form.role === "OFFICER"}
                value={form.staffCode}
                onChange={(e) => setForm({ ...form, staffCode: e.target.value })}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm uppercase outline-none transition-colors focus:border-red-500 focus:ring-2 focus:ring-red-100"
              />
            </div>
          )}
          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">
              {form.role === "OFFICER" ? "Số điện thoại (không bắt buộc)" : "Số điện thoại"}
            </label>
            <input
              required={form.role !== "OFFICER"}
              value={form.phone}
              onChange={(e) => setForm({ ...form, phone: e.target.value })}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none transition-colors focus:border-red-500 focus:ring-2 focus:ring-red-100"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">Mật khẩu ban đầu</label>
            <input
              required
              value={form.password}
              onChange={(e) => setForm({ ...form, password: e.target.value })}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none transition-colors focus:border-red-500 focus:ring-2 focus:ring-red-100"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">Vai trò</label>
            <select
              value={form.role}
              onChange={(e) => setForm({ ...form, role: e.target.value as typeof form.role })}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none transition-colors focus:border-red-500 focus:ring-2 focus:ring-red-100"
            >
              <option value="ADMIN">Quản trị viên</option>
              <option value="MANAGER">Quản lý căng tin</option>
              <option value="SALES">Bán hàng</option>
              <option value="OFFICER">Cán bộ</option>
              <option value="CANTEEN_SUPPORT">Hỗ trợ căng tin</option>
              <option value="UNION">Liên chi đoàn</option>
              <option value="CLUB_CAPTAIN">Đội trưởng CLB</option>
<option value="INSPECTOR">Đội Xung kích</option>
              <option value="SERVICE_HEAD">Tổ trưởng tổ dịch vụ</option>
              <option value="COURT_MANAGER">Quản lý đặt sân</option>
            </select>
            {form.role === "CLUB_CAPTAIN" && (
              <div className="mt-2">
                <SportPicker value={form.captainSports} onChange={(captainSports) => setForm({ ...form, captainSports })} />
              </div>
            )}
            {form.role !== "OFFICER" && (
              <label className="mt-2 flex items-center gap-2 text-xs text-slate-600">
                <input
                  type="checkbox"
                  checked={form.alsoOfficer}
                  onChange={(e) => setForm({ ...form, alsoOfficer: e.target.checked })}
                  className="h-4 w-4 accent-red-600"
                />
                Đồng thời là cán bộ (đặt cơm trưa)
              </label>
            )}
          </div>
          <div className="sm:col-span-2 lg:col-span-4 flex items-center gap-3">
            <button
              type="submit"
              disabled={submitting}
              className="rounded-lg bg-red-600 text-white px-4 py-2 text-sm font-medium shadow-sm hover:bg-red-700 hover:shadow-md hover:-translate-y-0.5 disabled:opacity-60 disabled:hover:translate-y-0 disabled:hover:shadow-sm"
            >
              {submitting ? "Đang tạo..." : "Tạo tài khoản"}
            </button>
            {formError && <p className="text-sm text-red-600 animate-pop-in">{formError}</p>}
          </div>
        </form>
      </section>

      <section>
        <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
          <h2 className="text-sm font-semibold text-slate-700">
            Danh sách tài khoản
            {!loading && <span className="ml-2 font-normal text-slate-400">({visible.length})</span>}
          </h2>
          <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Tìm theo tên, số điện thoại hoặc phòng ban..."
            className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm outline-none transition-colors focus:border-red-500 focus:ring-2 focus:ring-red-100 sm:w-64"
          />
          <select
            value={roleFilter}
            onChange={(e) => setRoleFilter(e.target.value as typeof roleFilter)}
            className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm outline-none transition-colors focus:border-red-500 focus:ring-2 focus:ring-red-100"
          >
            <option value="ALL">Tất cả vai trò</option>
            <option value="ADMIN">Quản trị viên</option>
            <option value="MANAGER">Quản lý căng tin</option>
            <option value="SALES">Bán hàng</option>
            <option value="STUDENT">Sinh viên</option>
<option value="OFFICER">Cán bộ</option>
<option value="CANTEEN_SUPPORT">Hỗ trợ căng tin</option>
<option value="UNION">Liên chi đoàn</option>
<option value="CLUB_CAPTAIN">Đội trưởng CLB</option>
<option value="INSPECTOR">Đội Xung kích</option>
<option value="SERVICE_HEAD">Tổ trưởng tổ dịch vụ</option>
<option value="COURT_MANAGER">Quản lý đặt sân</option>
          </select>
          {departments.length > 0 && (
            <select
              value={departmentFilter}
              onChange={(e) => setDepartmentFilter(e.target.value)}
              className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm outline-none transition-colors focus:border-red-500 focus:ring-2 focus:ring-red-100"
            >
              <option value="ALL">Tất cả phòng ban</option>
              {departments.map((d) => (
                <option key={d} value={d}>
                  {d}
                </option>
              ))}
            </select>
          )}
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-2xl shadow-sm divide-y divide-slate-100">
          {loading && <p className="p-4 text-sm text-slate-400">Đang tải...</p>}
          {!loading && visible.length === 0 && (
            <p className="p-4 text-sm text-slate-400">
              {search.trim() ? `Không tìm thấy tài khoản nào khớp "${search.trim()}".` : "Không có tài khoản."}
            </p>
          )}
          {visible.slice(0, shownCount).map((u, i) => (
            <div
              key={u.id}
              className="p-3 flex flex-col sm:flex-row sm:flex-wrap sm:items-center gap-2 sm:gap-3 animate-rise-in hover:bg-red-50/40 transition-colors"
              style={{ animationDelay: `${Math.min(i, 10) * 30}ms` }}
            >
              <div className="sm:w-44 sm:flex-shrink-0">
                <p className="text-sm font-medium text-slate-800">{u.name}</p>
                <p className="text-xs text-slate-400">
                  {u.staffCode ? `${u.role === "STUDENT" ? "Mã SV" : "Mã CB"}: ${u.staffCode}${u.phone !== u.staffCode ? ` · ${u.phone}` : ""}` : u.phone}
                </p>
                {u.department && <p className="text-xs text-slate-500">{u.department}</p>}
                {u.classCode && <p className="text-xs text-slate-500">{u.classCode}</p>}
              </div>
              {rolesOf(u).map((r, i) => (
                <span
                  key={r}
                  className={`text-xs px-2 py-0.5 rounded-full w-fit whitespace-nowrap sm:flex-shrink-0 ${i === 0 ? "bg-slate-100 text-slate-600" : "bg-red-50 text-red-700"}`}
                >
                  {ROLE_LABEL[r]}
                  {r === "CLUB_CAPTAIN" && u.captainSports.length > 0 && `: ${u.captainSports.map(kindLabel).join(", ")}`}
                </span>
              ))}
              {u.isOfficer && u.autoRegister && (
                <span className="text-xs px-2 py-0.5 rounded-full bg-sky-50 text-sky-700 w-fit whitespace-nowrap sm:flex-shrink-0" title="Cơm trưa thứ 2 đến thứ 6 được đăng ký tự động mỗi tuần">
                  Tự động ĐK
                </span>
              )}
              {!u.active && <span className="text-xs px-2 py-0.5 rounded-full bg-red-50 text-red-600 w-fit whitespace-nowrap sm:flex-shrink-0">Đã khóa</span>}
              {u.mustChangePassword && u.role === "STUDENT" && (
                <span
                  className="text-xs px-2 py-0.5 rounded-full bg-amber-50 text-amber-700 w-fit whitespace-nowrap sm:flex-shrink-0"
                  title="Sinh viên chưa đổi mật khẩu nên vẫn dùng mật khẩu mặc định"
                >
                  Chưa đổi MK · mật khẩu là <span className="font-mono font-semibold">123</span>
                </span>
              )}
              {u.mustChangePassword && u.role !== "STUDENT" && (
                <span className="text-xs px-2 py-0.5 rounded-full bg-amber-50 text-amber-700 w-fit whitespace-nowrap sm:flex-shrink-0">Chưa đổi MK</span>
              )}
              {!u.mustChangePassword && u.role === "STUDENT" && (
                <span className="text-xs px-2 py-0.5 rounded-full bg-green-50 text-green-700 w-fit whitespace-nowrap sm:flex-shrink-0">Đã tự đặt mật khẩu</span>
              )}
              <div className="flex-1" />
              <div className="flex flex-nowrap items-center gap-1.5 sm:flex-shrink-0">
                <button
                  onClick={() => patchUser(u.id, { active: !u.active })}
                  className="whitespace-nowrap text-xs px-2.5 py-1.5 rounded-lg border border-slate-300 hover:border-red-300 hover:bg-red-50 hover:text-red-700"
                >
                  {u.active ? "Khóa" : "Mở khóa"}
                </button>
                {confirmingResetId === u.id ? (
                  <>
                    <button
                      onClick={() => {
                        setConfirmingResetId(null);
                        patchUser(u.id, { resetPassword: true });
                      }}
                      className="whitespace-nowrap text-xs px-2.5 py-1.5 rounded-lg bg-red-600 text-white shadow-sm hover:bg-red-700 hover:shadow-md hover:-translate-y-0.5 animate-pop-in"
                    >
                      Xác nhận reset
                    </button>
                    <button
                      onClick={() => setConfirmingResetId(null)}
                      className="whitespace-nowrap text-xs px-2.5 py-1.5 rounded-lg border border-slate-300 hover:bg-slate-50 animate-pop-in"
                    >
                      Thôi
                    </button>
                  </>
                ) : (
                  <button
                    onClick={() => setConfirmingResetId(u.id)}
                    className="whitespace-nowrap text-xs px-2.5 py-1.5 rounded-lg border border-slate-300 hover:border-red-300 hover:bg-red-50 hover:text-red-700"
                  >
                    Reset mật khẩu
                  </button>
                )}
                {u.role === "STUDENT" && (
                  <button
                    onClick={() => patchUser(u.id, { selfOrder: !u.selfOrder })}
                    title="Sinh viên vừa làm vừa học tự đăng ký suất ăn online, không qua căng tin"
                    className={`whitespace-nowrap text-xs px-2.5 py-1.5 rounded-lg border ${
                      u.selfOrder ? "border-sky-300 bg-sky-50 text-sky-700" : "border-slate-300 hover:border-red-300 hover:bg-red-50 hover:text-red-700"
                    }`}
                  >
                    {u.selfOrder ? "Tắt đăng ký online" : "Cho đăng ký online"}
                  </button>
                )}
                {u.isOfficer && (
                  <button
                    onClick={() => patchUser(u.id, { autoRegister: !u.autoRegister })}
                    title={
                      u.autoRegister
                        ? "Tắt tự động đăng ký cơm trưa mỗi tuần cho cán bộ này"
                        : "Tự động đăng ký cơm trưa thứ 2 đến thứ 6 mỗi tuần cho cán bộ này (vẫn bỏ được từng ngày)"
                    }
                    className={`whitespace-nowrap text-xs px-2.5 py-1.5 rounded-lg border ${
                      u.autoRegister
                        ? "border-sky-300 bg-sky-50 text-sky-700"
                        : "border-slate-300 hover:border-red-300 hover:bg-red-50 hover:text-red-700"
                    }`}
                  >
                    {u.autoRegister ? "Tắt tự động ĐK" : "Bật tự động ĐK"}
                  </button>
                )}
                <button
                  onClick={() => (editingId === u.id ? setEditingId(null) : startEdit(u))}
                  title="Sửa số điện thoại hoặc mã cán bộ nếu nhập sai"
                  className="whitespace-nowrap text-xs px-2.5 py-1.5 rounded-lg border border-slate-300 hover:border-red-300 hover:bg-red-50 hover:text-red-700"
                >
                  {editingId === u.id ? "Đóng" : "Sửa đăng nhập"}
                </button>
                <button
                  onClick={() => (rolesOpenId === u.id ? setRolesOpenId(null) : openRoles(u))}
                  title="Tích các vai trò của tài khoản này: một người có thể đảm nhận nhiều vai trò"
                  className={`whitespace-nowrap text-xs px-2.5 py-1.5 rounded-lg border ${
                    rolesOpenId === u.id ? "border-red-300 bg-red-50 text-red-700" : "border-slate-300 hover:border-red-300 hover:bg-red-50 hover:text-red-700"
                  }`}
                >
                  {rolesOpenId === u.id ? "Đóng" : "Phân quyền"}
                </button>
              </div>
              {rolesOpenId === u.id && (
                <div className="basis-full rounded-xl bg-red-50/60 p-3 animate-pop-in">
                  <p className="mb-2 flex items-center gap-2 text-sm font-semibold text-slate-700">
                    {u.name}
                    <Hint>
                      Tích các vai trò của tài khoản này. Tài khoản thấy các màn hình của tất cả vai trò đã tích cùng lúc.
                      {u.role === "STUDENT" && " Tài khoản sinh viên luôn là sinh viên và có thể thêm vai trò như Liên chi đoàn."}
                    </Hint>
                  </p>
                  <div className="grid gap-x-6 gap-y-1.5 sm:grid-cols-2 lg:grid-cols-3">
                    {(u.role === "STUDENT" ? ASSIGNABLE_ROLES.filter((r) => r !== "OFFICER") : ASSIGNABLE_ROLES).map((r) => (
                      <label key={r} className="flex items-start gap-2 text-sm text-slate-700">
                        <input
                          type="checkbox"
                          checked={roleDraft.includes(r)}
                          onChange={(e) => setRoleDraft(e.target.checked ? [...roleDraft, r] : roleDraft.filter((x) => x !== r))}
                          className="mt-0.5 h-4 w-4 accent-red-600"
                        />
                        <span>
                          {ROLE_LABEL[r]}
                          <span className="block text-xs text-slate-400">{ROLE_HINT[r]}</span>
                        </span>
                      </label>
                    ))}
                  </div>
                  {roleDraft.includes("CLUB_CAPTAIN") && (
                    <div className="mt-3 rounded-lg bg-white p-2 ring-1 ring-red-200">
                      <SportPicker value={sportDraft} onChange={setSportDraft} />
                    </div>
                  )}
                  {roleError && <p className="mt-2 text-xs text-red-600">{roleError}</p>}
                  <div className="mt-3 flex items-center gap-2">
                    <button
                      onClick={async () => {
                        const error = await patchUser(u.id, {
                          roles: u.role === "STUDENT" ? ["STUDENT", ...roleDraft.filter((r) => r !== "STUDENT")] : roleDraft,
                          captainSports: sportDraft,
                        });
                        setRoleError(error);
                        if (!error) setRolesOpenId(null);
                      }}
                      disabled={(u.role !== "STUDENT" && roleDraft.length === 0) || (roleDraft.includes("CLUB_CAPTAIN") && sportDraft.length === 0)}
                      className="rounded-lg bg-red-600 px-4 py-1.5 text-xs font-semibold text-white hover:bg-red-700 disabled:opacity-50"
                    >
                      Lưu vai trò
                    </button>
                    <button onClick={() => setRolesOpenId(null)} className="rounded-lg border border-slate-300 bg-white px-4 py-1.5 text-xs hover:bg-slate-50">
                      Hủy
                    </button>
                  </div>
                </div>
              )}
              {editingId === u.id && (
                <div className="basis-full rounded-xl bg-red-50/60 p-3 animate-pop-in">
                  <p className="mb-2 flex items-center gap-2 text-sm font-semibold text-slate-700">
                    {u.name}
                    <Hint>Số điện thoại và mã (cán bộ / sinh viên) đều đăng nhập được, nên không được trùng với tài khoản khác.</Hint>
                  </p>
                  <div className="flex flex-wrap items-end gap-3">
                    <label className="text-xs font-medium text-slate-600">
                      Số điện thoại
                      <input
                        value={editPhone}
                        onChange={(e) => setEditPhone(e.target.value.replace(/[^0-9]/g, ""))}
                        inputMode="numeric"
                        placeholder={u.isOfficer || u.role === "OFFICER" ? "Để trống nếu chưa có" : ""}
                        className="mt-1 block w-44 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm outline-none focus:border-red-500 focus:ring-2 focus:ring-red-100"
                      />
                    </label>
                    {(
                      <label className="text-xs font-medium text-slate-600">
                        {u.role === "STUDENT" ? "Mã sinh viên" : `Mã cán bộ${u.isOfficer || u.role === "OFFICER" ? "" : " (nhập để đặt làm cán bộ)"}`}
                        <input
                          value={editCode}
                          onChange={(e) => setEditCode(e.target.value)}
                          className="mt-1 block w-40 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm uppercase outline-none focus:border-red-500 focus:ring-2 focus:ring-red-100"
                        />
                      </label>
                    )}
                    {(u.isOfficer || u.role === "OFFICER") && (
                      <label className="text-xs font-medium text-slate-600">
                        Phòng ban
                        <input
                          value={editDepartment}
                          onChange={(e) => setEditDepartment(e.target.value)}
                          list="department-options"
                          placeholder="Ví dụ: Phòng TCHCQT"
                          className="mt-1 block w-56 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm outline-none focus:border-red-500 focus:ring-2 focus:ring-red-100"
                        />
                      </label>
                    )}
                    <button
                      onClick={() => saveEdit(u)}
                      disabled={editBusy}
                      className="rounded-lg bg-red-600 px-4 py-2 text-xs font-semibold text-white shadow-sm hover:bg-red-700 disabled:opacity-60"
                    >
                      {editBusy ? "Đang lưu..." : "Lưu"}
                    </button>
                    {editError && <span className="text-xs text-red-600">{editError}</span>}
                  </div>
                </div>
              )}
            </div>
          ))}
          {visible.length > shownCount && (
            <div className="p-3 text-center">
              <button
                onClick={() => setShownCount((n) => n + 200)}
                className="rounded-lg border border-slate-300 px-4 py-1.5 text-xs font-semibold text-slate-600 hover:border-red-300 hover:bg-red-50 hover:text-red-700"
              >
                Xem thêm ({visible.length - shownCount} tài khoản nữa)
              </button>
            </div>
          )}
          <datalist id="department-options">
            {departments.map((d) => (
              <option key={d} value={d} />
            ))}
          </datalist>
        </div>
      </section>
    </div>
  );
}

/** Tick the clubs (sports) a captain leads. */
function SportPicker({ value, onChange }: { value: string[]; onChange: (sports: string[]) => void }) {
  return (
    <div>
      <p className="text-xs font-semibold text-slate-600">Đội trưởng CLB môn nào?</p>
      <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1">
        {CAPTAIN_KINDS.map((k) => (
          <label key={k} className="flex items-center gap-1.5 text-sm text-slate-700">
            <input
              type="checkbox"
              checked={value.includes(k)}
              onChange={(e) => onChange(e.target.checked ? [...value, k] : value.filter((x) => x !== k))}
              className="h-4 w-4 accent-red-600"
            />
            {kindLabel(k)}
          </label>
        ))}
      </div>
    </div>
  );
}
