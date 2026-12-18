import { asc, eq } from "drizzle-orm";
import type { AppDatabase } from "../persistence-replay/db.js";
import { moderationReports } from "../persistence-replay/schema.js";
import type {
  CreateModerationReportInput,
  ModerationReportRecord,
  ModerationRepository,
} from "./types.js";

function toRecord(row: typeof moderationReports.$inferSelect): ModerationReportRecord {
  return {
    id: row.id,
    matchId: row.matchId,
    reporterUserId: row.reporterUserId,
    reportedUserId: row.reportedUserId,
    reportedWarlordId: row.reportedWarlordId,
    channelId: row.channelId,
    messageId: row.messageId,
    roundNumber: row.roundNumber,
    reason: row.reason,
    details: row.details,
    status: row.status,
    createdAt: row.createdAt,
  };
}

export class PgModerationRepository implements ModerationRepository {
  private readonly db: AppDatabase;

  constructor(db: AppDatabase) {
    this.db = db;
  }

  public async createReport(input: CreateModerationReportInput): Promise<ModerationReportRecord> {
    const [row] = await this.db
      .insert(moderationReports)
      .values({
        matchId: input.matchId,
        reporterUserId: input.reporterUserId,
        reportedUserId: input.reportedUserId,
        reportedWarlordId: input.reportedWarlordId,
        channelId: input.channelId,
        messageId: input.messageId,
        roundNumber: input.roundNumber,
        reason: input.reason,
        details: input.details,
        status: "PENDING",
      })
      .returning();

    if (!row) {
      throw new Error("Failed to insert moderation report.");
    }
    return toRecord(row);
  }

  public async listReportsByMatch(matchId: string): Promise<readonly ModerationReportRecord[]> {
    const rows = await this.db
      .select()
      .from(moderationReports)
      .where(eq(moderationReports.matchId, matchId))
      .orderBy(asc(moderationReports.createdAt));
    return rows.map(toRecord);
  }
}
