import {
  GENERATOR_VERSION,
  WARLORD_MAP,
  evaluateAfkStatus,
  getPendingBuildDelta,
  getVoteDrawThreshold,
  type ChatChannelSummary,
  type CoreGameState,
  type FactionPublicSummary,
  type MatchConfig,
  type MatchStatus,
  type PlayerScopedMatchState,
  type RoundResolution,
  type ViewerRole,
  type WarlordId,
} from "@diplomacy-chess/game-core";
import type { FullMatchRuntimeState, MatchPlayerRuntime } from "./types.js";

export function buildCoreGameState(match: FullMatchRuntimeState): CoreGameState {
  const relicBags: Partial<Record<WarlordId, readonly ("IRON_HORSE" | "MAGIC_CROSSBOW" | "CO_LOA_SEAL")[]>> = {};
  for (const player of match.players) {
    relicBags[player.warlordId] = [...player.relicBag];
  }

  return {
    roundNumber: match.currentRound,
    config: match.config,
    map: {
      provinces: match.mapSnapshot.provinces,
      edges: match.mapSnapshot.edges,
    },
    units: match.units.map((u) => ({ ...u })),
    cities: match.cities.map((c) => ({ ...c })),
    dynamicRelicDrops: match.dynamicRelicDrops.map((d) => ({ ...d })),
    relicBags,
    eliminatedWarlords: [...match.eliminatedWarlords],
    stalemateCounter: match.stalemateCounter,
    presetCityRelics: { ...match.presetCityRelics },
  };
}

export function getActiveNonAfkPlayers(match: FullMatchRuntimeState): MatchPlayerRuntime[] {
  return match.players.filter((player) => {
    if (player.status !== "ALIVE") return false;
    const afk = evaluateAfkStatus(player.consecutiveAfkRounds, match.config);
    return !afk.excludedFromDenominator;
  });
}

export function getLockProgress(match: FullMatchRuntimeState): {
  readonly lockedCount: number;
  readonly activeCount: number;
} {
  const activePlayers = getActiveNonAfkPlayers(match);
  let lockedCount = 0;
  for (const player of activePlayers) {
    if (match.lockedWarlords.has(player.warlordId)) {
      lockedCount += 1;
    }
  }
  return {
    lockedCount,
    activeCount: activePlayers.length,
  };
}

export function projectRoundResolutionForViewer(
  resolution: RoundResolution,
  viewerWarlordId: WarlordId | null,
  viewerRole: ViewerRole,
  config: MatchConfig,
  matchStatus: MatchStatus,
): RoundResolution {
  const canSeeRelicFor = (warlordId: WarlordId): boolean => {
    if (matchStatus === "FINISHED") return true;
    if (config.relicBagVisibility === "PUBLIC") return true;
    return viewerRole === "PLAYER" && viewerWarlordId === warlordId;
  };

  return {
    ...resolution,
    orders: resolution.orders.map((o) => ({ ...o })),
    outcomes: resolution.outcomes.map((out) => ({
      ...out,
      order: { ...out.order },
    })),
    destroyedUnits: resolution.destroyedUnits.map((u) => ({ ...u })),
    cityOwnershipChanges: resolution.cityOwnershipChanges.map((ch) => ({ ...ch })),
    claimedCityRelics: resolution.claimedCityRelics.map((ev) => ({
      provinceId: ev.provinceId,
      warlordId: ev.warlordId,
      relic: canSeeRelicFor(ev.warlordId) ? ev.relic : null,
    })),
    pickedDynamicDrops: resolution.pickedDynamicDrops.map((ev) => ({
      provinceId: ev.provinceId,
      warlordId: ev.warlordId,
      relic: canSeeRelicFor(ev.warlordId) ? ev.relic : null,
    })),
    spawnedDynamicDrops: resolution.spawnedDynamicDrops.map((d) => ({ ...d })),
    eliminatedWarlords: [...resolution.eliminatedWarlords],
  };
}

export function getDisplayNameForPlayer(
  player: MatchPlayerRuntime,
  config: MatchConfig,
  matchStatus: MatchStatus,
): string {
  if (config.anonymous && matchStatus !== "FINISHED") {
    return WARLORD_MAP[player.warlordId].name;
  }
  return player.username;
}

export function projectPlayerScopedState(
  match: FullMatchRuntimeState,
  viewerUserId: string,
  nowMs: number,
  chatChannels: readonly ChatChannelSummary[] = [],
): PlayerScopedMatchState {
  const viewer = match.players.find((p) => p.userId === viewerUserId) ?? null;
  const viewerRole: ViewerRole = viewer && viewer.status === "ALIVE" ? "PLAYER" : "SPECTATOR";
  const myWarlordId: WarlordId | null = viewer ? viewer.warlordId : null;

  const coreState = buildCoreGameState(match);
  const activePlayers = getActiveNonAfkPlayers(match);
  const requiredVotes = getVoteDrawThreshold(
    activePlayers.length,
    match.stalemateCounter,
    match.config.antiStalemateEnabled,
  );
  let yesVotes = 0;
  for (const active of activePlayers) {
    if (match.drawVotes.get(active.warlordId) === true) {
      yesVotes += 1;
    }
  }

  const cityCounts = new Map<WarlordId, number>();
  for (const city of match.cities) {
    if (city.ownerWarlordId !== null) {
      cityCounts.set(city.ownerWarlordId, (cityCounts.get(city.ownerWarlordId) ?? 0) + 1);
    }
  }
  const unitCounts = new Map<WarlordId, number>();
  for (const unit of match.units) {
    unitCounts.set(unit.warlordId, (unitCounts.get(unit.warlordId) ?? 0) + 1);
  }

  const factions: FactionPublicSummary[] = match.players.map((player) => {
    const afk = evaluateAfkStatus(player.consecutiveAfkRounds, match.config);
    return {
      warlordId: player.warlordId,
      displayName: getDisplayNameForPlayer(player, match.config, match.status),
      status: player.status,
      cityCount: cityCounts.get(player.warlordId) ?? 0,
      unitCount: unitCounts.get(player.warlordId) ?? 0,
      consecutiveAfkRounds: player.consecutiveAfkRounds,
      isAfkExcludedFromVote: afk.excludedFromDenominator,
      publicRelicBag:
        match.config.relicBagVisibility === "PUBLIC" ? [...player.relicBag] : null,
    };
  });

  const cities = match.cities.map((city) => ({
    provinceId: city.provinceId,
    ownerWarlordId: city.ownerWarlordId,
    relicClaimed: city.relicClaimed,
    revealedRelic:
      match.config.revealCityRelics && !city.relicClaimed
        ? (city.revealedRelic ?? match.presetCityRelics[city.provinceId] ?? null)
        : null,
  }));

  const myOrders =
    viewerRole === "PLAYER" && myWarlordId !== null
      ? (match.draftOrdersByWarlord.get(myWarlordId) ?? []).map((o) => ({ ...o }))
      : [];
  const myRelicBag =
    viewerRole === "PLAYER" && viewer !== null ? [...viewer.relicBag] : [];
  const myOrdersLocked =
    viewerRole === "PLAYER" && myWarlordId !== null
      ? match.lockedWarlords.has(myWarlordId)
      : false;
  const myPendingBuildDelta =
    viewerRole === "PLAYER" && myWarlordId !== null
      ? getPendingBuildDelta(coreState, myWarlordId)
      : 0;
  const myPendingBuildProvinces =
    viewerRole === "PLAYER" && myWarlordId !== null
      ? [...(match.buildSubmissions.get(myWarlordId) ?? [])]
      : [];
  const myVote =
    viewerRole === "PLAYER" && myWarlordId !== null
      ? (match.drawVotes.get(myWarlordId) ?? null)
      : null;

  return {
    matchId: match.matchId,
    roomCode: match.roomCode,
    matchStatus: match.status,
    currentRound: match.currentRound,
    currentPhase: match.currentPhase,
    phaseEndsAt: match.phaseEndsAt ? match.phaseEndsAt.toISOString() : null,
    serverTime: new Date(nowMs).toISOString(),
    config: match.config,
    mapMeta: {
      mapSize: match.mapSize,
      mapSeed: match.mapSeed,
      generatorVersion: GENERATOR_VERSION,
    },
    viewerRole,
    myWarlordId,
    myRelicBag,
    myOrders,
    myOrdersLocked,
    myPendingBuildDelta,
    myPendingBuildProvinces,
    lockProgress: getLockProgress(match),
    drawVoteStatus: {
      activeProposal: yesVotes > 0,
      yesVotes,
      requiredVotes,
      myVote,
    },
    stalemateCounter: match.stalemateCounter,
    units: match.units.map((u) => ({ ...u })),
    cities,
    dynamicRelicDrops: match.dynamicRelicDrops.map((d) => ({ ...d })),
    factions,
    chatChannels: chatChannels.map((ch) => ({
      channelId: ch.channelId,
      channelType: ch.channelType,
      memberWarlordIds: [...ch.memberWarlordIds],
      unreadCount: ch.unreadCount,
    })),
    lastRoundResolution: match.lastRoundResolution
      ? projectRoundResolutionForViewer(
          match.lastRoundResolution,
          myWarlordId,
          viewerRole,
          match.config,
          match.status,
        )
      : null,
  };
}
