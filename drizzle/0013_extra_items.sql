CREATE TABLE "extra_habit" (
	"key" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"times" integer DEFAULT 1 NOT NULL,
	"last_added_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "extra_item" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"key" text NOT NULL,
	"name" text NOT NULL,
	"quantity" numeric(9, 3),
	"unit" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "extra_item_name_not_blank" CHECK (btrim("extra_item"."name") <> ''),
	CONSTRAINT "extra_item_quantity_positive" CHECK ("extra_item"."quantity" > 0)
);
