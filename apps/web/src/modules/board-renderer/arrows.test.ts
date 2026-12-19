import { describe, expect, it } from "vitest";
import { ARROW_COLORS, classifyArrowVisual } from "./arrows.js";

describe("classifyArrowVisual", () => {
  it("classifies draft order arrows accurately by action, priority, train, and relic", () => {
    // Primary attack -> solid red
    expect(
      classifyArrowVisual({
        actionType: "ATTACK",
        relic: null,
        isPrimary: true,
        isTrainToOwnUnit: false,
        isResolution: false,
      }),
    ).toMatchObject({
      stroke: ARROW_COLORS.PRIMARY_ATTACK,
      markerId: "arrowRed",
      isDashed: false,
    });

    // Support attack (2nd+ orderIndex) -> dashed orange
    expect(
      classifyArrowVisual({
        actionType: "ATTACK",
        relic: null,
        isPrimary: false,
        isTrainToOwnUnit: false,
        isResolution: false,
      }),
    ).toMatchObject({
      stroke: ARROW_COLORS.SUPPORT_ATTACK,
      markerId: "arrowOrange",
      isDashed: true,
    });

    // Train move into own unit -> solid green
    expect(
      classifyArrowVisual({
        actionType: "ATTACK",
        relic: null,
        isPrimary: true,
        isTrainToOwnUnit: true,
        isResolution: false,
      }),
    ).toMatchObject({
      stroke: ARROW_COLORS.TRAIN_OWN,
      markerId: "arrowGreen",
      isDashed: false,
    });

    // Defend -> blue
    expect(
      classifyArrowVisual({
        actionType: "DEFEND",
        relic: null,
        isPrimary: true,
        isTrainToOwnUnit: false,
        isResolution: false,
      }),
    ).toMatchObject({
      stroke: ARROW_COLORS.DEFEND,
      markerId: "arrowBlue",
      isDashed: false,
    });

    // Magic Crossbow -> purple
    expect(
      classifyArrowVisual({
        actionType: "ATTACK",
        relic: "MAGIC_CROSSBOW",
        isPrimary: true,
        isTrainToOwnUnit: false,
        isResolution: false,
      }),
    ).toMatchObject({
      stroke: ARROW_COLORS.CROSSBOW_PURPLE,
      markerId: "arrowPurple",
      isDashed: false,
    });

    // Iron Horse & Co Loa Seal -> gold
    expect(
      classifyArrowVisual({
        actionType: "ATTACK",
        relic: "IRON_HORSE",
        isPrimary: true,
        isTrainToOwnUnit: false,
        isResolution: false,
      }),
    ).toMatchObject({
      stroke: ARROW_COLORS.RELIC_GOLD,
      markerId: "arrowGold",
    });

    expect(
      classifyArrowVisual({
        actionType: "DEFEND",
        relic: "CO_LOA_SEAL",
        isPrimary: true,
        isTrainToOwnUnit: false,
        isResolution: false,
      }),
    ).toMatchObject({
      stroke: ARROW_COLORS.RELIC_GOLD,
      markerId: "arrowGold",
    });
  });

  it("uses warlord-colored markers in resolution overlay except crossbow and defend", () => {
    expect(
      classifyArrowVisual({
        actionType: "ATTACK",
        relic: null,
        warlordId: "DINH_BO_LINH",
        warlordColor: "#dc2626",
        isPrimary: true,
        isTrainToOwnUnit: false,
        isResolution: true,
        resolutionFailed: true,
      }),
    ).toMatchObject({
      stroke: "#dc2626",
      markerId: "arrow-wl-DINH_BO_LINH",
      isDashed: true,
    });
  });
});
