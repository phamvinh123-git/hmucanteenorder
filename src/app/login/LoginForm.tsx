"use client";

import Hint from "@/components/Hint";
import { useState } from "react";

export default function LoginForm() {
  const [phone, setPhone] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ phone, password }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "Đăng nhập thất bại.");
        return;
      }
      // The student page shows the meal-rules notice once per login until it is acknowledged.
      try {
        sessionStorage.setItem("canteenRulesPending", "1");
      } catch {}
      // The password was right. Make sure the browser really kept the login (some in-app browsers, private
      // windows or phones with a wrong clock drop the cookie, and the page then silently falls back to this
      // form with no message).
      const check = await fetch("/api/profile", { cache: "no-store", credentials: "same-origin" });
      if (!check.ok) {
        setError(
          "Mật khẩu đúng nhưng trình duyệt không lưu được phiên đăng nhập. Hãy mở trang bằng Chrome hoặc Safari (không dùng trình duyệt trong Zalo/Facebook), bật cookie, tắt chế độ ẩn danh và kiểm tra ngày giờ của điện thoại.",
        );
        return;
      }
      // A full page load (not the client router), so the new cookie is always sent and no cached redirect is reused.
      window.location.assign(data.mustChangePassword ? "/change-password" : "/");
      return;
    } catch {
      setError("Không kết nối được tới máy chủ. Hãy kiểm tra mạng rồi thử lại.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <form
      onSubmit={onSubmit}
      className="bg-white shadow-sm border border-red-100 rounded-xl p-6 space-y-4 animate-rise-in"
      style={{ animationDelay: "80ms" }}
    >
      <div>
        <label className="block text-sm font-medium text-slate-700 mb-1">Số điện thoại / Mã cán bộ / Mã sinh viên</label>
        <input
          type="text"
          autoComplete="username"
          autoCapitalize="characters"
          autoCorrect="off"
          spellCheck={false}
          required
          value={phone}
          onChange={(e) => setPhone(e.target.value)}
          className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none transition-colors focus:border-red-500 focus:ring-2 focus:ring-red-100"
          placeholder="09xxxxxxxx, mã cán bộ hoặc mã sinh viên"
        />
      </div>
      <div>
        <div className="mb-1 flex items-center gap-1.5">
          <label className="block text-sm font-medium text-slate-700">Mật khẩu</label>
          <Hint>
            Sinh viên mới dùng mật khẩu mặc định <b>123</b> do bộ phận bán hàng cấp.
          </Hint>
        </div>
        <input
          type={showPassword ? "text" : "password"}
          autoComplete="current-password"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          required
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none transition-colors focus:border-red-500 focus:ring-2 focus:ring-red-100"
          placeholder="Mật khẩu"
        />
        <label className="mt-1.5 flex items-center gap-1.5 text-xs text-slate-500">
          <input
            type="checkbox"
            checked={showPassword}
            onChange={(e) => setShowPassword(e.target.checked)}
            className="accent-red-600"
          />
          Hiện mật khẩu (để kiểm tra gõ đúng chưa)
        </label>
      </div>
      {error && <p className="text-sm text-red-600 animate-pop-in">{error}</p>}
      <button
        type="submit"
        disabled={loading}
        className="w-full rounded-lg bg-red-600 text-white py-2 text-sm font-medium shadow-sm hover:bg-red-700 hover:shadow-md hover:-translate-y-0.5 disabled:opacity-60 disabled:hover:translate-y-0 disabled:hover:shadow-sm"
      >
        {loading ? "Đang đăng nhập..." : "Đăng nhập"}
      </button>
    </form>
  );
}
