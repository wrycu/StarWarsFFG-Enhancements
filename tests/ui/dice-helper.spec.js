import { test, expect } from "../support/fixtures";

/**
 * The dice helper: a roll with advantage, threat, triumph or despair gets a follow-up chat
 * message with a button, and the button swaps in suggestions for spending the results.
 */

/**
 * Roll through the system's own roll class, the way a sheet does, with results fixed so the
 * outcome does not depend on the dice. The flavor is what the helper reads the skill from.
 */
async function roll(page, skillKey, results) {
    await page.evaluate(
        async ({ skillKey, results }) => {
            const skill = game.i18n.localize(skillKey);
            const roll = new game.ffg.RollFFG("1da", {}, results);
            await roll.evaluate();
            await roll.toMessage({ flavor: `${game.i18n.localize("SWFFG.Rolling")} ${skill}...` });
        },
        { skillKey, results }
    );
}

const chat = (page) => page.locator("#chat .chat-log, #chat-log").first();

async function showChat(page) {
    await page.evaluate(() => ui.sidebar.changeTab("chat", "primary"));
}

for (const skillKey of ["SWFFG.SkillsNameBrawl", "SWFFG.SkillsNameRangedLight"]) {
    test(`offers suggestions for a ${skillKey} roll with advantage`, async ({ page }) => {
        await showChat(page);
        await roll(page, skillKey, { advantage: 5 });

        const button = chat(page).locator(".effg-die-result").last();
        await expect(button).toBeVisible();
        await button.click();

        await expect(chat(page).locator(".dice_helper").last()).toContainText("for spending result");
    });
}

test("stays quiet for a roll with nothing to spend", async ({ page }) => {
    await showChat(page);
    const before = await page.evaluate(() => game.messages.size);
    await roll(page, "SWFFG.SkillsNameBrawl", { success: 2 });

    // The roll itself lands; give the helper the chance to follow it before checking it didn't
    await expect.poll(() => page.evaluate(() => game.messages.size)).toBe(before + 1);
    await page.waitForTimeout(500);
    expect(await page.evaluate(() => game.messages.size)).toBe(before + 1);
});

test("stays quiet when switched off", async ({ page }) => {
    await page.evaluate(() => game.settings.set("ffg-star-wars-enhancements", "dice-helper", false));
    try {
        await showChat(page);
        const before = await page.evaluate(() => game.messages.size);
        await roll(page, "SWFFG.SkillsNameBrawl", { advantage: 5 });

        await expect.poll(() => page.evaluate(() => game.messages.size)).toBe(before + 1);
        await page.waitForTimeout(500);
        expect(await page.evaluate(() => game.messages.size)).toBe(before + 1);
    } finally {
        await page.evaluate(() => game.settings.set("ffg-star-wars-enhancements", "dice-helper", true));
    }
});
