CREATE TABLE "shopping_edit" (
	"key" text PRIMARY KEY NOT NULL,
	"is_removed" boolean DEFAULT false NOT NULL,
	"quantity" numeric(9, 3),
	"unit" text,
	"checked_for" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "shopping_edit_quantity_positive" CHECK ("shopping_edit"."quantity" > 0)
);
--> statement-breakpoint
ALTER TABLE "extra_item" ADD COLUMN "is_leftover" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "planned_meal" ADD COLUMN "shopped_at" timestamp with time zone;