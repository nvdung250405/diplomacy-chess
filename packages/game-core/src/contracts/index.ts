import { z } from "zod";

export const CORE_VERSION = "0.1.0" as const;
export const GENERATOR_VERSION = "2.5.0" as const;

export const MapSizeSchema = z.union([z.literal(5), z.literal(7), z.literal(12)]);
export type MapSize = z.infer<typeof MapSizeSchema>;

export interface RelicPluginHooks {
  readonly name: string;
}
