CREATE TABLE "purchase" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"product" text,
	"amounts" jsonb NOT NULL,
	"vague" boolean NOT NULL,
	"quantity" numeric(9, 3),
	"unit" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"settled_at" timestamp with time zone,
	CONSTRAINT "purchase_name_not_blank" CHECK (btrim("purchase"."name") <> ''),
	CONSTRAINT "purchase_quantity_positive" CHECK ("purchase"."quantity" > 0)
);
--> statement-breakpoint
CREATE INDEX "purchase_to_settle" ON "purchase" USING btree ("created_at") WHERE "purchase"."settled_at" is null;