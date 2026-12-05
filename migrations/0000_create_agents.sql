CREATE TYPE "public"."agent_status" AS ENUM('active', 'archived');--> statement-breakpoint
CREATE TABLE "agent_configs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"agent_id" uuid NOT NULL,
	"instructions" text NOT NULL,
	"model" text NOT NULL,
	"endpoint_enabled" boolean DEFAULT true NOT NULL,
	"cron_enabled" boolean DEFAULT false NOT NULL,
	"cron_expression" text,
	"cron_timezone" text DEFAULT 'UTC' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "agent_configs_cron_expression_required" CHECK ("agent_configs"."cron_enabled" = false OR "agent_configs"."cron_expression" IS NOT NULL)
);
--> statement-breakpoint
CREATE TABLE "agents" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"status" "agent_status" DEFAULT 'active' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"archived_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "agent_configs" ADD CONSTRAINT "agent_configs_agent_id_agents_id_fk" FOREIGN KEY ("agent_id") REFERENCES "public"."agents"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "agent_configs_agent_id_unique" ON "agent_configs" USING btree ("agent_id");--> statement-breakpoint
CREATE UNIQUE INDEX "agents_active_name_unique" ON "agents" USING btree (lower("name")) WHERE "agents"."status" = 'active';--> statement-breakpoint
CREATE INDEX "agents_status_created_at_idx" ON "agents" USING btree ("status","created_at" DESC NULLS LAST);