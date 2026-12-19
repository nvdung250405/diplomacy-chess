import {
  WARLORD_MAP,
  type ChatChannelSummary,
  type WarlordId,
} from "@diplomacy-chess/game-core";
import type { ChatMatchHook } from "../match-runtime/ports.js";
import type { MatchPlayerRuntime } from "../match-runtime/types.js";
import type {
  ChatChannelRecord,
  ChatMatchContext,
  ChatMatchContextLoader,
  ChatMatchPlayerInfo,
  ChatMessageRecord,
  ChatMessageView,
  ChatPrivateChannelEventResult,
  ChatPrivateMessageEventResult,
  ChatPublicMessageEventResult,
  ChatRepository,
  ChatSocketErrorCode,
  ChatSpectatorMessageEventResult,
  SpectatorTransitionHandler,
} from "./types.js";

const PUBLIC_MEMBER_KEY = "PUBLIC";
const SPECTATOR_MEMBER_KEY = "SPECTATOR";
const MAX_MESSAGE_LENGTH = 500;
const DEFAULT_HISTORY_LIMIT = 100;

export class DiplomacyChatError extends Error {
  public readonly statusCode: number;
  public readonly code: ChatSocketErrorCode;

  constructor(statusCode: number, code: ChatSocketErrorCode, message: string) {
    super(message);
    this.name = "DiplomacyChatError";
    this.statusCode = statusCode;
    this.code = code;
  }
}

function normalizeMessageContent(rawContent: string): string {
  const trimmed = rawContent.trim();
  if (trimmed.length === 0 || trimmed.length > MAX_MESSAGE_LENGTH) {
    throw new DiplomacyChatError(
      400,
      "ERR_VALIDATION",
      `Message content must be between 1 and ${MAX_MESSAGE_LENGTH} characters.`,
    );
  }
  return trimmed;
}

function filterMentionedProvinces(
  rawIds: readonly string[] | undefined,
  validProvinceIds: ReadonlySet<string>,
): string[] {
  if (!rawIds || rawIds.length === 0) return [];
  const seen = new Set<string>();
  const filtered: string[] = [];
  for (const id of rawIds) {
    if (validProvinceIds.has(id) && !seen.has(id)) {
      seen.add(id);
      filtered.push(id);
    }
  }
  return filtered;
}

function resolveDisplayName(
  player: ChatMatchPlayerInfo | null,
  fallbackWarlordId: WarlordId | null,
  context: ChatMatchContext,
): string {
  if (!player) {
    if (fallbackWarlordId) return WARLORD_MAP[fallbackWarlordId].name;
    return "Ẩn danh";
  }
  if (context.config.anonymous && context.status !== "FINISHED") {
    return WARLORD_MAP[player.warlordId].name;
  }
  return player.username;
}

function toMessageView(record: ChatMessageRecord, context: ChatMatchContext): ChatMessageView {
  const player =
    context.players.find((p) => p.userId === record.senderUserId) ??
    (record.senderWarlordId
      ? context.players.find((p) => p.warlordId === record.senderWarlordId) ?? null
      : null);

  return {
    matchId: record.matchId,
    channelId: record.channelId,
    messageId: record.id,
    senderWarlordId: record.senderWarlordId,
    senderDisplayName: resolveDisplayName(player, record.senderWarlordId, context),
    content: record.content,
    mentionedProvinceIds: [...record.mentionedProvinceIds],
    round: record.roundNumber,
    createdAt: record.createdAt.toISOString(),
  };
}

function toChannelSummary(channel: ChatChannelRecord): ChatChannelSummary {
  return {
    channelId: channel.id,
    channelType: channel.channelType,
    memberWarlordIds: [...channel.memberWarlords],
    unreadCount: 0,
  };
}

export interface DiplomacyChatServiceOptions {
  readonly repository: ChatRepository;
  readonly matchContextLoader?: ChatMatchContextLoader;
}

export class DiplomacyChatService implements ChatMatchHook {
  private readonly repo: ChatRepository;
  private matchContextLoader: ChatMatchContextLoader | null;
  private spectatorTransitionHandler: SpectatorTransitionHandler | null = null;

  constructor(options: DiplomacyChatServiceOptions) {
    this.repo = options.repository;
    this.matchContextLoader = options.matchContextLoader ?? null;
  }

  public setMatchContextLoader(loader: ChatMatchContextLoader): void {
    this.matchContextLoader = loader;
  }

  public setSpectatorTransitionHandler(handler: SpectatorTransitionHandler): void {
    this.spectatorTransitionHandler = handler;
  }

  public async onMatchStarted(
    matchId: string,
    _players: readonly MatchPlayerRuntime[],
  ): Promise<void> {
    await this.repo.ensureChannel({
      matchId,
      channelType: "PUBLIC",
      memberKey: PUBLIC_MEMBER_KEY,
      memberWarlords: [],
    });
    await this.repo.ensureChannel({
      matchId,
      channelType: "SPECTATOR",
      memberKey: SPECTATOR_MEMBER_KEY,
      memberWarlords: [],
    });
  }

  public async onPlayerEliminated(
    matchId: string,
    userId: string,
    warlordId: WarlordId,
  ): Promise<void> {
    await this.repo.ensureChannel({
      matchId,
      channelType: "SPECTATOR",
      memberKey: SPECTATOR_MEMBER_KEY,
      memberWarlords: [],
    });
    if (this.spectatorTransitionHandler) {
      this.spectatorTransitionHandler(matchId, userId, warlordId);
    }
  }

  public async onMatchFinished(_matchId: string): Promise<void> {
    // Real usernames are automatically revealed because resolveDisplayName checks status === "FINISHED".
  }

  public async findMessageById(messageId: string): Promise<ChatMessageRecord | null> {
    return this.repo.findMessageById(messageId);
  }

  private async requireMatchContext(matchId: string): Promise<ChatMatchContext> {
    if (!this.matchContextLoader) {
      throw new DiplomacyChatError(500, "ERR_NOT_FOUND", "Match context loader is not configured.");
    }
    const context = await this.matchContextLoader(matchId);
    if (!context) {
      throw new DiplomacyChatError(404, "ERR_NOT_FOUND", `Match '${matchId}' not found.`);
    }
    return context;
  }

  private requireMember(context: ChatMatchContext, userId: string): ChatMatchPlayerInfo {
    const member = context.players.find((p) => p.userId === userId);
    if (!member) {
      throw new DiplomacyChatError(
        403,
        "ERR_FORBIDDEN",
        "You are not a participant in this match.",
      );
    }
    return member;
  }

  private canViewerAccessChannel(
    channel: ChatChannelRecord,
    viewer: ChatMatchPlayerInfo,
    context: ChatMatchContext,
  ): boolean {
    const isAlive = viewer.status === "ALIVE";

    if (channel.channelType === "PUBLIC") {
      if (!context.config.publicChatEnabled) return false;
      if (!isAlive && !context.config.spectatorChatWithAlive) return false;
      return true;
    }

    if (channel.channelType === "SPECTATOR") {
      return !isAlive;
    }

    // PRIVATE channel
    if (!isAlive) return false;
    return channel.memberWarlords.includes(viewer.warlordId);
  }

  public async listChannelsForViewer(
    matchId: string,
    viewerUserId: string,
  ): Promise<ChatChannelSummary[]> {
    const context = await this.requireMatchContext(matchId);
    const viewer = context.players.find((p) => p.userId === viewerUserId);
    if (!viewer) return [];

    const channels = await this.repo.listChannelsByMatch(matchId);
    return channels
      .filter((ch) => this.canViewerAccessChannel(ch, viewer, context))
      .map(toChannelSummary);
  }

  public async listChannelsForViewers(
    matchId: string,
    viewerUserIds: readonly string[],
  ): Promise<Map<string, ChatChannelSummary[]>> {
    const result = new Map<string, ChatChannelSummary[]>();
    if (viewerUserIds.length === 0) return result;

    const context = await this.requireMatchContext(matchId);
    const channels = await this.repo.listChannelsByMatch(matchId);

    for (const viewerUserId of viewerUserIds) {
      const viewer = context.players.find((p) => p.userId === viewerUserId);
      if (!viewer) {
        result.set(viewerUserId, []);
        continue;
      }
      result.set(
        viewerUserId,
        channels
          .filter((ch) => this.canViewerAccessChannel(ch, viewer, context))
          .map(toChannelSummary),
      );
    }

    return result;
  }

  public async sendPublicMessage(
    matchId: string,
    userId: string,
    rawContent: string,
    mentionedProvinceIds?: readonly string[],
  ): Promise<ChatPublicMessageEventResult> {
    const context = await this.requireMatchContext(matchId);
    const sender = this.requireMember(context, userId);

    if (!context.config.publicChatEnabled) {
      throw new DiplomacyChatError(
        403,
        "ERR_CHAT_DISABLED",
        "Public chat is disabled for this match.",
      );
    }

    if (sender.status !== "ALIVE" && !context.config.spectatorChatWithAlive) {
      throw new DiplomacyChatError(
        403,
        "ERR_FORBIDDEN_SPECTATOR",
        "Spectators cannot send messages to public chat in this match.",
      );
    }

    const content = normalizeMessageContent(rawContent);
    const mentions = filterMentionedProvinces(mentionedProvinceIds, context.provinceIds);
    const channel = await this.repo.ensureChannel({
      matchId,
      channelType: "PUBLIC",
      memberKey: PUBLIC_MEMBER_KEY,
      memberWarlords: [],
    });

    const record = await this.repo.createMessage({
      channelId: channel.id,
      matchId,
      senderUserId: sender.userId,
      senderWarlordId: sender.warlordId,
      roundNumber: context.currentRound,
      content,
      mentionedProvinceIds: mentions,
    });

    return {
      message: toMessageView(record, context),
      includeSpectators: context.config.spectatorChatWithAlive,
    };
  }

  public async createPrivateChannel(
    matchId: string,
    userId: string,
    rawMemberWarlordIds: readonly WarlordId[],
  ): Promise<ChatPrivateChannelEventResult> {
    const context = await this.requireMatchContext(matchId);
    const caller = this.requireMember(context, userId);

    if (caller.status !== "ALIVE") {
      throw new DiplomacyChatError(
        403,
        "ERR_FORBIDDEN_SPECTATOR",
        "Spectators cannot create private diplomatic channels.",
      );
    }

    if (context.config.privateChatMode === "OFF") {
      throw new DiplomacyChatError(
        403,
        "ERR_CHAT_DISABLED",
        "Private chat is disabled for this match.",
      );
    }

    const uniqueSet = new Set<WarlordId>([caller.warlordId, ...rawMemberWarlordIds]);
    const sortedMembers = [...uniqueSet].sort((a, b) => a.localeCompare(b));

    if (context.config.privateChatMode === "ONE_ON_ONE_ONLY" && sortedMembers.length !== 2) {
      throw new DiplomacyChatError(
        400,
        "ERR_CHANNEL_LIMIT",
        "Private chat mode ONE_ON_ONE_ONLY allows exactly 2 warlords per channel.",
      );
    }
    if (
      context.config.privateChatMode === "GROUP_2_3" &&
      (sortedMembers.length < 2 || sortedMembers.length > 3)
    ) {
      throw new DiplomacyChatError(
        400,
        "ERR_CHANNEL_LIMIT",
        "Private chat mode GROUP_2_3 allows only 2 or 3 warlords per channel.",
      );
    }

    const memberUserIds: string[] = [];
    for (const warlordId of sortedMembers) {
      const player = context.players.find((p) => p.warlordId === warlordId);
      if (!player) {
        throw new DiplomacyChatError(
          404,
          "ERR_NOT_FOUND",
          `Warlord '${warlordId}' is not in this match.`,
        );
      }
      if (player.status !== "ALIVE") {
        throw new DiplomacyChatError(
          403,
          "ERR_FORBIDDEN_SPECTATOR",
          `Warlord '${warlordId}' is no longer alive and cannot join private chat.`,
        );
      }
      memberUserIds.push(player.userId);
    }

    const memberKey = sortedMembers.join("|");
    const channel = await this.repo.ensureChannel({
      matchId,
      channelType: "PRIVATE",
      memberKey,
      memberWarlords: sortedMembers,
    });

    return {
      channel: toChannelSummary(channel),
      memberUserIds,
    };
  }

  public async sendPrivateMessage(
    matchId: string,
    userId: string,
    channelId: string,
    rawContent: string,
    mentionedProvinceIds?: readonly string[],
  ): Promise<ChatPrivateMessageEventResult> {
    const context = await this.requireMatchContext(matchId);
    const sender = this.requireMember(context, userId);

    if (sender.status !== "ALIVE") {
      throw new DiplomacyChatError(
        403,
        "ERR_FORBIDDEN_SPECTATOR",
        "Spectators cannot send private diplomatic messages.",
      );
    }

    if (context.config.privateChatMode === "OFF") {
      throw new DiplomacyChatError(
        403,
        "ERR_CHAT_DISABLED",
        "Private chat is disabled for this match.",
      );
    }

    const channel = await this.repo.findChannelById(channelId);
    if (!channel || channel.matchId !== matchId || channel.channelType !== "PRIVATE") {
      throw new DiplomacyChatError(
        404,
        "ERR_NOT_FOUND",
        `Private channel '${channelId}' not found in match '${matchId}'.`,
      );
    }

    if (!channel.memberWarlords.includes(sender.warlordId)) {
      throw new DiplomacyChatError(
        403,
        "ERR_FORBIDDEN",
        "You are not a member of this private channel.",
      );
    }

    const content = normalizeMessageContent(rawContent);
    const mentions = filterMentionedProvinces(mentionedProvinceIds, context.provinceIds);

    const record = await this.repo.createMessage({
      channelId: channel.id,
      matchId,
      senderUserId: sender.userId,
      senderWarlordId: sender.warlordId,
      roundNumber: context.currentRound,
      content,
      mentionedProvinceIds: mentions,
    });

    const memberUserIds = context.players
      .filter((p) => p.status === "ALIVE" && channel.memberWarlords.includes(p.warlordId))
      .map((p) => p.userId);

    return {
      message: toMessageView(record, context),
      memberUserIds,
    };
  }

  public async sendSpectatorMessage(
    matchId: string,
    userId: string,
    rawContent: string,
  ): Promise<ChatSpectatorMessageEventResult> {
    const context = await this.requireMatchContext(matchId);
    const sender = this.requireMember(context, userId);

    if (sender.status === "ALIVE") {
      throw new DiplomacyChatError(
        403,
        "ERR_FORBIDDEN",
        "Alive players cannot send messages to the spectator channel.",
      );
    }

    const content = normalizeMessageContent(rawContent);
    const channel = await this.repo.ensureChannel({
      matchId,
      channelType: "SPECTATOR",
      memberKey: SPECTATOR_MEMBER_KEY,
      memberWarlords: [],
    });

    const record = await this.repo.createMessage({
      channelId: channel.id,
      matchId,
      senderUserId: sender.userId,
      senderWarlordId: sender.warlordId,
      roundNumber: context.currentRound,
      content,
      mentionedProvinceIds: [],
    });

    return {
      message: toMessageView(record, context),
    };
  }

  public async getChannelHistory(
    matchId: string,
    userId: string,
    channelId: string,
    limit = DEFAULT_HISTORY_LIMIT,
  ): Promise<ChatMessageView[]> {
    const context = await this.requireMatchContext(matchId);
    const viewer = this.requireMember(context, userId);

    const channel = await this.repo.findChannelById(channelId);
    if (!channel || channel.matchId !== matchId) {
      throw new DiplomacyChatError(
        404,
        "ERR_NOT_FOUND",
        `Chat channel '${channelId}' not found in match '${matchId}'.`,
      );
    }

    if (!this.canViewerAccessChannel(channel, viewer, context)) {
      if (channel.channelType === "PUBLIC" && !context.config.publicChatEnabled) {
        throw new DiplomacyChatError(
          403,
          "ERR_CHAT_DISABLED",
          "Public chat is disabled for this match.",
        );
      }
      if (viewer.status !== "ALIVE" && channel.channelType === "PUBLIC") {
        throw new DiplomacyChatError(
          403,
          "ERR_FORBIDDEN_SPECTATOR",
          "Spectators cannot read public chat when separated from alive players.",
        );
      }
      throw new DiplomacyChatError(
        403,
        "ERR_FORBIDDEN",
        "You do not have permission to view this chat channel.",
      );
    }

    const records = await this.repo.listMessagesByChannel(channel.id, limit);
    return records.map((record) => toMessageView(record, context));
  }
}
