CREATE TYPE "public"."run_status" AS ENUM('queued', 'running', 'succeeded', 'failed', 'cancelled');--> statement-breakpoint
CREATE TYPE "public"."run_step_type" AS ENUM('model', 'tool_call', 'tool_result', 'error');--> statement-breakpoint
CREATE TYPE "public"."run_trigger" AS ENUM('manual', 'cron');--> statement-breakpoint
CREATE TABLE "agent_versions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"agent_id" uuid NOT NULL,
	"number" integer NOT NULL,
	"instructions" text NOT NULL,
	"model" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "agent_versions_number_positive" CHECK ("agent_versions"."number" >= 1)
);
--> statement-breakpoint
CREATE TABLE "run_steps" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"run_id" uuid NOT NULL,
	"index" integer NOT NULL,
	"type" "run_step_type" NOT NULL,
	"text" text DEFAULT '' NOT NULL,
	"input_tokens" integer,
	"output_tokens" integer,
	"finish_reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "runs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"agent_id" uuid NOT NULL,
	"agent_version_id" uuid NOT NULL,
	"trigger" "run_trigger" NOT NULL,
	"status" "run_status" DEFAULT 'queued' NOT NULL,
	"input" text NOT NULL,
	"output" text,
	"error" text,
	"finish_reason" text,
	"input_tokens" integer,
	"output_tokens" integer,
	"total_tokens" integer,
	"cost_usd" numeric(12, 6),
	"scheduled_for" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"started_at" timestamp with time zone,
	"finished_at" timestamp with time zone,
	"duration_ms" integer,
	CONSTRAINT "runs_cron_scheduled_for" CHECK (("runs"."trigger" = 'cron') = ("runs"."scheduled_for" IS NOT NULL))
);
--> statement-breakpoint
-- Passo de dados (spec 002, RF3): cada agente existente ganha a v1 com a
-- configuração atual, que vira a versão atual. Coluna nula até o preenchimento.
ALTER TABLE "agent_configs" ADD COLUMN "current_version_id" uuid;--> statement-breakpoint
INSERT INTO "agent_versions" ("agent_id", "number", "instructions", "model", "created_at")
SELECT "agent_id", 1, "instructions", "model", "updated_at" FROM "agent_configs";--> statement-breakpoint
UPDATE "agent_configs" c SET "current_version_id" = v."id"
FROM "agent_versions" v WHERE v."agent_id" = c."agent_id" AND v."number" = 1;--> statement-breakpoint
ALTER TABLE "agent_configs" ALTER COLUMN "current_version_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "agent_versions" ADD CONSTRAINT "agent_versions_agent_id_agents_id_fk" FOREIGN KEY ("agent_id") REFERENCES "public"."agents"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "run_steps" ADD CONSTRAINT "run_steps_run_id_runs_id_fk" FOREIGN KEY ("run_id") REFERENCES "public"."runs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "runs" ADD CONSTRAINT "runs_agent_id_agents_id_fk" FOREIGN KEY ("agent_id") REFERENCES "public"."agents"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "runs" ADD CONSTRAINT "runs_agent_version_id_agent_versions_id_fk" FOREIGN KEY ("agent_version_id") REFERENCES "public"."agent_versions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "agent_versions_agent_id_number_unique" ON "agent_versions" USING btree ("agent_id","number");--> statement-breakpoint
CREATE UNIQUE INDEX "run_steps_run_id_index_unique" ON "run_steps" USING btree ("run_id","index");--> statement-breakpoint
CREATE INDEX "runs_agent_id_created_at_idx" ON "runs" USING btree ("agent_id","created_at" DESC NULLS LAST,"id" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "runs_agent_version_id_idx" ON "runs" USING btree ("agent_version_id");--> statement-breakpoint
CREATE UNIQUE INDEX "runs_agent_id_scheduled_for_unique" ON "runs" USING btree ("agent_id","scheduled_for") WHERE "runs"."scheduled_for" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "runs_active_idx" ON "runs" USING btree ("agent_id","status","created_at") WHERE "runs"."status" IN ('queued', 'running');--> statement-breakpoint
ALTER TABLE "agent_configs" ADD CONSTRAINT "agent_configs_current_version_id_agent_versions_id_fk" FOREIGN KEY ("current_version_id") REFERENCES "public"."agent_versions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "agent_configs_current_version_id_unique" ON "agent_configs" USING btree ("current_version_id");--> statement-breakpoint
CREATE INDEX "agent_configs_cron_enabled_idx" ON "agent_configs" USING btree ("agent_id") WHERE "agent_configs"."cron_enabled";