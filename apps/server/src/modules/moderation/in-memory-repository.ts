import { randomUUID } from "node:crypto";
import type {
  CreateModerationReportInput,
  ModerationReportRecord,
  ModerationRepository,
} from "./types.js";

export class InMemoryModerationRepository implements ModerationRepository {
  private readonly reportsById = new Map<string, ModerationReportRecord>();
  private readonly now: () => number;

  constructor(now: () => number = () => Date.now()) {
    this.now = now;
  }

  public async createReport(input: CreateModerationReportInput): Promise<ModerationReportRecord> {
    const record: ModerationReportRecord = {
      id: randomUUID(),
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
      createdAt: new Date(this.now()),
    };

    this.reportsById.set(record.id, record);
    return structuredClone(record);
  }

  public async listReportsByMatch(matchId: string): Promise<readonly ModerationReportRecord[]> {
    const result: ModerationReportRecord[] = [];
    for (const report of this.reportsById.values()) {
      if (report.matchId === matchId) {
        result.push(structuredClone(report));
      }
    }
    return result;
  }
}
