CREATE TABLE "stock_item" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"key" text NOT NULL,
	"name" text NOT NULL,
	"location" text NOT NULL,
	"quantity" numeric(9, 3),
	"unit" text,
	"level" text,
	"is_finished" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "stock_item_name_not_blank" CHECK (btrim("stock_item"."name") <> ''),
	CONSTRAINT "stock_item_quantity_positive" CHECK ("stock_item"."quantity" > 0),
	CONSTRAINT "stock_item_quantity_or_level" CHECK (num_nonnulls("stock_item"."quantity", "stock_item"."level") = 1 and ("stock_item"."unit" is null or "stock_item"."quantity" is not null))
);
--> statement-breakpoint
CREATE TABLE "stock_movement" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "stock_movement_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"item_id" uuid NOT NULL,
	"reason" text NOT NULL,
	"before" jsonb,
	"after" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"undone_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "stock_movement" ADD CONSTRAINT "stock_movement_item_id_stock_item_id_fk" FOREIGN KEY ("item_id") REFERENCES "public"."stock_item"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "stock_item_key" ON "stock_item" USING btree ("key");--> statement-breakpoint
CREATE INDEX "stock_movement_item" ON "stock_movement" USING btree ("item_id");