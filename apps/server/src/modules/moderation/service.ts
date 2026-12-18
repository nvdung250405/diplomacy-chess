import type { WarlordId } from "@diplomacy-chess/game-core";
import { AppError } from "../../shared/errors.js";
import type { ChatRepository } from "../diplomacy-chat/types.js";
import { MatchRuntimeError, type MatchRuntimeService } from "../match-runtime/service.js";
import type { ModerationReportReason } from "../persistence-replay/schema.js";
import type { ModerationReportResponse, ModerationRepository } from "./types.js";

export interface SubmitModerationReportInput {
  readonly matchId: string;
  readonly reporterUserId: string;
  readonly targetWarlordId?: WarlordId | null;
  readonly channelId?: string | null;
  readonly messageId?: string | null;
  readonly roundNumber: number;
  readonly reason: ModerationReportReason;
  readonly details?: string;
}

export class ModerationService {
  private readonly repo: ModerationRepository;
  private readonly matchRuntimeService: MatchRuntimeService;
  private readonly chatRepository: ChatRepository;

  constructor(
    repo: ModerationRepository,
    matchRuntimeService: MatchRuntimeService,
    chatRepository: ChatRepository,
  ) {
    this.repo = repo;
    this.matchRuntimeService = matchRuntimeService;
    this.chatRepository = chatRepository;
  }

  public async submitReport(input: SubmitModerationReportInput): Promise<ModerationReportResponse> {
    let context: Awaited<ReturnType<MatchRuntimeService["getMatchForMember"]>>;
    try {
      context = await this.matchRuntimeService.getMatchForMember(
        input.matchId,
        input.reporterUserId,
      );
    } catch (error) {
      if (error instanceof MatchRuntimeError) {
        const httpCode =
          error.code === "ERR_NOT_FOUND"
            ? "ERR_NOT_FOUND"
            : error.code === "ERR_FORBIDDEN"
              ? "ERR_FORBIDDEN"
              : "ERR_CONFLICT";
        throw new AppError(error.statusCode, httpCode, error.message);
      }
      throw error;
    }

    // Server-side attribution: resolve real userId even when anonymous = true
    // Never expose reportedUserId back to the reporter.
    let reportedUserId: string | null = null;
    let reportedWarlordId: WarlordId | null = input.targetWarlordId ?? null;
    let channelId: string | null = input.channelId ?? null;

    if (input.messageId) {
      const message = await this.chatRepository.findMessageById(input.messageId);
      if (message && message.matchId === input.matchId) {
        reportedUserId = message.senderUserId;
        reportedWarlordId = reportedWarlordId ?? message.senderWarlordId;
        channelId = channelId ?? message.channelId;
      }
    }

    if (!reportedUserId && reportedWarlordId) {
      const targetPlayer = context.match.players.find((p) => p.warlordId === reportedWarlordId);
      if (targetPlayer) {
        reportedUserId = targetPlayer.userId;
      }
    }

    const record = await this.repo.createReport({
      matchId: input.matchId,
      reporterUserId: input.reporterUserId,
      reportedUserId,
      reportedWarlordId,
      channelId,
      messageId: input.messageId ?? null,
      roundNumber: input.roundNumber,
      reason: input.reason,
      details: input.details ?? null,
    });

    return {
      reportId: record.id,
      status: record.status,
      createdAt: record.createdAt.toISOString(),
    };
  }
}
