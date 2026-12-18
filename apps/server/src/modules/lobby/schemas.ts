import {
  MapSizeSchema,
  MatchConfigPatchSchema,
  PresetIdSchema,
  RoomStatusSchema,
} from "@diplomacy-chess/game-core";
import { z } from "zod";

const MapSizeQuerySchema = z.preprocess((value) => {
  if (typeof value === "string" && value.trim() !== "") {
    return Number(value);
  }
  return value;
}, MapSizeSchema);

export const MapPreviewQuerySchema = z
  .object({
    mapSize: MapSizeQuerySchema,
    seed: z.coerce.number().int().min(1),
  })
  .strict();

export const ListRoomsQuerySchema = z
  .object({
    status: RoomStatusSchema.optional(),
    mapSize: MapSizeQuerySchema.optional(),
    pageToken: z.string().min(1).optional(),
    maxPageSize: z.coerce.number().int().min(1).max(50).default(20),
  })
  .strict();

export const RoomCodeParamSchema = z
  .object({
    roomCode: z.string().min(4).max(12),
  })
  .strict();

export const CreateRoomBodySchema = z
  .object({
    preset: PresetIdSchema.optional(),
    seed: z.number().int().min(1).optional(),
    isPublic: z.boolean().default(true),
    config: MatchConfigPatchSchema.optional(),
  })
  .strict();

export const UpdateRoomConfigBodySchema = z
  .object({
    preset: PresetIdSchema.optional(),
    seed: z.number().int().min(1).optional(),
    config: MatchConfigPatchSchema.optional(),
  })
  .strict();

export const RoomSocketPayloadSchema = z
  .object({
    roomCode: z.string().min(4).max(12),
  })
  .strict();
