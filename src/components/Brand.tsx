"use client";

import { usePathname } from "next/navigation";

/** The name beside the logo: the whole site's name on the services home page, the canteen's everywhere else. */
export default function Brand() {
  const home = usePathname() === "/";
  return (
    <span className="hidden leading-tight sm:block">
      <span className="block text-sm font-bold text-red-700">{home ? "Dịch vụ tổng hợp" : "Căng tin Phân hiệu"}</span>
      <span className="block text-xs text-slate-500">{home ? "Phân hiệu ĐHYHN tại Thanh Hóa" : "ĐHYHN Thanh Hóa"}</span>
    </span>
  );
}
