CREATE TABLE `deliveries` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`token` text NOT NULL,
	`client_id` integer,
	`project_id` integer,
	`template` text DEFAULT 'livre' NOT NULL,
	`status` text DEFAULT 'rascunho' NOT NULL,
	`name` text NOT NULL,
	`title` text DEFAULT '' NOT NULL,
	`greeting` text DEFAULT '' NOT NULL,
	`cover_media_id` integer,
	`blocks` text DEFAULT '[]' NOT NULL,
	`items` text DEFAULT '[]' NOT NULL,
	`signature` text DEFAULT '' NOT NULL,
	`expires_at` text,
	`internal_notes` text DEFAULT '' NOT NULL,
	`published_at` integer,
	`view_count` integer DEFAULT 0 NOT NULL,
	`last_viewed_at` integer,
	`clicks` text DEFAULT '{}' NOT NULL,
	`feedback_rating` integer,
	`feedback_text` text DEFAULT '' NOT NULL,
	`feedback_allow_testimonial` integer DEFAULT false NOT NULL,
	`feedback_allow_portfolio` integer DEFAULT false NOT NULL,
	`feedback_at` integer,
	`created_by` integer,
	`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	`updated_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	FOREIGN KEY (`client_id`) REFERENCES `clients`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`cover_media_id`) REFERENCES `media`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`created_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE UNIQUE INDEX `deliveries_token_unique` ON `deliveries` (`token`);--> statement-breakpoint
CREATE INDEX `deliveries_client_idx` ON `deliveries` (`client_id`);--> statement-breakpoint
CREATE INDEX `deliveries_project_idx` ON `deliveries` (`project_id`);--> statement-breakpoint
CREATE INDEX `deliveries_status_idx` ON `deliveries` (`status`);