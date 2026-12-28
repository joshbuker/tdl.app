CREATE TABLE "taggings" (
	"id" uuid PRIMARY KEY,
	"task_id" uuid NOT NULL,
	"tag_id" uuid NOT NULL
);
--> statement-breakpoint
CREATE TABLE "tags" (
	"id" uuid PRIMARY KEY,
	"owner_id" uuid NOT NULL
);
--> statement-breakpoint
CREATE INDEX "taggings_task_id_index" ON "taggings" ("task_id");--> statement-breakpoint
CREATE INDEX "taggings_tag_id_index" ON "taggings" ("tag_id");--> statement-breakpoint
CREATE INDEX "tags_owner_id_index" ON "tags" ("owner_id");--> statement-breakpoint
ALTER TABLE "taggings" ADD CONSTRAINT "taggings_task_id_tasks_id_fkey" FOREIGN KEY ("task_id") REFERENCES "tasks"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "taggings" ADD CONSTRAINT "taggings_tag_id_tags_id_fkey" FOREIGN KEY ("tag_id") REFERENCES "tags"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "tags" ADD CONSTRAINT "tags_owner_id_user_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "user"("id");