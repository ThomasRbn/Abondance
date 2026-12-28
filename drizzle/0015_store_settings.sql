CREATE TABLE "store" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"retailer" text NOT NULL,
	"url" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "store_url_unique" UNIQUE("url"),
	CONSTRAINT "store_retailer_not_blank" CHECK (btrim("store"."retailer") <> '')
);
--> statement-breakpoint
ALTER TABLE "settings" ADD COLUMN "store_id" uuid;--> statement-breakpoint
ALTER TABLE "settings" ADD COLUMN "priorities" text[] DEFAULT '{"price","brand","organic"}' NOT NULL;--> statement-breakpoint
ALTER TABLE "settings" ADD COLUMN "tolerance" integer DEFAULT 20 NOT NULL;--> statement-breakpoint
ALTER TABLE "settings" ADD COLUMN "allow_larger" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "settings" ADD CONSTRAINT "settings_store_id_store_id_fk" FOREIGN KEY ("store_id") REFERENCES "public"."store"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "settings" ADD CONSTRAINT "settings_priorities_once_each" CHECK (cardinality("settings"."priorities") = 3 and "settings"."priorities" @> '{price,brand,organic}');--> statement-breakpoint
ALTER TABLE "settings" ADD CONSTRAINT "settings_tolerance_range" CHECK ("settings"."tolerance" between 0 and 50);