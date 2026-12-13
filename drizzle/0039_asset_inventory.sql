-- Asset inventory master: categories + individual units borrowable via
-- asset requests. Existing request lines stay free-text unless linked.
CREATE TABLE IF NOT EXISTS "asset_categories" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" varchar(120) NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "asset_categories_name_unique" UNIQUE("name"),
	CONSTRAINT "asset_categories_name_not_blank" CHECK (length(btrim("name")) > 0)
);
--> statement-breakpoint
CREATE TYPE "public"."asset_status" AS ENUM('available', 'borrowed', 'maintenance', 'retired');
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "assets" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" varchar(255) NOT NULL,
	"category_id" uuid,
	"serial_number" varchar(120),
	"status" "asset_status" DEFAULT 'available' NOT NULL,
	"current_request_id" uuid,
	"notes" text DEFAULT '' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "assets_serial_number_unique" UNIQUE("serial_number"),
	CONSTRAINT "assets_name_not_blank" CHECK (length(btrim("name")) > 0),
	CONSTRAINT "assets_version_positive" CHECK ("version" > 0),
	CONSTRAINT "assets_borrowed_requires_request" CHECK ("status" <> 'borrowed' OR "current_request_id" IS NOT NULL),
	CONSTRAINT "assets_category_id_asset_categories_id_fk" FOREIGN KEY ("category_id") REFERENCES "public"."asset_categories"("id") ON DELETE set null,
	CONSTRAINT "assets_current_request_id_asset_requests_id_fk" FOREIGN KEY ("current_request_id") REFERENCES "public"."asset_requests"("id") ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "assets_status_idx" ON "assets" USING btree ("status");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "assets_category_idx" ON "assets" USING btree ("category_id");
--> statement-breakpoint
ALTER TABLE "asset_request_items" ADD COLUMN IF NOT EXISTS "asset_id" uuid;
--> statement-breakpoint
DO $$ BEGIN
	ALTER TABLE "asset_request_items" ADD CONSTRAINT "asset_request_items_asset_id_assets_id_fk" FOREIGN KEY ("asset_id") REFERENCES "public"."assets"("id") ON DELETE set null;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
