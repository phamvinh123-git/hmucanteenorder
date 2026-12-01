"use client";

import { usePathname } from "next/navigation";

const CAMPUS = "ĐHYHN Thanh Hóa";

/** The name beside the logo follows the part of the site being looked at; the canteen's is the default. */
function brandFor(path: string): [string, string] {
  if (path === "/" || path.startsWith("/admin")) return ["Dịch vụ tổng hợp", "Phân hiệu ĐHYHN tại Thanh Hóa"];
  if (path.startsWith("/courts")) return ["Thể thao Phân hiệu", CAMPUS];
  return ["Căng tin Phân hiệu", CAMPUS];
}

export default function Brand() {
  const [name, place] = brandFor(usePathname());
  return (
    <span className="hidden leading-tight sm:block">
      <span className="block text-sm font-bold text-red-700">{name}</span>
      <span className="block text-xs text-slate-500">{place}</span>
    </span>
  );
}
