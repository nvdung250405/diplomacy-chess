import { expect, test, type Page } from "@playwright/test";

async function enterAsGuest(page: Page, displayName: string): Promise<void> {
  await page.goto("/");
  await page.getByPlaceholder("Biệt danh (tùy chọn)").fill(displayName);
  await page.getByRole("button", { name: "Chơi ngay" }).click();
  await expect(page.getByText("Sảnh chờ Loạn 12 Sứ Quân")).toBeVisible();
}

test("multi-browser gameplay flow: Guest -> BLITZ -> Chat & Shift+Click -> Early lock -> Surrender & Full Replay", async ({
  browser,
}) => {
  const ctxA = await browser.newContext();
  const ctxB = await browser.newContext();
  const pageA = await ctxA.newPage();
  const pageB = await ctxB.newPage();

  try {
    // 1. Both players enter via Guest quick play
    await Promise.all([
      enterAsGuest(pageA, "E2E_PlayerA"),
      enterAsGuest(pageB, "E2E_PlayerB"),
    ]);

    // 2. Player A creates a BLITZ room and verifies SVG map preview renders
    await pageA.getByRole("button", { name: /BLITZ/ }).click();
    const previewHeading = pageA.getByText(/Xem trước bản đồ • Mã bản đồ #\d+/);
    await expect(previewHeading).toBeVisible();
    await expect(pageA.locator("#layer-provinces path").first()).toBeVisible();

    // 2a. Verify unified Phase 1 room config: Phase 2 dropdown removed, BLITZ defaults to ELITE_CAP
    await expect(pageA.getByText("Pha 2 (Sinh/Giải tán)")).toBeHidden();
    const armyModeSelect = pageA.getByLabel("Chế độ quân số", { exact: true });
    await expect(armyModeSelect).toBeVisible();
    await expect(armyModeSelect).toHaveValue("ELITE_CAP");
    await expect(pageA.getByLabel("Giới hạn quân", { exact: true })).toBeVisible();
    await armyModeSelect.selectOption("CLASSIC_CITY_LINKED");
    await expect(pageA.getByLabel("Giới hạn quân", { exact: true })).toBeHidden();
    await armyModeSelect.selectOption("ELITE_CAP");
    await expect(pageA.getByLabel("Giới hạn quân", { exact: true })).toBeVisible();

    const initialHeadingText = (await previewHeading.innerText()).trim();
    await pageA.getByRole("button", { name: "Tạo ngẫu nhiên mã bản đồ" }).click();
    await expect(previewHeading).not.toHaveText(initialHeadingText);
    await expect(pageA.locator("#layer-provinces path").first()).toBeVisible();
    await expect(pageA.getByRole("alert")).toBeEmpty();

    const roomCodeBadge = pageA
      .locator("header")
      .locator("span.font-mono")
      .first();
    const roomCode = (await roomCodeBadge.innerText()).trim();
    expect(roomCode.length).toBeGreaterThanOrEqual(4);

    // 3. Player B joins the room by code, then Player A starts the match
    await pageB.getByPlaceholder(/Nhập mã phòng/).fill(roomCode);
    await pageB.getByRole("button", { name: "Vào phòng" }).click();
    await expect(pageB.getByText(roomCode)).toBeVisible();

    await expect(pageA.getByText("Thành viên (2/")).toBeVisible();
    await pageA.getByRole("button", { name: /Bắt đầu trận/ }).click();

    // 4. Both enter the live SVG match board
    await Promise.all([
      expect(pageA.getByRole("button", { name: "Khóa lệnh vòng 1" })).toBeVisible(),
      expect(pageB.getByRole("button", { name: "Khóa lệnh vòng 1" })).toBeVisible(),
    ]);
    await expect(pageA.locator("#layer-provinces path").first()).toBeVisible();
    await expect(pageB.locator("#layer-provinces path").first()).toBeVisible();

    // 4a. Returning to lobby via "← Sảnh" goes to LobbyView (not stale RoomDetailView) and resuming works
    await pageA.getByRole("button", { name: "← Sảnh" }).click();
    await expect(pageA.getByText("Sảnh chờ Loạn 12 Sứ Quân")).toBeVisible();
    await expect(pageA.getByText(/Xem trước bản đồ/)).toBeHidden();
    await expect(pageA).toHaveURL(/#\/$/);
    await pageA.getByRole("button", { name: "Vào lại trận" }).first().click();
    await expect(pageA.getByRole("button", { name: "Khóa lệnh vòng 1" })).toBeVisible();
    await expect(pageA.locator("#layer-provinces path").first()).toBeVisible();

    // 4b. Verify '?' opens MatchSettingsModal on Shortcuts tab ('Esc' closes)
    // and Tactical Rail is visible by default on desktop ('O' toggles it)
    await pageA.keyboard.press("?");
    const settingsDialog = pageA.getByRole("dialog");
    await expect(settingsDialog).toBeVisible();
    await expect(settingsDialog.getByText("Bảng phím tắt điều khiển")).toBeVisible();
    await pageA.keyboard.press("Escape");
    await expect(settingsDialog).toBeHidden();

    const tacticalRail = pageA.getByRole("complementary", { name: "Bảng chiến thuật và sứ quân" });
    const draftOrdersRail = pageA.getByRole("complementary", { name: "Danh sách lệnh nháp" });
    await expect(tacticalRail).toBeVisible();
    // DraftOrdersRail stays hidden when there are no overlapping ATTACK orders
    await expect(draftOrdersRail).toBeHidden();
    await pageA.keyboard.press("o");
    await expect(tacticalRail).toBeHidden();
    await pageA.keyboard.press("o");
    await expect(tacticalRail).toBeVisible();
    await expect(draftOrdersRail).toBeHidden();

    // 5. Public TFT chat + Shift+Click province mention
    await pageA.getByRole("button", { name: "Enter" }).click();
    const publicInputA = pageA.getByPlaceholder(/Nhắn tin\.\.\./);
    await expect(publicInputA).toBeVisible();
    await publicInputA.focus();

    const firstProvinceGroup = pageA.locator("#layer-provinces > g").first();
    const firstProvinceId = await firstProvinceGroup.getAttribute("data-province-id");
    expect(firstProvinceId).toBeTruthy();
    const provinceName =
      (
        await pageA
          .locator(`#layer-labels text[data-province-id="${firstProvinceId}"]`)
          .textContent()
      )?.trim() ?? "";
    expect(provinceName.length).toBeGreaterThan(0);

    await firstProvinceGroup.locator("path").first().click({ modifiers: ["Shift"], force: true });
    await expect(publicInputA).toHaveValue(new RegExp(`\\[${provinceName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\]`));

    await publicInputA.fill(`${await publicInputA.inputValue()} Chào bạn!`);
    await pageA.locator("form").filter({ has: publicInputA }).getByRole("button", { name: "Gửi" }).click();

    await expect(pageB.getByText(/Chào bạn!/)).toBeVisible();

    // 6. Private 1-1 chat via Chat Heads dock
    await pageA.getByRole("button", { name: /Mật đàm/ }).click();
    const peerPopover = pageA.locator("div.w-60").filter({ hasText: "Mật đàm mới" });
    await expect(peerPopover).toBeVisible();
    await peerPopover.locator("div.max-h-40 button").first().click();
    await peerPopover.getByRole("button", { name: /Mở kênh \(1\// }).click();

    const privateInputA = pageA.getByPlaceholder("Gửi mật đàm...");
    await expect(privateInputA).toBeVisible();
    await privateInputA.fill("Mật đàm staging ok");
    await pageA.locator("form").filter({ has: privateInputA }).getByRole("button", { name: "Gửi" }).click();

    // Player B receives the private channel and message immediately
    await expect(pageB.getByText("Mật đàm staging ok")).toBeVisible();

    // 7. Verify 2-state Lock/Unlock button toggle, then early lock both players -> straight to round 2 PHASE_1_ACTION
    const lockBtnA = pageA.getByRole("button", { name: "Khóa lệnh vòng 1" });
    await lockBtnA.click();
    const unlockBtnA = pageA.getByRole("button", { name: /Mở khóa lệnh/ });
    await expect(unlockBtnA).toBeVisible();
    await expect(unlockBtnA).toHaveAttribute("aria-pressed", "true");
    await unlockBtnA.click();
    await expect(lockBtnA).toBeVisible();
    await expect(lockBtnA).toHaveAttribute("aria-pressed", "false");

    await lockBtnA.click();
    await expect(unlockBtnA).toBeVisible();
    await pageB.getByRole("button", { name: "Khóa lệnh vòng 1" }).click();

    await Promise.all([
      expect(pageA.getByRole("button", { name: "Khóa lệnh vòng 2" })).toBeVisible(),
      expect(pageB.getByRole("button", { name: "Khóa lệnh vòng 2" })).toBeVisible(),
    ]);

    // 8. Player B opens Settings modal -> Match tab -> Surrenders -> both see Match Finished modal -> Full Replay bar
    await pageB.getByRole("button", { name: "Mở cài đặt và tiện ích trận đấu" }).click();
    await pageB.getByRole("tab", { name: "Trận đấu" }).click();
    await pageB.getByRole("button", { name: "Đầu hàng" }).click();
    await pageB.getByRole("button", { name: "Xác nhận" }).click();

    await Promise.all([
      expect(pageA.getByText("Trận đấu kết thúc")).toBeVisible(),
      expect(pageB.getByText("Trận đấu kết thúc")).toBeVisible(),
    ]);

    await pageA.getByRole("button", { name: "Xem Full Replay" }).click();
    await expect(pageA.getByRole("banner").getByText("Full Replay", { exact: true })).toBeVisible();
    await expect(pageA.getByText("Full Replay", { exact: true }).nth(1)).toBeVisible();
    await expect(pageA.locator("#layer-units circle").first()).toBeVisible();

    const afterBtn = pageA.getByRole("button", { name: "Sau", exact: true });
    const beforeBtn = pageA.getByRole("button", { name: "Trước", exact: true });
    await expect(beforeBtn).toHaveAttribute("aria-pressed", "true");
    await afterBtn.click();
    await expect(afterBtn).toHaveAttribute("aria-pressed", "true");
    await expect(pageA.locator("#layer-units circle").first()).toBeVisible();
    await beforeBtn.click();
    await expect(beforeBtn).toHaveAttribute("aria-pressed", "true");
  } finally {
    await ctxA.close();
    await ctxB.close();
  }
});
