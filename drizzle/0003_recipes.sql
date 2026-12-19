CREATE TABLE "recipe" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"title" text NOT NULL,
	"servings" integer NOT NULL,
	"duration" integer,
	"appliance" text,
	"source" text,
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "recipe_title_not_blank" CHECK (btrim("recipe"."title") <> ''),
	CONSTRAINT "recipe_servings_positive" CHECK ("recipe"."servings" > 0),
	CONSTRAINT "recipe_duration_positive" CHECK ("recipe"."duration" > 0)
);
--> statement-breakpoint
CREATE TABLE "recipe_ingredient" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"recipe_id" uuid NOT NULL,
	"position" integer NOT NULL,
	"name" text NOT NULL,
	"quantity" numeric(9, 3),
	"unit" text,
	CONSTRAINT "recipe_ingredient_position" UNIQUE("recipe_id","position"),
	CONSTRAINT "recipe_ingredient_name_not_blank" CHECK (btrim("recipe_ingredient"."name") <> ''),
	CONSTRAINT "recipe_ingredient_quantity_positive" CHECK ("recipe_ingredient"."quantity" > 0)
);
--> statement-breakpoint
CREATE TABLE "recipe_step" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"recipe_id" uuid NOT NULL,
	"position" integer NOT NULL,
	"text" text NOT NULL,
	"appliance" text,
	"temperature" integer,
	"speed" text,
	"duration" integer,
	"program" text,
	CONSTRAINT "recipe_step_position" UNIQUE("recipe_id","position"),
	CONSTRAINT "recipe_step_text_not_blank" CHECK (btrim("recipe_step"."text") <> ''),
	CONSTRAINT "recipe_step_duration_positive" CHECK ("recipe_step"."duration" > 0)
);
--> statement-breakpoint
ALTER TABLE "recipe_ingredient" ADD CONSTRAINT "recipe_ingredient_recipe_id_recipe_id_fk" FOREIGN KEY ("recipe_id") REFERENCES "public"."recipe"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recipe_step" ADD CONSTRAINT "recipe_step_recipe_id_recipe_id_fk" FOREIGN KEY ("recipe_id") REFERENCES "public"."recipe"("id") ON DELETE cascade ON UPDATE no action;