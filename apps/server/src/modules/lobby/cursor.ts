import { z } from "zod";
import { AppError } from "../../shared/errors.js";
import type { RoomCursor } from "./types.js";

const RoomCursorSchema = z
  .object({
    createdAt: z.string().datetime(),
    roomCode: z.string().min(1).max(12),
  })
  .strict();

export function encodeRoomCursor(cursor: RoomCursor): string {
  return Buffer.from(JSON.stringify(cursor), "utf8").toString("base64url");
}

export function decodeRoomCursor(token: string): RoomCursor {
  try {
    const decoded = Buffer.from(token, "base64url").toString("utf8");
    const parsed = JSON.parse(decoded) as unknown;
    return RoomCursorSchema.parse(parsed);
  } catch {
    throw new AppError(400, "ERR_VALIDATION", "Invalid pageToken cursor.");
  }
}
