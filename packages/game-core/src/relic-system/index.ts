import type { MatchConfig, RelicPluginHooks } from "../contracts/index.js";
import { FullRelicPlugin } from "./full-relic-plugin.js";
import { NoOpRelicPlugin } from "./no-op-plugin.js";

export const RELIC_SYSTEM_MODULE = "relic-system" as const;

export { NoOpRelicPlugin } from "./no-op-plugin.js";
export { FullRelicPlugin } from "./full-relic-plugin.js";

export function createRelicPlugin(config: Pick<MatchConfig, "relicMode">): RelicPluginHooks {
  return config.relicMode === "OFF" ? NoOpRelicPlugin : FullRelicPlugin;
}
