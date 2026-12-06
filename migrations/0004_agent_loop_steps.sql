CREATE TYPE "public"."loop_phase" AS ENUM('perceive', 'reason', 'act', 'observe');--> statement-breakpoint
ALTER TYPE "public"."run_step_type" ADD VALUE 'perception' BEFORE 'model';--> statement-breakpoint
ALTER TABLE "run_steps" ADD COLUMN "iteration" integer;--> statement-breakpoint
ALTER TABLE "run_steps" ADD COLUMN "phase" "loop_phase";