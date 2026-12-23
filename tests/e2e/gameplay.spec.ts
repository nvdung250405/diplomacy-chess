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

test("mobile viewport (390x844): no horizontal overflow, touch select unit, assign order, lock orders, and chat fits viewport", async ({
  browser,
}) => {
  const ctxA = await browser.newContext({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
  });
  const ctxB = await browser.newContext();
  const pageA = await ctxA.newPage();
  const pageB = await ctxB.newPage();

  try {
    await Promise.all([
      enterAsGuest(pageA, "E2E_MobileA"),
      enterAsGuest(pageB, "E2E_MobileB"),
    ]);

    await pageA.getByRole("button", { name: /BLITZ/ }).tap();
    await expect(pageA.locator("#layer-provinces path").first()).toBeVisible();
    const roomCode = (
      await pageA.locator("header").locator("span.font-mono").first().innerText()
    ).trim();

    await pageB.getByPlaceholder(/Nhập mã phòng/).fill(roomCode);
    await pageB.getByRole("button", { name: "Vào phòng" }).click();
    await expect(pageA.getByText("Thành viên (2/")).toBeVisible();
    await pageA.getByRole("button", { name: /Bắt đầu trận/ }).tap();

    const lockBtn = pageA.getByRole("button", { name: "Khóa lệnh vòng 1" });
    await expect(lockBtn).toBeVisible();
    await expect(pageB.getByRole("button", { name: "Khóa lệnh vòng 1" })).toBeVisible();

    const hasNoOverflow = async (): Promise<boolean> =>
      pageA.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
    expect(await hasNoOverflow()).toBe(true);

    // Compact mobile reset-view button visible, desktop zoom controls hidden
    await expect(pageA.getByRole("button", { name: "Vừa khung bản đồ" })).toBeVisible();
    await expect(pageA.getByRole("button", { name: "Phóng to bản đồ" })).toBeHidden();

    // Lock button meets >= 44px touch target on mobile
    const lockBox = await lockBtn.boundingBox();
    expect(lockBox).not.toBeNull();
    expect(lockBox!.height).toBeGreaterThanOrEqual(44);

    // Mobile Public Chat pill is compact, expands within viewport width, avoids auto-focus, and keeps font >= 16px
    const chatPill = pageA.getByText("💬 Chat");
    await expect(chatPill).toBeVisible();
    await chatPill.tap();
    const publicInput = pageA.getByPlaceholder(/Nhắn tin\.\.\./);
    await expect(publicInput).toBeVisible();
    await expect(publicInput).not.toBeFocused();
    const fontSizePx = await publicInput.evaluate((el) => Number.parseFloat(getComputedStyle(el).fontSize));
    expect(fontSizePx).toBeGreaterThanOrEqual(16);
    const inputBox = await publicInput.boundingBox();
    expect(inputBox).not.toBeNull();
    expect(inputBox!.x).toBeGreaterThanOrEqual(0);
    expect(inputBox!.x + inputBox!.width).toBeLessThanOrEqual(390);
    await pageA.getByRole("button", { name: "Thu gọn" }).tap();
    await expect(publicInput).toBeHidden();

    // Tap "Lệnh: 0/3" to select first friendly unit, verify command toolbar & >=44px button height
    await pageA.getByRole("button", { name: /Lệnh: 0\// }).tap();
    const toolbar = pageA.getByRole("toolbar");
    await expect(toolbar).toBeVisible();
    expect(await hasNoOverflow()).toBe(true);

    const defendBtn = toolbar.getByRole("button", { name: /🛡 Thủ/ });
    const defendBox = await defendBtn.boundingBox();
    expect(defendBox).not.toBeNull();
    expect(defendBox!.height).toBeGreaterThanOrEqual(44);
    await defendBtn.tap();

    // Self-defend by tapping the selected unit's province on the SVG map
    const selectedName = (await toolbar.locator("span").first().innerText()).trim();
    const selectedProvinceId = await pageA
      .locator("#layer-labels text")
      .filter({ hasText: selectedName })
      .first()
      .getAttribute("data-province-id");
    expect(selectedProvinceId).toBeTruthy();

    await pageA
      .locator(`#layer-provinces > g[data-province-id="${selectedProvinceId}"] path`)
      .first()
      .tap({ force: true });
    await expect(pageA.getByRole("button", { name: /Lệnh: 1\// })).toBeVisible();

    // Lock orders on mobile and confirm 2-state toggle
    await lockBtn.tap();
    const unlockBtn = pageA.getByRole("button", { name: /Mở khóa lệnh/ });
    await expect(unlockBtn).toBeVisible();
    await expect(unlockBtn).toHaveAttribute("aria-pressed", "true");
    expect(await hasNoOverflow()).toBe(true);
  } finally {
    await ctxA.close();
    await ctxB.close();
  }
});
