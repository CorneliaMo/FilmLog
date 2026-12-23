CREATE TABLE `logs` (
	`id` integer PRIMARY KEY NOT NULL,
	`time` integer NOT NULL,
	`rollId` integer,
	`modelId` integer NOT NULL,
	`kind` text NOT NULL,
	`before` text,
	`after` text,
	`location` text NOT NULL,
	FOREIGN KEY (`rollId`) REFERENCES `rolls`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`modelId`) REFERENCES `models`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `models` (
	`id` integer PRIMARY KEY NOT NULL,
	`created` integer NOT NULL,
	`updated` integer NOT NULL,
	`deleted` integer,
	`notes` text NOT NULL,
	`name` text NOT NULL,
	`iso` integer NOT NULL,
	`cover` text
);
--> statement-breakpoint
CREATE TABLE `rolls` (
	`id` integer PRIMARY KEY NOT NULL,
	`created` integer NOT NULL,
	`updated` integer NOT NULL,
	`deleted` integer,
	`notes` text NOT NULL,
	`code` text NOT NULL,
	`modelId` integer NOT NULL,
	`price` integer,
	`opened` text,
	`total` integer NOT NULL,
	`left` integer NOT NULL,
	`usedAt` integer,
	FOREIGN KEY (`modelId`) REFERENCES `models`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `rolls_code_unique` ON `rolls` (`code`);