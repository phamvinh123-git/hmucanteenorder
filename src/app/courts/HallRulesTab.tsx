"use client";

import Hint from "@/components/Hint";
import { useCallback, useEffect, useState } from "react";
import {
  CLUB_POINTS,
  BADMINTON_REP_COURTS,
  DEFAULT_LIMITS,
  FREE_CANCEL_HOURS,
  LATE_ARRIVAL_MINUTES,
  LATE_CANCEL_HOURS,
  VIOLATIONS,
  type Limits,
  type ViolationType,
} from "@/lib/hall-rules";
import PhotoPicker from "./PhotoPicker";
import WeekPlan from "./WeekPlan";
import { btnPrimary, call, fmtIso, input, post } from "./shared";

type Me = {
  unionContact: string;
  securityPhone: string;
  violations: { id: string; type: string; note: string | null; createdAt: string }[];
  penalty: { lockedUntil: string | null; reason: string; counted: number };
  limits: Limits;
  clubs: { key: string; name: string; points: number; lockedUntil: string | null }[];
};

export const REPORT_CATEGORIES = [
  { key: "BEFORE_SESSION", label: "Hiện trạng sân trước ca (hư hỏng, chưa dọn)" },
  { key: "DAMAGE", label: "Hư hỏng, mất cơ sở vật chất" },
  { key: "TOXIC", label: "Ứng xử thiếu văn hóa, chiếm sân" },
  { key: "OUTSIDER", label: "Người ngoài trường vào sân" },
  { key: "SUGGESTION", label: "Góp ý cải thiện" },
] as const;

const sections = (limits: Limits): { title: string; lines: string[] }[] => [
  {
    title: "Thời gian và phân bổ",
    lines: [
      "Giờ học Giáo dục thể chất và sự kiện của Nhà trường được ưu tiên 100%, lượt đã đăng ký phải nhường sân.",
      "Thứ 2 đến Thứ 6: 17h–20h (3 ca). Thứ 7, Chủ nhật: 14h–20h (6 ca). Bảo vệ đóng, mở cửa.",
      "CLB Bóng rổ HBC: Thứ 2 và Thứ 6, toàn bộ mặt sân (Thứ 6 có chơi tự do cho mọi sinh viên, không cần đăng ký).",
      "Đội Võ Nhất Nam: Thứ 3 và Thứ 5, khu 3 sân bóng bàn.",
      "Cầu lông (đăng ký trên web): Thứ 3, 4, 5 buổi 17h–20h; Thứ 7, Chủ nhật 14h–20h.",
      "Bóng bàn (đăng ký trên web): Thứ 4 buổi 17h–20h; Thứ 7, Chủ nhật 14h–20h.",
    ],
  },
  {
    title: "Đăng ký",
    lines: [
      "CLB, đội có lịch cố định: nộp đơn giấy theo mẫu của Liên chi đoàn (không đăng ký trên web) từ ngày 20 đến 25 hàng tháng cho tháng sau; đơn có hiệu lực khi Liên chi đoàn xác nhận và Phòng TC-HC-QT phê duyệt trước buổi đầu ít nhất 3 ngày. Hủy buổi: báo trước ít nhất 24 giờ.",
      `Cá nhân, nhóm (cầu lông, bóng bàn): mỗi ca từ ${limits.minPlayers} đến ${limits.maxPlayers} người; danh sách ghi họ tên, mã sinh viên, số điện thoại của người đại diện và người tham gia.`,
      `Cầu lông: ai đã có tên trong một ca thì không đánh ca khác trong ngày. Người đại diện được giữ ${BADMINTON_REP_COURTS} sân của cùng một ca.`,
      "Cầu lông: mỗi người chỉ giữ 1 ca chưa chơi; chơi xong hoặc hủy mới đăng ký hay được ghi tên vào ca tiếp theo.",
      "Cầu lông: đăng ký đúng quy định là được duyệt ngay; Liên chi đoàn hủy lượt sai.",
      `Bóng bàn: mỗi người tối đa ${limits.maxPerDay} ca liên tiếp một ngày.`,
      `Mỗi người tối đa ${limits.maxPerWeek} ca một tuần, tính cả ca mình đăng ký và ca được người khác ghi tên.`,
      "Bị ghi tên mà không tham gia: vào Lịch của tôi, bấm \"Tôi không tham gia\" trước giờ chơi.",
      `Hủy ca trên web trước ít nhất ${FREE_CANCEL_HOURS} giờ; hủy khi còn dưới ${LATE_CANCEL_HOURS} giờ là một vi phạm.`,
      "Người đại diện chịu trách nhiệm về cả nhóm.",
    ],
  },
  {
    title: "Sử dụng sân",
    lines: [
      "Trước ca: kiểm tra mặt sân, thiết bị; nếu hư hỏng hoặc chưa dọn thì phản ánh ngay ở mục bên dưới (kèm ảnh).",
      `Đến sân: chụp ảnh check-in trong Lịch của tôi; vào trễ quá ${LATE_ARRIVAL_MINUTES} phút là vi phạm.`,
      "Sau ca: chụp ảnh check-out mặt sân đã dọn. CLB gửi ảnh và video đầu buổi, cuối buổi lên Zalo trong 20 phút.",
      "Ca cuối (20h): thu gom rác, tắt đèn, khóa van nước.",
      "Đi giày đế mềm, trang phục thể thao; không ăn uống trên sân, không kẹo cao su, thuốc lá, đồ uống có cồn, chất cháy nổ. Sân có camera 24/7.",
      "Chỉ cán bộ, giảng viên, sinh viên của trường. Giao hữu, giải đấu phải đăng ký danh sách khách với bảo vệ.",
      "Đội Xung kích kiểm tra đột xuất ít nhất 1 lần mỗi tuần.",
    ],
  },
  {
    title: "Điểm và xử lý vi phạm",
    lines: [
      `CLB, đội: ${CLUB_POINTS} điểm mỗi tháng. Trừ 0,5 (sai thủ tục, hủy muộn, trễ quá 10 phút), trừ 1 (không gửi ảnh/video, bỏ ca, để rác, sai giày, không trả thiết bị), trừ 2 (không tắt đèn, khóa nước; thuốc lá, rượu bia; đưa người ngoài vào; gây gổ).`,
      "Tổng điểm tháng dưới 8: khóa 1 tuần tháng sau; dưới 6: khóa 2 tuần; dưới 5: khóa 1 tháng và báo cáo Phòng TC-HC-QT.",
      "Cá nhân: hủy muộn, bỏ ca, không check-out, sai giày hoặc để rác: lần 1 cảnh cáo, lần 2 khóa quyền mượn sân 2 tuần, tiếp diễn khóa 1 tháng.",
      "Người đang bị khóa không được đăng ký và không được ghi tên cùng người khác.",
      "Ứng xử thiếu văn hóa, chiếm sân, đưa người ngoài vào: cảnh cáo, khóa đăng ký ít nhất 1 tháng. Làm hư hỏng phải đền bù 100%.",
    ],
  },
];

export default function HallRulesTab() {
  const [me, setMe] = useState<Me | null>(null);
  const [category, setCategory] = useState<string>(REPORT_CATEGORIES[0].key);
  const [content, setContent] = useState("");
  const [photos, setPhotos] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [formKey, setFormKey] = useState(0);

  const load = useCallback(async () => {
    const r = await call("/api/courts/me");
    if (r.ok) setMe(r.data);
  }, []);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load();
  }, [load]);

  async function send() {
    setBusy(true);
    const r = await post("/api/courts/reports", { category, content, photoIds: photos });
    setBusy(false);
    setMessage({ ok: r.ok, text: r.ok ? "Đã gửi tới Liên chi đoàn. Thông tin người gửi được giữ kín." : (r.data.error ?? "Không gửi được.") });
    if (r.ok) {
      setContent("");
      setPhotos([]);
      setFormKey((n) => n + 1);
    }
  }

  return (
    <div className="space-y-4">
      <section className="rounded-2xl border border-slate-200 bg-white p-4 text-sm shadow-sm">
        <h2 className="font-semibold text-slate-800">Liên hệ khi có sự cố</h2>
        <p className="mt-1 text-slate-600">Cán bộ Liên chi đoàn: {me?.unionContact ? <b>{me.unionContact}</b> : <i>chưa cập nhật</i>}</p>
        <p className="text-slate-600">Bảo vệ: {me?.securityPhone ? <b>{me.securityPhone}</b> : <i>chưa cập nhật</i>}</p>
      </section>

      {me && (me.penalty.lockedUntil || me.violations.length > 0) && (
        <section className="rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
          <h2 className="font-semibold">Vi phạm của bạn</h2>
          {me.penalty.lockedUntil && (
            <p className="mt-1 font-semibold text-red-700">
              Bạn bị khóa đăng ký sân đến {fmtIso(me.penalty.lockedUntil)} ({me.penalty.reason}).
            </p>
          )}
          <ul className="mt-1 list-disc pl-5">
            {me.violations.map((v) => (
              <li key={v.id}>
                {fmtIso(v.createdAt)}: {VIOLATIONS[v.type as ViolationType]?.label ?? v.type}
                {v.note ? ` (${v.note})` : ""}
              </li>
            ))}
          </ul>
        </section>
      )}

      {me && (
        <section className="rounded-2xl border border-slate-200 bg-white p-4 text-sm shadow-sm">
          <h2 className="font-semibold text-slate-800">Điểm CLB, đội tháng này</h2>
          <div className="mt-2 flex flex-wrap gap-2">
            {me.clubs.map((c) => (
              <span key={c.key} className="rounded-xl bg-slate-50 px-3 py-2 ring-1 ring-slate-200">
                {c.name}: <b>{c.points}</b>/{CLUB_POINTS}
                {c.lockedUntil && <span className="ml-2 font-semibold text-red-600">tạm khóa đến {fmtIso(c.lockedUntil)}</span>}
              </span>
            ))}
          </div>
        </section>
      )}

      <WeekPlan />

      <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
        <h2 className="flex items-center gap-2 font-semibold text-slate-800">
          Phản ánh, báo sự cố
          <Hint>Chỉ Liên chi đoàn đọc được; danh tính người gửi được bảo mật.</Hint>
        </h2>
        <select value={category} onChange={(e) => setCategory(e.target.value)} className={`${input} mt-2 block w-full`} aria-label="Loại phản ánh">
          {REPORT_CATEGORIES.map((c) => (
            <option key={c.key} value={c.key}>
              {c.label}
            </option>
          ))}
        </select>
        <textarea
          value={content}
          onChange={(e) => setContent(e.target.value)}
          rows={3}
          maxLength={2000}
          placeholder="Sân nào, lúc nào, sự việc thế nào"
          className={`${input} mt-2 block w-full`}
        />
        <PhotoPicker key={formKey} max={3} onChange={setPhotos} />
        {message && <p className={`mt-2 text-sm ${message.ok ? "text-green-700" : "text-red-600"}`}>{message.text}</p>}
        <button onClick={send} disabled={busy || content.trim().length < 5} className={`${btnPrimary} mt-2`}>
          {busy ? "Đang gửi..." : "Gửi phản ánh"}
        </button>
      </section>

      <section className="rounded-2xl border border-slate-200 bg-white p-4 text-sm shadow-sm">
        <h2 className="flex items-center gap-2 font-semibold text-slate-800">
          Quy định nhà thi đấu
          <Hint>Tóm tắt văn bản của Ban Chấp hành Liên chi đoàn Phân hiệu, ngày 09/12/2026.</Hint>
        </h2>
        {sections(me?.limits ?? DEFAULT_LIMITS).map((s) => (
          <details key={s.title} className="mt-2 rounded-xl bg-slate-50 px-3 py-2">
            <summary className="cursor-pointer font-medium text-slate-700">{s.title}</summary>
            <ul className="mt-1 list-disc space-y-1 pl-5 text-slate-600">
              {s.lines.map((l) => (
                <li key={l}>{l}</li>
              ))}
            </ul>
          </details>
        ))}
      </section>
    </div>
  );
}
