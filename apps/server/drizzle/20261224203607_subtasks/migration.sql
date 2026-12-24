CREATE TABLE "subtasks" (
	"id" uuid PRIMARY KEY,
	"task_id" uuid NOT NULL
);
--> statement-breakpoint
CREATE INDEX "subtasks_task_id_index" ON "subtasks" ("task_id");--> statement-breakpoint
ALTER TABLE "subtasks" ADD CONSTRAINT "subtasks_task_id_tasks_id_fkey" FOREIGN KEY ("task_id") REFERENCES "tasks"("id") ON DELETE CASCADE;