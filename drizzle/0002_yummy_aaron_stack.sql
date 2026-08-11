CREATE TABLE `cycles` (
	`id` text PRIMARY KEY NOT NULL,
	`owner_id` text NOT NULL,
	`idempotency_key` text NOT NULL,
	`start_day` text NOT NULL,
	`end_day` text NOT NULL,
	`timezone` text NOT NULL,
	`check_time` text NOT NULL,
	`status` text DEFAULT 'planned' NOT NULL,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	`updated_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	FOREIGN KEY (`owner_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "cycles_day_shape" CHECK(length("cycles"."start_day") = 10 and length("cycles"."end_day") = 10),
	CONSTRAINT "cycles_check_time_shape" CHECK(length("cycles"."check_time") = 5),
	CONSTRAINT "cycles_status_valid" CHECK("cycles"."status" in ('planned', 'active', 'completed'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `cycles_owner_idempotency_unique` ON `cycles` (`owner_id`,`idempotency_key`);--> statement-breakpoint
CREATE INDEX `idx_cycles_owner_status` ON `cycles` (`owner_id`,`status`);--> statement-breakpoint
CREATE INDEX `idx_cycles_owner_created` ON `cycles` (`owner_id`,`created_at`);--> statement-breakpoint
CREATE TABLE `daily_checks` (
	`id` text PRIMARY KEY NOT NULL,
	`owner_id` text NOT NULL,
	`cycle_id` text NOT NULL,
	`idempotency_key` text,
	`day` text NOT NULL,
	`status` text NOT NULL,
	`answer_main` integer DEFAULT false NOT NULL,
	`answer_stability` integer DEFAULT false NOT NULL,
	`answer_discipline` integer DEFAULT false NOT NULL,
	`completed` integer NOT NULL,
	`score` integer NOT NULL,
	`reflection` text,
	`submitted_at` text,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	`updated_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	FOREIGN KEY (`owner_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`cycle_id`) REFERENCES `cycles`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "daily_checks_status_valid" CHECK("daily_checks"."status" in ('submitted', 'missed')),
	CONSTRAINT "daily_checks_completed_valid" CHECK("daily_checks"."completed" between 0 and 3),
	CONSTRAINT "daily_checks_score_valid" CHECK("daily_checks"."score" in (0, 33, 67, 100)),
	CONSTRAINT "daily_checks_reflection_length" CHECK("daily_checks"."reflection" is null or length("daily_checks"."reflection") <= 160),
	CONSTRAINT "daily_checks_submission_consistency" CHECK(("daily_checks"."status" = 'missed' and "daily_checks"."submitted_at" is null and "daily_checks"."completed" = 0 and "daily_checks"."score" = 0) or ("daily_checks"."status" = 'submitted' and "daily_checks"."submitted_at" is not null))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `daily_checks_cycle_day_unique` ON `daily_checks` (`cycle_id`,`day`);--> statement-breakpoint
CREATE UNIQUE INDEX `daily_checks_owner_idempotency_unique` ON `daily_checks` (`owner_id`,`idempotency_key`);--> statement-breakpoint
CREATE INDEX `idx_daily_checks_owner_cycle` ON `daily_checks` (`owner_id`,`cycle_id`);--> statement-breakpoint
CREATE TABLE `focuses` (
	`id` text PRIMARY KEY NOT NULL,
	`owner_id` text NOT NULL,
	`cycle_id` text NOT NULL,
	`kind` text NOT NULL,
	`name` text NOT NULL,
	`start_point` text NOT NULL,
	`goal` text NOT NULL,
	`daily_criterion` text NOT NULL,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	`updated_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	FOREIGN KEY (`owner_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`cycle_id`) REFERENCES `cycles`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "focuses_kind_valid" CHECK("focuses"."kind" in ('main', 'stability', 'discipline')),
	CONSTRAINT "focuses_name_length" CHECK(length("focuses"."name") between 3 and 80),
	CONSTRAINT "focuses_start_length" CHECK(length("focuses"."start_point") between 3 and 240),
	CONSTRAINT "focuses_goal_length" CHECK(length("focuses"."goal") between 3 and 240),
	CONSTRAINT "focuses_criterion_length" CHECK(length("focuses"."daily_criterion") between 3 and 240)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `focuses_cycle_kind_unique` ON `focuses` (`cycle_id`,`kind`);--> statement-breakpoint
CREATE INDEX `idx_focuses_owner_cycle` ON `focuses` (`owner_id`,`cycle_id`);--> statement-breakpoint
CREATE TABLE `mutation_limits` (
	`owner_id` text NOT NULL,
	`action` text NOT NULL,
	`window_started_at` integer NOT NULL,
	`count` integer DEFAULT 1 NOT NULL,
	`updated_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	FOREIGN KEY (`owner_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "mutation_limits_count_positive" CHECK("mutation_limits"."count" > 0)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `mutation_limits_owner_action_unique` ON `mutation_limits` (`owner_id`,`action`);--> statement-breakpoint
CREATE TABLE `users` (
	`id` text PRIMARY KEY NOT NULL,
	`provider_subject` text NOT NULL,
	`email` text,
	`local_migration_completed_at` text,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	`updated_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `users_provider_subject_unique` ON `users` (`provider_subject`);--> statement-breakpoint
CREATE INDEX `idx_users_email` ON `users` (`email`);--> statement-breakpoint
INSERT INTO `users` (`id`, `provider_subject`, `email`, `created_at`, `updated_at`)
SELECT `id`, 'legacy-email:' || lower(`owner_email`), lower(`owner_email`), `created_at`, `updated_at`
FROM `profiles`;--> statement-breakpoint
PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_profiles` (
	`id` text PRIMARY KEY NOT NULL,
	`owner_id` text NOT NULL,
	`username` text NOT NULL,
	`display_name` text DEFAULT '' NOT NULL,
	`bio` text DEFAULT '' NOT NULL,
	`avatar_key` text,
	`username_changed_at` text,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	`updated_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	FOREIGN KEY (`owner_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "profiles_username_length" CHECK(length("username") between 3 and 20),
	CONSTRAINT "profiles_display_name_length" CHECK(length("display_name") between 2 and 40),
	CONSTRAINT "profiles_bio_length" CHECK(length("bio") <= 120)
);
--> statement-breakpoint
INSERT INTO `__new_profiles`("id", "owner_id", "username", "display_name", "bio", "avatar_key", "username_changed_at", "created_at", "updated_at")
SELECT "id", "id", "username",
  CASE WHEN length(trim("display_name")) >= 2 THEN trim("display_name") ELSE "username" END,
  substr(COALESCE("bio", ''), 1, 120), "avatar_key", "created_at", "created_at", "updated_at"
FROM `profiles`;--> statement-breakpoint
DROP TABLE `profiles`;--> statement-breakpoint
ALTER TABLE `__new_profiles` RENAME TO `profiles`;--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
CREATE UNIQUE INDEX `profiles_owner_id_unique` ON `profiles` (`owner_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `profiles_username_unique` ON `profiles` (`username`);
