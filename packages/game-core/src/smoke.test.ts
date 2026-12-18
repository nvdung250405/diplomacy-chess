import { describe, expect, it } from "vitest";
import {
  CORE_VERSION,
  GENERATOR_VERSION,
  MAP_ENGINE_MODULE,
  MATCH_LIFECYCLE_MODULE,
  MapSizeSchema,
  NoOpRelicPlugin,
  RELIC_SYSTEM_MODULE,
  RULES_ENGINE_MODULE,
  createRulesContext,
} from "./index.js";

describe("@diplomacy-chess/game-core smoke", () => {
  it("exposes all 5 core modules and base contracts", () => {
    expect(CORE_VERSION).toBe("0.1.0");
    expect(GENERATOR_VERSION).toBe("2.5.0");
    expect(MAP_ENGINE_MODULE).toBe("map-engine");
    expect(RULES_ENGINE_MODULE).toBe("rules-engine");
    expect(RELIC_SYSTEM_MODULE).toBe("relic-system");
    expect(MATCH_LIFECYCLE_MODULE).toBe("match-lifecycle");
    expect(MapSizeSchema.parse(12)).toBe(12);
    expect(createRulesContext(NoOpRelicPlugin)).toEqual({
      module: "rules-engine",
      relicPluginName: "no-op",
    });
  });
});
