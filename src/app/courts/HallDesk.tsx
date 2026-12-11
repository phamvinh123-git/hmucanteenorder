"use client";

import Hint from "@/components/Hint";
import { useCallback, useEffect, useState } from "react";
import { localDateKey } from "@/lib/client-session-rules";
import { CLUB_POINTS, CLUBS, CONDITIONS, INSPECT_AREAS, VIOLATIONS, type ViolationType } from "@/lib/hall-rules";
import DayList, { SessionPhoto } from "./DayList";
import Roster, { type Person } from "./Roster";
import { REPORT_CATEGORIES } from "./HallRulesTab";
import PhotoPicker from "./PhotoPicker";
import { btnGhost, btnPrimary, call, fmtIso, input, post } from "./shared";

type SettingKey = "unionContact" | "securityPhone" | "maxDaysAhead" | "minDaysAhead" | "minPlayers" | "maxPlayers" | "maxPerDay" | "maxPerWeek";
type Inspection = { id: string; note: string; area: string | null; condition: string | null; photoIds: string[]; createdAt: string; inspector?: string };
const NUMBER_SETTINGS: { key: SettingKey; label: string; min: number; max: number }[] = [
  { key: "minPlayers", label: "Số người tối thiểu một ca", min: 1, max: 30 },
  { key: "maxPlayers", label: "Số người tối đa một ca", min: 1, max: 30 },
  { key: "maxPerDay", label: "Ca liên tiếp tối đa một ngày (mỗi người)", min: 1, max: 6 },
  { key: "maxPerWeek", label: "Ca tối đa một tuần (mỗi người)", min: 1, max: 30 },
  { key: "maxDaysAhead", label: "Được đăng ký trước tối đa (ngày)", min: 1, max: 14 },
  { key: "minDaysAhead", label: "Phải đăng ký trước ít nhất (ngày, 0 là trong ngày)", min: 0, max: 14 },
];
const CONDITION_STYLE: Record<string, string> = { OK: "bg-green-50 text-green-700", ATTENTION: "bg-amber-50 text-amber-700", BROKEN: "bg-red-50 text-red-700" };

function Report({ i }: { i: Inspection }) {
  return (
    <>
      <p className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
        {fmtIso(i.createdAt)}
        {i.inspector && <span>· {i.inspector}</span>}
        {i.area && <b className="text-slate-700">{i.area}</b>}
        {i.condition && <span className={`rounded-full px-2 py-0.5 ${CONDITION_STYLE[i.condition] ?? ""}`}>{CONDITIONS[i.condition] ?? i.condition}</span>}
      </p>
      <p className="whitespace-pre-wrap">{i.note}</p>
      <Photos ids={i.photoIds} />
    </>
  );
}

const flag = "rounded-full px-2 py-0.5 text-xs";

type Desk = {
  settings: Record<SettingKey, string>;
  sessions: {
    id: string;
    date: string;
    court: string;
    time: string;
    people: Person[];
    checkinPhotoId: string | null;
    late: number;
    photoId: string | null;
    short: boolean;
    recorded: { type: string; userId: string | null }[];
  }[];
  violations: { id: string; type: string; note: string | null; createdAt: string; who: string; detail: string; lockedUntil: string | null }[];
  clubs: { key: string; name: string; points: number; previous: number; lockedUntil: string | null; report: boolean }[];
  blocks: { id: string; date: string; startTime: string; endTime: string; reason: string }[];
  reports: {
    id: string;
    category: string;
    content: string;
    photoIds: string[];
    status: string;
    handledNote: string | null;
    createdAt: string;
    reporter: { name: string; phone: string; classCode: string | null } | null;
  }[];
  inspections: Inspection[];
};

const card = "rounded-2xl border border-slate-200 bg-white p-4 text-sm shadow-sm";

function Photos({ ids }: { ids: string[] }) {
  return (
    <span className="flex flex-wrap gap-2">
      {ids.map((id) => (
        <a key={id} href={`/api/photos/${id}`} target="_blank" rel="noreferrer">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={`/api/photos/${id}`} alt="Ảnh" className="h-16 w-16 rounded-lg object-cover ring-1 ring-slate-200" />
        </a>
      ))}
    </span>
  );
}

/** "Điều phối": what the student union does with the indoor hall (Quy định II.2, III, IV). */
export default function HallDesk() {
  const [data, setData] = useState<Desk | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [block, setBlock] = useState({ date: localDateKey(new Date()), startTime: "17:00", endTime: "20:00", reason: "" });
  const [violation, setViolation] = useState({ target: "person", code: "", type: "NO_SHOW", note: "" });
  const [settings, setSettings] = useState<Desk["settings"] | null>(null);
  const [offender, setOffender] = useState<Record<string, string>>({});

  const load = useCallback(async () => {
    const r = await call("/api/courts/hall");
    if (!r.ok) {
      setError(r.data.error ?? "Không tải được.");
      return;
    }
    setData(r.data);
    setSettings((s) => s ?? r.data.settings);
  }, []);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load();
  }, [load]);

  async function act(body: Record<string, unknown>, done?: string) {
    const r = await post("/api/courts/hall", body);
    setError(r.ok ? null : (r.data.error ?? "Không thực hiện được."));
    setNotice(r.ok ? (done ?? (typeof r.data.cancelled === "number" ? `Đã khóa giờ, hủy ${r.data.cancelled} lượt đặt.` : "Đã lưu.")) : null);
    load();
    return r.ok;
  }

  if (!data || !settings) return <p className="text-sm text-slate-400">{error ?? "Đang tải..."}</p>;
  const typeOptions = Object.entries(VIOLATIONS).map(([key, v]) => (
    <option key={key} value={key}>
      {v.label}
    </option>
  ));

  return (
    <div className="space-y-4">
      {error && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-600">{error}</p>}
      {notice && <p className="rounded-lg bg-green-50 px-3 py-2 text-sm text-green-700">{notice}</p>}

      <section className={card}>
        <h2 className="flex items-center gap-2 font-semibold text-slate-800">
          Ưu tiên nhà trường
          <Hint>Khóa giờ ở nhà thi đấu cho Giáo dục thể chất, sự kiện. Lượt đã đặt trong giờ đó bị hủy, hãy báo thêm trong nhóm điều phối.</Hint>
        </h2>
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <input type="date" value={block.date} onChange={(e) => setBlock({ ...block, date: e.target.value })} className={input} aria-label="Ngày" />
          <input type="time" value={block.startTime} onChange={(e) => setBlock({ ...block, startTime: e.target.value })} className={input} aria-label="Từ" />
          <span>–</span>
          <input type="time" value={block.endTime} onChange={(e) => setBlock({ ...block, endTime: e.target.value })} className={input} aria-label="Đến" />
          <input value={block.reason} onChange={(e) => setBlock({ ...block, reason: e.target.value })} placeholder="Lý do" maxLength={200} className={`${input} min-w-40 flex-1`} />
          <button
            disabled={block.reason.trim().length < 3}
            onClick={async () => {
              if (!window.confirm("Khóa giờ này và hủy các lượt đặt trùng giờ?")) return;
              if (await act({ action: "block", ...block })) setBlock({ ...block, reason: "" });
            }}
            className={btnPrimary}
          >
            Khóa giờ
          </button>
        </div>
        <ul className="mt-2 space-y-1">
          {data.blocks.map((b) => (
            <li key={b.id} className="flex flex-wrap items-center gap-2">
              <span>
                {fmtIso(b.date)} · {b.startTime} – {b.endTime} · {b.reason}
              </span>
              <button onClick={() => act({ action: "unblock", id: b.id })} className="text-xs text-red-600 underline">
                Bỏ khóa
              </button>
            </li>
          ))}
        </ul>
      </section>

      <DayList />

      <section className={card}>
        <h2 className="font-semibold text-slate-800">Ca đã dùng xong trong 7 ngày</h2>
        {data.sessions.length === 0 && <p className="text-slate-500">Chưa có ca nào.</p>}
        <div className="mt-1 divide-y divide-slate-100">
          {data.sessions.map((s) => (
            <div key={s.id} className="space-y-1 py-2">
              <p className="flex flex-wrap items-center gap-2">
                <b>{s.court}</b> {fmtIso(s.date)} · {s.time}
                {!s.checkinPhotoId && <span className={`${flag} bg-amber-50 text-amber-700`}>Chưa check-in</span>}
                {s.late > 0 && <span className={`${flag} bg-red-50 text-red-700`}>Vào trễ {s.late} phút</span>}
                {!s.photoId && <span className={`${flag} bg-amber-50 text-amber-700`}>Chưa check-out</span>}
                {s.short && <span className={`${flag} bg-red-50 text-red-700`}>Thiếu người</span>}
              </p>
              <details>
                <summary className="cursor-pointer text-xs text-slate-500">
                  {s.people[0].name} và {s.people.length - 1} người
                </summary>
                <Roster people={s.people} />
              </details>
              {(s.checkinPhotoId || s.photoId) && (
                <div className="flex gap-2">
                  {s.checkinPhotoId && <SessionPhoto id={s.checkinPhotoId} label="Check-in" />}
                  {s.photoId && <SessionPhoto id={s.photoId} label="Check-out" />}
                </div>
              )}
              <div className="flex flex-wrap items-center gap-2">
                <select
                  value={offender[s.id] ?? s.people[0].userId}
                  onChange={(e) => setOffender({ ...offender, [s.id]: e.target.value })}
                  className={`${input} max-w-44`}
                  aria-label="Người vi phạm"
                >
                  {s.people.map((p) => (
                    <option key={p.userId} value={p.userId}>
                      {p.name}
                    </option>
                  ))}
                </select>
                <select
                  value=""
                  onChange={(e) =>
                    e.target.value && act({ action: "violation", bookingId: s.id, userId: offender[s.id] ?? s.people[0].userId, type: e.target.value })
                  }
                  className={`${input} max-w-44`}
                  aria-label="Ghi vi phạm cho ca này"
                >
                  <option value="">Ghi vi phạm...</option>
                  {typeOptions}
                </select>
              </div>
              {s.recorded.map((v, i) => (
                <p key={i} className="text-xs text-red-700">
                  {s.people.find((p) => p.userId === v.userId)?.name}: {VIOLATIONS[v.type as ViolationType]?.label ?? v.type}
                </p>
              ))}
            </div>
          ))}
        </div>
      </section>

      <section className={card}>
        <h2 className="font-semibold text-slate-800">Vi phạm và điểm CLB</h2>
        <div className="mt-2 flex flex-wrap gap-2">
          {data.clubs.map((c) => (
            <span key={c.key} className="rounded-xl bg-slate-50 px-3 py-2 ring-1 ring-slate-200">
              {c.name}: <b>{c.points}</b>/{CLUB_POINTS} · tháng trước {c.previous}
              {c.lockedUntil && <span className="ml-2 font-semibold text-red-600">khóa đến {fmtIso(c.lockedUntil)}</span>}
              {c.report && <span className="ml-2 text-red-600">cần báo cáo Phòng TC-HC-QT</span>}
            </span>
          ))}
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <select value={violation.target} onChange={(e) => setViolation({ ...violation, target: e.target.value })} className={input} aria-label="Đối tượng">
            <option value="person">Cá nhân</option>
            {CLUBS.map((c) => (
              <option key={c.key} value={c.key}>
                {c.name}
              </option>
            ))}
          </select>
          {violation.target === "person" && (
            <input value={violation.code} onChange={(e) => setViolation({ ...violation, code: e.target.value })} placeholder="Mã SV hoặc SĐT" className={input} />
          )}
          <select value={violation.type} onChange={(e) => setViolation({ ...violation, type: e.target.value })} className={input} aria-label="Loại vi phạm">
            {typeOptions}
          </select>
          <input value={violation.note} onChange={(e) => setViolation({ ...violation, note: e.target.value })} placeholder="Ghi chú" maxLength={300} className={`${input} min-w-40 flex-1`} />
          <button
            disabled={violation.target === "person" && !violation.code.trim()}
            onClick={async () => {
              const who = violation.target === "person" ? { code: violation.code.trim() } : { clubKey: violation.target };
              if (await act({ action: "violation", type: violation.type, note: violation.note, ...who })) setViolation({ ...violation, code: "", note: "" });
            }}
            className={btnPrimary}
          >
            Ghi
          </button>
        </div>
        <ul className="mt-2 max-h-72 space-y-1 overflow-y-auto">
          {data.violations.map((v) => (
            <li key={v.id} className="flex flex-wrap items-center gap-2">
              <span>
                {fmtIso(v.createdAt)} · <b>{v.who}</b> {v.detail && <span className="text-xs text-slate-500">{v.detail}</span>} ·{" "}
                {VIOLATIONS[v.type as ViolationType]?.label ?? v.type}
                {v.note ? ` (${v.note})` : ""}
                {v.lockedUntil && <span className="ml-1 text-xs font-semibold text-red-600">đang khóa đến {fmtIso(v.lockedUntil)}</span>}
              </span>
              <button onClick={() => window.confirm("Xóa vi phạm này?") && act({ action: "unviolation", id: v.id })} className="text-xs text-red-600 underline">
                Xóa
              </button>
            </li>
          ))}
        </ul>
      </section>

      <section className={card}>
        <h2 className="font-semibold text-slate-800">Phản ánh nhận được (bảo mật người gửi)</h2>
        {data.reports.length === 0 && <p className="text-slate-500">Chưa có phản ánh.</p>}
        <div className="divide-y divide-slate-100">
          {data.reports.map((r) => (
            <div key={r.id} className={`space-y-1 py-2 ${r.status === "DONE" ? "opacity-60" : ""}`}>
              <p>
                <b>{REPORT_CATEGORIES.find((c) => c.key === r.category)?.label ?? r.category}</b>
                <span className="ml-2 text-xs text-slate-500">
                  {fmtIso(r.createdAt)} · {r.reporter ? [r.reporter.name, r.reporter.classCode, r.reporter.phone].filter(Boolean).join(" · ") : "?"}
                </span>
              </p>
              <p className="whitespace-pre-wrap">{r.content}</p>
              <Photos ids={r.photoIds} />
              <button onClick={() => act({ action: "report", id: r.id, status: r.status === "DONE" ? "OPEN" : "DONE" })} className={btnGhost}>
                {r.status === "DONE" ? "Mở lại" : "Đã xử lý"}
              </button>
            </div>
          ))}
        </div>
      </section>

      <section className={card}>
        <h2 className="font-semibold text-slate-800">Kiểm tra của Đội Xung kích</h2>
        {data.inspections.length === 0 && <p className="text-slate-500">Chưa có lần kiểm tra nào.</p>}
        <div className="divide-y divide-slate-100">
          {data.inspections.map((i) => (
            <div key={i.id} className="space-y-1 py-2">
              <Report i={i} />
            </div>
          ))}
        </div>
      </section>

      <section className={card}>
        <h2 className="font-semibold text-slate-800">Cài đặt</h2>
        <div className="mt-2 grid gap-2 sm:grid-cols-2">
          <label className="text-xs font-medium text-slate-600">
            Cán bộ Liên chi đoàn (họ tên, SĐT)
            <input value={settings.unionContact} onChange={(e) => setSettings({ ...settings, unionContact: e.target.value })} maxLength={120} className={`${input} mt-1 block w-full`} />
          </label>
          <label className="text-xs font-medium text-slate-600">
            SĐT Bảo vệ
            <input value={settings.securityPhone} onChange={(e) => setSettings({ ...settings, securityPhone: e.target.value })} maxLength={60} className={`${input} mt-1 block w-full`} />
          </label>
          {NUMBER_SETTINGS.map((f) => (
            <label key={f.key} className="text-xs font-medium text-slate-600">
              {f.label}
              <input type="number" min={f.min} max={f.max} value={settings[f.key]} onChange={(e) => setSettings({ ...settings, [f.key]: e.target.value })} className={`${input} mt-1 block w-full`} />
            </label>
          ))}
        </div>
        <button
          onClick={() =>
            act({
              action: "settings",
              unionContact: settings.unionContact,
              securityPhone: settings.securityPhone,
              ...Object.fromEntries(NUMBER_SETTINGS.map((f) => [f.key, Number(settings[f.key])])),
            })
          }
          className={`${btnPrimary} mt-3`}
        >
          Lưu cài đặt
        </button>
      </section>
    </div>
  );
}

/** "Kiểm tra": Đội Xung kích records a check of the hall. */
export function Inspect() {
  const [note, setNote] = useState("");
  const [photos, setPhotos] = useState<string[]>([]);
  const [rows, setRows] = useState<Inspection[]>([]);
  const [area, setArea] = useState(INSPECT_AREAS[0]);
  const [condition, setCondition] = useState("OK");
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [formKey, setFormKey] = useState(0);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const r = await call("/api/courts/inspections");
    if (r.ok) setRows(r.data);
  }, []);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load();
  }, [load]);

  async function send() {
    setBusy(true);
    const r = await post("/api/courts/inspections", { note, photoIds: photos, area, condition });
    setBusy(false);
    setMessage({ ok: r.ok, text: r.ok ? "Đã ghi lần kiểm tra." : (r.data.error ?? "Không gửi được.") });
    if (r.ok) {
      setNote("");
      setCondition("OK");
      setPhotos([]);
      setFormKey((n) => n + 1);
      load();
    }
  }

  return (
    <div className="space-y-4">
      <section className={card}>
        <h2 className="flex items-center gap-2 font-semibold text-slate-800">
          Ghi lần kiểm tra
          <Hint>Ít nhất 1 lần mỗi tuần: mặt sân, thiết bị, đèn, nước, giày dép, người ngoài trường. Báo thêm lên nhóm Zalo.</Hint>
        </h2>
        <select value={area} onChange={(e) => setArea(e.target.value)} className={`${input} mt-2 block w-full`} aria-label="Khu vực">
          {INSPECT_AREAS.map((a) => (
            <option key={a}>{a}</option>
          ))}
        </select>
        <div className="mt-2 flex gap-2" role="radiogroup" aria-label="Tình trạng">
          {Object.entries(CONDITIONS).map(([key, label]) => (
            <button
              key={key}
              role="radio"
              aria-checked={condition === key}
              onClick={() => setCondition(key)}
              className={`rounded-full px-3 py-1.5 text-xs font-semibold ${condition === key ? `${CONDITION_STYLE[key]} ring-2 ring-current` : "bg-white text-slate-500 ring-1 ring-slate-200"}`}
            >
              {label}
            </button>
          ))}
        </div>
        <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={3} maxLength={2000} placeholder="Tình trạng sân bãi, thiết bị" className={`${input} mt-2 block w-full`} />
        <PhotoPicker key={formKey} camera max={3} onChange={setPhotos} />
        {message && <p className={`mt-2 ${message.ok ? "text-green-700" : "text-red-600"}`}>{message.text}</p>}
        <button onClick={send} disabled={busy || note.trim().length < 5} className={`${btnPrimary} mt-2`}>
          {busy ? "Đang gửi..." : "Gửi"}
        </button>
      </section>
      <DayList />
      {rows.map((i) => (
        <section key={i.id} className={card}>
          <Report i={i} />
        </section>
      ))}
    </div>
  );
}
