CREATE TABLE IF NOT EXISTS "meetings" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"title" text NOT NULL,
	"notes" text DEFAULT '' NOT NULL,
	"next_meeting_note" text DEFAULT '' NOT NULL,
	"starts_at" timestamp with time zone NOT NULL,
	"location" text NOT NULL,
	"chair" text NOT NULL,
	"owner_user_id" uuid,
	"owner_name" text DEFAULT '' NOT NULL,
	"state" text DEFAULT 'scheduled' NOT NULL,
	"registration_open" boolean DEFAULT false NOT NULL,
	"share_token" text NOT NULL,
	"share_version" integer DEFAULT 1 NOT NULL,
	"demo" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "meetings_share_token_unique" UNIQUE("share_token"),
	CONSTRAINT "meetings_owner_user_id_users_id_fk" FOREIGN KEY ("owner_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action,
	CONSTRAINT "meeting_state_check" CHECK ("meetings"."state" in ('scheduled','active','completed'))
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "meetings_owner_date_idx" ON "meetings" USING btree ("owner_user_id","starts_at");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "meetings_starts_at_idx" ON "meetings" USING btree ("starts_at");
--> statement-breakpoint
ALTER TABLE "meetings" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
REVOKE ALL ON TABLE "meetings" FROM PUBLIC;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "participants" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"meeting_id" uuid NOT NULL,
	"employee_id" uuid NOT NULL,
	"name" text NOT NULL,
	"position" text NOT NULL,
	"checked_in_at" timestamp with time zone,
	CONSTRAINT "participants_meeting_id_meetings_id_fk" FOREIGN KEY ("meeting_id") REFERENCES "public"."meetings"("id") ON DELETE cascade ON UPDATE no action,
	CONSTRAINT "participants_employee_id_employees_id_fk" FOREIGN KEY ("employee_id") REFERENCES "public"."employees"("id") ON DELETE restrict ON UPDATE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "participants_meeting_employee_uq" ON "participants" USING btree ("meeting_id","employee_id");
--> statement-breakpoint
ALTER TABLE "participants" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
REVOKE ALL ON TABLE "participants" FROM PUBLIC;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "topics" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"meeting_id" uuid NOT NULL,
	"participant_id" uuid NOT NULL,
	"title" text NOT NULL,
	"details" text DEFAULT '' NOT NULL,
	"resolution" text DEFAULT '' NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"source" text DEFAULT 'manager' NOT NULL,
	"request_id" uuid DEFAULT gen_random_uuid() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "topics_meeting_id_meetings_id_fk" FOREIGN KEY ("meeting_id") REFERENCES "public"."meetings"("id") ON DELETE cascade ON UPDATE no action,
	CONSTRAINT "topics_participant_id_participants_id_fk" FOREIGN KEY ("participant_id") REFERENCES "public"."participants"("id") ON DELETE cascade ON UPDATE no action,
	CONSTRAINT "topic_status_check" CHECK ("topics"."status" in ('pending','approved','followup'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "topics_request_uq" ON "topics" USING btree ("meeting_id","request_id");
--> statement-breakpoint
ALTER TABLE "topics" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
REVOKE ALL ON TABLE "topics" FROM PUBLIC;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "suggestions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"meeting_id" uuid NOT NULL,
	"participant_id" uuid NOT NULL,
	"topic_id" uuid,
	"content" text NOT NULL,
	"request_id" uuid DEFAULT gen_random_uuid() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "suggestions_meeting_id_meetings_id_fk" FOREIGN KEY ("meeting_id") REFERENCES "public"."meetings"("id") ON DELETE cascade ON UPDATE no action,
	CONSTRAINT "suggestions_participant_id_participants_id_fk" FOREIGN KEY ("participant_id") REFERENCES "public"."participants"("id") ON DELETE cascade ON UPDATE no action,
	CONSTRAINT "suggestions_topic_id_topics_id_fk" FOREIGN KEY ("topic_id") REFERENCES "public"."topics"("id") ON DELETE set null ON UPDATE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "suggestions_request_uq" ON "suggestions" USING btree ("meeting_id","request_id");
--> statement-breakpoint
ALTER TABLE "suggestions" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
REVOKE ALL ON TABLE "suggestions" FROM PUBLIC;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "evaluations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"participant_id" uuid NOT NULL,
	"score" integer NOT NULL,
	"preparation" integer,
	"participation" integer,
	"quality" integer,
	"punctuality" integer,
	"comment" text DEFAULT '' NOT NULL,
	"evaluator_user_id" uuid,
	"evaluator_name" text DEFAULT '' NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "evaluations_participant_id_unique" UNIQUE("participant_id"),
	CONSTRAINT "evaluations_participant_id_participants_id_fk" FOREIGN KEY ("participant_id") REFERENCES "public"."participants"("id") ON DELETE cascade ON UPDATE no action,
	CONSTRAINT "evaluations_evaluator_user_id_users_id_fk" FOREIGN KEY ("evaluator_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action,
	CONSTRAINT "evaluation_score_check" CHECK ("evaluations"."score" between 1 and 10)
);
--> statement-breakpoint
ALTER TABLE "evaluations" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
REVOKE ALL ON TABLE "evaluations" FROM PUBLIC;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "participant_sessions" (
	"token_hash" text PRIMARY KEY NOT NULL,
	"participant_id" uuid NOT NULL,
	"meeting_id" uuid NOT NULL,
	"share_version" integer NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	CONSTRAINT "participant_sessions_participant_id_participants_id_fk" FOREIGN KEY ("participant_id") REFERENCES "public"."participants"("id") ON DELETE cascade ON UPDATE no action,
	CONSTRAINT "participant_sessions_meeting_id_meetings_id_fk" FOREIGN KEY ("meeting_id") REFERENCES "public"."meetings"("id") ON DELETE cascade ON UPDATE no action
);
--> statement-breakpoint
ALTER TABLE "participant_sessions" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
REVOKE ALL ON TABLE "participant_sessions" FROM PUBLIC;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "customer_feedback" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"customer_name" text NOT NULL,
	"house_number" text DEFAULT '' NOT NULL,
	"inspection_round" text DEFAULT '' NOT NULL,
	"received_date" date DEFAULT CURRENT_DATE NOT NULL,
	"channel" text NOT NULL,
	"category" text NOT NULL,
	"employee_id" uuid,
	"employee_name" text DEFAULT '' NOT NULL,
	"sentiment" text NOT NULL,
	"other_type" text,
	"content" text NOT NULL,
	"follow_up_status" text DEFAULT 'none' NOT NULL,
	"severity" text,
	"resolution" text DEFAULT '' NOT NULL,
	"cost" numeric(12, 2) DEFAULT 0 NOT NULL,
	"created_by_user_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "customer_feedback_employee_id_employees_id_fk" FOREIGN KEY ("employee_id") REFERENCES "public"."employees"("id") ON DELETE set null ON UPDATE no action,
	CONSTRAINT "customer_feedback_created_by_user_id_users_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action,
	CONSTRAINT "customer_feedback_sentiment_check" CHECK ("customer_feedback"."sentiment" in ('compliment','complaint','late')),
	CONSTRAINT "customer_feedback_other_type_check" CHECK (("customer_feedback"."sentiment" = 'late' and "customer_feedback"."other_type" in ('late','wrong_report')) or ("customer_feedback"."sentiment" <> 'late' and "customer_feedback"."other_type" is null)),
	CONSTRAINT "customer_feedback_followup_check" CHECK ("customer_feedback"."follow_up_status" in ('none','open','closed')),
	CONSTRAINT "customer_feedback_severity_check" CHECK ("customer_feedback"."severity" is null or "customer_feedback"."severity" in ('low','medium','high')),
	CONSTRAINT "customer_feedback_cost_nonnegative_check" CHECK ("customer_feedback"."cost" >= 0)
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "customer_feedback_created_idx" ON "customer_feedback" USING btree ("created_at");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "customer_feedback_received_idx" ON "customer_feedback" USING btree ("received_date");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "customer_feedback_sentiment_created_idx" ON "customer_feedback" USING btree ("sentiment","created_at");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "customer_feedback_followup_created_idx" ON "customer_feedback" USING btree ("follow_up_status","created_at");
--> statement-breakpoint
ALTER TABLE "customer_feedback" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
REVOKE ALL ON TABLE "customer_feedback" FROM PUBLIC;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "customer_feedback_images" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"feedback_id" uuid NOT NULL,
	"file_name" text NOT NULL,
	"mime_type" text NOT NULL,
	"size" integer NOT NULL,
	"storage_path" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "customer_feedback_images_feedback_id_customer_feedback_id_fk" FOREIGN KEY ("feedback_id") REFERENCES "public"."customer_feedback"("id") ON DELETE cascade ON UPDATE no action,
	CONSTRAINT "customer_feedback_images_mime_check" CHECK ("customer_feedback_images"."mime_type" in ('image/jpeg','image/png','image/webp','image/gif','image/avif')),
	CONSTRAINT "customer_feedback_images_size_check" CHECK ("customer_feedback_images"."size" > 0 and "customer_feedback_images"."size" <= 5242880)
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "customer_feedback_images_feedback_idx" ON "customer_feedback_images" USING btree ("feedback_id");
--> statement-breakpoint
ALTER TABLE "customer_feedback_images" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
REVOKE ALL ON TABLE "customer_feedback_images" FROM PUBLIC;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "feedback_settings" (
	"id" boolean PRIMARY KEY DEFAULT true NOT NULL,
	"enabled" boolean DEFAULT false NOT NULL,
	"updated_by_user_id" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "feedback_settings_updated_by_user_id_users_id_fk" FOREIGN KEY ("updated_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action,
	CONSTRAINT "feedback_settings_singleton_check" CHECK ("feedback_settings"."id" = true)
);
--> statement-breakpoint
ALTER TABLE "feedback_settings" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
REVOKE ALL ON TABLE "feedback_settings" FROM PUBLIC;
--> statement-breakpoint
UPDATE "role_permissions"
SET
	"permissions" = "permissions" || COALESCE(
		(
			SELECT jsonb_agg(to_jsonb(t.k) ORDER BY t.ord)
			FROM unnest(ARRAY['meetings.view', 'meetings.manage', 'meetings.evaluate', 'feedback.view', 'feedback.manage']) WITH ORDINALITY AS t(k, ord)
			WHERE NOT ("role_permissions"."permissions" ? t.k)
		),
		'[]'::jsonb
	),
	"updated_at" = now()
WHERE "role" = 'hr'
	AND jsonb_typeof("permissions") = 'array'
	AND NOT ("permissions" ?& ARRAY['meetings.view', 'meetings.manage', 'meetings.evaluate', 'feedback.view', 'feedback.manage']);
--> statement-breakpoint
UPDATE "role_permissions"
SET
	"permissions" = "permissions" || COALESCE(
		(
			SELECT jsonb_agg(to_jsonb(t.k) ORDER BY t.ord)
			FROM unnest(ARRAY['meetings.view', 'meetings.evaluate', 'feedback.view']) WITH ORDINALITY AS t(k, ord)
			WHERE NOT ("role_permissions"."permissions" ? t.k)
		),
		'[]'::jsonb
	),
	"updated_at" = now()
WHERE "role" = 'executive'
	AND jsonb_typeof("permissions") = 'array'
	AND NOT ("permissions" ?& ARRAY['meetings.view', 'meetings.evaluate', 'feedback.view']);
--> statement-breakpoint
UPDATE "users"
SET
	"permissions" = "permissions" || COALESCE(
		(
			SELECT jsonb_agg(to_jsonb(t.k) ORDER BY t.ord)
			FROM unnest(ARRAY['meetings.view', 'meetings.manage', 'meetings.evaluate', 'feedback.view', 'feedback.manage']) WITH ORDINALITY AS t(k, ord)
			WHERE NOT ("users"."permissions" ? t.k)
		),
		'[]'::jsonb
	),
	"updated_at" = now()
WHERE "role" = 'hr'
	AND jsonb_typeof("permissions") = 'array'
	AND NOT ("permissions" ?& ARRAY['meetings.view', 'meetings.manage', 'meetings.evaluate', 'feedback.view', 'feedback.manage']);
--> statement-breakpoint
UPDATE "users"
SET
	"permissions" = "permissions" || COALESCE(
		(
			SELECT jsonb_agg(to_jsonb(t.k) ORDER BY t.ord)
			FROM unnest(ARRAY['meetings.view', 'meetings.evaluate', 'feedback.view']) WITH ORDINALITY AS t(k, ord)
			WHERE NOT ("users"."permissions" ? t.k)
		),
		'[]'::jsonb
	),
	"updated_at" = now()
WHERE "role" = 'executive'
	AND jsonb_typeof("permissions") = 'array'
	AND NOT ("permissions" ?& ARRAY['meetings.view', 'meetings.evaluate', 'feedback.view']);
