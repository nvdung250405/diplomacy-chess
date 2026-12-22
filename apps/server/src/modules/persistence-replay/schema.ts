import type {
  FinishReason,
  MapSize,
  MapSnapshotV25,
  MatchConfig,
  MatchStatus,
  Order,
  PhaseType,
  PlayerStatus,
  PresetId,
  RelicType,
  RoomStatus,
  RoundResolution,
  WarlordId,
} from "@diplomacy-chess/game-core";
import { sql } from "drizzle-orm";
import {
  boolean,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  varchar,
} from "drizzle-orm/pg-core";

export type ChatChannelType = "PUBLIC" | "PRIVATE" | "SPECTATOR";
export type ModerationReportReason =
  | "HARASSMENT"
  | "HATE_SPEECH"
  | "SPAM"
  | "CHEATING_COLLUSION"
  | "OTHER";
export type ModerationReportStatus = "PENDING" | "REVIEWED" | "RESOLVED";

// 1. users
export const users = pgTable(
  "users",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    email: text("email"),
    username: text("username").notNull(),
    passwordHash: text("password_hash"),
    isGuest: boolean("is_guest").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("users_email_unique_idx").on(table.email).where(sql`${table.email} IS NOT NULL`),
    index("users_username_idx").on(table.username),
  ],
);

// 2. refresh_tokens
export const refreshTokens = pgTable(
  "refresh_tokens",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    tokenHash: text("token_hash").notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("refresh_tokens_token_hash_unique_idx").on(table.tokenHash),
    index("refresh_tokens_user_id_idx").on(table.userId),
  ],
);

// 3. rooms
export const rooms = pgTable(
  "rooms",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    roomCode: varchar("room_code", { length: 12 }).notNull(),
    hostUserId: uuid("host_user_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    status: varchar("status", { length: 16 }).$type<RoomStatus>().notNull().default("OPEN"),
    isPublic: boolean("is_public").notNull().default(true),
    preset: varchar("preset", { length: 24 }).$type<PresetId>().notNull().default("STANDARD"),
    mapSeed: integer("map_seed").notNull(),
    configJson: jsonb("config_json").$type<MatchConfig>().notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("rooms_room_code_unique_idx").on(table.roomCode),
    index("rooms_status_created_at_idx").on(table.status, table.createdAt),
  ],
);

// 4. room_members
export const roomMembers = pgTable(
  "room_members",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    roomId: uuid("room_id")
      .notNull()
      .references(() => rooms.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    isReady: boolean("is_ready").notNull().default(false),
    preferredWarlordId: text("preferred_warlord_id").$type<WarlordId | null>(),
    joinedAt: timestamp("joined_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [uniqueIndex("room_members_room_user_unique_idx").on(table.roomId, table.userId)],
);

// 5. matches
export const matches = pgTable(
  "matches",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    roomId: uuid("room_id")
      .notNull()
      .references(() => rooms.id, { onDelete: "restrict" }),
    status: varchar("status", { length: 16 }).$type<MatchStatus>().notNull().default("ACTIVE"),
    currentRound: integer("current_round").notNull().default(1),
    currentPhase: varchar("current_phase", { length: 32 })
      .$type<PhaseType>()
      .notNull()
      .default("PHASE_1_ACTION"),
    phaseEndsAt: timestamp("phase_ends_at", { withTimezone: true }),
    mapSize: integer("map_size").$type<MapSize>().notNull(),
    mapSeed: integer("map_seed").notNull(),
    rngSeed: integer("rng_seed").notNull(),
    configJson: jsonb("config_json").$type<MatchConfig>().notNull(),
    mapSnapshotJson: jsonb("map_snapshot_json").$type<MapSnapshotV25>().notNull(),
    stalemateCounter: integer("stalemate_counter").notNull().default(0),
    winnerWarlordsJson: jsonb("winner_warlords_json").$type<WarlordId[]>().notNull().default([]),
    finishReason: varchar("finish_reason", { length: 32 }).$type<FinishReason | null>(),
    finishedAt: timestamp("finished_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("matches_status_idx").on(table.status),
    index("matches_created_at_desc_idx").on(table.createdAt.desc()),
    index("matches_room_id_idx").on(table.roomId),
  ],
);

// 6. match_players
export const matchPlayers = pgTable(
  "match_players",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    matchId: uuid("match_id")
      .notNull()
      .references(() => matches.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    warlordId: varchar("warlord_id", { length: 32 }).$type<WarlordId>().notNull(),
    status: varchar("status", { length: 16 }).$type<PlayerStatus>().notNull().default("ALIVE"),
    relicBagJson: jsonb("relic_bag_json").$type<RelicType[]>().notNull().default([]),
    consecutiveAfkRounds: integer("consecutive_afk_rounds").notNull().default(0),
    isHost: boolean("is_host").notNull().default(false),
  },
  (table) => [
    uniqueIndex("match_players_match_warlord_unique_idx").on(table.matchId, table.warlordId),
    uniqueIndex("match_players_match_user_unique_idx").on(table.matchId, table.userId),
    index("match_players_user_id_idx").on(table.userId),
  ],
);

// 7. round_snapshots
export const roundSnapshots = pgTable(
  "round_snapshots",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    matchId: uuid("match_id")
      .notNull()
      .references(() => matches.id, { onDelete: "cascade" }),
    roundNumber: integer("round_number").notNull(),
    startStateJson: jsonb("start_state_json").$type<Record<string, unknown>>().notNull(),
    resolutionJson: jsonb("resolution_json").$type<RoundResolution>().notNull(),
    endStateJson: jsonb("end_state_json").$type<Record<string, unknown>>().notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [uniqueIndex("round_snapshots_match_round_unique_idx").on(table.matchId, table.roundNumber)],
);

// 8. round_orders
export const roundOrders = pgTable(
  "round_orders",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    matchId: uuid("match_id")
      .notNull()
      .references(() => matches.id, { onDelete: "cascade" }),
    roundNumber: integer("round_number").notNull(),
    warlordId: varchar("warlord_id", { length: 32 }).$type<WarlordId>().notNull(),
    ordersJson: jsonb("orders_json").$type<Order[]>().notNull().default([]),
    buildProvinces: jsonb("build_provinces").$type<string[]>().notNull().default([]),
    lockedAt: timestamp("locked_at", { withTimezone: true }),
    wasAfk: boolean("was_afk").notNull().default(false),
  },
  (table) => [
    uniqueIndex("round_orders_match_round_warlord_unique_idx").on(
      table.matchId,
      table.roundNumber,
      table.warlordId,
    ),
  ],
);

// 9. chat_channels
export const chatChannels = pgTable(
  "chat_channels",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    matchId: uuid("match_id")
      .notNull()
      .references(() => matches.id, { onDelete: "cascade" }),
    channelType: varchar("channel_type", { length: 16 }).$type<ChatChannelType>().notNull(),
    memberKey: varchar("member_key", { length: 128 }).notNull(),
    memberWarlordsJson: jsonb("member_warlords_json").$type<WarlordId[]>().notNull().default([]),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("chat_channels_match_type_member_key_unique_idx").on(
      table.matchId,
      table.channelType,
      table.memberKey,
    ),
  ],
);

// 10. chat_messages
export const chatMessages = pgTable(
  "chat_messages",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    channelId: uuid("channel_id")
      .notNull()
      .references(() => chatChannels.id, { onDelete: "cascade" }),
    matchId: uuid("match_id")
      .notNull()
      .references(() => matches.id, { onDelete: "cascade" }),
    senderUserId: uuid("sender_user_id").notNull(),
    senderWarlordId: varchar("sender_warlord_id", { length: 32 }).$type<WarlordId | null>(),
    roundNumber: integer("round_number").notNull(),
    content: text("content").notNull(),
    mentionedProvincesJson: jsonb("mentioned_provinces_json").$type<string[]>().notNull().default([]),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("chat_messages_channel_created_at_idx").on(table.channelId, table.createdAt),
    index("chat_messages_match_id_idx").on(table.matchId),
  ],
);

// 11. moderation_reports
export const moderationReports = pgTable(
  "moderation_reports",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    matchId: uuid("match_id")
      .notNull()
      .references(() => matches.id, { onDelete: "cascade" }),
    reporterUserId: uuid("reporter_user_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    reportedUserId: uuid("reported_user_id"),
    reportedWarlordId: varchar("reported_warlord_id", { length: 32 }).$type<WarlordId | null>(),
    channelId: uuid("channel_id"),
    messageId: uuid("message_id"),
    roundNumber: integer("round_number").notNull(),
    reason: varchar("reason", { length: 32 }).$type<ModerationReportReason>().notNull(),
    details: text("details"),
    status: varchar("status", { length: 16 })
      .$type<ModerationReportStatus>()
      .notNull()
      .default("PENDING"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("moderation_reports_status_created_at_idx").on(table.status, table.createdAt),
    index("moderation_reports_match_id_idx").on(table.matchId),
  ],
);
