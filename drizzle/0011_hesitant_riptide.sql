CREATE TABLE `alert_states` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`key` text NOT NULL,
	`notified_at` integer,
	`dismissed_at` integer,
	`dismissed_by` integer,
	`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	FOREIGN KEY (`dismissed_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE UNIQUE INDEX `alert_states_key_unique` ON `alert_states` (`key`);--> statement-breakpoint
CREATE TABLE `opportunities` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`client_id` integer NOT NULL,
	`title` text NOT NULL,
	`service_interest` text DEFAULT 'outro' NOT NULL,
	`source` text DEFAULT 'outro' NOT NULL,
	`owner_id` integer,
	`stage` text DEFAULT 'novo_contato' NOT NULL,
	`lost_reason` text DEFAULT '' NOT NULL,
	`value_cents` integer DEFAULT 0 NOT NULL,
	`next_action` text DEFAULT '' NOT NULL,
	`next_action_date` text,
	`notes` text DEFAULT '' NOT NULL,
	`lead_id` integer,
	`project_id` integer,
	`last_contact_at` integer,
	`closed_at` text,
	`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	`updated_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	FOREIGN KEY (`client_id`) REFERENCES `clients`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`owner_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`lead_id`) REFERENCES `leads`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `opportunities_stage_idx` ON `opportunities` (`stage`);--> statement-breakpoint
CREATE INDEX `opportunities_client_idx` ON `opportunities` (`client_id`);--> statement-breakpoint
CREATE INDEX `opportunities_owner_idx` ON `opportunities` (`owner_id`);--> statement-breakpoint
ALTER TABLE `client_interactions` ADD `opportunity_id` integer;--> statement-breakpoint
ALTER TABLE `clients` ADD `strategy` text DEFAULT '{}' NOT NULL;--> statement-breakpoint
ALTER TABLE `clients` ADD `strategy_share` text DEFAULT '[]' NOT NULL;--> statement-breakpoint
ALTER TABLE `notifications` ADD `dedupe_key` text;--> statement-breakpoint
CREATE INDEX `notifications_dedupe_idx` ON `notifications` (`dedupe_key`);--> statement-breakpoint
ALTER TABLE `proposals` ADD `opportunity_id` integer REFERENCES opportunities(id);--> statement-breakpoint
ALTER TABLE `users` ADD `hourly_cost_cents` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
-- Migração do funil: a etapa comercial que morava na ficha do cliente vira UMA oportunidade por cliente
-- (roda uma vez só; a ficha, o status dela e o histórico continuam como estavam).
INSERT INTO `opportunities` (`client_id`, `title`, `service_interest`, `source`, `owner_id`, `stage`, `lost_reason`, `value_cents`, `next_action`, `next_action_date`, `project_id`, `last_contact_at`, `closed_at`, `created_at`, `updated_at`)
SELECT
  c.`id`,
  COALESCE((SELECT p.`title` FROM `proposals` p WHERE p.`client_id` = c.`id` AND p.`is_template` = 0 ORDER BY p.`id` DESC LIMIT 1), 'Negociação anterior (funil antigo)'),
  c.`service_interest`,
  c.`source`,
  c.`owner_id`,
  CASE c.`status`
    WHEN 'novo_contato' THEN 'novo_contato'
    WHEN 'em_orcamento' THEN CASE WHEN EXISTS (SELECT 1 FROM `proposals` p WHERE p.`client_id` = c.`id` AND p.`is_template` = 0 AND p.`status` = 'enviada') THEN 'proposta_enviada' ELSE 'atendimento' END
    WHEN 'negociacao' THEN 'negociacao'
    WHEN 'perdido' THEN 'perdido'
    WHEN 'cancelado' THEN 'perdido'
    ELSE 'ganho'
  END,
  CASE c.`status` WHEN 'perdido' THEN c.`lost_reason` WHEN 'cancelado' THEN 'Cancelado (situação anterior da ficha do cliente)' ELSE '' END,
  COALESCE((
    SELECT MAX(0, CAST(ROUND(COALESCE((SELECT SUM(MAX(0, i.`quantity`) * MAX(0, i.`unit_price_cents`)) FROM `proposal_items` i WHERE i.`proposal_id` = p.`id` AND i.`kind` = 'incluso'), 0)) AS INTEGER) - CASE WHEN p.`discount_approved` = 1 THEN p.`discount_cents` ELSE 0 END)
    FROM `proposals` p WHERE p.`client_id` = c.`id` AND p.`is_template` = 0 ORDER BY p.`id` DESC LIMIT 1
  ), 0),
  c.`next_step`,
  c.`next_step_date`,
  CASE WHEN c.`status` IN ('fechado', 'em_producao', 'finalizado') THEN (SELECT MAX(j.`id`) FROM `projects` j WHERE j.`client_id` = c.`id`) ELSE NULL END,
  (SELECT MAX(n.`occurred_at`) FROM `client_interactions` n WHERE n.`client_id` = c.`id`),
  CASE WHEN c.`status` IN ('novo_contato', 'em_orcamento', 'negociacao') THEN NULL ELSE date(c.`updated_at` / 1000, 'unixepoch') END,
  c.`created_at`,
  c.`updated_at`
FROM `clients` c;
--> statement-breakpoint
UPDATE `proposals` SET `opportunity_id` = (SELECT o.`id` FROM `opportunities` o WHERE o.`client_id` = `proposals`.`client_id`) WHERE `is_template` = 0 AND `client_id` IS NOT NULL;
--> statement-breakpoint
UPDATE `client_interactions` SET `opportunity_id` = (SELECT o.`id` FROM `opportunities` o WHERE o.`client_id` = `client_interactions`.`client_id`);
