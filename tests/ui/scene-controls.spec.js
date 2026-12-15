import { test, expect, MODULE_ID } from "../support/fixtures";

/**
 * The module's scene control group, and leaving it for another one.
 *
 * Foundry v13 deactivates a group's active tool when the GM leaves the group. The group once had
 * only button tools and no active one, so leaving it threw from SceneControls#onToolChange.
 */
test("leaving the module's controls raises no error", async ({ page, world }) => {
    await world.scene();
    await page.locator(`#scene-controls-layers button[data-control="${MODULE_ID}"]`).click();
    await page.locator('#scene-controls-layers button[data-control="tokens"]').click();

    // The console guard fails the test on the page error, so this only confirms the switch happened
    await expect(page.locator('#scene-controls-layers button[data-control="tokens"]')).toHaveAttribute(
        "aria-pressed",
        "true"
    );
});
