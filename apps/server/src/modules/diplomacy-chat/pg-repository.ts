import type { WarlordId } from "@diplomacy-chess/game-core";
import { and, asc, desc, eq } from "drizzle-orm";
import type { AppDatabase } from "../persistence-replay/db.js";
import { chatChannels, chatMessages } from "../persistence-replay/schema.js";
import type {
  ChatChannelRecord,
  ChatMessageRecord,
  ChatRepository,
  CreateChatMessageInput,
  EnsureChatChannelInput,
} from "./types.js";

function toChannelRecord(row: typeof chatChannels.$inferSelect): ChatChannelRecord {
  return {
    id: row.id,
    matchId: row.matchId,
    channelType: row.channelType,
    memberKey: row.memberKey,
    memberWarlords: row.memberWarlordsJson,
    createdAt: row.createdAt,
  };
}

function toMessageRecord(row: typeof chatMessages.$inferSelect): ChatMessageRecord {
  return {
    id: row.id,
    channelId: row.channelId,
    matchId: row.matchId,
    senderUserId: row.senderUserId,
    senderWarlordId: row.senderWarlordId,
    roundNumber: row.roundNumber,
    content: row.content,
    mentionedProvinceIds: row.mentionedProvincesJson,
    createdAt: row.createdAt,
  };
}

export class PgChatRepository implements ChatRepository {
  private readonly db: AppDatabase;

  constructor(db: AppDatabase) {
    this.db = db;
  }

  public async ensureChannel(input: EnsureChatChannelInput): Promise<ChatChannelRecord> {
    await this.db
      .insert(chatChannels)
      .values({
        matchId: input.matchId,
        channelType: input.channelType,
        memberKey: input.memberKey,
        memberWarlordsJson: [...input.memberWarlords] as WarlordId[],
      })
      .onConflictDoNothing({
        target: [chatChannels.matchId, chatChannels.channelType, chatChannels.memberKey],
      });

    const [row] = await this.db
      .select()
      .from(chatChannels)
      .where(
        and(
          eq(chatChannels.matchId, input.matchId),
          eq(chatChannels.channelType, input.channelType),
          eq(chatChannels.memberKey, input.memberKey),
        ),
      )
      .limit(1);

    if (!row) {
      throw new Error(
        `Failed to load chat channel after ensureChannel for match '${input.matchId}'.`,
      );
    }
    return toChannelRecord(row);
  }

  public async findChannelById(channelId: string): Promise<ChatChannelRecord | null> {
    const [row] = await this.db
      .select()
      .from(chatChannels)
      .where(eq(chatChannels.id, channelId))
      .limit(1);
    return row ? toChannelRecord(row) : null;
  }

  public async listChannelsByMatch(matchId: string): Promise<readonly ChatChannelRecord[]> {
    const rows = await this.db
      .select()
      .from(chatChannels)
      .where(eq(chatChannels.matchId, matchId))
      .orderBy(asc(chatChannels.createdAt));
    return rows.map(toChannelRecord);
  }

  public async createMessage(input: CreateChatMessageInput): Promise<ChatMessageRecord> {
    const [row] = await this.db
      .insert(chatMessages)
      .values({
        channelId: input.channelId,
        matchId: input.matchId,
        senderUserId: input.senderUserId,
        senderWarlordId: input.senderWarlordId,
        roundNumber: input.roundNumber,
        content: input.content,
        mentionedProvincesJson: [...input.mentionedProvinceIds],
      })
      .returning();

    if (!row) {
      throw new Error("Failed to insert chat message.");
    }
    return toMessageRecord(row);
  }

  public async listMessagesByChannel(
    channelId: string,
    limit = 100,
  ): Promise<readonly ChatMessageRecord[]> {
    const clampedLimit = Math.max(1, Math.min(200, limit));
    const rows = await this.db
      .select()
      .from(chatMessages)
      .where(eq(chatMessages.channelId, channelId))
      .orderBy(desc(chatMessages.createdAt))
      .limit(clampedLimit);
    return rows.reverse().map(toMessageRecord);
  }

  public async findMessageById(messageId: string): Promise<ChatMessageRecord | null> {
    const [row] = await this.db
      .select()
      .from(chatMessages)
      .where(eq(chatMessages.id, messageId))
      .limit(1);
    return row ? toMessageRecord(row) : null;
  }
}
