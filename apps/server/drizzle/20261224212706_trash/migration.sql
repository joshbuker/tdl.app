ALTER TABLE "lists" ADD COLUMN "trashed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "lists" ADD COLUMN "trashed_by" uuid;--> statement-breakpoint
ALTER TABLE "lists" ADD COLUMN "trash_hlc" text;--> statement-breakpoint
ALTER TABLE "tasks" ADD COLUMN "trashed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "tasks" ADD COLUMN "trashed_by" uuid;--> statement-breakpoint
ALTER TABLE "tasks" ADD COLUMN "trash_hlc" text;--> statement-breakpoint
ALTER TABLE "lists" ADD CONSTRAINT "lists_trashed_by_user_id_fkey" FOREIGN KEY ("trashed_by") REFERENCES "user"("id");--> statement-breakpoint
ALTER TABLE "tasks" ADD CONSTRAINT "tasks_trashed_by_user_id_fkey" FOREIGN KEY ("trashed_by") REFERENCES "user"("id");