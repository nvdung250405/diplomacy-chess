export const MATCH_LIFECYCLE_MODULE = "match-lifecycle" as const;

export {
  getWinThreshold,
  evaluateMatchEnd,
  type EvaluateMatchEndInput,
  type MatchEndEvaluation,
} from "./win-conditions.js";

export {
  updateStalemateCounter,
  getVoteDrawThreshold,
  evaluateAfkStatus,
  applyAfkSurrender,
  type AfkEvaluation,
} from "./stalemate-and-afk.js";
