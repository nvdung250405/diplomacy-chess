import type {
  ChatChannelSummary,
  ChatChannelType,
  MatchConfig,
  MatchStatus,
  PlayerStatus,
  WarlordId,
} from "@diplomacy-chess/game-core";

export type ChatSocketErrorCode =
  | "ERR_UNAUTHORIZED"
  | "ERR_NOT_FOUND"
  | "ERR_FORBIDDEN"
  | "ERR_FORBIDDEN_SPECTATOR"
  | "ERR_CHAT_DISABLED"
  | "ERR_CHANNEL_LIMIT"
  | "ERR_VALIDATION"
  | "ERR_RATE_LIMITED"
  | "ERR_INTERNAL";

export interface ChatChannelRecord {
  readonly id: string;
  readonly matchId: string;
  readonly channelType: ChatChannelType;
  readonly memberKey: string;
  readonly memberWarlords: readonly WarlordId[];
  readonly createdAt: Date;
}

export interface ChatMessageRecord {
  readonly id: string;
  readonly channelId: string;
  readonly matchId: string;
  readonly senderUserId: string;
  readonly senderWarlordId: WarlordId | null;
  readonly roundNumber: number;
  readonly content: string;
  readonly mentionedProvinceIds: readonly string[];
  readonly createdAt: Date;
}

export interface EnsureChatChannelInput {
  readonly matchId: string;
  readonly channelType: ChatChannelType;
  readonly memberKey: string;
  readonly memberWarlords: readonly WarlordId[];
}

export interface CreateChatMessageInput {
  readonly channelId: string;
  readonly matchId: string;
  readonly senderUserId: string;
  readonly senderWarlordId: WarlordId | null;
  readonly roundNumber: number;
  readonly content: string;
  readonly mentionedProvinceIds: readonly string[];
}

export interface ChatRepository {
  ensureChannel(input: EnsureChatChannelInput): Promise<ChatChannelRecord>;
  findChannelById(channelId: string): Promise<ChatChannelRecord | null>;
  listChannelsByMatch(matchId: string): Promise<readonly ChatChannelRecord[]>;
  createMessage(input: CreateChatMessageInput): Promise<ChatMessageRecord>;
  listMessagesByChannel(channelId: string, limit?: number): Promise<readonly ChatMessageRecord[]>;
  findMessageById(messageId: string): Promise<ChatMessageRecord | null>;
}

export interface ChatMatchPlayerInfo {
  readonly userId: string;
  readonly username: string;
  readonly warlordId: WarlordId;
  readonly status: PlayerStatus;
}

export interface ChatMatchContext {
  readonly matchId: string;
  readonly status: MatchStatus;
  readonly currentRound: number;
  readonly config: MatchConfig;
  readonly provinceIds: ReadonlySet<string>;
  readonly players: readonly ChatMatchPlayerInfo[];
}

export type ChatMatchContextLoader = (matchId: string) => Promise<ChatMatchContext | null>;

export interface ChatMessageView {
  readonly matchId: string;
  readonly channelId: string;
  readonly messageId: string;
  readonly senderWarlordId: WarlordId | null;
  readonly senderDisplayName: string;
  readonly content: string;
  readonly mentionedProvinceIds: readonly string[];
  readonly round: number;
  readonly createdAt: string;
}

export interface ChatPrivateChannelEventResult {
  readonly channel: ChatChannelSummary;
  readonly memberUserIds: readonly string[];
}

export interface ChatPublicMessageEventResult {
  readonly message: ChatMessageView;
  readonly includeSpectators: boolean;
}

export interface ChatPrivateMessageEventResult {
  readonly message: ChatMessageView;
  readonly memberUserIds: readonly string[];
}

export interface ChatSpectatorMessageEventResult {
  readonly message: ChatMessageView;
}

export type SpectatorTransitionHandler = (
  matchId: string,
  userId: string,
  warlordId: WarlordId,
) => void;
