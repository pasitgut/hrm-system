ALTER TABLE "employees" ALTER COLUMN "code" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "employees" DROP CONSTRAINT IF EXISTS "employees_code_length_valid";--> statement-breakpoint
ALTER TABLE "employees" ADD CONSTRAINT "employees_code_length_valid" CHECK ("employees"."code" IS NULL OR char_length("employees"."code") = 4);--> statement-breakpoint
ALTER TABLE "asset_requests" ALTER COLUMN "borrower_employee_code" SET DEFAULT '';--> statement-breakpoint
ALTER TABLE "asset_requests" DROP CONSTRAINT IF EXISTS "asset_requests_borrower_code_length_valid";--> statement-breakpoint
ALTER TABLE "asset_requests" ADD CONSTRAINT "asset_requests_borrower_code_length_valid" CHECK ("asset_requests"."borrower_employee_code" = '' OR char_length("asset_requests"."borrower_employee_code") = 4);
