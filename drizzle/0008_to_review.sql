CREATE TABLE "recipe_page" (
	"photo_id" uuid PRIMARY KEY NOT NULL,
	"recipe_id" uuid NOT NULL,
	"position" integer NOT NULL,
	CONSTRAINT "recipe_page_position" UNIQUE("recipe_id","position")
);
--> statement-breakpoint
ALTER TABLE "recipe" ADD COLUMN "status" text DEFAULT 'approved' NOT NULL;--> statement-breakpoint
ALTER TABLE "recipe" ADD COLUMN "to_check" text[] DEFAULT '{}' NOT NULL;--> statement-breakpoint
ALTER TABLE "recipe_page" ADD CONSTRAINT "recipe_page_photo_id_photo_id_fk" FOREIGN KEY ("photo_id") REFERENCES "public"."photo"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recipe_page" ADD CONSTRAINT "recipe_page_recipe_id_recipe_id_fk" FOREIGN KEY ("recipe_id") REFERENCES "public"."recipe"("id") ON DELETE cascade ON UPDATE no action;