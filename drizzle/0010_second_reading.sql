ALTER TABLE "recipe_import" ADD COLUMN "reread_of" uuid;--> statement-breakpoint
ALTER TABLE "recipe_import" ADD COLUMN "model" text;--> statement-breakpoint
ALTER TABLE "recipe_import" ADD COLUMN "reading" jsonb;--> statement-breakpoint
ALTER TABLE "recipe_import" ADD CONSTRAINT "recipe_import_reread_of_recipe_id_fk" FOREIGN KEY ("reread_of") REFERENCES "public"."recipe"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recipe_import" ADD CONSTRAINT "recipe_import_rereadOf_unique" UNIQUE("reread_of");