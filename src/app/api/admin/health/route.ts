import { NextRequest, NextResponse } from "next/server";
import { canAccessAdmin, getSession } from "@/lib/auth";
import { ensureDailyHealth, getReport, healthHistory } from "@/lib/health";

// The report of the "Cảnh báo" page. `?fresh=1` makes a new one instead of using the one from the last 5 minutes.
export async function GET(req: NextRequest) {
  const session = await getSession();
  if (!session || !canAccessAdmin(session.roles)) {
    return NextResponse.json({ error: "Chỉ Admin được xem cảnh báo." }, { status: 403 });
  }
  const report = await getReport(req.nextUrl.searchParams.get("fresh") === "1");
  await ensureDailyHealth().catch(() => {});
  return NextResponse.json({ report, history: await healthHistory() });
}
