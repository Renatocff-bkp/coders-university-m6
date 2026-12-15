CREATE TABLE "agent_memories" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"agent_id" uuid NOT NULL,
	"content" text NOT NULL,
	"content_key" text GENERATED ALWAYS AS (lower(btrim(content))) STORED,
	"search" "tsvector" GENERATED ALWAYS AS (to_tsvector('portuguese', content)) STORED,
	"source_run_id" uuid,
	"source_version_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "agent_memories_content_length" CHECK (char_length("agent_memories"."content") BETWEEN 1 AND 1000)
);
--> statement-breakpoint
ALTER TABLE "agent_configs" ADD COLUMN "memory_enabled" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "runs" ADD COLUMN "notes" jsonb DEFAULT '{}'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "agent_memories" ADD CONSTRAINT "agent_memories_agent_id_agents_id_fk" FOREIGN KEY ("agent_id") REFERENCES "public"."agents"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agent_memories" ADD CONSTRAINT "agent_memories_source_run_id_runs_id_fk" FOREIGN KEY ("source_run_id") REFERENCES "public"."runs"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agent_memories" ADD CONSTRAINT "agent_memories_source_version_id_agent_versions_id_fk" FOREIGN KEY ("source_version_id") REFERENCES "public"."agent_versions"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "agent_memories_agent_id_created_at_idx" ON "agent_memories" USING btree ("agent_id","created_at" DESC NULLS LAST,"id" DESC NULLS LAST);--> statement-breakpoint
CREATE UNIQUE INDEX "agent_memories_agent_id_content_key_unique" ON "agent_memories" USING btree ("agent_id","content_key");--> statement-breakpoint
CREATE INDEX "agent_memories_search_idx" ON "agent_memories" USING gin ("search");--> statement-breakpoint
CREATE INDEX "agent_memories_source_run_id_idx" ON "agent_memories" USING btree ("source_run_id") WHERE "agent_memories"."source_run_id" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "agent_memories_source_version_id_idx" ON "agent_memories" USING btree ("source_version_id") WHERE "agent_memories"."source_version_id" IS NOT NULL;