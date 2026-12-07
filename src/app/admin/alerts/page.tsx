import { requireUser } from "@/lib/guard";
import AppShell from "@/components/AppShell";
import { ensureDailyHealth, getReport, healthHistory } from "@/lib/health";
import AlertsView from "./AlertsView";

export const metadata = { title: "Cảnh báo - Dịch vụ tổng hợp Phân hiệu" };

export default async function AlertsPage() {
  const user = await requireUser({ roles: ["ADMIN"] });
  const report = await getReport();
  // The first visit of the day also writes the daily record.
  await ensureDailyHealth().catch((err) => console.error("Daily health check failed", err));
  const history = await healthHistory();

  return (
    <AppShell roles={user.roles} name={user.name}>
      <AlertsView initial={report} history={history} />
    </AppShell>
  );
}
