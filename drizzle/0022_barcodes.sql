CREATE TABLE "barcode" (
	"code" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"product" text,
	"brand" text,
	"quantity" numeric(9, 3),
	"unit" text,
	"source" text NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "barcode_name_not_blank" CHECK (btrim("barcode"."name") <> ''),
	CONSTRAINT "barcode_quantity_positive" CHECK ("barcode"."quantity" > 0)
);
