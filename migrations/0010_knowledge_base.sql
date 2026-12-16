CREATE TYPE "public"."knowledge_document_status" AS ENUM('pending', 'processing', 'ready', 'failed');--> statement-breakpoint
CREATE TYPE "public"."knowledge_source_type" AS ENUM('text', 'file');--> statement-breakpoint
CREATE TABLE "knowledge_chunks" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"document_id" uuid NOT NULL,
	"chunk_index" integer NOT NULL,
	"content" text NOT NULL,
	"embedding" real[] NOT NULL,
	"embedding_model" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "knowledge_collections" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"namespace" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "knowledge_collections_name_length" CHECK (char_length("knowledge_collections"."name") BETWEEN 1 AND 80),
	CONSTRAINT "knowledge_collections_description_length" CHECK (char_length("knowledge_collections"."description") <= 500)
);
--> statement-breakpoint
CREATE TABLE "knowledge_documents" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"collection_id" uuid NOT NULL,
	"title" text NOT NULL,
	"source_type" "knowledge_source_type" NOT NULL,
	"file_name" text,
	"mime_type" text,
	"size_bytes" integer NOT NULL,
	"status" "knowledge_document_status" DEFAULT 'pending' NOT NULL,
	"error" text,
	"content_hash" text,
	"char_count" integer,
	"chunk_count" integer,
	"embedding_tokens" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"processed_at" timestamp with time zone,
	CONSTRAINT "knowledge_documents_title_length" CHECK (char_length("knowledge_documents"."title") BETWEEN 1 AND 200)
);
--> statement-breakpoint
ALTER TABLE "agent_versions" ADD COLUMN "knowledge_collection_ids" uuid[] DEFAULT '{}'::uuid[] NOT NULL;--> statement-breakpoint
ALTER TABLE "knowledge_chunks" ADD CONSTRAINT "knowledge_chunks_document_id_knowledge_documents_id_fk" FOREIGN KEY ("document_id") REFERENCES "public"."knowledge_documents"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "knowledge_documents" ADD CONSTRAINT "knowledge_documents_collection_id_knowledge_collections_id_fk" FOREIGN KEY ("collection_id") REFERENCES "public"."knowledge_collections"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "knowledge_chunks_document_id_chunk_index_unique" ON "knowledge_chunks" USING btree ("document_id","chunk_index");--> statement-breakpoint
CREATE UNIQUE INDEX "knowledge_collections_name_unique" ON "knowledge_collections" USING btree (lower("name"));--> statement-breakpoint
CREATE UNIQUE INDEX "knowledge_collections_namespace_unique" ON "knowledge_collections" USING btree ("namespace");--> statement-breakpoint
CREATE INDEX "knowledge_documents_collection_id_created_at_idx" ON "knowledge_documents" USING btree ("collection_id","created_at" DESC NULLS LAST,"id" DESC NULLS LAST);--> statement-breakpoint
CREATE UNIQUE INDEX "knowledge_documents_collection_id_content_hash_unique" ON "knowledge_documents" USING btree ("collection_id","content_hash") WHERE "knowledge_documents"."content_hash" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "knowledge_documents_active_updated_at_idx" ON "knowledge_documents" USING btree ("updated_at") WHERE "knowledge_documents"."status" IN ('pending', 'processing');--> statement-breakpoint
CREATE INDEX "agent_versions_knowledge_collection_ids_idx" ON "agent_versions" USING gin ("knowledge_collection_ids");