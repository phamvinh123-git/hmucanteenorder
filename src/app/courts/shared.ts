import { localDateKey } from "@/lib/client-session-rules";
import { FREE_CANCEL_HOURS, isIndividualKind, LATE_CANCEL_HOURS } from "@/lib/hall-rules";

// Small helpers and look-and-feel constants shared by the pieces of the "Đặt sân" screen.

export type Mode = "approval" | "instant" | null;
export type Status = "PENDING" | "UNION_APPROVED" | "APPROVED" | "REJECTED" | "CANCELLED";

export const STATUS_LABEL: Record<Status, string> = {
  PENDING: "Chờ Liên chi đoàn duyệt",
  UNION_APPROVED: "Chờ quản lý sân duyệt",
  APPROVED: "Đã duyệt",
  REJECTED: "Bị từ chối",
  CANCELLED: "Đã hủy",
};
export const STATUS_STYLE: Record<Status, string> = {
  PENDING: "bg-amber-50 text-amber-700",
  UNION_APPROVED: "bg-blue-50 text-blue-700",
  APPROVED: "bg-green-50 text-green-700",
  REJECTED: "bg-red-50 text-red-700",
  CANCELLED: "bg-slate-100 text-slate-500",
};

export const input =
  "rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-sm outline-none focus:border-red-500 focus:ring-2 focus:ring-red-100";
export const btnPrimary = "rounded-lg bg-red-600 px-4 py-1.5 text-sm font-semibold text-white hover:bg-red-700 disabled:opacity-50";
export const btnGhost = "rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm hover:bg-slate-50 disabled:opacity-50";

const WEEKDAY = ["CN", "T2", "T3", "T4", "T5", "T6", "T7"];

/** "2026-11-24" as "T3 24/11". */
export function fmtKey(key: string) {
  const [y, m, d] = key.split("-").map(Number);
  return `${WEEKDAY[new Date(y, m - 1, d).getDay()]} ${String(d).padStart(2, "0")}/${String(m).padStart(2, "0")}`;
}
export function fmtIso(iso: string) {
  return fmtKey(localDateKey(new Date(iso)));
}

/** The weekday (0 = Sunday ... 6 = Saturday) of a "2026-11-24" key. */
export function dayOfKey(key: string) {
  const [y, m, d] = key.split("-").map(Number);
  return new Date(y, m - 1, d).getDay();
}

export async function call(path: string, init?: RequestInit) {
  try {
    const res = await fetch(path, init);
    const data = await res.json().catch(() => ({}));
    return { ok: res.ok, data } as { ok: boolean; data: any }; // eslint-disable-line @typescript-eslint/no-explicit-any
  } catch {
    return { ok: false, data: { error: "Không kết nối được máy chủ, thử lại." } } as { ok: boolean; data: any }; // eslint-disable-line @typescript-eslint/no-explicit-any
  }
}
/** Asks before cancelling, saying what a late cancel of a badminton / table tennis session costs. */
export function confirmCancel(dayKey: string, startTime: string, kind: string) {
  const hours = (new Date(`${dayKey}T${startTime}:00`).getTime() - Date.now()) / 3600000;
  if (!isIndividualKind(kind) || hours >= FREE_CANCEL_HOURS) return window.confirm("Hủy lượt đặt này?");
  return window.confirm(
    hours < LATE_CANCEL_HOURS
      ? `Còn chưa đến ${LATE_CANCEL_HOURS} giờ: nếu lượt đã được duyệt, hủy sẽ bị ghi một vi phạm "Hủy ca muộn". Vẫn hủy?`
      : `Quy định yêu cầu hủy trước ít nhất ${FREE_CANCEL_HOURS} giờ. Hãy báo thêm trong nhóm điều phối. Vẫn hủy?`,
  );
}

/** Shrinks a photo in the browser (longest side 1280px) and sends it; returns its id. */
export async function uploadPhoto(file: File): Promise<{ id?: string; error?: string }> {
  try {
    const picture = await createImageBitmap(file, { imageOrientation: "from-image" });
    const scale = Math.min(1, 1280 / Math.max(picture.width, picture.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(picture.width * scale);
    canvas.height = Math.round(picture.height * scale);
    canvas.getContext("2d")!.drawImage(picture, 0, 0, canvas.width, canvas.height);
    let blob: Blob | null = null;
    for (let quality = 0.75; quality >= 0.35; quality -= 0.2) {
      blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, "image/jpeg", quality));
      if (blob && blob.size < 800_000) break;
    }
    if (!blob) return { error: "Không đọc được ảnh." };
    const form = new FormData();
    form.append("photo", blob, "photo.jpg");
    const r = await call("/api/photos", { method: "POST", body: form });
    return r.ok ? { id: r.data.id } : { error: r.data.error ?? "Không gửi được ảnh." };
  } catch {
    return { error: "Không đọc được ảnh, hãy chọn ảnh JPG hoặc PNG." };
  }
}

export const post = (path: string, body: unknown) =>
  call(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
export const patch = (path: string, body: unknown) =>
  call(path, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
