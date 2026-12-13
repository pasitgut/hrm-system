-- Phase 5: idempotency ledger for leave write commands from line-bot-service.
CREATE TABLE IF NOT EXISTS "line_bot_command_keys" (
	"key" varchar(200) PRIMARY KEY NOT NULL,
	"leave_id" uuid,
	"response" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
