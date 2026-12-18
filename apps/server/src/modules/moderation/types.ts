import type { WarlordId } from "@diplomacy-chess/game-core";
import type {
  ModerationReportReason,
  ModerationReportStatus,
} from "../persistence-replay/schema.js";

export interface ModerationReportRecord {
  readonly id: string;
  readonly matchId: string;
  readonly reporterUserId: string;
  readonly reportedUserId: string | null;
  readonly reportedWarlordId: WarlordId | null;
  readonly channelId: string | null;
  readonly messageId: string | null;
  readonly roundNumber: number;
  readonly reason: ModerationReportReason;
  readonly details: string | null;
  readonly status: ModerationReportStatus;
  readonly createdAt: Date;
}

export interface CreateModerationReportInput {
  readonly matchId: string;
  readonly reporterUserId: string;
  readonly reportedUserId: string | null;
  readonly reportedWarlordId: WarlordId | null;
  readonly channelId: string | null;
  readonly messageId: string | null;
  readonly roundNumber: number;
  readonly reason: ModerationReportReason;
  readonly details: string | null;
}

export interface ModerationRepository {
  createReport(input: CreateModerationReportInput): Promise<ModerationReportRecord>;
  listReportsByMatch(matchId: string): Promise<readonly ModerationReportRecord[]>;
}

export interface ModerationReportResponse {
  readonly reportId: string;
  readonly status: ModerationReportStatus;
  readonly createdAt: string;
}
