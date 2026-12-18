import type { RelicPluginHooks } from "../contracts/index.js";

export const RELIC_SYSTEM_MODULE = "relic-system" as const;

export const NoOpRelicPlugin: RelicPluginHooks = {
  name: "no-op",
};
