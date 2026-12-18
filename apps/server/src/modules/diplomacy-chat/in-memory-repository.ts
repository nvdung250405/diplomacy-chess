import { randomUUID } from "node:crypto";
import type {
  ChatChannelRecord,
  ChatMessageRecord,
  ChatRepository,
  CreateChatMessageInput,
  EnsureChatChannelInput,
} from "./types.js";

function channelUniqueKey(matchId: string, channelType: string, memberKey: string): string {
  return `${matchId}:${channelType}:${memberKey}`;
}

export class InMemoryChatRepository implements ChatRepository {
  private readonly channelsById = new Map<string, ChatChannelRecord>();
  private readonly channelIdByUniqueKey = new Map<string, string>();
  private readonly messagesById = new Map<string, ChatMessageRecord>();
  private readonly messageIdsByChannel = new Map<string, string[]>();
  private readonly now: () => number;

  constructor(now: () => number = () => Date.now()) {
    this.now = now;
  }

  public async ensureChannel(input: EnsureChatChannelInput): Promise<ChatChannelRecord> {
    const key = channelUniqueKey(input.matchId, input.channelType, input.memberKey);
    const existingId = this.channelIdByUniqueKey.get(key);
    if (existingId) {
      const existing = this.channelsById.get(existingId);
      if (existing) return structuredClone(existing);
    }

    const record: ChatChannelRecord = {
      id: randomUUID(),
      matchId: input.matchId,
      channelType: input.channelType,
      memberKey: input.memberKey,
      memberWarlords: [...input.memberWarlords],
      createdAt: new Date(this.now()),
    };

    this.channelsById.set(record.id, record);
    this.channelIdByUniqueKey.set(key, record.id);
    this.messageIdsByChannel.set(record.id, []);
    return structuredClone(record);
  }

  public async findChannelById(channelId: string): Promise<ChatChannelRecord | null> {
    const found = this.channelsById.get(channelId);
    return found ? structuredClone(found) : null;
  }

  public async listChannelsByMatch(matchId: string): Promise<readonly ChatChannelRecord[]> {
    const result: ChatChannelRecord[] = [];
    for (const channel of this.channelsById.values()) {
      if (channel.matchId === matchId) {
        result.push(structuredClone(channel));
      }
    }
    result.sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
    return result;
  }

  public async createMessage(input: CreateChatMessageInput): Promise<ChatMessageRecord> {
    const record: ChatMessageRecord = {
      id: randomUUID(),
      channelId: input.channelId,
      matchId: input.matchId,
      senderUserId: input.senderUserId,
      senderWarlordId: input.senderWarlordId,
      roundNumber: input.roundNumber,
      content: input.content,
      mentionedProvinceIds: [...input.mentionedProvinceIds],
      createdAt: new Date(this.now()),
    };

    this.messagesById.set(record.id, record);
    const list = this.messageIdsByChannel.get(input.channelId) ?? [];
    list.push(record.id);
    this.messageIdsByChannel.set(input.channelId, list);
    return structuredClone(record);
  }

  public async listMessagesByChannel(
    channelId: string,
    limit = 100,
  ): Promise<readonly ChatMessageRecord[]> {
    const ids = this.messageIdsByChannel.get(channelId) ?? [];
    const slice = limit > 0 && ids.length > limit ? ids.slice(ids.length - limit) : ids;
    const messages: ChatMessageRecord[] = [];
    for (const id of slice) {
      const msg = this.messagesById.get(id);
      if (msg) messages.push(structuredClone(msg));
    }
    return messages;
  }

  public async findMessageById(messageId: string): Promise<ChatMessageRecord | null> {
    const found = this.messagesById.get(messageId);
    return found ? structuredClone(found) : null;
  }
}
