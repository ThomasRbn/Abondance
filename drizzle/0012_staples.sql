CREATE TABLE "staple_to_buy" (
	"meal_id" uuid NOT NULL,
	"ingredient_id" uuid NOT NULL,
	CONSTRAINT "staple_to_buy_meal_id_ingredient_id_pk" PRIMARY KEY("meal_id","ingredient_id")
);
--> statement-breakpoint
ALTER TABLE "ingredient" ADD COLUMN "staple" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "staple_to_buy" ADD CONSTRAINT "staple_to_buy_meal_id_planned_meal_id_fk" FOREIGN KEY ("meal_id") REFERENCES "public"."planned_meal"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "staple_to_buy" ADD CONSTRAINT "staple_to_buy_ingredient_id_ingredient_id_fk" FOREIGN KEY ("ingredient_id") REFERENCES "public"."ingredient"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "staple_to_buy_ingredient" ON "staple_to_buy" USING btree ("ingredient_id");