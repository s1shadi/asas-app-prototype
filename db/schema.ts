import { sql } from "drizzle-orm";
import {
  check,
  foreignKey,
  index,
  integer,
  sqliteTable,
  text,
  uniqueIndex,
} from "drizzle-orm/sqlite-core";

const timestamps = {
  createdAt: text("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
  updatedAt: text("updated_at").notNull().default(sql`CURRENT_TIMESTAMP`),
};

export const users = sqliteTable(
  "users",
  {
    id: text("id").primaryKey(),
    providerSubject: text("provider_subject").notNull(),
    email: text("email"),
    localMigrationCompletedAt: text("local_migration_completed_at"),
    ...timestamps,
  },
  (table) => [
    uniqueIndex("users_provider_subject_unique").on(table.providerSubject),
    index("idx_users_email").on(table.email),
  ],
);

export const profiles = sqliteTable(
  "profiles",
  {
    id: text("id").primaryKey(),
    ownerId: text("owner_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    username: text("username").notNull(),
    displayName: text("display_name").notNull().default(""),
    bio: text("bio").notNull().default(""),
    avatarKey: text("avatar_key"),
    usernameChangedAt: text("username_changed_at"),
    ...timestamps,
  },
  (table) => [
    uniqueIndex("profiles_owner_id_unique").on(table.ownerId),
    uniqueIndex("profiles_username_unique").on(table.username),
    check("profiles_username_length", sql`length(${table.username}) between 3 and 20`),
    check("profiles_display_name_length", sql`length(${table.displayName}) between 2 and 40`),
    check("profiles_bio_length", sql`length(${table.bio}) <= 120`),
  ],
);

export const cycles = sqliteTable(
  "cycles",
  {
    id: text("id").primaryKey(),
    ownerId: text("owner_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    idempotencyKey: text("idempotency_key").notNull(),
    startDay: text("start_day").notNull(),
    endDay: text("end_day").notNull(),
    timezone: text("timezone").notNull(),
    checkTime: text("check_time").notNull(),
    status: text("status", { enum: ["planned", "active", "completed"] })
      .notNull()
      .default("planned"),
    ...timestamps,
  },
  (table) => [
    uniqueIndex("cycles_owner_idempotency_unique").on(table.ownerId, table.idempotencyKey),
    uniqueIndex("cycles_id_owner_unique").on(table.id, table.ownerId),
    uniqueIndex("cycles_one_open_per_owner")
      .on(table.ownerId)
      .where(sql`${table.status} in ('planned', 'active')`),
    index("idx_cycles_owner_status").on(table.ownerId, table.status),
    index("idx_cycles_owner_created").on(table.ownerId, table.createdAt),
    check("cycles_day_shape", sql`length(${table.startDay}) = 10 and length(${table.endDay}) = 10`),
    check("cycles_check_time_shape", sql`length(${table.checkTime}) = 5`),
    check("cycles_status_valid", sql`${table.status} in ('planned', 'active', 'completed')`),
  ],
);

export const focuses = sqliteTable(
  "focuses",
  {
    id: text("id").primaryKey(),
    ownerId: text("owner_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    cycleId: text("cycle_id").notNull(),
    kind: text("kind", { enum: ["main", "stability", "discipline"] }).notNull(),
    name: text("name").notNull(),
    startPoint: text("start_point").notNull(),
    goal: text("goal").notNull(),
    dailyCriterion: text("daily_criterion").notNull(),
    ...timestamps,
  },
  (table) => [
    uniqueIndex("focuses_cycle_kind_unique").on(table.cycleId, table.kind),
    index("idx_focuses_owner_cycle").on(table.ownerId, table.cycleId),
    foreignKey({
      columns: [table.cycleId, table.ownerId],
      foreignColumns: [cycles.id, cycles.ownerId],
      name: "focuses_cycle_owner_fk",
    }).onDelete("cascade"),
    check("focuses_kind_valid", sql`${table.kind} in ('main', 'stability', 'discipline')`),
    check("focuses_name_length", sql`length(${table.name}) between 3 and 80`),
    check("focuses_start_length", sql`length(${table.startPoint}) between 3 and 240`),
    check("focuses_goal_length", sql`length(${table.goal}) between 3 and 240`),
    check("focuses_criterion_length", sql`length(${table.dailyCriterion}) between 3 and 240`),
  ],
);

export const dailyChecks = sqliteTable(
  "daily_checks",
  {
    id: text("id").primaryKey(),
    ownerId: text("owner_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    cycleId: text("cycle_id").notNull(),
    idempotencyKey: text("idempotency_key"),
    day: text("day").notNull(),
    status: text("status", { enum: ["submitted", "missed"] }).notNull(),
    answerMain: integer("answer_main", { mode: "boolean" }).notNull().default(false),
    answerStability: integer("answer_stability", { mode: "boolean" }).notNull().default(false),
    answerDiscipline: integer("answer_discipline", { mode: "boolean" }).notNull().default(false),
    completed: integer("completed").notNull(),
    score: integer("score").notNull(),
    reflection: text("reflection"),
    submittedAt: text("submitted_at"),
    ...timestamps,
  },
  (table) => [
    uniqueIndex("daily_checks_cycle_day_unique").on(table.cycleId, table.day),
    uniqueIndex("daily_checks_owner_idempotency_unique").on(table.ownerId, table.idempotencyKey),
    index("idx_daily_checks_owner_cycle").on(table.ownerId, table.cycleId),
    foreignKey({
      columns: [table.cycleId, table.ownerId],
      foreignColumns: [cycles.id, cycles.ownerId],
      name: "daily_checks_cycle_owner_fk",
    }).onDelete("cascade"),
    check("daily_checks_status_valid", sql`${table.status} in ('submitted', 'missed')`),
    check("daily_checks_completed_valid", sql`${table.completed} between 0 and 3`),
    check("daily_checks_score_valid", sql`${table.score} in (0, 33, 67, 100)`),
    check("daily_checks_reflection_length", sql`${table.reflection} is null or length(${table.reflection}) <= 160`),
    check(
      "daily_checks_submission_consistency",
      sql`(${table.status} = 'missed' and ${table.submittedAt} is null and ${table.completed} = 0 and ${table.score} = 0) or (${table.status} = 'submitted' and ${table.submittedAt} is not null)`,
    ),
  ],
);

export const mutationLimits = sqliteTable(
  "mutation_limits",
  {
    ownerId: text("owner_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    action: text("action").notNull(),
    windowStartedAt: integer("window_started_at").notNull(),
    count: integer("count").notNull().default(1),
    updatedAt: text("updated_at").notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  (table) => [
    uniqueIndex("mutation_limits_owner_action_unique").on(table.ownerId, table.action),
    check("mutation_limits_count_positive", sql`${table.count} > 0`),
  ],
);
