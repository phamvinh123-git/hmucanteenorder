import { startOfDay, startOfMonth, addDays, startOfWeek } from "date-fns";
import type { MealType, Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { canBookSlot, canCancelSession } from "@/lib/session-rules";
import { localDateKey } from "@/lib/client-session-rules";
import { SELF_ORDER_NOTE, SELF_ORDER_WEEKS } from "@/lib/self-order-rules";

// Online meal ordering for the "vừa làm vừa học" classes: the student ticks days and meals, without going through the
// canteen. A cancelled meal is simply dropped (no make-up meal, nothing to pay); the canteen collects the money later
// from the report. These meals live in registrations marked `selfOrder`, one per month and price.

type Tx = Prisma.TransactionClient;

/** A self-order registration holds what is booked (plus what staff removed), so it never shows as short or over. */
export async function syncSelfOrderTotal(registrationId: string, tx: Tx = prisma) {
  const total = await tx.mealSession.count({
    where: { registrationId, OR: [{ status: { not: "CANCELLED" } }, { note: { startsWith: "Xóa thủ công" } }] },
  });
  await tx.mealRegistration.update({ where: { id: registrationId }, data: { totalSessions: total } });
}

const label = (date: Date, mealType: MealType) => `${localDateKey(date).split("-").reverse().join("/")} (${mealType === "LUNCH" ? "trưa" : "tối"})`;

/** Adds the ticked meals and drops the unticked ones, all or nothing, by the same cut-off times as everyone. */
export async function applySelfOrder(params: {
  studentId: string;
  add: { date: Date; mealType: MealType; price: number }[];
  remove: string[];
}) {
  const { studentId } = params;
  const today = startOfDay(new Date());
  // The last Sunday that can be ordered.
  const last = addDays(startOfWeek(today, { weekStartsOn: 1 }), SELF_ORDER_WEEKS * 7 - 1);

  return prisma.$transaction(
    async (tx) => {
      // Two taps on "Lưu" at once must not book a meal twice.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${studentId}))`;
      const touched = new Set<string>();

      for (const id of new Set(params.remove)) {
        const meal = await tx.mealSession.findUnique({ where: { id }, include: { registration: true } });
        if (!meal || meal.studentId !== studentId || !meal.registration.selfOrder) throw new Error("Có buổi ăn không hủy được ở đây.");
        const check = canCancelSession(meal);
        if (!check.ok) throw new Error(`${label(meal.date, meal.mealType)}: ${check.reason}`);
        await tx.mealSession.update({ where: { id }, data: { status: "CANCELLED", cancelledAt: new Date() } });
        touched.add(meal.registrationId);
      }

      let added = 0;
      for (const slot of params.add) {
        const date = startOfDay(slot.date);
        const { mealType, price } = slot;
        if (date < today || date > last) throw new Error(`Chỉ đặt được trong ${SELF_ORDER_WEEKS} tuần tính từ tuần này.`);
        const check = canBookSlot({ date, mealType });
        if (!check.ok) throw new Error(`${label(date, mealType)}: ${check.reason}`);

        const here = await tx.mealSession.findMany({
          where: { studentId, date, mealType },
          include: { registration: { select: { selfOrder: true } } },
        });
        if (here.some((x) => x.status !== "CANCELLED")) continue; // already booked

        const month = startOfMonth(date);
        const registration =
          (await tx.mealRegistration.findFirst({ where: { studentId, selfOrder: true, pricePerMeal: price, startDate: month } })) ??
          (await tx.mealRegistration.create({
            data: {
              studentId,
              selfOrder: true,
              startDate: month,
              totalSessions: 0,
              mealPattern: "BOTH",
              pricePerMeal: price,
              note: SELF_ORDER_NOTE,
              createdById: studentId,
            },
          }));
        // A meal dropped earlier comes back instead of piling up a second record for the same slot.
        const dropped = here.find((x) => x.registration.selfOrder && x.status === "CANCELLED" && x.note === null);
        if (dropped) {
          await tx.mealSession.update({
            where: { id: dropped.id },
            data: { status: "SCHEDULED", cancelledAt: null, price, registrationId: registration.id },
          });
          touched.add(dropped.registrationId);
        } else {
          await tx.mealSession.create({ data: { registrationId: registration.id, studentId, date, mealType, price } });
        }
        touched.add(registration.id);
        added++;
      }

      for (const id of touched) await syncSelfOrderTotal(id, tx);
      return { added, removed: new Set(params.remove).size };
    },
    { timeout: 20_000 },
  );
}
