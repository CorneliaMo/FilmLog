ALTER TABLE `logs` ADD `operationId` text;--> statement-breakpoint
ALTER TABLE `logs` ADD `syncedAt` integer;--> statement-breakpoint
CREATE UNIQUE INDEX `logs_operationId_unique` ON `logs` (`operationId`);