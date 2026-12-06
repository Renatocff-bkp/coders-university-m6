CREATE TYPE "public"."execution_mode" AS ENUM('loop', 'single_shot');--> statement-breakpoint
ALTER TABLE "agent_versions" ADD COLUMN "temperature" numeric(3, 2);--> statement-breakpoint
ALTER TABLE "agent_versions" ADD COLUMN "execution_mode" "execution_mode" DEFAULT 'loop' NOT NULL;--> statement-breakpoint
ALTER TABLE "agent_versions" ADD CONSTRAINT "agent_versions_temperature_range" CHECK ("agent_versions"."temperature" IS NULL OR ("agent_versions"."temperature" >= 0 AND "agent_versions"."temperature" <= 2));