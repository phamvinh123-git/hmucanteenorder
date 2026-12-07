"use client";

import { useState } from "react";
import PageHeader from "@/components/PageHeader";
import { foldText } from "@/lib/text";

const ACTION_LABEL: Record<string, string> = {
  LOGIN: "Đăng nhập",
  LOGOUT: "Đăng xuất",
  CHANGE_PASSWORD: "Đổi mật khẩu",
  UPDATE_PROFILE: "Cập nhật hồ sơ",
  CREATE_STUDENT_ACCOUNT: "Tạo tài khoản sinh viên",
  CREATE_REGISTRATION: "Đăng ký suất ăn",
  UPDATE_STUDENT_INFO: "Cập nhật thông tin sinh viên",
  UPDATE_STUDENT_PHONE: "Đổi SĐT sinh viên",
  RECORD_MISSED_SESSION: "Ghi nhận buổi ăn bị bỏ sót",
  REMOVE_SESSION: "Xóa buổi ăn",
  FIX_STUDENT_SCHEDULE: "Sửa lịch ăn của sinh viên",
  IMPORT_OFFICERS: "Nhập danh sách cán bộ",
  DELETE_TEST_OFFICER: "Xóa tài khoản cán bộ thử",
  OFFICER_SAVE_WEEK: "Cán bộ đăng ký cơm tuần",
  ADD_CANCELLED_MEAL: "Thêm buổi đã hủy vào lịch",
  LOGIN_FAILED: "Đăng nhập không thành công",
  COURT_BOOK: "Đặt sân",
  COURT_CANCEL: "Hủy đặt sân",
  COURT_DECIDE: "Duyệt đặt sân",
  COURT_MANAGE: "Quản lý sân",
  COSTLY_ADD: "Giá vốn: thêm mục",
  COSTLY_DELETE: "Giá vốn: xóa mục",
  COSTLY_SHOP_ADD: "Giá vốn: thêm cơ sở",
  COSTLY_SHOP_DELETE: "Giá vốn: xóa cơ sở",
  OFFICER_REGISTER_FOR: "Đăng ký cơm hộ cán bộ",
  COMPACT_MAKEUPS: "Dồn buổi bù liền ngày",
  MERGE_DUPLICATES: "Gộp buổi ăn trùng",
  MOVE_DUPLICATE_SESSION: "Dời buổi ăn bị trùng",
  UPDATE_REGISTRATION: "Sửa gói ăn",
  REBALANCE_REGISTRATION: "Bù buổi còn thiếu cho sinh viên",
  REBALANCE_ALL: "Bù buổi còn thiếu cho tất cả sinh viên",
  AUTO_AUDIT: "Hệ thống tự truy soát số buổi ăn",
  UNDO_AUTO_AUDIT: "Hoàn tác truy soát tự động",
  PURGE_AUTO_AUDIT_LEFTOVERS: "Dọn buổi bù tự động đã hoàn tác",
  OFFICER_AUTO_REGISTER: "Tự động đăng ký cơm cho cán bộ",
  SET_OFFICER_DEPARTMENTS: "Nhập phòng ban cán bộ",
  CANCEL_SESSION: "Hủy buổi ăn",
  RESTORE_SESSION: "Khôi phục buổi ăn",
  CANCEL_SESSIONS_BULK: "Hủy nhiều buổi ăn",
  CLOSE_MEAL_DAY: "Hủy cơm cả ngày (trường nghỉ)",
  IMPORT_STUDENTS: "Nhập danh sách sinh viên",
  HEALTH_CHECK: "Rà soát tự động hằng ngày",
  MERGE_ACCOUNTS: "Gộp tài khoản",
  SELF_ORDER: "Sinh viên tự đăng ký suất ăn online",
  RESTORE_SESSIONS_BULK: "Khôi phục nhiều buổi ăn",
  BULK_PICKUP: "Tích/bỏ tích đã lấy hàng loạt",
  MOVE_SESSION: "Đổi ngày buổi ăn",
  DELETE_STUDENT: "Xóa sinh viên",
  RESET_ALL_STUDENTS: "Reset toàn bộ sinh viên",
  RESTORE_ARCHIVE: "Khôi phục bản lưu trữ",
  CREATE_USER: "Tạo tài khoản nhân sự",
  UPDATE_USER: "Cập nhật tài khoản",
  UPDATE_ORDER_CODE: "Sửa mã thứ tự",
  UPDATE_STUDENT_GROUP: "Sửa tổ",
  UPDATE_STUDENT_CLASS: "Sửa ngành/lớp",
  RESET_ORDER_CODES: "Reset mã thứ tự",
  BACKFILL_ORDER_CODES: "Gán mã cho SV chưa có mã",
};

const dateTimeFmt = new Intl.DateTimeFormat("vi-VN", {
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
});

export type LogRow = {
  id: string;
  action: string;
  detail: string | null;
  createdAt: string;
  userName: string;
};

export default function LogsView({ logs, limit }: { logs: LogRow[]; limit: number }) {
  const [search, setSearch] = useState("");

  const q = foldText(search);
  const visible = logs.filter((log) => {
    if (!q) return true;
    const label = ACTION_LABEL[log.action] ?? log.action;
    return (
      foldText(log.userName).includes(q) || foldText(label).includes(q) || foldText(log.detail ?? "").includes(q)
    );
  });

  return (
    <div className="space-y-4">
      <PageHeader title="Nhật ký hoạt động" subtitle={`${limit} hoạt động gần nhất trong hệ thống.`} />

      <div className="flex flex-wrap items-center gap-2 animate-rise-in">
        <input
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Tìm theo người thực hiện, hành động hoặc nội dung..."
          className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm outline-none transition-colors focus:border-red-500 focus:ring-2 focus:ring-red-100 sm:w-96"
        />
        <span className="text-xs text-slate-400">
          {search.trim() ? `${visible.length}/${logs.length} kết quả` : `${logs.length} hoạt động`}
        </span>
      </div>

      <div className="bg-white border border-slate-200 rounded-2xl shadow-sm divide-y divide-slate-100 animate-rise-in">
        {logs.length === 0 && <p className="p-4 text-sm text-slate-400">Chưa có hoạt động nào.</p>}
        {logs.length > 0 && visible.length === 0 && (
          <p className="p-4 text-sm text-slate-400">Không tìm thấy hoạt động nào khớp &quot;{search.trim()}&quot;.</p>
        )}
        {visible.map((log) => (
          <div
            key={log.id}
            className="p-3 text-sm flex flex-col sm:flex-row sm:items-center gap-1 sm:gap-4 hover:bg-red-50/40 transition-colors"
          >
            <span className="text-slate-400 sm:w-40 flex-shrink-0">
              {dateTimeFmt.format(new Date(log.createdAt))}
            </span>
            <span className="font-medium text-slate-700 sm:w-40 flex-shrink-0">{log.userName}</span>
            <span className="text-xs px-2 py-0.5 rounded-full bg-red-50 text-red-700 w-fit flex-shrink-0">
              {ACTION_LABEL[log.action] ?? log.action}
            </span>
            <span className="text-slate-500">{log.detail}</span>
          </div>
        ))}
      </div>
    </div>
  );
}
