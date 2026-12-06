CREATE TYPE "public"."goal_status" AS ENUM('pending', 'in_progress', 'achieved', 'blocked');--> statement-breakpoint
CREATE TYPE "public"."loop_state" AS ENUM('idle', 'perceiving', 'reasoning', 'acting', 'observing', 'completed', 'stopped', 'failed');--> statement-breakpoint
CREATE TYPE "public"."loop_transition_event" AS ENUM('start', 'iterate', 'perceived', 'tool_chosen', 'answered', 'forced_stop', 'acted', 'error');--> statement-breakpoint
CREATE TABLE "run_transitions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"run_id" uuid NOT NULL,
	"index" integer NOT NULL,
	"from_state" "loop_state" NOT NULL,
	"to_state" "loop_state" NOT NULL,
	"event" "loop_transition_event" NOT NULL,
	"iteration" integer NOT NULL,
	"reason" text DEFAULT '' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "agent_versions" ADD COLUMN "objective" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "runs" ADD COLUMN "loop_state" "loop_state";--> statement-breakpoint
ALTER TABLE "runs" ADD COLUMN "objective" text;--> statement-breakpoint
ALTER TABLE "runs" ADD COLUMN "goal_status" "goal_status";--> statement-breakpoint
ALTER TABLE "runs" ADD COLUMN "goal_progress" text;--> statement-breakpoint
ALTER TABLE "run_transitions" ADD CONSTRAINT "run_transitions_run_id_runs_id_fk" FOREIGN KEY ("run_id") REFERENCES "public"."runs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "run_transitions_run_id_index_unique" ON "run_transitions" USING btree ("run_id","index");