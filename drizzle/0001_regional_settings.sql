ALTER TABLE "settings" ADD COLUMN "region" text DEFAULT 'FR' NOT NULL;--> statement-breakpoint
ALTER TABLE "settings" ADD CONSTRAINT "settings_currency_format" CHECK ("settings"."currency" ~ '^[A-Z]{3}$');--> statement-breakpoint
ALTER TABLE "settings" ADD CONSTRAINT "settings_region_format" CHECK ("settings"."region" ~ '^[A-Z]{2}$');