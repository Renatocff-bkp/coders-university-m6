ALTER TYPE "public"."run_trigger" ADD VALUE 'agent';--> statement-breakpoint
ALTER TABLE "agent_configs" ADD COLUMN "agent_trigger_enabled" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "agent_configs" ADD COLUMN "agent_trigger_target_id" uuid;--> statement-breakpoint
ALTER TABLE "agent_versions" ADD COLUMN "tools" text[] DEFAULT '{}'::text[] NOT NULL;--> statement-breakpoint
ALTER TABLE "runs" ADD COLUMN "parent_run_id" uuid;--> statement-breakpoint
ALTER TABLE "runs" ADD COLUMN "chain_depth" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "agent_configs" ADD CONSTRAINT "agent_configs_agent_trigger_target_id_agents_id_fk" FOREIGN KEY ("agent_trigger_target_id") REFERENCES "public"."agents"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "runs" ADD CONSTRAINT "runs_parent_run_id_runs_id_fk" FOREIGN KEY ("parent_run_id") REFERENCES "public"."runs"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "agent_configs_agent_trigger_target_id_idx" ON "agent_configs" USING btree ("agent_trigger_target_id") WHERE "agent_configs"."agent_trigger_target_id" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "runs_parent_run_id_idx" ON "runs" USING btree ("parent_run_id") WHERE "runs"."parent_run_id" IS NOT NULL;--> statement-breakpoint
ALTER TABLE "agent_configs" ADD CONSTRAINT "agent_configs_agent_trigger_target_not_self" CHECK ("agent_configs"."agent_trigger_target_id" IS NULL OR "agent_configs"."agent_trigger_target_id" <> "agent_configs"."agent_id");--> statement-breakpoint
ALTER TABLE "runs" ADD CONSTRAINT "runs_chain_depth_non_negative" CHECK ("runs"."chain_depth" >= 0);