import { test, expect } from "../support/fixtures";
import { useModuleTool } from "../support/pages/canvas";
import { dismissPermanentNotifications } from "../support/pages/sheets";

/**
 * Title cards: a logo card, then an episode card, launched from the module's scene controls.
 */

const CARDS = "#ffg-star-wars-enhancements-title-cards";

/** Fill in the title cards dialog and launch. Returns the cards. */
async function launch(page, text) {
    await useModuleTool(page, "Title Cards");
    const dialog = page.locator(".dialog").filter({ hasText: "Launch Title Cards" });
    for (const [name, value] of Object.entries(text)) {
        await dialog.locator(`input[name="${name}"]`).fill(value);
    }
    await dialog.getByRole("button", { name: "Launch Title Cards" }).click();
    await expect(dialog).toHaveCount(0);
    const cards = page.locator(CARDS);
    await expect(cards).toBeVisible();
    return cards;
}

/** Cut the cards' timings down, so they play - and close - in about a second. */
async function shortTimings(world, closeDelay) {
    for (const timing of ["logo-delay", "logo-duration", "text-delay", "text-duration"]) {
        await world.setModuleSetting(`title-cards-${timing}`, 0);
    }
    await world.setModuleSetting("title-cards-close-delay", closeDelay);
}

test.beforeEach(async ({ page, world }) => {
    await world.scene();
    await dismissPermanentNotifications(page);
});

test("launch shows both cards with the text given", async ({ page }) => {
    const cards = await launch(page, {
        "toptext-2": "A Star Wars Story",
        "bottomtext-2": "Rogue Squadron",
        toptext: "Episode IV",
        bottomtext: "A New Hope",
    });

    await expect(cards.locator(".top-text-logo")).toHaveText("A Star Wars Story");
    await expect(cards.locator(".bottom-text-logo")).toHaveText("Rogue Squadron");
    await expect(cards.locator(".top-text")).toHaveText("Episode IV");
    await expect(cards.locator(".bottom-text")).toHaveText("A New Hope");
});

test("a logo image takes the place of the logo text", async ({ page, world }) => {
    const logo = "modules/ffg-star-wars-enhancements/artwork/planet.png";
    await world.setModuleSetting("title-cards-logo", logo);
    const cards = await launch(page, { "toptext-2": "Unused", toptext: "Episode IV" });

    await expect(cards.locator(".logo img")).toHaveAttribute("src", logo);
    await expect(cards.locator(".top-text-logo")).toHaveCount(0);
    await expect(cards.locator(".top-text")).toHaveText("Episode IV");
});

test("the text takes its colour from the settings", async ({ page, world }) => {
    await world.setModuleSetting("title-cards-text-color", "#00ff00");
    const cards = await launch(page, { toptext: "Episode IV" });
    await expect(cards.locator(".title-cards-bg")).toHaveCSS("color", "rgb(0, 255, 0)");
});

test("the cards close themselves once played", async ({ page, world }) => {
    await shortTimings(world, 1);
    const cards = await launch(page, { toptext: "Episode IV" });
    await expect(cards).toHaveCount(0, { timeout: 10_000 });
});

test("with no close delay, the cards stay up", async ({ page, world }) => {
    await shortTimings(world, 0);
    const cards = await launch(page, { toptext: "Episode IV" });
    await page.waitForTimeout(2_000);
    await expect(cards).toBeVisible();
});
