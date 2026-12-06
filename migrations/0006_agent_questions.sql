ALTER TYPE "public"."loop_state" ADD VALUE 'waiting_user' BEFORE 'completed';--> statement-breakpoint
ALTER TYPE "public"."loop_transition_event" ADD VALUE 'asked' BEFORE 'error';--> statement-breakpoint
ALTER TYPE "public"."loop_transition_event" ADD VALUE 'resumed' BEFORE 'error';--> statement-breakpoint
ALTER TYPE "public"."run_status" ADD VALUE 'waiting_input' BEFORE 'succeeded';--> statement-breakpoint
CREATE TABLE "run_questions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"run_id" uuid NOT NULL,
	"round" integer NOT NULL,
	"index" integer NOT NULL,
	"question" text NOT NULL,
	"options" text[] DEFAULT '{}'::text[] NOT NULL,
	"answer" text,
	"answered_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "runs" ADD COLUMN "loop_checkpoint" jsonb;--> statement-breakpoint
ALTER TABLE "runs" ADD COLUMN "queued_at" timestamp with time zone DEFAULT now() NOT NULL;--> statement-breakpoint
-- Runs que já existiam entraram na fila quando foram criadas.
UPDATE "runs" SET "queued_at" = "created_at";--> statement-breakpoint
ALTER TABLE "run_questions" ADD CONSTRAINT "run_questions_run_id_runs_id_fk" FOREIGN KEY ("run_id") REFERENCES "public"."runs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "run_questions_run_id_round_index_unique" ON "run_questions" USING btree ("run_id","round","index");