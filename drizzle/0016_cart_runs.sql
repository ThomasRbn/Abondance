CREATE TABLE "cart_line" (
	"run_id" uuid NOT NULL,
	"position" integer NOT NULL,
	"name" text NOT NULL,
	"amounts" jsonb NOT NULL,
	"vague" boolean NOT NULL,
	"status" text,
	"product" text,
	"brand" text,
	"size" text,
	"count" integer,
	"price" numeric(9, 2),
	"url" text,
	"reason" text,
	CONSTRAINT "cart_line_run_id_position_pk" PRIMARY KEY("run_id","position"),
	CONSTRAINT "cart_line_name_not_blank" CHECK (btrim("cart_line"."name") <> ''),
	CONSTRAINT "cart_line_count_positive" CHECK ("cart_line"."count" > 0),
	CONSTRAINT "cart_line_price_not_negative" CHECK ("cart_line"."price" >= 0)
);
--> statement-breakpoint
CREATE TABLE "cart_run" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"store_id" uuid NOT NULL,
	"mode" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"done_at" timestamp with time zone,
	"closed_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "cart_line" ADD CONSTRAINT "cart_line_run_id_cart_run_id_fk" FOREIGN KEY ("run_id") REFERENCES "public"."cart_run"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cart_run" ADD CONSTRAINT "cart_run_store_id_store_id_fk" FOREIGN KEY ("store_id") REFERENCES "public"."store"("id") ON DELETE no action ON UPDATE no action;