CREATE UNIQUE INDEX `cycles_id_owner_unique` ON `cycles` (`id`,`owner_id`);--> statement-breakpoint
PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_daily_checks` (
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
	FOREIGN KEY (`cycle_id`,`owner_id`) REFERENCES `cycles`(`id`,`owner_id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "daily_checks_status_valid" CHECK("status" in ('submitted', 'missed')),
	CONSTRAINT "daily_checks_completed_valid" CHECK("completed" between 0 and 3),
	CONSTRAINT "daily_checks_score_valid" CHECK("score" in (0, 33, 67, 100)),
	CONSTRAINT "daily_checks_reflection_length" CHECK("reflection" is null or length("reflection") <= 160),
	CONSTRAINT "daily_checks_submission_consistency" CHECK(("status" = 'missed' and "submitted_at" is null and "completed" = 0 and "score" = 0) or ("status" = 'submitted' and "submitted_at" is not null))
);
--> statement-breakpoint
INSERT INTO `__new_daily_checks`("id", "owner_id", "cycle_id", "idempotency_key", "day", "status", "answer_main", "answer_stability", "answer_discipline", "completed", "score", "reflection", "submitted_at", "created_at", "updated_at") SELECT "id", "owner_id", "cycle_id", "idempotency_key", "day", "status", "answer_main", "answer_stability", "answer_discipline", "completed", "score", "reflection", "submitted_at", "created_at", "updated_at" FROM `daily_checks`;--> statement-breakpoint
DROP TABLE `daily_checks`;--> statement-breakpoint
ALTER TABLE `__new_daily_checks` RENAME TO `daily_checks`;--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
CREATE UNIQUE INDEX `daily_checks_cycle_day_unique` ON `daily_checks` (`cycle_id`,`day`);--> statement-breakpoint
CREATE UNIQUE INDEX `daily_checks_owner_idempotency_unique` ON `daily_checks` (`owner_id`,`idempotency_key`);--> statement-breakpoint
CREATE INDEX `idx_daily_checks_owner_cycle` ON `daily_checks` (`owner_id`,`cycle_id`);--> statement-breakpoint
CREATE TABLE `__new_focuses` (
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
	FOREIGN KEY (`cycle_id`,`owner_id`) REFERENCES `cycles`(`id`,`owner_id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "focuses_kind_valid" CHECK("kind" in ('main', 'stability', 'discipline')),
	CONSTRAINT "focuses_name_length" CHECK(length("name") between 3 and 80),
	CONSTRAINT "focuses_start_length" CHECK(length("start_point") between 3 and 240),
	CONSTRAINT "focuses_goal_length" CHECK(length("goal") between 3 and 240),
	CONSTRAINT "focuses_criterion_length" CHECK(length("daily_criterion") between 3 and 240)
);
--> statement-breakpoint
INSERT INTO `__new_focuses`("id", "owner_id", "cycle_id", "kind", "name", "start_point", "goal", "daily_criterion", "created_at", "updated_at") SELECT "id", "owner_id", "cycle_id", "kind", "name", "start_point", "goal", "daily_criterion", "created_at", "updated_at" FROM `focuses`;--> statement-breakpoint
DROP TABLE `focuses`;--> statement-breakpoint
ALTER TABLE `__new_focuses` RENAME TO `focuses`;--> statement-breakpoint
CREATE UNIQUE INDEX `focuses_cycle_kind_unique` ON `focuses` (`cycle_id`,`kind`);--> statement-breakpoint
CREATE INDEX `idx_focuses_owner_cycle` ON `focuses` (`owner_id`,`cycle_id`);
