CREATE TABLE `attribute_definitions` (
	`key` text PRIMARY KEY NOT NULL,
	`label` text NOT NULL,
	`category` text NOT NULL,
	`category_label` text NOT NULL,
	`value_type` text DEFAULT 'enum' NOT NULL,
	`enum_values_json` text,
	`description` text,
	`display_order` integer DEFAULT 0 NOT NULL,
	`is_comparable` integer DEFAULT 1 NOT NULL,
	`created_at` text DEFAULT (datetime('now')) NOT NULL
);
--> statement-breakpoint
CREATE INDEX `idx_attr_defs_category_order` ON `attribute_definitions` (`category`,`display_order`);--> statement-breakpoint
CREATE TABLE `rule_source_contents` (
	`source_id` integer PRIMARY KEY NOT NULL,
	`full_text` text NOT NULL,
	`sections_json` text,
	`updated_at` text DEFAULT (datetime('now')) NOT NULL,
	FOREIGN KEY (`source_id`) REFERENCES `rule_sources`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `rule_sources` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`school_id` integer NOT NULL,
	`source_type` text NOT NULL,
	`source_url` text,
	`external_id` text,
	`title` text,
	`published_at` text,
	`modified_at` text,
	`storage_key` text,
	`content_hash` text,
	`text_length` integer,
	`meta_json` text,
	`fetched_at` text DEFAULT (datetime('now')) NOT NULL,
	FOREIGN KEY (`school_id`) REFERENCES `schools`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `idx_rule_sources_school_id` ON `rule_sources` (`school_id`);--> statement-breakpoint
CREATE INDEX `idx_rule_sources_type` ON `rule_sources` (`source_type`);--> statement-breakpoint
CREATE UNIQUE INDEX `uidx_rule_sources_school_ext` ON `rule_sources` (`school_id`,`source_type`,`external_id`);--> statement-breakpoint
CREATE TABLE `rule_submissions` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`school_name` text NOT NULL,
	`school_code` text,
	`prefecture` text NOT NULL,
	`prefecture_name` text NOT NULL,
	`file_name` text NOT NULL,
	`file_type` text NOT NULL,
	`file_category` text NOT NULL,
	`file_size` integer NOT NULL,
	`storage_key` text NOT NULL,
	`note` text,
	`status` text DEFAULT 'received' NOT NULL,
	`submitted_at` text DEFAULT (datetime('now')) NOT NULL
);
--> statement-breakpoint
CREATE INDEX `idx_rule_submissions_prefecture` ON `rule_submissions` (`prefecture`);--> statement-breakpoint
CREATE INDEX `idx_rule_submissions_submitted_at` ON `rule_submissions` (`submitted_at`);--> statement-breakpoint
CREATE TABLE `school_attributes` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`school_id` integer NOT NULL,
	`attribute_key` text NOT NULL,
	`normalized_value` text NOT NULL,
	`display_value` text NOT NULL,
	`detail_summary` text,
	`gender_scope` text DEFAULT 'all' NOT NULL,
	`source_id` integer,
	`confidence` text DEFAULT 'verified' NOT NULL,
	`extracted_by` text,
	`updated_at` text DEFAULT (datetime('now')) NOT NULL,
	FOREIGN KEY (`school_id`) REFERENCES `schools`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`attribute_key`) REFERENCES `attribute_definitions`(`key`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`source_id`) REFERENCES `rule_sources`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE UNIQUE INDEX `uidx_school_attributes_school_key` ON `school_attributes` (`school_id`,`attribute_key`);--> statement-breakpoint
CREATE INDEX `idx_school_attributes_key_value` ON `school_attributes` (`attribute_key`,`normalized_value`);--> statement-breakpoint
CREATE INDEX `idx_school_attributes_school` ON `school_attributes` (`school_id`);--> statement-breakpoint
CREATE TABLE `school_clusters` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`school_id` integer NOT NULL,
	`model_version` text NOT NULL,
	`cluster_id` text NOT NULL,
	`cluster_name` text,
	`labels_json` text,
	`confidence` real,
	`metadata_json` text,
	`assigned_at` text DEFAULT (datetime('now')) NOT NULL,
	FOREIGN KEY (`school_id`) REFERENCES `schools`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `uidx_school_clusters_school_model` ON `school_clusters` (`school_id`,`model_version`);--> statement-breakpoint
CREATE INDEX `idx_school_clusters_model_cluster` ON `school_clusters` (`model_version`,`cluster_id`);--> statement-breakpoint
CREATE TABLE `school_embeddings` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`school_id` integer NOT NULL,
	`source_id` integer,
	`model_version` text NOT NULL,
	`dimensions` integer NOT NULL,
	`storage_key` text,
	`vector_json` text,
	`created_at` text DEFAULT (datetime('now')) NOT NULL,
	FOREIGN KEY (`school_id`) REFERENCES `schools`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`source_id`) REFERENCES `rule_sources`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE UNIQUE INDEX `uidx_school_embeddings_school_model` ON `school_embeddings` (`school_id`,`model_version`);--> statement-breakpoint
CREATE TABLE `school_scores` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`school_id` integer NOT NULL,
	`metric` text NOT NULL,
	`version` text NOT NULL,
	`value` real NOT NULL,
	`details_json` text,
	`computed_at` text DEFAULT (datetime('now')) NOT NULL,
	FOREIGN KEY (`school_id`) REFERENCES `schools`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `uidx_school_scores_school_metric_ver` ON `school_scores` (`school_id`,`metric`,`version`);--> statement-breakpoint
CREATE INDEX `idx_school_scores_metric_ver_value` ON `school_scores` (`metric`,`version`,`value`);--> statement-breakpoint
CREATE TABLE `schools` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`school_code` text NOT NULL,
	`name` text NOT NULL,
	`kana` text,
	`prefecture` text NOT NULL,
	`prefecture_name` text NOT NULL,
	`municipality` text,
	`owner_type` text DEFAULT 'public' NOT NULL,
	`gender_type` text DEFAULT 'coeducational' NOT NULL,
	`minkou_id` integer,
	`kousoku_url` text,
	`minkou_url` text,
	`created_at` text DEFAULT (datetime('now')) NOT NULL,
	`updated_at` text DEFAULT (datetime('now')) NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `schools_school_code_unique` ON `schools` (`school_code`);--> statement-breakpoint
CREATE UNIQUE INDEX `schools_minkou_id_unique` ON `schools` (`minkou_id`);--> statement-breakpoint
CREATE INDEX `idx_schools_prefecture` ON `schools` (`prefecture`);--> statement-breakpoint
CREATE INDEX `idx_schools_name` ON `schools` (`name`);