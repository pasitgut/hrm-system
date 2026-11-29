ALTER TABLE "ot_rate_settings" ALTER COLUMN "holiday_multiplier" SET DEFAULT 2;
--> statement-breakpoint
ALTER TABLE "employees" ALTER COLUMN "ot_holiday_multiplier" SET DEFAULT 2;
--> statement-breakpoint
UPDATE "ot_rate_settings"
SET "holiday_multiplier" = 2, "updated_at" = now()
WHERE "id" = 1 AND "holiday_multiplier" = 3;
--> statement-breakpoint
UPDATE "employees"
SET "ot_holiday_multiplier" = 2, "updated_at" = now()
WHERE "ot_holiday_multiplier" = 3;
