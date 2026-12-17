ALTER TYPE "public"."loop_state" ADD VALUE 'waiting_approval' BEFORE 'completed';--> statement-breakpoint
ALTER TYPE "public"."loop_transition_event" ADD VALUE 'plan_proposed';--> statement-breakpoint
ALTER TYPE "public"."loop_transition_event" ADD VALUE 'approved';--> statement-breakpoint
ALTER TYPE "public"."loop_transition_event" ADD VALUE 'revision_requested';--> statement-breakpoint
ALTER TYPE "public"."loop_transition_event" ADD VALUE 'cancelled';--> statement-breakpoint
ALTER TYPE "public"."loop_transition_event" ADD VALUE 'tool_refused';--> statement-breakpoint
ALTER TYPE "public"."run_status" ADD VALUE 'waiting_approval' BEFORE 'succeeded';--> statement-breakpoint
CREATE TABLE "run_approvals" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"run_id" uuid NOT NULL,
	"round" integer NOT NULL,
	"summary" text NOT NULL,
	"steps" jsonb NOT NULL,
	"decision" text,
	"feedback" text,
	"decided_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "run_approvals_round_positive" CHECK ("run_approvals"."round" >= 1),
	CONSTRAINT "run_approvals_decision" CHECK ("run_approvals"."decision" IS NULL OR "run_approvals"."decision" IN ('approve', 'revise', 'cancel')),
	CONSTRAINT "run_approvals_decided_at" CHECK (("run_approvals"."decision" IS NULL) = ("run_approvals"."decided_at" IS NULL))
);
--> statement-breakpoint
ALTER TABLE "agent_versions" ADD COLUMN "requires_approval" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "run_approvals" ADD CONSTRAINT "run_approvals_run_id_runs_id_fk" FOREIGN KEY ("run_id") REFERENCES "public"."runs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "run_approvals_run_id_round_unique" ON "run_approvals" USING btree ("run_id","round");