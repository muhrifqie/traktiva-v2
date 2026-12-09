CREATE TABLE `clip_projects` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`title` text NOT NULL,
	`source` text NOT NULL,
	`folder` text NOT NULL,
	`duration` real,
	`options` text NOT NULL,
	`status` text DEFAULT 'draft' NOT NULL,
	`error` text,
	`created_at` integer DEFAULT (unixepoch()) NOT NULL,
	`updated_at` integer DEFAULT (unixepoch()) NOT NULL
);
--> statement-breakpoint
CREATE TABLE `clips` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`project_id` integer NOT NULL,
	`start` real NOT NULL,
	`end` real NOT NULL,
	`title` text DEFAULT '' NOT NULL,
	`hook` text DEFAULT '' NOT NULL,
	`cover_title` text DEFAULT '' NOT NULL,
	`caption` text DEFAULT '' NOT NULL,
	`tags` text NOT NULL,
	`origin` text DEFAULT 'manual' NOT NULL,
	`score` real,
	`selected` integer DEFAULT true NOT NULL,
	`status` text DEFAULT 'planned' NOT NULL,
	`video` text,
	`cover` text,
	`error` text,
	FOREIGN KEY (`project_id`) REFERENCES `clip_projects`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `clips_project_idx` ON `clips` (`project_id`);