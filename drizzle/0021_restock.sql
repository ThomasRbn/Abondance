CREATE TABLE "restock" (
	"key" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"quantity" numeric(9, 3),
	"unit" text,
	"settled_at" timestamp with time zone,
	CONSTRAINT "restock_name_not_blank" CHECK (btrim("restock"."name") <> ''),
	CONSTRAINT "restock_quantity_positive" CHECK ("restock"."quantity" > 0)
);
--> statement-breakpoint
ALTER TABLE "stock_item" ADD COLUMN "is_uncertain" boolean DEFAULT false NOT NULL;