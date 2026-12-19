CREATE TABLE "ingredient" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"aisle" text,
	"piece_grams" numeric(9, 3),
	"grams_per_100_ml" numeric(9, 3),
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "ingredient_name_not_blank" CHECK (btrim("ingredient"."name") <> ''),
	CONSTRAINT "ingredient_piece_grams_positive" CHECK ("ingredient"."piece_grams" > 0),
	CONSTRAINT "ingredient_grams_per_100_ml_positive" CHECK ("ingredient"."grams_per_100_ml" > 0)
);
--> statement-breakpoint
CREATE TABLE "ingredient_name" (
	"key" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"ingredient_id" uuid NOT NULL
);
--> statement-breakpoint
ALTER TABLE "recipe_ingredient" ADD COLUMN "ingredient_id" uuid;--> statement-breakpoint
ALTER TABLE "ingredient_name" ADD CONSTRAINT "ingredient_name_ingredient_id_ingredient_id_fk" FOREIGN KEY ("ingredient_id") REFERENCES "public"."ingredient"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "ingredient_name_ingredient" ON "ingredient_name" USING btree ("ingredient_id");--> statement-breakpoint
ALTER TABLE "recipe_ingredient" ADD CONSTRAINT "recipe_ingredient_ingredient_id_ingredient_id_fk" FOREIGN KEY ("ingredient_id") REFERENCES "public"."ingredient"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "recipe_ingredient_ingredient" ON "recipe_ingredient" USING btree ("ingredient_id");