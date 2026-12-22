import { randomUUID } from "node:crypto";
import {
  generateValidatedMap,
  resolveMatchConfig,
  type Order,
  type RoundResolution,
} from "@diplomacy-chess/game-core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PgAuthRepository } from "../../apps/server/src/modules/auth/pg-repository.js";
import { PgChatRepository } from "../../apps/server/src/modules/diplomacy-chat/pg-repository.js";
import { PgLobbyRepository } from "../../apps/server/src/modules/lobby/pg-repository.js";
import type { SerializedMatchState } from "../../apps/server/src/modules/match-runtime/types.js";
import { PgModerationRepository } from "../../apps/server/src/modules/moderation/pg-repository.js";
import {
  createDatabase,
  type DatabaseConnection,
} from "../../apps/server/src/modules/persistence-replay/db.js";
import { runMigrations } from "../../apps/server/src/modules/persistence-replay/migrate.js";
import { PgMatchRepository } from "../../apps/server/src/modules/persistence-replay/pg-match-repository.js";
import { AppError } from "../../apps/server/src/shared/errors.js";

const STAGING_DATABASE_URL =
  process.env.STAGING_DATABASE_URL ??
  "postgresql://postgres:postgres@localhost:54329/diplomacy_staging";

describe("Real PostgreSQL & Drizzle Repositories (Staging)", () => {
  let connection: DatabaseConnection;
  let authRepo: PgAuthRepository;
  let lobbyRepo: PgLobbyRepository;
  let matchRepo: PgMatchRepository;
  let chatRepo: PgChatRepository;
  let moderationRepo: PgModerationRepository;

  beforeAll(async () => {
    // Migrations must apply cleanly and be idempotent
    await runMigrations(STAGING_DATABASE_URL);
    await runMigrations(STAGING_DATABASE_URL);

    connection = createDatabase(STAGING_DATABASE_URL);
    authRepo = new PgAuthRepository(connection.db);
    lobbyRepo = new PgLobbyRepository(connection.db);
    matchRepo = new PgMatchRepository(connection.db);
    chatRepo = new PgChatRepository(connection.db);
    moderationRepo = new PgModerationRepository(connection.db);
  });

  afterAll(async () => {
    await connection.close();
  });

  it("verifies PgAuthRepository partial unique index, upgrade-guest ID preservation, and token rotation", async () => {
    const suffix = randomUUID().slice(0, 8);
    const email = `staging_${suffix}@daiviet.vn`;

    // Multiple guests with email = null must NOT violate users_email_unique_idx
    const guest1 = await authRepo.createUser({
      email: null,
      username: `GuestA_${suffix}`,
      passwordHash: null,
      isGuest: true,
    });
    const guest2 = await authRepo.createUser({
      email: null,
      username: `GuestB_${suffix}`,
      passwordHash: null,
      isGuest: true,
    });
    expect(guest1.id).not.toBe(guest2.id);
    expect(guest1.isGuest).toBe(true);
    expect(guest2.email).toBeNull();

    // Upgrade guest1 keeps exact user.id
    const upgraded = await authRepo.upgradeGuestUser({
      userId: guest1.id,
      email,
      username: `Upgraded_${suffix}`,
      passwordHash: "scrypt:salt:hash",
    });
    expect(upgraded?.id).toBe(guest1.id);
    expect(upgraded?.isGuest).toBe(false);
    expect(upgraded?.email).toBe(email.toLowerCase());

    // Duplicate email must be rejected by PostgreSQL partial unique index and mapped to 409 ERR_CONFLICT
    let duplicateError: unknown = null;
    try {
      await authRepo.createUser({
        email,
        username: `Dup_${suffix}`,
        passwordHash: "scrypt:salt:hash",
        isGuest: false,
      });
    } catch (error) {
      duplicateError = error;
    }
    expect(duplicateError).toBeInstanceOf(AppError);
    expect((duplicateError as AppError).statusCode).toBe(409);
    expect((duplicateError as AppError).code).toBe("ERR_CONFLICT");

    // Refresh token creation, lookup, and revocation
    const tokenHash = `hash_${randomUUID()}`;
    const createdToken = await authRepo.createRefreshToken({
      userId: guest1.id,
      tokenHash,
      expiresAt: new Date(Date.now() + 3600_000),
    });
    expect(createdToken.revokedAt).toBeNull();

    const loadedToken = await authRepo.findRefreshTokenByHash(tokenHash);
    expect(loadedToken?.id).toBe(createdToken.id);

    const revoked = await authRepo.revokeRefreshTokenByHash(tokenHash, new Date());
    expect(revoked).toBe(true);

    const revokedAgain = await authRepo.revokeRefreshTokenByHash(tokenHash, new Date());
    expect(revokedAgain).toBe(false);
  });

  it("verifies PgLobby, PgMatch, PgChat, and PgModeration repositories end-to-end on Postgres 16", async () => {
    const suffix = randomUUID().slice(0, 6).toUpperCase();
    const hostUser = await authRepo.createUser({
      email: null,
      username: `Host_${suffix}`,
      passwordHash: null,
      isGuest: true,
    });
    const peerUser = await authRepo.createUser({
      email: null,
      username: `Peer_${suffix}`,
      passwordHash: null,
      isGuest: true,
    });

    const config = resolveMatchConfig("BLITZ");
    const mapSnapshot = generateValidatedMap(config.mapSize, 101);
    const roomCode = `ST${suffix}`;

    // 1. PgLobbyRepository: createRoomWithHost, addRoomMember, listPublicRooms
    const createdRoom = await lobbyRepo.createRoomWithHost({
      roomCode,
      hostUserId: hostUser.id,
      isPublic: true,
      preset: "BLITZ",
      mapSeed: 101,
      config,
    });
    expect(createdRoom.room.roomCode).toBe(roomCode);
    expect(createdRoom.members).toHaveLength(1);

    const withPeer = await lobbyRepo.addRoomMember(createdRoom.room.id, peerUser.id);
    expect(withPeer?.members).toHaveLength(2);

    const listPage = await lobbyRepo.listPublicRooms({
      status: "OPEN",
      mapSize: config.mapSize,
      cursor: null,
      limit: 50,
    });
    expect(listPage.rooms.some((r) => r.room.roomCode === roomCode)).toBe(true);

    const factionA = mapSnapshot.factions[0]!;
    const factionB = mapSnapshot.factions[1]!;
    const capitalA = mapSnapshot.provinces.find(
      (p) => p.homeFaction === factionA.id && p.sc === "capital",
    );
    expect(capitalA).toBeDefined();
    const capitalAId = capitalA!.id;

    const started = await lobbyRepo.startMatchFromRoom({
      roomId: createdRoom.room.id,
      status: "ACTIVE",
      currentRound: 1,
      currentPhase: "PHASE_1_ACTION",
      phaseEndsAt: new Date(Date.now() + 90_000),
      mapSize: config.mapSize,
      mapSeed: 101,
      rngSeed: 101,
      config,
      mapSnapshot,
      players: [
        { userId: hostUser.id, warlordId: factionA.id, isHost: true },
        { userId: peerUser.id, warlordId: factionB.id, isHost: false },
      ],
    });
    expect(started.roomCode).toBe(roomCode);

    // 2. PgMatchRepository: upsertLockedOrders (onConflictDoUpdate) & recovery
    const firstOrder: Order = {
      warlordId: factionA.id,
      unitProvinceId: capitalAId,
      actionType: "DEFEND",
      targetProvinceId: capitalAId,
      relic: null,
      orderIndex: 0,
    };
    const updatedOrder: Order = {
      ...firstOrder,
      orderIndex: 1,
    };

    await matchRepo.upsertLockedOrders({
      matchId: started.matchId,
      roundNumber: 1,
      warlordId: factionA.id,
      orders: [firstOrder],
      buildProvinces: [capitalAId],
      lockedAt: new Date(),
    });
    await matchRepo.upsertLockedOrders({
      matchId: started.matchId,
      roundNumber: 1,
      warlordId: factionA.id,
      orders: [updatedOrder],
      buildProvinces: [capitalAId],
      lockedAt: new Date(),
    });

    const recoveryBundles = await matchRepo.listActiveMatchesForRecovery();
    const bundle = recoveryBundles.find((b) => b.match.id === started.matchId);
    expect(bundle).toBeDefined();
    expect(bundle?.lockedOrdersForCurrentRound).toHaveLength(1);
    expect(bundle?.lockedOrdersForCurrentRound[0]?.orders[0]?.orderIndex).toBe(1);
    expect(bundle?.lockedOrdersForCurrentRound[0]?.buildProvinces).toEqual([capitalAId]);

    // Transaction: persistRoundTransition + listRoundSnapshots + listMatchesByUser
    const startState: SerializedMatchState = {
      units: [{ provinceId: capitalAId, warlordId: factionA.id }],
      cities: [
        {
          provinceId: capitalAId,
          ownerWarlordId: factionA.id,
          relicClaimed: true,
          revealedRelic: null,
        },
      ],
      dynamicRelicDrops: [],
      eliminatedWarlords: [],
      stalemateCounter: 0,
      lastRoundResolution: null,
    };
    const resolution: RoundResolution = {
      roundNumber: 1,
      orders: [updatedOrder],
      outcomes: [
        {
          order: updatedOrder,
          status: "SUCCEEDED",
          cutBy: null,
          movedTo: null,
        },
      ],
      destroyedUnits: [],
      cityOwnershipChanges: [],
      claimedCityRelics: [],
      pickedDynamicDrops: [],
      spawnedDynamicDrops: [],
      eliminatedWarlords: [],
      stalemateCounterAfter: 1,
    };
    const endState: SerializedMatchState = {
      ...startState,
      stalemateCounter: 1,
      lastRoundResolution: resolution,
    };

    await matchRepo.persistRoundTransition({
      matchId: started.matchId,
      roundNumber: 1,
      startState,
      resolution,
      endState,
      nextRound: 2,
      nextPhase: "PHASE_1_ACTION",
      phaseEndsAt: new Date(Date.now() + 90_000),
      stalemateCounter: 1,
      players: [
        {
          userId: hostUser.id,
          username: hostUser.username,
          warlordId: factionA.id,
          status: "ALIVE",
          relicBag: ["IRON_HORSE"],
          consecutiveAfkRounds: 0,
          isHost: true,
        },
        {
          userId: peerUser.id,
          username: peerUser.username,
          warlordId: factionB.id,
          status: "ALIVE",
          relicBag: [],
          consecutiveAfkRounds: 1,
          isHost: false,
        },
      ],
    });

    const snapshots = await matchRepo.listRoundSnapshots(started.matchId);
    expect(snapshots).toHaveLength(1);
    expect(snapshots[0]?.roundNumber).toBe(1);

    const foundRound1 = await matchRepo.findRoundSnapshot(started.matchId, 1);
    expect(foundRound1?.resolution.stalemateCounterAfter).toBe(1);

    const persistedMatch = await matchRepo.findMatchById(started.matchId);
    expect(persistedMatch?.currentRound).toBe(2);
    expect(persistedMatch?.stalemateCounter).toBe(1);

    const hostHistory = await matchRepo.listMatchesByUser(hostUser.id, 1, 20);
    expect(hostHistory.items.some((i) => i.matchId === started.matchId)).toBe(true);

    // 3. PgChatRepository: ensureChannel uniqueness + message persistence
    const memberKey = [factionA.id, factionB.id].sort().join("|");
    const ch1 = await chatRepo.ensureChannel({
      matchId: started.matchId,
      channelType: "PRIVATE",
      memberKey,
      memberWarlords: [factionA.id, factionB.id],
    });
    const ch2 = await chatRepo.ensureChannel({
      matchId: started.matchId,
      channelType: "PRIVATE",
      memberKey,
      memberWarlords: [factionA.id, factionB.id],
    });
    expect(ch1.id).toBe(ch2.id);

    const msg = await chatRepo.createMessage({
      channelId: ch1.id,
      matchId: started.matchId,
      senderUserId: hostUser.id,
      senderWarlordId: factionA.id,
      roundNumber: 2,
      content: "Liên minh đánh phía Bắc nhé!",
      mentionedProvinceIds: [capitalAId],
    });
    const messages = await chatRepo.listMessagesByChannel(ch1.id, 50);
    expect(messages.some((m) => m.id === msg.id)).toBe(true);

    const loadedMsg = await chatRepo.findMessageById(msg.id);
    expect(loadedMsg?.mentionedProvinceIds).toEqual([capitalAId]);

    // 4. PgModerationRepository: persists hidden reportedUserId attribution
    const report = await moderationRepo.createReport({
      matchId: started.matchId,
      reporterUserId: peerUser.id,
      reportedUserId: hostUser.id,
      reportedWarlordId: factionA.id,
      channelId: ch1.id,
      messageId: msg.id,
      roundNumber: 2,
      reason: "SPAM",
      details: "Kiểm thử báo cáo vi phạm trên Postgres thật.",
    });
    expect(report.reportedUserId).toBe(hostUser.id);
    expect(report.status).toBe("PENDING");

    const reports = await moderationRepo.listReportsByMatch(started.matchId);
    expect(reports.some((r) => r.id === report.id)).toBe(true);

    // 5. Verify migration 0001 hardening indexes exist on PostgreSQL 16
    const indexResult = await connection.pool.query<{ indexname: string }>(
      `SELECT indexname FROM pg_indexes WHERE schemaname = 'public' AND indexname = ANY($1::text[])`,
      [
        [
          "chat_messages_match_id_idx",
          "match_players_user_id_idx",
          "matches_room_id_idx",
          "moderation_reports_match_id_idx",
        ],
      ],
    );
    expect(indexResult.rows.map((r) => r.indexname).sort()).toEqual([
      "chat_messages_match_id_idx",
      "match_players_user_id_idx",
      "matches_room_id_idx",
      "moderation_reports_match_id_idx",
    ]);
  });
});
