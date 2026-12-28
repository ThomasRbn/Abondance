ALTER TABLE "planned_meal" ADD COLUMN "cooked_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "planned_meal" ADD COLUMN "used" jsonb;--> statement-breakpoint
ALTER TABLE "stock_movement" ADD COLUMN "meal_id" uuid;--> statement-breakpoint
ALTER TABLE "stock_movement" ADD CONSTRAINT "stock_movement_meal_id_planned_meal_id_fk" FOREIGN KEY ("meal_id") REFERENCES "public"."planned_meal"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "stock_movement_meal" ON "stock_movement" USING btree ("meal_id");