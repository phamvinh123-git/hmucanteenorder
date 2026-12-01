-- "Vua lam vua hoc" students order their meals online; those meals are kept in registrations of their own.
ALTER TABLE "User" ADD COLUMN "selfOrder" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "MealRegistration" ADD COLUMN "selfOrder" BOOLEAN NOT NULL DEFAULT false;
