ALTER TABLE "shopping_edit" ADD COLUMN "answer" text;--> statement-breakpoint
ALTER TABLE "shopping_edit" ADD COLUMN "answered_for" text;--> statement-breakpoint
ALTER TABLE "shopping_edit" ADD COLUMN "movements" integer[] DEFAULT '{}' NOT NULL;--> statement-breakpoint
ALTER TABLE "shopping_edit" ADD CONSTRAINT "shopping_edit_answer_with_need" CHECK (num_nonnulls("shopping_edit"."answer", "shopping_edit"."answered_for") in (0, 2));