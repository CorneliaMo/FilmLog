ALTER TABLE rolls ADD COLUMN status TEXT;
--> statement-breakpoint
ALTER TABLE rolls ADD COLUMN finishedAt INTEGER;
--> statement-breakpoint
ALTER TABLE rolls ADD COLUMN developingAt INTEGER;
--> statement-breakpoint
ALTER TABLE rolls ADD COLUMN archivedAt INTEGER;
--> statement-breakpoint
ALTER TABLE rolls ADD COLUMN lab TEXT;
--> statement-breakpoint
ALTER TABLE rolls ADD COLUMN developCost INTEGER;
--> statement-breakpoint
ALTER TABLE rolls ADD COLUMN developNotes TEXT;
--> statement-breakpoint
ALTER TABLE rolls ADD COLUMN pins TEXT;
--> statement-breakpoint
UPDATE rolls SET status=CASE WHEN [left]=0 THEN '已拍完' WHEN opened IS NOT NULL OR [left]<total THEN '拍摄中' ELSE '未开封' END;
--> statement-breakpoint
CREATE TABLE system_meta(key TEXT PRIMARY KEY,value TEXT NOT NULL);