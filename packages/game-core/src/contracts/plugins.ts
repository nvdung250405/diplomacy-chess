import type { ActionType, RelicType, WarlordId } from "./enums.js";
import type {
  CityOwnershipState,
  DynamicRelicDropPoint,
  Order,
  OrderResolutionOutcome,
  OrderValidationResult,
  UnitState,
} from "./gameplay.js";
import type { MapSnapshotV25 } from "./map.js";
import type { MatchConfig } from "./match-config.js";

export interface RelicBagState {
  readonly [warlordId: string]: readonly RelicType[];
}

export interface CoreGameState {
  readonly roundNumber: number;
  readonly config: MatchConfig;
  readonly map: Pick<MapSnapshotV25, "provinces" | "edges">;
  readonly units: readonly UnitState[];
  readonly cities: readonly CityOwnershipState[];
  readonly dynamicRelicDrops: readonly DynamicRelicDropPoint[];
  readonly relicBags: Partial<Record<WarlordId, readonly RelicType[]>>;
  readonly eliminatedWarlords: readonly WarlordId[];
  readonly stalemateCounter: number;
}

export interface RelicPathValidationInput {
  readonly state: CoreGameState;
  readonly warlordId: WarlordId;
  readonly unitProvinceId: string;
  readonly actionType: ActionType;
  readonly targetProvinceId: string;
  readonly relic: RelicType | null;
}

export interface RelicStrengthInput {
  readonly state: CoreGameState;
  readonly order: Order;
  readonly role: "ATTACK" | "DEFEND_SELF" | "DEFEND_SUPPORT";
  readonly targetProvinceId: string;
  readonly isCut: boolean;
}

export interface RelicPostResolveInput {
  readonly previousState: CoreGameState;
  readonly nextUnits: readonly UnitState[];
  readonly nextCities: readonly CityOwnershipState[];
  readonly orders: readonly Order[];
  readonly outcomes: readonly OrderResolutionOutcome[];
  readonly rng: () => number;
}

export interface RelicPostResolveResult {
  readonly relicBags: Partial<Record<WarlordId, readonly RelicType[]>>;
  readonly cities: readonly CityOwnershipState[];
  readonly dynamicRelicDrops: readonly DynamicRelicDropPoint[];
  readonly claimedCityRelics: readonly {
    readonly provinceId: string;
    readonly warlordId: WarlordId;
    readonly relic: RelicType;
  }[];
  readonly pickedDynamicDrops: readonly {
    readonly provinceId: string;
    readonly warlordId: WarlordId;
    readonly relic: RelicType;
  }[];
  readonly spawnedDynamicDrops: readonly DynamicRelicDropPoint[];
}

/**
 * Dependency inversion interface for the relic subsystem (GDD v7.6 section 6.3).
 * Placed in `contracts` so `rules-engine` never imports `relic-system` directly.
 */
export interface RelicPluginHooks {
  readonly name: string;
  validatePath(input: RelicPathValidationInput): OrderValidationResult;
  computeStrength(input: RelicStrengthInput): number;
  postResolve(input: RelicPostResolveInput): RelicPostResolveResult;
}
