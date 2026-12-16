CREATE TABLE "cache_entries" (
	"namespace" text NOT NULL,
	"key_hash" text NOT NULL,
	"value" jsonb NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "cache_entries_namespace_key_hash_pk" PRIMARY KEY("namespace","key_hash")
);
--> statement-breakpoint
CREATE INDEX "cache_entries_namespace_expires_at_idx" ON "cache_entries" USING btree ("namespace","expires_at");